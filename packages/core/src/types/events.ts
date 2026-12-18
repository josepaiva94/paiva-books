import type { ResolvedPaivaBookTheme } from './theme';

export type BookViewMode = 'single' | 'double' | 'auto';
export type ReadingDirection = 'ltr' | 'rtl';
export type FlipDirection = 'forward' | 'backward';
export type CornerId =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'left-edge'
  | 'right-edge';

export interface PaivaBookEvents {
  ready: {
    pageCount: number;
    currentPage: number;
    mode: 'single' | 'double';
    aspectRatio: number;
  };
  pageChange: {
    page: number;
    previousPage: number;
    visiblePages: number[];
    spreadIndex: number;
    totalPages: number;
  };
  flipStart: {
    pageIndex: number;
    fromPage: number;
    toPage: number;
    direction: FlipDirection;
    corner: CornerId | 'programmatic';
  };
  flipProgress: {
    pageIndex: number;
    direction: FlipDirection;
    /** [0..1] */
    progress: number;
    /** radians */
    curlAngle: number;
    velocity: number;
  };
  flipEnd: {
    pageIndex: number;
    direction: FlipDirection;
    completed: boolean;
    currentPage: number;
  };
  zoomChange: {
    zoom: number;
    previousZoom: number;
    panX: number;
    panY: number;
  };
  themeChange: {
    theme: ResolvedPaivaBookTheme;
  };
  modeChange: {
    mode: 'single' | 'double';
  };
  bookmarkChange: {
    page: number | null;
  };
  sourceError: {
    error: Error;
    pageIndex?: number;
    recoverable: boolean;
    phase: 'init' | 'render' | 'outline' | 'overlay';
  };
}

export type PaivaBookEventHandler<K extends keyof PaivaBookEvents> = (
  payload: PaivaBookEvents[K],
) => void;
