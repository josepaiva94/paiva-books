export type PageImageBuffer =
  | HTMLCanvasElement
  | OffscreenCanvas
  | ImageBitmap
  | HTMLImageElement;

export type PageRenderQuality = 'preview' | 'full';

export interface PageRenderOptions {
  /** Target pixel scale relative to logical page width (e.g. 0.5 preview, 1-3 zoomed) */
  scale: number;
  quality: PageRenderQuality;
  signal?: AbortSignal;
}

export interface PageRenderResult {
  surface: PageImageBuffer;
  width: number;
  height: number;
  scale: number;
  quality: PageRenderQuality;
  /** Optional cleanup hook invoked when texture is evicted from the GPU LRU cache */
  release?: () => void;
}

export interface OutlineItem {
  id: string;
  title: string;
  /** 0-based page index */
  pageIndex: number;
  children?: OutlineItem[];
}

export interface PageLinkAnnotation {
  /** Normalized page coordinates [0..1] from top-left */
  rect: [x: number, y: number, width: number, height: number];
  href?: string;
  targetPage?: number;
  title?: string;
}

export interface PageInteractiveOverlay {
  logicalWidth: number;
  logicalHeight: number;
  links?: PageLinkAnnotation[];
  /** Optional live DOM root mounted over the resting spread (used by HTML adapter) */
  mount?: (host: HTMLElement) => void | (() => void);
}

/** Semantic content in reading order. Values are plain text, never markup. */
export interface PageText {
  lang?: string;
  blocks: Array<{ text: string; headingLevel?: number; figure?: boolean }>;
}

export interface PageSource {
  readonly id?: string;
  /** Optional one-time async initialization (e.g. loading PDF document manifest) */
  init?(): Promise<void>;
  getPageCount(): Promise<number> | number;
  /** Returns width / height ratio for a given 0-based page index */
  getPageAspectRatio(index: number): Promise<number> | number;
  /** Accessible description of a rendered page, in logical reading order. */
  getPageAlt?(index: number): string | undefined;
  /** Accessible content for a visible page, independent of rasterization and links. */
  getPageText?(index: number): Promise<PageText>;
  renderPage(index: number, options: PageRenderOptions): Promise<PageRenderResult>;
  getOutline?(): Promise<OutlineItem[]>;
  getInteractiveOverlay?(index: number): Promise<PageInteractiveOverlay | null>;
  searchText?(query: string): Promise<Array<{ pageIndex: number; snippet: string }>>;
  dispose(): void | Promise<void>;
}

export interface PdfSourceOptions {
  src: string | URL | ArrayBuffer | Uint8Array;
  /** Mandatory explicit worker URL (e.g. Vite `pdfjs-dist/build/pdf.worker.min.mjs?url` or CDN) */
  workerSrc: string;
  cMapUrl?: string;
  withCredentials?: boolean;
  httpHeaders?: Record<string, string>;
  /** Max texture edge in px (default 2048; auto-clamped to WebGL MAX_TEXTURE_SIZE) */
  maxRenderDimension?: number;
  enableLinks?: boolean;
  enableOutline?: boolean;
}

export type ImagePageInput =
  | string
  | Blob
  | ImageBitmap
  | {
      thumb?: string | Blob;
      full: string | Blob;
      aspectRatio?: number;
      alt?: string;
    };

export interface ImageSourceOptions {
  pages: ImagePageInput[];
  crossOrigin?: 'anonymous' | 'use-credentials' | '';
  fallbackAspectRatio?: number;
}

export type HtmlPageInput =
  | string
  | HTMLElement
  | ((context: { pageIndex: number; width: number; height: number }) => string | HTMLElement);

export interface HtmlRasterizer {
  rasterize(
    node: HTMLElement,
    width: number,
    height: number,
    scale: number,
    signal?: AbortSignal,
  ): Promise<HTMLCanvasElement | ImageBitmap>;
}

export interface HtmlSourceOptions {
  pages: HtmlPageInput[];
  /** Explicit logical page dimensions in CSS pixels (default 800 x 1130) */
  pageWidth?: number;
  pageHeight?: number;
  /** Optional extra stylesheets inlined into SVG foreignObject snapshots */
  stylesheets?: string[];
  /** Enable interactive perspective-aligned resting DOM overlay (default true) */
  interactiveOverlay?: boolean;
  /** Pluggable rasterizer (e.g. html-to-image) overriding built-in SVG foreignObject */
  rasterizer?: HtmlRasterizer;
}
