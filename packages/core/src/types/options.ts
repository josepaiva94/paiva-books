import type { SpreadInfo } from '../engine/BookState';
import type { PaivaBookBranding } from './branding';
import type {
  BookViewMode,
  PaivaBookEventHandler,
  PaivaBookEvents,
  ReadingDirection,
} from './events';
import type { PaivaBookLocale } from './locale';
import type { BookMaterialOptions } from './materials';
import type { PaivaBookPlugin } from './plugin';
import type { PageRenderResult, PageSource } from './source';
import type { PaivaBookTheme, ResolvedPaivaBookTheme } from './theme';
import type { PaivaBookUIController } from './ui';

export interface SoundOptions {
  enabled?: boolean;
  /** [0..1], default 0.65 */
  volume?: number;
  muted?: boolean;
  /** Custom sound pack overrides; omitted entries fall back to zero-dep procedural Web Audio synth */
  pack?: {
    pageFlip?: string | AudioBuffer;
    hardcoverOpen?: string | AudioBuffer;
    hardcoverClose?: string | AudioBuffer;
    bookmark?: string | AudioBuffer;
  };
}

export interface PhysicsOptions {
  /** Paper bending stiffness [0 = ultra-flexible magazine .. 1 = heavy cardstock], default 0.45 */
  paperStiffness?: number;
  /** Spring damping ratio zeta (0.75-1.0), default 0.84 */
  damping?: number;
  /** Spring natural frequency (rad/s), default 11.5 */
  springFrequency?: number;
  /** Gravity sag amplitude on open wide spreads [0..1], default 0.2 */
  gravitySag?: number;
  /** Flick velocity threshold (progress units/sec) to commit a turn before midpoint, default 1.4 */
  flickVelocityThreshold?: number;
  /** Max sheets fanning simultaneously during rapid flipping, default 5 */
  maxConcurrentFlips?: number;
  /** Programmatic flip duration hint in ms, default 650 */
  flipDurationMs?: number;
}

export interface InteractionOptions {
  mode?: BookViewMode;
  /** Viewport width (px) below which 'auto' switches to single-page view, default 768 */
  singlePageBreakpoint?: number;
  direction?: ReadingDirection;
  dragToFlip?: boolean;
  tapEdgesToFlip?: boolean;
  pinchZoom?: boolean;
  wheelZoom?: boolean;
  doubleTapZoom?: boolean;
  keyboard?: boolean;
  /** default 1 */
  minZoom?: number;
  /** default 3.5 */
  maxZoom?: number;
  /** Respect prefers-reduced-motion media query ('auto' | 'always' | 'never'), default 'auto' */
  reducedMotion?: 'auto' | 'always' | 'never';
}

export interface PaivaBookOptions {
  source: PageSource;
  /** 0 = closed front cover (when showCover is true) or first page */
  initialPage?: number;
  /** default true */
  showCover?: boolean;
  materials?: BookMaterialOptions;
  theme?: PaivaBookTheme;
  branding?: PaivaBookBranding;
  /** Pass `false` for Headless Mode, or `createDefaultUI(opts)` from `@paiva-books/core/ui` */
  ui?: false | PaivaBookUIController;
  sound?: SoundOptions;
  physics?: PhysicsOptions;
  interaction?: InteractionOptions;
  locale?: Partial<PaivaBookLocale>;
  plugins?: PaivaBookPlugin[];
  /** Sliding-window LRU texture cache size (default 8 pages) */
  textureCacheSize?: number;
  /** Max renderer DPR cap (default 2) */
  maxPixelRatio?: number;
}

export interface PaivaBookState {
  ready: boolean;
  currentPage: number;
  pageCount: number;
  visiblePages: number[];
  mode: 'single' | 'double';
  direction: ReadingDirection;
  zoom: number;
  panX: number;
  panY: number;
  soundEnabled: boolean;
  volume: number;
  /** True while readable page text replaces the graphical spread. */
  textView?: boolean;
  isFlipping: boolean;
  bookmarkedPage: number | null;
}

export interface PaivaBookInstance {
  next(): Promise<void>;
  prev(): Promise<void>;
  goToPage(page: number, options?: { animate?: boolean }): Promise<void>;
  reload(): Promise<void>;
  setTextView?(enabled: boolean): void;
  setZoom(level: number, origin?: { x: number; y: number }): void;
  resetView(): void;
  setMode(mode: BookViewMode): void;
  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void;
  setTheme(theme: PaivaBookTheme): void;
  setBranding(branding: Partial<PaivaBookBranding>): void;
  setMaterials(materials: BookMaterialOptions): void;
  setPhysics(physics: PhysicsOptions): void;
  setInteraction(interaction: Partial<InteractionOptions>): void;
  setUI(ui: false | PaivaBookUIController): void;
  setStageInset(inset: { top?: number; bottom?: number; left?: number; right?: number }): void;
  setBookmark(page: number | null): void;
  toggleBookmark(): void;
  search(query: string): Promise<Array<{ pageIndex: number; snippet: string }>>;
  renderPagePreview(
    pageIndex: number,
    scale?: number,
    signal?: AbortSignal,
  ): Promise<PageRenderResult | null>;
  getZoomLimits(): { minZoom: number; maxZoom: number };
  getAspectRatio(): number;
  getSpreadCount(): number;
  getSpreadInfo(page?: number): SpreadInfo;
  getSpreadByIndex(spreadIndex: number): SpreadInfo;
  setLocale(messages: Partial<PaivaBookLocale>): void;
  registerPlugin(plugin: PaivaBookPlugin): void;
  unregisterPlugin(name: string): void;
  getState(): Readonly<PaivaBookState>;
  getTheme(): Readonly<ResolvedPaivaBookTheme>;
  getBranding(): Readonly<PaivaBookBranding>;
  getLocale(): Readonly<PaivaBookLocale>;
  getSource(): PageSource;
  resize(): void;
  on<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): () => void;
  off<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): void;
  once<K extends keyof PaivaBookEvents>(event: K, handler: PaivaBookEventHandler<K>): () => void;
  destroy(): void;
}
