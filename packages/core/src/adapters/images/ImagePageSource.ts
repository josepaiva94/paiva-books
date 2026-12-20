import type {
  ImagePageInput,
  ImageSourceOptions,
  PageImageBuffer,
  PageRenderOptions,
  PageRenderResult,
  PageSource,
} from '../../types/source';

function isImageBitmapValue(value: unknown): value is ImageBitmap {
  return typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap;
}

function isBlobValue(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

function isSvgUrl(url: string): boolean {
  return /^data:image\/svg\+xml/i.test(url) || /\.svg(?:$|[?#])/i.test(url);
}

function isSvgBlob(blob: Blob, sourceUrl?: string): boolean {
  return blob.type.toLowerCase().includes('svg') || Boolean(sourceUrl && isSvgUrl(sourceUrl));
}

export class ImagePageSource implements PageSource {
  readonly id = 'paiva-images';

  private readonly pages: ImagePageInput[];
  private readonly crossOrigin: 'anonymous' | 'use-credentials' | '';
  private readonly fallbackAspectRatio: number;
  private readonly aspectRatios = new Map<number, number>();
  private readonly ownedObjectUrls = new Set<string>();
  private disposed = false;

  constructor(options: ImageSourceOptions) {
    if (!options || !Array.isArray(options.pages)) {
      throw new Error('createImageSource: options.pages array is required.');
    }
    this.pages = options.pages;
    this.crossOrigin = options.crossOrigin ?? 'anonymous';
    this.fallbackAspectRatio = options.fallbackAspectRatio ?? 800 / 1120;

    this.pages.forEach((entry, index) => {
      if (isImageBitmapValue(entry) && entry.width > 0 && entry.height > 0) {
        this.aspectRatios.set(index, entry.width / entry.height);
      } else if (
        typeof entry === 'object' &&
        entry !== null &&
        !isBlobValue(entry) &&
        !isImageBitmapValue(entry) &&
        entry.aspectRatio &&
        entry.aspectRatio > 0
      ) {
        this.aspectRatios.set(index, entry.aspectRatio);
      }
    });
  }

  getPageCount(): number {
    return this.pages.length;
  }

  getPageAlt(index: number): string | undefined {
    const entry = this.pages[index];
    return entry && typeof entry === 'object' && 'alt' in entry ? entry.alt : undefined;
  }

  async getPageAspectRatio(index: number): Promise<number> {
    const cached = this.aspectRatios.get(index);
    if (cached && cached > 0) return cached;
    return this.fallbackAspectRatio;
  }

  async renderPage(
    index: number,
    options: PageRenderOptions,
  ): Promise<PageRenderResult> {
    if (this.disposed) {
      throw new Error('ImagePageSource has been disposed.');
    }
    const entry = this.pages[index];
    if (entry === undefined) {
      throw new Error(`ImagePageSource: page index ${index} out of bounds.`);
    }

    const selected = this.selectVariant(entry, options.quality);

    if (isImageBitmapValue(selected)) {
      if (selected.width > 0 && selected.height > 0) {
        this.aspectRatios.set(index, selected.width / selected.height);
      }
      return {
        surface: selected,
        width: selected.width,
        height: selected.height,
        scale: options.scale,
        quality: options.quality,
      };
    }

    if (isBlobValue(selected)) {
      return this.decodeBlob(index, selected, options);
    }

    if (/^data:image\/svg\+xml/i.test(selected)) {
      const img = await this.loadHtmlImage(selected, options.signal);
      return this.buildImageResult(index, img, options, true);
    }

    // URL string: fetch with AbortSignal first so rapid scrubbing cancels cleanly
    const fetchedBlob = await this.fetchUrlAsBlob(selected, options.signal);
    if (fetchedBlob) {
      return this.decodeBlob(index, fetchedBlob, options, selected);
    }

    // Fallback: HTMLImageElement directly when fetch is unavailable (e.g. custom environments)
    const img = await this.loadHtmlImage(selected, options.signal);
    return this.buildImageResult(index, img, options, isSvgUrl(selected));
  }

  private selectVariant(
    entry: ImagePageInput,
    quality: PageRenderOptions['quality'],
  ): string | Blob | ImageBitmap {
    if (typeof entry === 'string' || isBlobValue(entry) || isImageBitmapValue(entry)) {
      return entry;
    }
    if (quality === 'preview' && entry.thumb !== undefined) {
      return entry.thumb;
    }
    return entry.full;
  }

  private async fetchUrlAsBlob(
    url: string,
    signal?: AbortSignal,
  ): Promise<Blob | null> {
    if (typeof fetch !== 'function') return null;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    try {
      const response = await fetch(url, {
        signal,
        credentials:
          this.crossOrigin === 'use-credentials' ? 'include' : 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`ImagePageSource: failed to fetch "${url}" (${response.status})`);
      }
      return await response.blob();
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
      // Fall back to <img> when fetch fails (e.g. relative/non-CORS image environments)
      return null;
    }
  }

  private buildImageResult(
    index: number,
    img: HTMLImageElement,
    options: PageRenderOptions,
    shouldRasterize: boolean,
    releaseUrl?: () => void,
  ): PageRenderResult {
    const naturalW = img.naturalWidth || img.width || 800;
    const naturalH = img.naturalHeight || img.height || 1120;
    if (naturalW > 0 && naturalH > 0) {
      this.aspectRatios.set(index, naturalW / naturalH);
    }

    if (shouldRasterize && typeof document !== 'undefined') {
      const rasterScale =
        options.quality === 'preview'
          ? Math.min(1, Math.max(0.25, options.scale))
          : Math.min(2.5, Math.max(1, options.scale));
      const targetW = Math.max(1, Math.min(4096, Math.round(naturalW * rasterScale)));
      const targetH = Math.max(1, Math.min(4096, Math.round(naturalH * rasterScale)));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        try {
          ctx.drawImage(img, 0, 0, targetW, targetH);
          releaseUrl?.();
          return {
            surface: canvas,
            width: targetW,
            height: targetH,
            scale: options.scale,
            quality: options.quality,
            release: () => {
              canvas.width = 0;
              canvas.height = 0;
            },
          };
        } catch {
          // Fall through to HTMLImageElement directly if drawImage fails
        }
      }
    }

    const surface: PageImageBuffer = img;
    return {
      surface,
      width: naturalW,
      height: naturalH,
      scale: options.scale,
      quality: options.quality,
      release: releaseUrl,
    };
  }

  private async decodeBlob(
    index: number,
    blob: Blob,
    options: PageRenderOptions,
    sourceUrl?: string,
  ): Promise<PageRenderResult> {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const svg = isSvgBlob(blob, sourceUrl);
    let bitmapFailed = false;

    if (typeof createImageBitmap === 'function' && !svg) {
      try {
        const bitmap = await createImageBitmap(blob);
        if (options.signal?.aborted || this.disposed) {
          bitmap.close?.();
          throw new DOMException('Aborted', 'AbortError');
        }
        if (bitmap.width > 0 && bitmap.height > 0) {
          this.aspectRatios.set(index, bitmap.width / bitmap.height);
        }
        return {
          surface: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          scale: options.scale,
          quality: options.quality,
          release: () => {
            bitmap.close?.();
          },
        };
      } catch (err) {
        if (
          options.signal?.aborted ||
          this.disposed ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          throw err;
        }
        bitmapFailed = true;
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    this.ownedObjectUrls.add(objectUrl);
    const releaseUrl = () => {
      URL.revokeObjectURL(objectUrl);
      this.ownedObjectUrls.delete(objectUrl);
    };
    try {
      const img = await this.loadHtmlImage(objectUrl, options.signal);
      return this.buildImageResult(index, img, options, svg || bitmapFailed, releaseUrl);
    } catch (err) {
      releaseUrl();
      throw err;
    }
  }

  private loadHtmlImage(
    src: string,
    signal?: AbortSignal,
  ): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      if (typeof Image === 'undefined') {
        reject(new Error('Image decoding is unavailable in this environment.'));
        return;
      }

      const img = new Image();
      if (this.crossOrigin && !src.startsWith('blob:') && !src.startsWith('data:')) {
        img.crossOrigin = this.crossOrigin;
      }

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        cleanup();
        img.src = '';
        reject(new DOMException('Aborted', 'AbortError'));
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      img.onload = () => {
        cleanup();
        resolve(img);
      };
      img.onerror = () => {
        cleanup();
        reject(new Error(`ImagePageSource: failed to decode image "${src}".`));
      };
      img.src = src;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const url of this.ownedObjectUrls) {
      URL.revokeObjectURL(url);
    }
    this.ownedObjectUrls.clear();
    this.aspectRatios.clear();
  }
}

export function createImageSource(options: ImageSourceOptions): PageSource {
  return new ImagePageSource(options);
}
