import type { PaivaBookBranding } from './branding';
import type { PaivaBookInstance, PaivaBookState } from './options';
import type { OutlineItem } from './source';

export type BuiltinToolbarItemId =
  | 'brand'
  | 'toc'
  | 'thumbnails'
  | 'search'
  | 'text-view'
  | 'bookmark'
  | 'prev'
  | 'page-counter'
  | 'next'
  | 'progress'
  | 'zoom-out'
  | 'zoom-reset'
  | 'zoom-in'
  | 'spread-mode'
  | 'sound'
  | 'fullscreen'
  | 'download'
  | 'share'
  | 'print'
  | 'spacer'
  | 'divider';

export interface CustomToolbarAction {
  id: string;
  /** Inline SVG string or HTMLElement icon */
  icon: string | HTMLElement;
  label: string;
  ariaLabel?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: (book: PaivaBookInstance) => void;
}

export type ToolbarItemConfig = BuiltinToolbarItemId | CustomToolbarAction;

export type UISlotContent<TContext = { book: PaivaBookInstance }> =
  | HTMLElement
  | ((container: HTMLElement, context: TContext) => void | (() => void));

export interface PaivaBookUISlots {
  toolbar?: UISlotContent<{ book: PaivaBookInstance; state: PaivaBookState }>;
  loading?: UISlotContent<{ book: PaivaBookInstance; progress: number }>;
  toc?: UISlotContent<{ book: PaivaBookInstance; items: OutlineItem[] }>;
  thumbnails?: UISlotContent<{ book: PaivaBookInstance; pageCount: number }>;
  emptyState?: UISlotContent<{ book: PaivaBookInstance }>;
  errorState?: UISlotContent<{ book: PaivaBookInstance; error: Error; retry: () => void }>;
  bookplate?: UISlotContent<{ book: PaivaBookInstance; branding: PaivaBookBranding }>;
}

export interface PaivaBookUIOptions {
  toolbar?: {
    visible?: boolean;
    position?: 'top' | 'bottom';
    variant?: 'floating' | 'docked';
    autoHideMs?: number;
    items?: ToolbarItemConfig[];
  };
  progressBar?: {
    enabled?: boolean;
    scrubbable?: boolean;
    showPagePreview?: boolean;
  };
  toc?: {
    enabled?: boolean;
    position?: 'start' | 'end';
  };
  thumbnails?: {
    enabled?: boolean;
    position?: 'bottom' | 'start' | 'end';
  };
  search?: {
    enabled?: boolean;
    position?: 'start' | 'end';
  };
  bookmark?: {
    enabled?: boolean;
  };
  navigationArrows?: {
    enabled?: boolean;
  };
  actions?: {
    onDownload?: (book: PaivaBookInstance) => void;
    onShare?: (book: PaivaBookInstance) => void;
    onPrint?: (book: PaivaBookInstance) => void;
  };
  slots?: PaivaBookUISlots;
}

export interface PaivaBookUIController {
  mount(host: HTMLElement, book: PaivaBookInstance): void;
  update?(patch: Partial<PaivaBookUIOptions>): void;
  handleEscape?(): boolean;
  destroy(): void;
}
