import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type {
  OutlineItem,
  PageInteractiveOverlay,
  PageLinkAnnotation,
  PageRenderOptions,
  PageRenderResult,
  PageSource,
  PageText,
  PdfSourceOptions,
} from '../../types/source';

import { extractPageText } from './pageText';

type PdfOutlineNode = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];

export class PdfPageSource implements PageSource {
  readonly id = 'paiva-pdf';

  private readonly options: PdfSourceOptions;
  private pdfDoc: PDFDocumentProxy | null = null;
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private initPromise: Promise<void> | null = null;
  private readonly pageText = new Map<number, Promise<PageText>>();
  private readonly aspectRatios = new Map<number, number>();
  private readonly activeTasks = new Set<RenderTask>();
  private disposed = false;

  constructor(options: PdfSourceOptions) {
    if (!options || !options.src) {
      throw new Error('createPdfSource: options.src is required.');
    }
    if (!options.workerSrc) {
      throw new Error(
        'createPdfSource: options.workerSrc is required (e.g. pdf.worker.min.mjs?url or CDN URL).',
      );
    }
    this.options = options;
  }

  async init(): Promise<void> {
    if (this.disposed) {
      throw new Error('PdfPageSource has been disposed.');
    }
    if (this.pdfDoc) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const { GlobalWorkerOptions, getDocument } = await import('pdfjs-dist');
      if (this.disposed) return;
      GlobalWorkerOptions.workerSrc = this.options.workerSrc;

      const src = this.options.src;
      const isBinary = src instanceof ArrayBuffer || ArrayBuffer.isView(src);
      const loadingTask = getDocument({
        ...(isBinary
          ? { data: src instanceof Uint8Array ? src.slice() : new Uint8Array(src.slice(0)) }
          : { url: src instanceof URL ? src.toString() : src }),
        cMapUrl: this.options.cMapUrl,
        cMapPacked: this.options.cMapUrl ? true : undefined,
        withCredentials: this.options.withCredentials,
        httpHeaders: this.options.httpHeaders,
      });

      this.loadingTask = loadingTask;
      const doc = await loadingTask.promise;
      if (this.disposed) return;
      this.loadingTask = null;
      this.pdfDoc = doc;

      if (doc.numPages > 0) {
        await this.getPageAspectRatio(0);
      }
    })().catch(async (error) => {
      if (this.disposed) return;
      // A retry after a transient load error must start a fresh task.
      const task = this.loadingTask ?? this.pdfDoc;
      this.loadingTask = null;
      this.pdfDoc = null;
      this.initPromise = null;
      await task?.destroy();
      throw error;
    });

    return this.initPromise;
  }

  async getPageCount(): Promise<number> {
    await this.init();
    return this.pdfDoc?.numPages ?? 0;
  }

  async getPageAspectRatio(index: number): Promise<number> {
    const cached = this.aspectRatios.get(index);
    if (cached && cached > 0) return cached;

    await this.init();
    if (!this.pdfDoc || index < 0 || index >= this.pdfDoc.numPages) {
      return 800 / 1120;
    }

    const page = await this.pdfDoc.getPage(index + 1);
    const viewport = page.getViewport({ scale: 1 });
    const ratio =
      viewport.width > 0 && viewport.height > 0
        ? viewport.width / viewport.height
        : 800 / 1120;
    this.aspectRatios.set(index, ratio);
    return ratio;
  }

  async renderPage(
    index: number,
    options: PageRenderOptions,
  ): Promise<PageRenderResult> {
    if (this.disposed) {
      throw new Error('PdfPageSource has been disposed.');
    }
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    await this.init();
    if (!this.pdfDoc) {
      throw new Error('PdfPageSource document failed to initialize.');
    }
    if (index < 0 || index >= this.pdfDoc.numPages) {
      throw new Error(`PdfPageSource: page index ${index} out of bounds.`);
    }
    if (typeof document === 'undefined') {
      throw new Error('PdfPageSource: Canvas rendering requires a DOM document.');
    }

    const page = await this.pdfDoc.getPage(index + 1);
    const baseViewport = page.getViewport({ scale: 1 });

    const requestedScale =
      options.quality === 'preview'
        ? Math.min(0.65, Math.max(0.25, options.scale))
        : Math.max(0.75, options.scale);

    const maxDim = this.options.maxRenderDimension ?? 2048;
    const maxEdge = Math.max(baseViewport.width, baseViewport.height, 1);
    const clampedScale = Math.min(requestedScale, maxDim / maxEdge);

    const viewport = page.getViewport({ scale: clampedScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('PdfPageSource: 2D canvas context unavailable.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderTask = page.render({
      canvasContext: ctx,
      viewport,
    });
    this.activeTasks.add(renderTask);

    const onAbort = () => {
      renderTask.cancel();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      await renderTask.promise;
      if (options.signal?.aborted || this.disposed) {
        canvas.width = 0;
        canvas.height = 0;
        throw new DOMException('Aborted', 'AbortError');
      }

      if (viewport.width > 0 && viewport.height > 0) {
        this.aspectRatios.set(index, viewport.width / viewport.height);
      }

      return {
        surface: canvas,
        width: canvas.width,
        height: canvas.height,
        scale: clampedScale,
        quality: options.quality,
        release: () => {
          canvas.width = 0;
          canvas.height = 0;
        },
      };
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
      this.activeTasks.delete(renderTask);
      page.cleanup();
    }
  }

  async getOutline(): Promise<OutlineItem[]> {
    if (this.options.enableOutline === false) return [];
    await this.init();
    if (!this.pdfDoc) return [];

    const rawOutline = await this.pdfDoc.getOutline();
    if (!rawOutline || rawOutline.length === 0) return [];

    let counter = 0;
    const convertNodes = async (nodes: PdfOutlineNode[]): Promise<OutlineItem[]> => {
      const items: OutlineItem[] = [];
      for (const node of nodes) {
        const pageIndex = await this.resolveDestToPageIndex(node.dest);
        const children =
          Array.isArray(node.items) && node.items.length > 0
            ? await convertNodes(node.items as PdfOutlineNode[])
            : undefined;
        items.push({
          id: `pdf-outline-${++counter}`,
          title: node.title || `Page ${pageIndex + 1}`,
          pageIndex,
          children,
        });
      }
      return items;
    };

    return convertNodes(rawOutline);
  }

  async getPageText(index: number): Promise<PageText> {
    await this.init();
    const doc = this.pdfDoc;
    if (!doc || index < 0 || index >= doc.numPages) return { blocks: [] };
    const cached = this.pageText.get(index);
    if (cached) return cached;
    const pending = doc.getPage(index + 1).then(extractPageText);
    this.pageText.set(index, pending);
    // Keep at most two spreads, including in-flight requests.
    if (this.pageText.size > 4) this.pageText.delete(this.pageText.keys().next().value!);
    try {
      return await pending;
    } catch (error) {
      if (this.pageText.get(index) === pending) this.pageText.delete(index);
      throw error;
    }
  }

  async getInteractiveOverlay(index: number): Promise<PageInteractiveOverlay | null> {
    if (this.options.enableLinks === false) return null;
    await this.init();
    if (!this.pdfDoc || index < 0 || index >= this.pdfDoc.numPages) return null;

    const page = await this.pdfDoc.getPage(index + 1);
    const viewport = page.getViewport({ scale: 1 });
    const annotations = await page.getAnnotations({ intent: 'display' });

    const links: PageLinkAnnotation[] = [];
    for (const ann of annotations) {
      if (ann?.subtype !== 'Link' || !Array.isArray(ann.rect) || ann.rect.length < 4) {
        continue;
      }
      const rect = viewport.convertToViewportRectangle(ann.rect);
      const minX = Math.min(rect[0] ?? 0, rect[2] ?? 0);
      const maxX = Math.max(rect[0] ?? 0, rect[2] ?? 0);
      const minY = Math.min(rect[1] ?? 0, rect[3] ?? 0);
      const maxY = Math.max(rect[1] ?? 0, rect[3] ?? 0);
      const vw = Math.max(1, viewport.width);
      const vh = Math.max(1, viewport.height);

      const normRect: [number, number, number, number] = [
        Math.max(0, minX / vw),
        Math.max(0, minY / vh),
        Math.min(1, (maxX - minX) / vw),
        Math.min(1, (maxY - minY) / vh),
      ];

      const title = ann.contentsObj?.str?.trim() || ann.titleObj?.str?.trim() || undefined;
      if (ann.url) {
        links.push({
          rect: normRect,
          href: String(ann.url),
          title,
        });
      } else if (ann.dest) {
        const targetPage = await this.resolveDestToPageIndex(ann.dest);
        links.push({
          rect: normRect,
          targetPage,
          title,
        });
      }
    }

    if (links.length === 0) return null;
    return {
      logicalWidth: viewport.width,
      logicalHeight: viewport.height,
      links,
    };
  }

  async searchText(
    query: string,
  ): Promise<Array<{ pageIndex: number; snippet: string }>> {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    await this.init();
    if (!this.pdfDoc) return [];

    const results: Array<{ pageIndex: number; snippet: string }> = [];
    for (let i = 0; i < this.pdfDoc.numPages; i++) {
      if (this.disposed) break;
      const page = await this.pdfDoc.getPage(i + 1);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      page.cleanup();

      const matchIdx = text.toLowerCase().indexOf(q);
      if (matchIdx !== -1) {
        const start = Math.max(0, matchIdx - 40);
        const end = Math.min(text.length, matchIdx + q.length + 60);
        results.push({
          pageIndex: i,
          snippet: text.slice(start, end),
        });
      }
    }
    return results;
  }

  private async resolveDestToPageIndex(
    dest: string | unknown[] | null | undefined,
  ): Promise<number> {
    if (!this.pdfDoc || !dest) return 0;
    try {
      const explicitDest =
        typeof dest === 'string' ? await this.pdfDoc.getDestination(dest) : dest;
      if (!Array.isArray(explicitDest) || explicitDest.length === 0) return 0;
      const ref = explicitDest[0];
      if (typeof ref === 'number') return Math.max(0, ref);
      if (ref && typeof ref === 'object' && 'num' in ref && 'gen' in ref) {
        return await this.pdfDoc.getPageIndex(ref as { num: number; gen: number });
      }
    } catch {
      return 0;
    }
    return 0;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const task of this.activeTasks) {
      task.cancel();
    }
    this.activeTasks.clear();
    this.aspectRatios.clear();
    this.pageText.clear();

    const active = this.loadingTask ?? this.pdfDoc;
    this.loadingTask = null;
    this.pdfDoc = null;
    this.initPromise = null;
    await active?.destroy();
  }
}

export function createPdfSource(options: PdfSourceOptions): PageSource {
  return new PdfPageSource(options);
}
