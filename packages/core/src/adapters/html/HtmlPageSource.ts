import type {
  HtmlPageInput,
  HtmlSourceOptions,
  PageInteractiveOverlay,
  PageRenderOptions,
  PageRenderResult,
  PageSource,
} from '../../types/source';

function sanitizeHtmlForSvgSnapshot(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function escapeXmlStyles(cssText: string): string {
  return cssText.replace(/<\/style/gi, '<\\/style');
}

export class HtmlPageSource implements PageSource {
  readonly id = 'paiva-html';

  private readonly pages: HtmlPageInput[];
  private readonly pageWidth: number;
  private readonly pageHeight: number;
  private readonly stylesheets: string[];
  private readonly interactiveOverlay: boolean;
  private readonly rasterizer?: HtmlSourceOptions['rasterizer'];
  private disposed = false;

  constructor(options: HtmlSourceOptions) {
    if (!options || !Array.isArray(options.pages)) {
      throw new Error('createHtmlSource: options.pages array is required.');
    }
    this.pages = options.pages;
    this.pageWidth = Math.max(100, options.pageWidth ?? 800);
    this.pageHeight = Math.max(100, options.pageHeight ?? 1130);
    this.stylesheets = options.stylesheets ?? [];
    this.interactiveOverlay = options.interactiveOverlay ?? true;
    this.rasterizer = options.rasterizer;
  }

  getPageCount(): number {
    return this.pages.length;
  }

  getPageAspectRatio(): number {
    return this.pageWidth / this.pageHeight;
  }

  async renderPage(
    index: number,
    options: PageRenderOptions,
  ): Promise<PageRenderResult> {
    if (this.disposed) {
      throw new Error('HtmlPageSource has been disposed.');
    }
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const entry = this.pages[index];
    if (entry === undefined) {
      throw new Error(`HtmlPageSource: page index ${index} out of bounds.`);
    }
    if (typeof document === 'undefined') {
      throw new Error('HtmlPageSource: DOM document is required to render HTML pages.');
    }

    const resolved = this.resolvePageNode(index, entry);
    const targetScale =
      options.quality === 'preview'
        ? Math.min(0.65, Math.max(0.35, options.scale))
        : Math.min(2.5, Math.max(1, options.scale));

    if (this.rasterizer) {
      const surface = await this.rasterizer.rasterize(
        resolved.element,
        this.pageWidth,
        this.pageHeight,
        targetScale,
        options.signal,
      );
      return {
        surface,
        width: Math.round(this.pageWidth * targetScale),
        height: Math.round(this.pageHeight * targetScale),
        scale: targetScale,
        quality: options.quality,
        release: () => {
          if (typeof ImageBitmap !== 'undefined' && surface instanceof ImageBitmap) {
            surface.close?.();
          } else if (typeof HTMLCanvasElement !== 'undefined' && surface instanceof HTMLCanvasElement) {
            surface.width = 0;
            surface.height = 0;
          }
        },
      };
    }

    const canvas = await this.rasterizeWithForeignObject(
      resolved.markup,
      targetScale,
      options.signal,
    );

    return {
      surface: canvas,
      width: canvas.width,
      height: canvas.height,
      scale: targetScale,
      quality: options.quality,
      release: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  async getInteractiveOverlay(index: number): Promise<PageInteractiveOverlay | null> {
    if (!this.interactiveOverlay || this.disposed) return null;
    const entry = this.pages[index];
    if (entry === undefined) return null;

    return {
      logicalWidth: this.pageWidth,
      logicalHeight: this.pageHeight,
      mount: (host: HTMLElement) => {
        const wrapper = document.createElement('div');
        wrapper.style.width = `${this.pageWidth}px`;
        wrapper.style.height = `${this.pageHeight}px`;
        wrapper.style.boxSizing = 'border-box';
        wrapper.style.overflow = 'hidden';
        wrapper.style.background = 'transparent';
        wrapper.setAttribute('data-pb-html-overlay-page', String(index));

        const resolved = this.resolvePageNode(index, entry);
        const node =
          typeof entry !== 'string' && typeof entry !== 'function'
            ? (resolved.element.cloneNode(true) as HTMLElement)
            : resolved.element;
        node.style.width = '100%';
        node.style.height = '100%';
        wrapper.appendChild(node);

        host.appendChild(wrapper);
        return () => {
          wrapper.remove();
        };
      },
    };
  }

  private resolvePageNode(
    index: number,
    entry: HtmlPageInput,
  ): { element: HTMLElement; markup: string } {
    const raw =
      typeof entry === 'function'
        ? entry({ pageIndex: index, width: this.pageWidth, height: this.pageHeight })
        : entry;

    if (typeof raw === 'string') {
      const container = document.createElement('div');
      container.style.width = `${this.pageWidth}px`;
      container.style.height = `${this.pageHeight}px`;
      container.style.boxSizing = 'border-box';
      container.innerHTML = sanitizeHtmlForSvgSnapshot(raw);
      return {
        element: container,
        markup: sanitizeHtmlForSvgSnapshot(raw),
      };
    }

    return {
      element: raw,
      markup: sanitizeHtmlForSvgSnapshot(raw.outerHTML),
    };
  }

  private async rasterizeWithForeignObject(
    markup: string,
    scale: number,
    signal?: AbortSignal,
  ): Promise<HTMLCanvasElement> {
    const width = Math.max(1, Math.round(this.pageWidth * scale));
    const height = Math.max(1, Math.round(this.pageHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    const styleBlock =
      this.stylesheets.length > 0
        ? `<style>${escapeXmlStyles(this.stylesheets.join('\n'))}</style>`
        : '';

    const svgMarkup = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${this.pageWidth}" height="${this.pageHeight}">
        <foreignObject width="100%" height="100%">
          <div xmlns="http://www.w3.org/1999/xhtml" style="width:${this.pageWidth}px;height:${this.pageHeight}px;box-sizing:border-box;overflow:hidden;background:#ffffff;">
            ${styleBlock}
            ${markup}
          </div>
        </foreignObject>
      </svg>
    `.trim();

    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        if (typeof Image === 'undefined') {
          reject(new Error('Image unavailable'));
          return;
        }
        const image = new Image();
        const onAbort = () => {
          image.src = '';
          reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        image.onload = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(image);
        };
        image.onerror = () => {
          signal?.removeEventListener('abort', onAbort);
          reject(new Error('SVG foreignObject rasterization failed'));
        };
        image.src = dataUrl;
      });

      ctx.drawImage(img, 0, 0, width, height);
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
      // Headless / strict-CSP fallback: render plain text extract cleanly onto canvas
      ctx.fillStyle = '#0f172a';
      ctx.font = `${Math.round(20 * scale)}px system-ui, sans-serif`;
      const plain = markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      ctx.fillText(plain.slice(0, 80), Math.round(48 * scale), Math.round(88 * scale));
    }

    return canvas;
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function createHtmlSource(options: HtmlSourceOptions): PageSource {
  return new HtmlPageSource(options);
}
