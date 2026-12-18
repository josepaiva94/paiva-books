import type { PaivaBookEvents } from './events';
import type { PaivaBookInstance } from './options';
import type { PageRenderOptions, PageRenderQuality } from './source';

export interface PageRenderHookContext {
  pageIndex: number;
  options: PageRenderOptions;
  /** Set true in onBeforePageRender (e.g. DRM gate) to cancel rendering this page */
  cancel: boolean;
}

export interface PageAfterRenderHookContext {
  pageIndex: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scale: number;
  quality: PageRenderQuality;
}

export interface PaivaBookPlugin {
  readonly name: string;
  onInit?(book: PaivaBookInstance): void | Promise<void>;
  onBeforePageRender?(ctx: PageRenderHookContext): void | Promise<void>;
  onAfterPageRender?(ctx: PageAfterRenderHookContext): void | Promise<void>;
  onFlipStart?(payload: PaivaBookEvents['flipStart']): void;
  onFlipEnd?(payload: PaivaBookEvents['flipEnd']): void;
  onPageChange?(payload: PaivaBookEvents['pageChange']): void;
  onDestroy?(book: PaivaBookInstance): void | Promise<void>;
}
