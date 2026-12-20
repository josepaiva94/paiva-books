import type { PaivaBookBranding } from '../types/branding';
import type { PaivaBookLocale } from '../types/locale';
import type { PaivaBookInstance } from '../types/options';
import type { OutlineItem } from '../types/source';
import type {
  BuiltinToolbarItemId,
  CustomToolbarAction,
  PaivaBookUIController,
  PaivaBookUIOptions,
  ToolbarItemConfig,
  UISlotContent,
} from '../types/ui';
import { UI_ICONS } from './icons';

let uiInstanceCounter = 0;

const DEFAULT_TOOLBAR_ITEMS: ToolbarItemConfig[] = [
  'brand',
  'toc',
  'search',
  'thumbnails',
  'divider',
  'prev',
  'page-counter',
  'next',
  'progress',
  'spacer',
  'bookmark',
];

const DEFAULT_TOOLS: BuiltinToolbarItemId[] = [
  'zoom-out',
  'zoom-reset',
  'zoom-in',
  'text-view',
  'spread-mode',
  'sound',
  'fullscreen',
  'download',
  'share',
  'print',
];

const UNSAFE_HTML_TAGS = new Set([
  'SCRIPT',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'LINK',
  'META',
  'BASE',
  'FOREIGNOBJECT',
]);

function sanitizeHtmlFragment(markup: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup;
  const walk = (root: ParentNode) => {
    const children = [...root.children];
    for (const el of children) {
      if (UNSAFE_HTML_TAGS.has(el.tagName.toUpperCase())) {
        el.remove();
        continue;
      }
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          ((name === 'href' || name === 'src' || name === 'xlink:href') &&
            (val.startsWith('javascript:') || val.startsWith('data:text/html')))
        ) {
          el.removeAttribute(attr.name);
        }
      }
      walk(el);
    }
  };
  walk(tpl.content);
  return tpl.content;
}

export class DefaultReaderUI implements PaivaBookUIController {
  private readonly options: PaivaBookUIOptions;
  private readonly instanceId: number;

  private host: HTMLElement | null = null;
  private book: PaivaBookInstance | null = null;
  private root: HTMLDivElement | null = null;
  private toolbarEl: HTMLDivElement | null = null;
  private renderedLocale: Readonly<PaivaBookLocale> | null = null;
  private moreBtn: HTMLButtonElement | null = null;
  private toolsPanel: HTMLDivElement | null = null;
  private cornerBrandEl: HTMLDivElement | null = null;
  private tocDrawer: HTMLElement | null = null;
  private thumbsDrawer: HTMLElement | null = null;
  private searchDrawer: HTMLElement | null = null;
  private splashEl: HTMLDivElement | null = null;
  private bookplateEl: HTMLDivElement | null = null;
  private errorEl: HTMLDivElement | null = null;
  private emptyEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private edgePrevBtn: HTMLButtonElement | null = null;
  private edgeNextBtn: HTMLButtonElement | null = null;

  private pageInput: HTMLInputElement | null = null;
  private pageTotalSpan: HTMLSpanElement | null = null;
  private progressInput: HTMLInputElement | null = null;
  private progressPreviewEl: HTMLSpanElement | null = null;

  private tocBtn: HTMLButtonElement | null = null;
  private thumbsBtn: HTMLButtonElement | null = null;
  private textBtn: HTMLButtonElement | null = null;
  private searchBtn: HTMLButtonElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private zoomOutBtn: HTMLButtonElement | null = null;
  private zoomResetBtn: HTMLButtonElement | null = null;
  private zoomLabelEl: HTMLSpanElement | null = null;
  private zoomInBtn: HTMLButtonElement | null = null;
  private modeBtn: HTMLButtonElement | null = null;
  private bookmarkBtn: HTMLButtonElement | null = null;
  private soundBtn: HTMLButtonElement | null = null;
  private fullscreenBtn: HTMLButtonElement | null = null;

  private openDrawer: 'toc' | 'thumbnails' | 'search' | null = null;
  private tocLoaded = false;
  private thumbsBuilt = false;
  private bookplateDismissed = false;
  private lastWatermarkSignature = '';
  private autoHideTimer: ReturnType<typeof setTimeout> | null = null;
  private splashHideTimer: ReturnType<typeof setTimeout> | null = null;
  private toolbarResizeObserver: ResizeObserver | null = null;
  private fullscreenRootNode: Node | null = null;

  private readonly unsubs: Array<() => void> = [];
  private readonly slotCleanups: Array<() => void> = [];
  private thumbObserver: IntersectionObserver | null = null;

  private readonly handleActivity = () => {
    this.showToolbarTemporarily();
  };

  private readonly handleHostPointerDown = (e: PointerEvent) => {
    this.showToolbarTemporarily();
    const target = e.target as Node | null;
    if (!target) return;
    if (!this.toolsPanel?.contains(target) && !this.moreBtn?.contains(target)) this.closeTools();
    if (!this.openDrawer) return;

    const activeDrawer =
      this.openDrawer === 'toc'
        ? this.tocDrawer
        : this.openDrawer === 'thumbnails'
          ? this.thumbsDrawer
          : this.searchDrawer;
    if (activeDrawer?.contains(target)) return;
    if (
      this.tocBtn?.contains(target) ||
      this.thumbsBtn?.contains(target) ||
      this.searchBtn?.contains(target)
    ) {
      return;
    }
    this.closeDrawers();
  };

  private readonly handleFullscreenChange = () => {
    this.syncButtons();
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.handleEscape()) {
      e.stopPropagation();
    }
  };

  constructor(options: PaivaBookUIOptions = {}) {
    this.options = options;
    this.instanceId = ++uiInstanceCounter;
  }

  handleEscape(): boolean {
    if (this.moreBtn?.getAttribute('aria-expanded') === 'true') {
      this.closeTools();
      this.moreBtn.focus();
      return true;
    }
    if (!this.openDrawer) {
      if (!this.textBtn || !this.book?.getState().textView) return false;
      this.exitTextView();
      return true;
    }
    const prevDrawer = this.openDrawer;
    this.closeDrawers();
    this.focusDrawerTrigger(prevDrawer);
    return true;
  }

  mount(host: HTMLElement, book: PaivaBookInstance): void {
    this.destroy();
    this.host = host;
    this.book = book;
    this.lastWatermarkSignature = this.serializeWatermark(book.getBranding().watermark);

    const root = document.createElement('div');
    root.className = 'pb-ui-root';
    root.setAttribute('data-pb-ui', '');
    root.setAttribute('part', 'ui');
    this.root = root;

    this.buildChrome();
    host.appendChild(root);

    this.unsubs.push(
      book.on('ready', () => {
        this.hideSplash();
        this.errorEl?.remove();
        this.errorEl = null;
        this.emptyEl?.remove();
        this.emptyEl = null;
        this.thumbsBuilt = false;
        this.tocLoaded = false;
        this.syncAll();
        if (book.getState().pageCount === 0) {
          this.showEmptyState();
        }
      }),
      book.on('pageChange', () => {
        this.clearToast();
        this.syncAll();
      }),
      book.on('zoomChange', () => this.syncButtons()),
      book.on('modeChange', () => this.syncAll()),
      book.on('bookmarkChange', () => this.syncAll()),
      book.on('themeChange', () => {
        this.renderBrandLogo();
        this.syncAll();
      }),
      book.on('sourceError', (err) => {
        if (!err.recoverable) {
          this.hideSplash();
          this.showErrorState(err.error);
        } else if (err.phase === 'render') {
          this.showRecoverableToast(err.error);
        }
      }),
    );

    root.addEventListener('keydown', this.handleKeyDown);
    host.addEventListener('pointerdown', this.handleHostPointerDown, { passive: true });
    host.addEventListener('pointermove', this.handleActivity, { passive: true });
    host.addEventListener('keydown', this.handleActivity, { passive: true });
    host.addEventListener('focusin', this.handleActivity, { passive: true });

    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', this.handleFullscreenChange);
      const rootNode = host.getRootNode?.();
      if (rootNode && rootNode !== document) {
        this.fullscreenRootNode = rootNode;
        rootNode.addEventListener('fullscreenchange', this.handleFullscreenChange);
      }
    }

    if (book.getState().ready) {
      this.hideSplash();
      if (book.getState().pageCount === 0) {
        this.showEmptyState();
      }
    }

    this.syncAll();
    this.showToolbarTemporarily();
    this.syncToolbarInset();
  }

  update(patch: Partial<PaivaBookUIOptions>): void {
    if (!this.root || !this.book) return;
    if (Object.keys(patch).length > 0 || this.renderedLocale !== this.book.getLocale()) {
      Object.assign(this.options, patch);
      this.tocLoaded = false;
      this.thumbsBuilt = false;
      this.buildChrome();
    } else {
      const nextWm = this.serializeWatermark(this.book.getBranding().watermark);
      if (nextWm !== this.lastWatermarkSignature) {
        this.lastWatermarkSignature = nextWm;
        this.thumbsBuilt = false;
        if (this.openDrawer === 'thumbnails') {
          this.populateThumbnailsDrawer();
        }
      }
      this.renderBrandLogo();
    }
    this.syncAll();
    this.syncToolbarInset();
  }

  private serializeWatermark(watermark: PaivaBookBranding['watermark']): string {
    if (!watermark) return '';
    return JSON.stringify({
      ...watermark,
      content: typeof watermark.content === 'function' ? 'fn' : watermark.content,
    });
  }

  private buildChrome(): void {
    if (!this.root || !this.book) return;
    this.renderedLocale = this.book.getLocale();
    this.clearSlotCleanups();
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.toolbarResizeObserver?.disconnect();
    this.toolbarResizeObserver = null;
    this.root.replaceChildren();

    this.toolbarEl = null;
    this.moreBtn = null;
    this.toolsPanel = null;
    this.openDrawer = null;
    this.cornerBrandEl = null;
    this.tocDrawer = null;
    this.thumbsDrawer = null;
    this.searchDrawer = null;
    this.splashEl = null;
    this.bookplateEl = null;
    this.errorEl = null;
    this.emptyEl = null;
    this.toastEl = null;
    this.edgePrevBtn = null;
    this.edgeNextBtn = null;
    this.pageInput = null;
    this.pageTotalSpan = null;
    this.progressInput = null;
    this.progressPreviewEl = null;
    this.tocBtn = null;
    this.thumbsBtn = null;
    this.textBtn = null;
    this.searchBtn = null;
    this.prevBtn = null;
    this.nextBtn = null;
    this.zoomOutBtn = null;
    this.zoomResetBtn = null;
    this.zoomLabelEl = null;
    this.zoomInBtn = null;
    this.modeBtn = null;
    this.bookmarkBtn = null;
    this.soundBtn = null;
    this.fullscreenBtn = null;

    const toolbarVisible = this.options.toolbar?.visible !== false;
    const toolbarPos = toolbarVisible ? (this.options.toolbar?.position ?? 'bottom') : 'none';
    this.root.setAttribute('data-pb-toolbar-pos', toolbarPos);
    this.root.style.setProperty('--pb-page-aspect', String(this.book.getAspectRatio()));

    // 1. Corner brand placement (if outside toolbar)
    this.cornerBrandEl = document.createElement('div');
    this.cornerBrandEl.className = 'pb-corner-brand';
    this.cornerBrandEl.setAttribute('part', 'brand');
    this.root.appendChild(this.cornerBrandEl);

    // 2. Side Edge Navigation Chevrons
    if (this.options.navigationArrows?.enabled !== false) {
      const locale = this.book.getLocale();
      const prevEdge = this.makeIconButton(UI_ICONS.prev, locale.previousPage, () => {
        void this.book?.prev();
      });
      prevEdge.className = 'pb-edge-nav pb-edge-nav-prev';
      const nextEdge = this.makeIconButton(UI_ICONS.next, locale.nextPage, () => {
        void this.book?.next();
      });
      nextEdge.className = 'pb-edge-nav pb-edge-nav-next';
      this.edgePrevBtn = prevEdge;
      this.edgeNextBtn = nextEdge;
      this.root.append(prevEdge, nextEdge);
    }

    // 3. Drawers (TOC, Thumbnails, Search)
    if (this.options.toc?.enabled !== false) {
      this.tocDrawer = this.createDrawer('toc', this.book.getLocale().tableOfContents);
      this.root.appendChild(this.tocDrawer);
    }

    if (this.options.thumbnails?.enabled !== false) {
      this.thumbsDrawer = this.createDrawer('thumbnails', this.book.getLocale().thumbnails);
      this.root.appendChild(this.thumbsDrawer);
    }

    if (this.options.search?.enabled !== false && Boolean(this.book.getSource().searchText)) {
      this.searchDrawer = this.createDrawer('search', this.book.getLocale().search);
      this.root.appendChild(this.searchDrawer);
    }

    // 4. Toolbar
    if (toolbarVisible) {
      const toolbarHost = document.createElement('div');
      const pos = this.options.toolbar?.position ?? 'bottom';
      const variant = this.options.toolbar?.variant ?? 'floating';
      toolbarHost.className = 'pb-toolbar';
      toolbarHost.setAttribute('part', 'toolbar');
      toolbarHost.setAttribute('data-pb-position', pos);
      toolbarHost.setAttribute('data-pb-variant', variant);
      toolbarHost.setAttribute('role', 'toolbar');
      toolbarHost.setAttribute('aria-label', this.book.getLocale().bookRegionLabel);

      this.toolbarEl = toolbarHost;
      if (this.options.slots?.toolbar) {
        toolbarHost.setAttribute('data-pb-custom-slot', 'true');
        this.mountSlot(toolbarHost, this.options.slots.toolbar, {
          book: this.book,
          state: this.book.getState(),
        });
      } else {
        this.populateToolbar(toolbarHost);
      }
      this.root.appendChild(toolbarHost);

      if (typeof ResizeObserver !== 'undefined') {
        this.toolbarResizeObserver = new ResizeObserver(() => this.syncToolbarInset());
        this.toolbarResizeObserver.observe(toolbarHost);
        if (this.toolsPanel) this.toolbarResizeObserver.observe(this.root);
      }
    } else {
      this.book.setStageInset({});
    }

    // 5. Bookplate overlay (when enabled and not dismissed)
    const branding = this.book.getBranding();
    if (
      !this.bookplateDismissed &&
      (this.options.slots?.bookplate ||
        (branding.bookplate?.enabled && (branding.bookplate.placement ?? 'overlay') === 'overlay'))
    ) {
      this.renderBookplate();
    }

    // 6. Branded Splash Screen (while initializing)
    if (!this.book.getState().ready && (branding.splash?.enabled || this.options.slots?.loading)) {
      this.renderSplash();
    }

    this.renderBrandLogo();
  }

  private populateToolbar(toolbar: HTMLElement): void {
    if (!this.book) return;
    const locale = this.book.getLocale();
    const branding = this.book.getBranding();
    const items = this.options.toolbar?.items ?? DEFAULT_TOOLBAR_ITEMS;
    const useDefault = items === DEFAULT_TOOLBAR_ITEMS;
    if (useDefault) toolbar.dataset.pbDefault = '';

    for (const item of items) {
      if (typeof item !== 'string') {
        toolbar.appendChild(this.createCustomActionButton(item));
        continue;
      }

      if (item === 'brand') {
        const slot = document.createElement('div');
        slot.className = 'pb-toolbar-brand';
        slot.dataset.pbBrandSlot = 'start';
        slot.setAttribute('part', 'brand');
        slot.hidden = true;
        toolbar.appendChild(slot);
        continue;
      }
      if (item === 'spacer') {
        const sp = document.createElement('div');
        sp.className = 'pb-spacer';
        toolbar.appendChild(sp);
        continue;
      }
      if (item === 'divider') {
        const div = document.createElement('div');
        div.className = 'pb-divider';
        div.setAttribute('role', 'separator');
        toolbar.appendChild(div);
        continue;
      }

      if (useDefault && item === 'toc' && !this.options.toc?.enabled &&
          !this.options.slots?.toc && !this.book.getSource().getOutline) continue;
      const node = this.createBuiltinItem(item, locale, branding);
      if (node) toolbar.appendChild(node);
    }

    if (useDefault) {
      // Reuse the same buttons at every width, including their live toggle states.
      const panel = document.createElement('div');
      panel.id = `pb-tools-${this.instanceId}`;
      panel.className = 'pb-tools';
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', locale.moreControls ?? 'More controls');
      const more = this.makeIconButton(UI_ICONS.more, locale.moreControls ?? 'More controls', () => {
        this.closeDrawers();
        const opening = more.getAttribute('aria-expanded') !== 'true';
        more.setAttribute('aria-expanded', String(opening));
        if (opening) {
          panel.scrollTop = 0;
          panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
        }
      });
      more.classList.add('pb-more');
      more.setAttribute('aria-expanded', 'false');
      more.setAttribute('aria-controls', panel.id);
      this.moreBtn = more;
      this.toolsPanel = panel;
      for (const id of DEFAULT_TOOLS) {
        const button = this.createBuiltinItem(id, locale, branding);
        if (button) panel.appendChild(button);
      }
      toolbar.append(more, panel);
    }
  }

  private fitToolbar(toolbar: HTMLElement): void {
    const panel = this.toolsPanel;
    if (!panel) return;
    const width = this.host?.clientWidth || Infinity;
    if (this.moreBtn && getComputedStyle(this.moreBtn).display === 'none') this.closeTools();
    const available = this.host?.clientHeight;
    if (available) {
      const room = available - toolbar.offsetHeight - 48;
      panel.style.maxBlockSize = `${Math.max(44, room)}px`;
    }

    // Move the existing controls so their state and handlers survive a resize.
    const start = toolbar.querySelector<HTMLElement>('[data-pb-brand-slot="start"]');
    const end = toolbar.querySelector<HTMLElement>('[data-pb-brand-slot="end"]');
    const first = width <= 540 ? panel : toolbar;
    if (start && start.parentElement !== first) {
      first.prepend(...[start, this.tocBtn, this.searchBtn].filter((el): el is HTMLElement => !!el));
    }
    if (end && end.parentElement !== first) first.append(end);
    // Keep an exit within reach while the artwork is covered by readable text.
    if (this.textBtn && this.thumbsBtn) {
      const reading = width <= 540 && this.book?.getState().textView;
      const primary = reading ? this.textBtn : this.thumbsBtn;
      const secondary = reading ? this.thumbsBtn : this.textBtn;
      if (secondary.parentElement === toolbar) {
        toolbar.insertBefore(primary, secondary);
        panel.prepend(secondary);
      }
    }
    const bookmarkParent = width <= 360 ? panel : toolbar;
    if (this.bookmarkBtn && this.bookmarkBtn.parentElement !== bookmarkParent) {
      bookmarkParent.insertBefore(this.bookmarkBtn, bookmarkParent === panel ? null : this.moreBtn);
    }
  }

  private focusDrawerTrigger(kind: 'toc' | 'thumbnails' | 'search'): void {
    const trigger = kind === 'toc' ? this.tocBtn : kind === 'search' ? this.searchBtn : this.thumbsBtn;
    if (this.toolsPanel?.contains(trigger)) {
      this.moreBtn?.focus();
    } else {
      trigger?.focus();
    }
  }

  private exitTextView(): void {
    this.book?.setTextView?.(false);
    if (this.toolsPanel?.contains(this.textBtn) && this.moreBtn && getComputedStyle(this.moreBtn).display !== 'none') {
      this.moreBtn.focus();
    } else {
      this.textBtn?.focus();
    }
  }

  private closeTools(): void {
    this.moreBtn?.setAttribute('aria-expanded', 'false');
  }

  private createBuiltinItem(
    id: BuiltinToolbarItemId,
    locale: PaivaBookLocale,
    branding: PaivaBookBranding,
  ): HTMLElement | null {
    if (!this.book) return null;
    const book = this.book;
    const protection = branding.protection;

    switch (id) {
      case 'toc': {
        if (this.options.toc?.enabled === false) return null;
        const btn = this.makeIconButton(UI_ICONS.toc, locale.tableOfContents, () =>
          this.toggleDrawer('toc'),
        );
        btn.setAttribute('aria-expanded', 'false');
        if (this.tocDrawer) btn.setAttribute('aria-controls', this.tocDrawer.id);
        this.tocBtn = btn;
        return btn;
      }
      case 'thumbnails': {
        if (this.options.thumbnails?.enabled === false) return null;
        const btn = this.makeIconButton(UI_ICONS.thumbnails, locale.thumbnails, () =>
          this.toggleDrawer('thumbnails'),
        );
        btn.setAttribute('aria-expanded', 'false');
        if (this.thumbsDrawer) btn.setAttribute('aria-controls', this.thumbsDrawer.id);
        this.thumbsBtn = btn;
        return btn;
      }
      case 'search': {
        if (this.options.search?.enabled === false || !book.getSource().searchText) {
          return null;
        }
        const btn = this.makeIconButton(UI_ICONS.search, locale.search, () =>
          this.toggleDrawer('search'),
        );
        btn.setAttribute('aria-expanded', 'false');
        if (this.searchDrawer) btn.setAttribute('aria-controls', this.searchDrawer.id);
        this.searchBtn = btn;
        return btn;
      }
      case 'text-view': {
        if (!book.getSource().getPageText || !book.setTextView ||
            this.host?.querySelector('[data-pb-renderer="text"]')) return null;
        const btn = this.makeIconButton(UI_ICONS.textView, locale.textView ?? 'Text view', () => {
          this.closeTools();
          this.closeDrawers();
          if (book.getState().textView) this.exitTextView();
          else book.setTextView?.(true);
        });
        this.textBtn = btn;
        return btn;
      }
      case 'bookmark': {
        if (this.options.bookmark?.enabled === false) return null;
        const btn = this.makeIconButton(UI_ICONS.bookmark, locale.bookmark, () => {
          book.toggleBookmark();
        });
        btn.setAttribute('aria-pressed', 'false');
        this.bookmarkBtn = btn;
        return btn;
      }
      case 'prev': {
        const btn = this.makeIconButton(UI_ICONS.prev, locale.previousPage, () => {
          void book.prev();
        });
        this.prevBtn = btn;
        return btn;
      }
      case 'next': {
        const btn = this.makeIconButton(UI_ICONS.next, locale.nextPage, () => {
          void book.next();
        });
        this.nextBtn = btn;
        return btn;
      }
      case 'page-counter': {
        const wrap = document.createElement('div');
        wrap.className = 'pb-page-counter';
        const inputId = `pb-jump-${this.instanceId}`;

        const label = document.createElement('label');
        label.className = 'pb-sr-only';
        label.htmlFor = inputId;
        label.textContent = locale.jumpToPage;

        const input = document.createElement('input');
        input.id = inputId;
        input.type = 'number';
        input.min = '1';
        input.inputMode = 'numeric';
        input.className = 'pb-page-input';
        input.setAttribute('aria-label', locale.jumpToPage);

        const commitJump = () => {
          const val = Number(input.value);
          const state = book.getState();
          const total = state.pageCount;
          if (Number.isFinite(val) && val >= 1 && total > 0) {
            const target = Math.max(0, Math.min(total - 1, Math.round(val) - 1));
            const spread = book.getSpreadInfo(target);
            if (spread.canonicalPage !== state.currentPage) {
              void book.goToPage(target, { animate: true });
            } else {
              input.value = String(state.currentPage + 1);
            }
          } else {
            input.value = String(total > 0 ? state.currentPage + 1 : 0);
          }
        };

        input.addEventListener('change', commitJump);
        input.addEventListener('blur', () => {
          const state = book.getState();
          input.value = String(state.pageCount > 0 ? state.currentPage + 1 : 0);
        });

        const totalSpan = document.createElement('span');
        totalSpan.className = 'pb-page-total';
        totalSpan.textContent = '/ 0';

        this.pageInput = input;
        this.pageTotalSpan = totalSpan;
        wrap.append(label, input, totalSpan);
        return wrap;
      }
      case 'progress': {
        if (this.options.progressBar?.enabled === false) return null;
        const wrap = document.createElement('div');
        wrap.className = 'pb-progress-wrap';
        wrap.setAttribute('part', 'progress');

        const rangeId = `pb-progress-${this.instanceId}`;
        const label = document.createElement('label');
        label.className = 'pb-sr-only';
        label.htmlFor = rangeId;
        label.textContent = locale.jumpToPage;

        const range = document.createElement('input');
        range.id = rangeId;
        range.type = 'range';
        range.min = '0';
        range.max = '0';
        range.value = '0';
        range.className = 'pb-progress-range';
        range.disabled = this.options.progressBar?.scrubbable === false;

        const preview = document.createElement('span');
        preview.className = 'pb-progress-preview';
        preview.hidden = true;

        range.addEventListener('input', () => {
          const spreadIdx = Number(range.value);
          const totalSpreads = book.getSpreadCount();
          const spread = book.getSpreadByIndex(spreadIdx);
          if (this.options.progressBar?.showPagePreview !== false) {
            preview.hidden = false;
            const visible = spread.visiblePages;
            preview.textContent =
              visible.length > 1
                ? `${visible[0]! + 1}–${visible[visible.length - 1]! + 1}`
                : String(spread.canonicalPage + 1);
            const pct = totalSpreads > 1 ? (spreadIdx / (totalSpreads - 1)) * 100 : 50;
            preview.style.setProperty('--pb-preview-pos', `${pct.toFixed(1)}%`);
          }
        });
        range.addEventListener('change', () => {
          preview.hidden = true;
          const spreadIdx = Number(range.value);
          if (Number.isFinite(spreadIdx)) {
            const spread = book.getSpreadByIndex(spreadIdx);
            void book.goToPage(spread.canonicalPage, { animate: true });
          }
        });

        this.progressInput = range;
        this.progressPreviewEl = preview;
        wrap.append(label, range, preview);
        return wrap;
      }
      case 'zoom-out': {
        const btn = this.makeIconButton(UI_ICONS.zoomOut, locale.zoomOut, () => {
          book.setZoom(book.getState().zoom - 0.35);
        });
        this.zoomOutBtn = btn;
        return btn;
      }
      case 'zoom-reset': {
        const btn = this.makeIconButton(UI_ICONS.zoomReset, locale.resetZoom, () => {
          book.resetView();
        });
        const labelSpan = document.createElement('span');
        labelSpan.className = 'pb-zoom-label';
        labelSpan.textContent = '100%';
        btn.appendChild(labelSpan);
        this.zoomResetBtn = btn;
        this.zoomLabelEl = labelSpan;
        return btn;
      }
      case 'zoom-in': {
        const btn = this.makeIconButton(UI_ICONS.zoomIn, locale.zoomIn, () => {
          book.setZoom(book.getState().zoom + 0.35);
        });
        this.zoomInBtn = btn;
        return btn;
      }
      case 'spread-mode': {
        const btn = this.makeIconButton(UI_ICONS.singlePage, locale.singlePageMode, () => {
          const next = book.getState().mode === 'double' ? 'single' : 'double';
          book.setMode(next);
        });
        this.modeBtn = btn;
        return btn;
      }
      case 'sound': {
        const btn = this.makeIconButton(UI_ICONS.soundOn, locale.muteSound, () => {
          const enabled = book.getState().soundEnabled;
          book.setSound(enabled ? { muted: true } : { enabled: true, muted: false });
          this.syncButtons();
        });
        this.soundBtn = btn;
        return btn;
      }
      case 'fullscreen': {
        if (!this.host?.requestFullscreen || document.fullscreenEnabled === false) return null;
        const btn = this.makeIconButton(UI_ICONS.fullscreen, locale.enterFullscreen, () => {
          this.toggleFullscreen();
        });
        this.fullscreenBtn = btn;
        return btn;
      }
      case 'download': {
        const onDownload = this.options.actions?.onDownload;
        if (!onDownload || protection?.disableDownload) return null;
        return this.makeIconButton(UI_ICONS.download, locale.download, () => onDownload(book));
      }
      case 'share': {
        const onShare = this.options.actions?.onShare;
        if (!onShare) return null;
        return this.makeIconButton(UI_ICONS.share, locale.share, () => onShare(book));
      }
      case 'print': {
        const onPrint = this.options.actions?.onPrint;
        if (!onPrint || protection?.disablePrint) return null;
        return this.makeIconButton(UI_ICONS.print, locale.print, () => onPrint(book));
      }
      default:
        return null;
    }
  }

  private createCustomActionButton(action: CustomToolbarAction): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pb-btn pb-custom-action';
    btn.dataset.pbActionId = action.id;
    btn.setAttribute('aria-label', action.ariaLabel ?? action.label);
    btn.title = action.label;
    if (action.active !== undefined) {
      btn.setAttribute('aria-pressed', String(action.active));
    }
    if (action.disabled) {
      btn.disabled = true;
    }
    if (typeof action.icon === 'string') {
      btn.appendChild(sanitizeHtmlFragment(action.icon));
    } else {
      btn.appendChild(action.icon);
    }
    btn.addEventListener('click', () => {
      if (this.book) action.onClick(this.book);
    });
    return btn;
  }

  private makeIconButton(
    svgMarkup: string,
    label: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pb-btn';
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.innerHTML = svgMarkup;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private createDrawer(kind: 'toc' | 'thumbnails' | 'search', title: string): HTMLElement {
    const drawer = document.createElement('div');
    drawer.id = `pb-drawer-${kind}-${this.instanceId}`;
    drawer.className = 'pb-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', title);
    drawer.setAttribute('part', kind);
    drawer.hidden = true;

    const pos =
      kind === 'toc'
        ? (this.options.toc?.position ?? 'start')
        : kind === 'thumbnails'
          ? (this.options.thumbnails?.position ?? 'end')
          : (this.options.search?.position ?? 'end');
    drawer.setAttribute('data-pb-drawer-pos', pos);

    const header = document.createElement('div');
    header.className = 'pb-drawer-header';

    const heading = document.createElement('h2');
    heading.className = 'pb-drawer-title';
    heading.textContent = title;

    const closeLabel = `${this.book?.getLocale().close ?? 'Close'} ${title}`;
    const closeBtn = this.makeIconButton(UI_ICONS.close, closeLabel, () => {
      this.closeDrawers();
      this.focusDrawerTrigger(kind);
    });

    header.append(heading, closeBtn);

    const body = document.createElement('div');
    body.className = 'pb-drawer-body';
    drawer.append(header, body);
    return drawer;
  }

  private toggleDrawer(kind: 'toc' | 'thumbnails' | 'search'): void {
    this.closeTools();
    if (this.openDrawer === kind) {
      this.closeDrawers();
      return;
    }
    this.closeDrawers();
    this.openDrawer = kind;

    if (kind === 'toc' && this.tocDrawer) {
      this.tocDrawer.hidden = false;
      this.tocBtn?.setAttribute('aria-expanded', 'true');
      void this.populateTocDrawer();
      const firstFocusable = this.tocDrawer.querySelector<HTMLElement>('button, a, input, [tabindex]');
      firstFocusable?.focus();
    } else if (kind === 'thumbnails' && this.thumbsDrawer) {
      this.thumbsDrawer.hidden = false;
      this.thumbsBtn?.setAttribute('aria-expanded', 'true');
      this.populateThumbnailsDrawer();
      const activeThumb = this.thumbsDrawer.querySelector<HTMLElement>('[aria-current="page"]');
      activeThumb?.scrollIntoView?.({ block: 'nearest' });
      const firstFocusable = this.thumbsDrawer.querySelector<HTMLElement>('button, a, input, [tabindex]');
      firstFocusable?.focus();
    } else if (kind === 'search' && this.searchDrawer) {
      this.searchDrawer.hidden = false;
      this.searchBtn?.setAttribute('aria-expanded', 'true');
      this.populateSearchDrawer();
      const searchInput = this.searchDrawer.querySelector<HTMLElement>('.pb-search-input');
      searchInput?.focus();
    }
  }

  private closeDrawers(): void {
    this.openDrawer = null;
    if (this.tocDrawer) this.tocDrawer.hidden = true;
    if (this.thumbsDrawer) this.thumbsDrawer.hidden = true;
    if (this.searchDrawer) this.searchDrawer.hidden = true;
    this.tocBtn?.setAttribute('aria-expanded', 'false');
    this.thumbsBtn?.setAttribute('aria-expanded', 'false');
    this.searchBtn?.setAttribute('aria-expanded', 'false');
  }

  private shouldAutoCloseDrawerOnNavigate(): boolean {
    if (!this.host || !this.book) return false;
    return (this.host.clientWidth || 1024) < 768 || this.book.getState().mode === 'single';
  }

  private async populateTocDrawer(): Promise<void> {
    if (!this.tocDrawer || !this.book || this.tocLoaded) return;
    const body = this.tocDrawer.querySelector<HTMLElement>('.pb-drawer-body');
    if (!body) return;

    const source = this.book.getSource();
    let items: OutlineItem[] = [];
    try {
      items = source.getOutline ? await source.getOutline() : [];
    } catch {
      items = [];
    }

    if (!this.book || !this.tocDrawer?.contains(body)) return;
    if (this.book.getState().ready) {
      this.tocLoaded = true;
    }

    if (this.options.slots?.toc) {
      this.mountSlot(body, this.options.slots.toc, { book: this.book, items });
      return;
    }

    body.replaceChildren();
    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'pb-drawer-empty';
      empty.textContent = this.book.getLocale().noTocAvailable;
      body.appendChild(empty);
      return;
    }

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', this.book.getLocale().tableOfContents);
    nav.appendChild(this.buildOutlineList(items));
    body.appendChild(nav);
    this.syncDrawerHighlights();
  }

  private buildOutlineList(items: OutlineItem[]): HTMLUListElement {
    const ul = document.createElement('ul');
    ul.className = 'pb-toc-list';
    for (const item of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pb-toc-item';
      btn.dataset.pageIndex = String(item.pageIndex);
      btn.textContent = item.title;
      const pageBadge = document.createElement('span');
      pageBadge.className = 'pb-toc-page';
      pageBadge.textContent = String(item.pageIndex + 1);
      btn.appendChild(pageBadge);
      btn.addEventListener('click', () => {
        void this.book?.goToPage(item.pageIndex, { animate: true });
        if (this.shouldAutoCloseDrawerOnNavigate()) {
          this.closeDrawers();
        }
      });
      li.appendChild(btn);
      if (item.children && item.children.length > 0) {
        li.appendChild(this.buildOutlineList(item.children));
      }
      ul.appendChild(li);
    }
    return ul;
  }

  private populateThumbnailsDrawer(): void {
    if (!this.thumbsDrawer || !this.book || this.thumbsBuilt) return;
    const body = this.thumbsDrawer.querySelector<HTMLElement>('.pb-drawer-body');
    if (!body) return;

    const pageCount = this.book.getState().pageCount;
    if (pageCount <= 0) {
      body.replaceChildren();
      const empty = document.createElement('p');
      empty.className = 'pb-drawer-empty';
      empty.textContent = this.book.getLocale().emptyState;
      body.appendChild(empty);
      return;
    }

    this.thumbsBuilt = true;

    if (this.options.slots?.thumbnails) {
      this.mountSlot(body, this.options.slots.thumbnails, { book: this.book, pageCount });
      return;
    }

    body.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'pb-thumb-grid';
    body.appendChild(grid);

    const locale = this.book.getLocale();
    const renderThumb = async (pageIndex: number, btn: HTMLButtonElement) => {
      if (btn.dataset.rendered === 'true' || !this.book) return;
      btn.dataset.rendered = 'true';
      const canvas = btn.querySelector('canvas');
      if (canvas) canvas.dataset.loading = 'true';
      try {
        const res = await this.book.renderPagePreview(pageIndex, 0.22);
        if (res && canvas) {
          canvas.width = Math.max(1, res.width);
          canvas.height = Math.max(1, res.height);
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(res.surface as CanvasImageSource, 0, 0, canvas.width, canvas.height);
        }
        res?.release?.();
      } catch {
        // Leave placeholder frame if thumbnail render fails
      } finally {
        if (canvas) delete canvas.dataset.loading;
      }
    };

    if (typeof IntersectionObserver !== 'undefined') {
      this.thumbObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const btn = entry.target as HTMLButtonElement;
            const idx = Number(btn.dataset.pageIndex);
            this.thumbObserver?.unobserve(btn);
            void renderThumb(idx, btn);
          }
        },
        { root: body, threshold: 0.05 },
      );
    }

    for (let i = 0; i < pageCount; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pb-thumb-btn';
      btn.dataset.pageIndex = String(i);
      btn.setAttribute('aria-label', locale.pageLabel(i + 1));

      const canvas = document.createElement('canvas');
      canvas.className = 'pb-thumb-canvas';

      const caption = document.createElement('span');
      caption.className = 'pb-thumb-label';
      caption.textContent = String(i + 1);

      btn.append(canvas, caption);
      btn.addEventListener('click', () => {
        void this.book?.goToPage(i, { animate: true });
        if (this.shouldAutoCloseDrawerOnNavigate()) {
          this.closeDrawers();
        }
      });

      grid.appendChild(btn);
      if (this.thumbObserver) {
        this.thumbObserver.observe(btn);
      } else if (i < 12) {
        void renderThumb(i, btn);
      }
    }

    this.syncDrawerHighlights();
  }

  private populateSearchDrawer(): void {
    if (!this.searchDrawer || !this.book) return;
    const body = this.searchDrawer.querySelector<HTMLElement>('.pb-drawer-body');
    if (!body || body.dataset.searchInitialized === 'true') return;
    body.dataset.searchInitialized = 'true';

    const locale = this.book.getLocale();
    const form = document.createElement('form');
    form.className = 'pb-search-form';

    const input = document.createElement('input');
    input.id = `pb-search-${this.instanceId}`;
    input.name = 'pb-search';
    input.type = 'search';
    input.className = 'pb-search-input';
    input.placeholder = locale.searchPlaceholder;
    input.setAttribute('aria-label', locale.search);

    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'pb-btn';
    submit.setAttribute('aria-label', locale.search);
    submit.innerHTML = UI_ICONS.search;

    const status = document.createElement('p');
    status.className = 'pb-drawer-empty';
    status.hidden = true;

    const list = document.createElement('ul');
    list.className = 'pb-search-results';

    let searchToken = 0;
    const runSearch = async () => {
      if (!this.book) return;
      const q = input.value.trim();
      const token = ++searchToken;
      list.replaceChildren();
      if (!q) {
        status.hidden = true;
        return;
      }

      status.hidden = false;
      status.textContent = this.book.getLocale().searching;

      try {
        const hits = await this.book.search(q);
        if (token !== searchToken || !this.book) return;
        if (hits.length === 0) {
          status.textContent = this.book.getLocale().noSearchResults;
          return;
        }
        status.hidden = true;
        for (const hit of hits) {
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pb-search-hit';

          const heading = document.createElement('strong');
          heading.textContent = this.book.getLocale().pageLabel(hit.pageIndex + 1);
          const snippet = document.createElement('span');
          snippet.className = 'pb-search-snippet';
          snippet.textContent = hit.snippet;

          btn.append(heading, snippet);
          btn.addEventListener('click', () => {
            void this.book?.goToPage(hit.pageIndex, { animate: true });
            if (this.shouldAutoCloseDrawerOnNavigate()) {
              this.closeDrawers();
            }
          });
          li.appendChild(btn);
          list.appendChild(li);
        }
      } catch {
        if (token === searchToken) {
          status.textContent = this.book.getLocale().noSearchResults;
        }
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void runSearch();
    });

    form.append(input, submit);
    body.append(form, status, list);
  }

  private renderBrandLogo(): void {
    if (!this.book || !this.root) return;
    const branding = this.book.getBranding();
    const logo = branding.logo;
    const placement = logo?.placement ?? 'toolbar-start';
    const startSlot = this.toolbarEl?.querySelector<HTMLElement>('[data-pb-brand-slot="start"]');
    const endSlot = this.toolbarEl?.querySelector<HTMLElement>('[data-pb-brand-slot="end"]');

    if (startSlot) {
      startSlot.replaceChildren();
      startSlot.hidden = true;
    }
    if (endSlot) {
      endSlot.replaceChildren();
      endSlot.hidden = true;
    }
    if (this.cornerBrandEl) {
      this.cornerBrandEl.replaceChildren();
      this.cornerBrandEl.removeAttribute('data-pb-corner');
      this.cornerBrandEl.hidden = true;
    }

    if (!logo || placement === 'none') return;

    const themePreset = this.book.getTheme().preset;
    const useDark = themePreset === 'dark' || themePreset === 'high-contrast';
    const src = useDark && logo.darkSrc ? logo.darkSrc : logo.src;

    const img = document.createElement('img');
    img.src = src;
    img.alt = logo.alt;
    img.className = 'pb-brand-img';
    if (logo.height !== undefined) {
      img.style.height = typeof logo.height === 'number' ? `${logo.height}px` : logo.height;
    }

    const node: HTMLElement = logo.href
      ? (() => {
          const a = document.createElement('a');
          a.href = logo.href;
          a.target = logo.target ?? '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'pb-brand-link';
          a.appendChild(img);
          return a;
        })()
      : img;

    if (placement === 'toolbar-start' && startSlot) {
      startSlot.hidden = false;
      startSlot.appendChild(node);
      return;
    }

    if (placement === 'toolbar-end' && this.toolbarEl) {
      const targetEnd =
        endSlot ??
        (() => {
          const wrap = document.createElement('div');
          wrap.className = 'pb-toolbar-brand';
          wrap.dataset.pbBrandSlot = 'end';
          wrap.setAttribute('part', 'brand');
          this.toolbarEl!.appendChild(wrap);
          return wrap;
        })();
      targetEnd.hidden = false;
      targetEnd.appendChild(node);
      return;
    }

    if (this.cornerBrandEl && placement.startsWith('corner-')) {
      this.cornerBrandEl.hidden = false;
      this.cornerBrandEl.setAttribute('data-pb-corner', placement);
      this.cornerBrandEl.appendChild(node);
    }
  }

  private renderSplash(): void {
    if (!this.root || !this.book) return;
    const splash = document.createElement('div');
    splash.className = 'pb-splash';
    splash.setAttribute('part', 'splash');
    this.splashEl = splash;

    if (this.options.slots?.loading) {
      this.mountSlot(splash, this.options.slots.loading, { book: this.book, progress: 0 });
      this.root.appendChild(splash);
      return;
    }

    const cfg = this.book.getBranding().splash;
    if (cfg?.backgroundColor) {
      splash.style.backgroundColor = cfg.backgroundColor;
    }
    if (cfg?.accentColor) {
      splash.style.setProperty('--pb-brand-primary', cfg.accentColor);
    }

    if (cfg?.showCoverSkeleton) {
      const skeleton = document.createElement('div');
      skeleton.className = 'pb-splash-skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      splash.appendChild(skeleton);
    }

    const isDark =
      this.book.getTheme().preset === 'dark' ||
      this.book.getTheme().preset === 'high-contrast';
    const logoSrc = isDark && cfg?.darkLogoSrc ? cfg.darkLogoSrc : cfg?.logoSrc;
    if (logoSrc) {
      const img = document.createElement('img');
      img.src = logoSrc;
      img.alt = cfg?.title ?? this.book.getBranding().title ?? '';
      img.className = 'pb-splash-logo';
      splash.appendChild(img);
    }

    if (cfg?.title) {
      const title = document.createElement('p');
      title.className = 'pb-splash-title';
      title.textContent = cfg.title;
      splash.appendChild(title);
    }
    if (cfg?.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'pb-splash-subtitle';
      sub.textContent = cfg.subtitle;
      splash.appendChild(sub);
    }

    if (cfg?.showProgressBar !== false) {
      const progress = document.createElement('progress');
      progress.className = 'pb-splash-progress';
      progress.setAttribute('aria-label', this.book.getLocale().loading);
      splash.appendChild(progress);
    }

    this.root.appendChild(splash);
  }

  private hideSplash(): void {
    const splash = this.splashEl;
    if (!splash) return;
    this.splashEl = null;

    if (this.splashHideTimer !== null) {
      clearTimeout(this.splashHideTimer);
      this.splashHideTimer = null;
    }

    const hasTransition =
      typeof window !== 'undefined' &&
      typeof window.getComputedStyle === 'function' &&
      parseFloat(window.getComputedStyle(splash).transitionDuration || '0') > 0;

    if (hasTransition) {
      splash.setAttribute('data-pb-hiding', 'true');
      this.splashHideTimer = setTimeout(() => {
        this.splashHideTimer = null;
        splash.remove();
      }, 190);
    } else {
      splash.remove();
    }
  }

  private renderBookplate(): void {
    if (!this.root || !this.book) return;
    const card = document.createElement('div');
    card.className = 'pb-bookplate';
    card.setAttribute('part', 'bookplate');
    card.setAttribute('role', 'note');
    this.bookplateEl = card;

    const branding = this.book.getBranding();
    if (this.options.slots?.bookplate) {
      this.mountSlot(card, this.options.slots.bookplate, {
        book: this.book,
        branding,
      });
      this.root.appendChild(card);
      return;
    }

    const bp = branding.bookplate;
    if (!bp) return;

    const closeBtn = this.makeIconButton(
      UI_ICONS.close,
      this.book.getLocale().dismissBookplate,
      () => {
        this.bookplateDismissed = true;
        card.remove();
        this.bookplateEl = null;
      },
    );
    closeBtn.className = 'pb-btn pb-bookplate-close';
    card.appendChild(closeBtn);

    if (bp.customHtml) {
      const body = document.createElement('div');
      body.className = 'pb-bookplate-body';
      body.appendChild(sanitizeHtmlFragment(bp.customHtml));
      card.appendChild(body);
    } else {
      if (bp.logoSrc) {
        const img = document.createElement('img');
        img.src = bp.logoSrc;
        img.alt = bp.publisher ?? bp.title ?? '';
        img.className = 'pb-bookplate-logo';
        card.appendChild(img);
      }
      if (bp.title) {
        const h = document.createElement('h3');
        h.className = 'pb-bookplate-title';
        h.textContent = bp.title;
        card.appendChild(h);
      }
      if (bp.subtitle) {
        const p = document.createElement('p');
        p.className = 'pb-bookplate-subtitle';
        p.textContent = bp.subtitle;
        card.appendChild(p);
      }
      if (bp.publisher) {
        const pub = document.createElement('p');
        pub.className = 'pb-bookplate-publisher';
        pub.textContent = bp.publisher;
        card.appendChild(pub);
      }
    }

    this.root.appendChild(card);
  }

  private showEmptyState(): void {
    if (!this.root || !this.book || this.emptyEl) return;
    const el = document.createElement('div');
    el.className = 'pb-state-card';
    el.setAttribute('part', 'empty');
    this.emptyEl = el;

    if (this.options.slots?.emptyState) {
      this.mountSlot(el, this.options.slots.emptyState, { book: this.book });
    } else {
      el.textContent = this.book.getLocale().emptyState;
    }
    this.root.appendChild(el);
  }

  private showErrorState(error: Error): void {
    if (!this.root || !this.book) return;
    this.errorEl?.remove();
    const el = document.createElement('div');
    el.className = 'pb-state-card pb-error-card';
    el.setAttribute('role', 'alert');
    el.setAttribute('part', 'error');
    this.errorEl = el;

    const retry = () => {
      el.remove();
      this.errorEl = null;
      void this.book?.reload();
    };

    if (this.options.slots?.errorState) {
      this.mountSlot(el, this.options.slots.errorState, {
        book: this.book,
        error,
        retry,
      });
    } else {
      const msg = document.createElement('p');
      msg.textContent = `${this.book.getLocale().errorLoadingPage}: ${error.message}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pb-btn pb-retry-btn';
      btn.textContent = this.book.getLocale().retry;
      btn.addEventListener('click', retry);
      el.append(msg, btn);
    }

    this.root.appendChild(el);
  }

  private showRecoverableToast(error: Error): void {
    if (!this.root || !this.book) return;
    this.clearToast();
    const toast = document.createElement('div');
    toast.className = 'pb-toast';
    toast.setAttribute('role', 'status');

    const msg = document.createElement('span');
    msg.textContent = `${this.book.getLocale().errorLoadingPage}: ${error.message}`;

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'pb-btn';
    retryBtn.textContent = this.book.getLocale().retry;
    retryBtn.addEventListener('click', () => {
      this.clearToast();
      void this.book?.reload();
    });

    const closeBtn = this.makeIconButton(UI_ICONS.close, this.book.getLocale().close, () => {
      this.clearToast();
    });

    toast.append(msg, retryBtn, closeBtn);
    this.toastEl = toast;
    this.root.appendChild(toast);
  }

  private clearToast(): void {
    this.toastEl?.remove();
    this.toastEl = null;
  }

  private syncAll(): void {
    if (this.root && this.book) {
      this.root.style.setProperty('--pb-page-aspect', String(this.book.getAspectRatio()));
    }
    this.syncButtons();
    this.syncDrawerHighlights();
  }

  private syncDrawerHighlights(): void {
    if (!this.book) return;
    const state = this.book.getState();
    const visibleSet = new Set(state.visiblePages);

    if (this.thumbsDrawer) {
      for (const btn of this.thumbsDrawer.querySelectorAll<HTMLButtonElement>('.pb-thumb-btn')) {
        const idx = Number(btn.dataset.pageIndex);
        const active = visibleSet.has(idx);
        if (active) {
          btn.setAttribute('aria-current', 'page');
          btn.dataset.pbActive = 'true';
        } else {
          btn.removeAttribute('aria-current');
          delete btn.dataset.pbActive;
        }
        if (state.bookmarkedPage === idx) {
          btn.dataset.pbBookmarked = 'true';
        } else {
          delete btn.dataset.pbBookmarked;
        }
      }
    }

    if (this.tocDrawer) {
      for (const btn of this.tocDrawer.querySelectorAll<HTMLButtonElement>('.pb-toc-item')) {
        const idx = Number(btn.dataset.pageIndex);
        const active = visibleSet.has(idx) || idx === state.currentPage;
        if (active) {
          btn.setAttribute('aria-current', 'page');
          btn.dataset.pbActive = 'true';
        } else {
          btn.removeAttribute('aria-current');
          delete btn.dataset.pbActive;
        }
        if (state.bookmarkedPage === idx) {
          btn.dataset.pbBookmarked = 'true';
        } else {
          delete btn.dataset.pbBookmarked;
        }
      }
    }
  }

  private getFullscreenElement(): Element | null {
    if (typeof document === 'undefined' || !this.host) return null;
    const rootNode = this.host.getRootNode?.();
    if (
      rootNode &&
      rootNode !== document &&
      'fullscreenElement' in rootNode &&
      (rootNode as ShadowRoot).fullscreenElement
    ) {
      return (rootNode as ShadowRoot).fullscreenElement;
    }
    return document.fullscreenElement ?? null;
  }

  private syncButtons(): void {
    if (!this.book) return;
    const state = this.book.getState();
    const locale = this.book.getLocale();
    const totalSpreads = this.book.getSpreadCount();
    const currentSpread = this.book.getSpreadInfo();

    if (this.textBtn && this.host?.querySelector('[data-pb-renderer="text"]')) {
      this.textBtn.remove();
      this.textBtn = null;
    }
    this.textBtn?.setAttribute('aria-pressed', String(!!state.textView));
    if (this.pageInput) {
      this.pageInput.max = String(Math.max(1, state.pageCount));
      this.pageInput.value = String(state.pageCount > 0 ? state.currentPage + 1 : 0);
    }
    if (this.pageTotalSpan) {
      const rangeSuffix =
        state.visiblePages.length > 1
          ? `–${state.visiblePages[state.visiblePages.length - 1]! + 1}`
          : '';
      this.pageTotalSpan.textContent = `${rangeSuffix} ${locale.pageCounter('', state.pageCount).trim()}`.trim();
    }
    if (this.progressInput) {
      this.progressInput.max = String(Math.max(0, totalSpreads - 1));
      this.progressInput.value = String(currentSpread.spreadIndex);
      this.progressInput.setAttribute('aria-valuetext', locale.pageAnnouncement(
        state.visiblePages.map((index) => index + 1), state.pageCount,
      ));
    }

    const atStart = state.currentPage <= 0;
    const maxVisible =
      state.visiblePages.length > 0
        ? (state.visiblePages[state.visiblePages.length - 1] ?? state.currentPage)
        : state.currentPage;
    const atEnd = state.pageCount <= 0 || maxVisible >= state.pageCount - 1;

    if (this.prevBtn) this.prevBtn.disabled = atStart;
    if (this.nextBtn) this.nextBtn.disabled = atEnd;
    if (this.edgePrevBtn) this.edgePrevBtn.disabled = atStart;
    if (this.edgeNextBtn) this.edgeNextBtn.disabled = atEnd;

    const { minZoom, maxZoom } = this.book.getZoomLimits();
    if (this.zoomOutBtn) {
      this.zoomOutBtn.disabled = state.zoom <= minZoom + 0.02;
    }
    if (this.zoomInBtn) {
      this.zoomInBtn.disabled = state.zoom >= maxZoom - 0.02;
    }
    if (this.zoomResetBtn) {
      this.zoomResetBtn.disabled = state.zoom <= 1.02;
    }
    if (this.zoomLabelEl) {
      this.zoomLabelEl.textContent = `${Math.round(state.zoom * 100)}%`;
    }

    if (this.modeBtn) {
      const isSingle = state.mode === 'single';
      const label = isSingle ? locale.doublePageMode : locale.singlePageMode;
      this.modeBtn.innerHTML = isSingle ? UI_ICONS.doublePage : UI_ICONS.singlePage;
      this.modeBtn.setAttribute('aria-label', label);
      this.modeBtn.title = label;
      this.modeBtn.setAttribute('aria-pressed', String(isSingle));
    }

    if (this.bookmarkBtn) {
      const isBookmarked =
        state.bookmarkedPage !== null && state.visiblePages.includes(state.bookmarkedPage);
      const label = isBookmarked ? locale.removeBookmark : locale.bookmark;
      this.bookmarkBtn.innerHTML = isBookmarked ? UI_ICONS.bookmarkFilled : UI_ICONS.bookmark;
      this.bookmarkBtn.setAttribute('aria-label', label);
      this.bookmarkBtn.title = label;
      this.bookmarkBtn.setAttribute('aria-pressed', String(isBookmarked));
    }

    if (this.soundBtn) {
      const muted = !state.soundEnabled;
      const label = muted ? locale.unmuteSound : locale.muteSound;
      this.soundBtn.innerHTML = muted ? UI_ICONS.soundOff : UI_ICONS.soundOn;
      this.soundBtn.setAttribute('aria-label', label);
      this.soundBtn.title = label;
      this.soundBtn.setAttribute('aria-pressed', String(muted));
    }
    if (this.fullscreenBtn) {
      const isFs = this.getFullscreenElement() === this.host;
      const label = isFs ? locale.exitFullscreen : locale.enterFullscreen;
      this.fullscreenBtn.innerHTML = isFs ? UI_ICONS.exitFullscreen : UI_ICONS.fullscreen;
      this.fullscreenBtn.setAttribute('aria-label', label);
      this.fullscreenBtn.title = label;
      this.fullscreenBtn.setAttribute('aria-pressed', String(isFs));
    }
  }

  private toggleFullscreen(): void {
    if (!this.host || typeof document === 'undefined') return;
    if (this.getFullscreenElement() === this.host) {
      void document.exitFullscreen?.().catch(() => this.syncButtons());
    } else {
      void this.host.requestFullscreen?.().catch(() => this.syncButtons());
    }
  }

  private syncToolbarInset(): void {
    if (!this.book) return;
    if (
      !this.toolbarEl ||
      this.options.toolbar?.visible === false ||
      this.toolbarEl.getAttribute('data-pb-hidden') === 'true'
    ) {
      this.book.setStageInset({});
      return;
    }
    this.fitToolbar(this.toolbarEl);
    const rectHeight = this.toolbarEl.getBoundingClientRect().height || this.toolbarEl.offsetHeight || 0;
    if (rectHeight <= 0) {
      this.book.setStageInset({});
      return;
    }
    const pos = this.options.toolbar?.position ?? 'bottom';
    const offset = parseFloat(getComputedStyle(this.toolbarEl)[pos]);
    const margin = Number.isFinite(offset) ? offset : this.options.toolbar?.variant === 'docked' ? 0 : 16;
    const inset = Math.round(rectHeight + margin + 8);
    this.book.setStageInset(pos === 'top' ? { top: inset } : { bottom: inset });
  }

  private showToolbarTemporarily(): void {
    if (!this.toolbarEl) return;
    const wasHidden = this.toolbarEl.getAttribute('data-pb-hidden') === 'true';
    this.toolbarEl.removeAttribute('data-pb-hidden');
    if (wasHidden) this.syncToolbarInset();

    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
    const ms = this.options.toolbar?.autoHideMs;
    if (ms && ms > 0) {
      this.autoHideTimer = setTimeout(() => {
        if (!this.toolbarEl) return;
        const hovered = this.toolbarEl.matches(':hover');
        const focused = this.toolbarEl.matches(':focus-within');
        if (!hovered && !focused && !this.openDrawer && this.moreBtn?.getAttribute('aria-expanded') !== 'true') {
          this.closeTools();
          this.toolbarEl.setAttribute('data-pb-hidden', 'true');
          this.syncToolbarInset();
        }
      }, ms);
    }
  }

  private mountSlot<TContext>(
    container: HTMLElement,
    slot: UISlotContent<TContext>,
    context: TContext,
  ): void {
    container.replaceChildren();
    if (typeof slot === 'function') {
      const cleanup = slot(container, context);
      if (typeof cleanup === 'function') {
        this.slotCleanups.push(cleanup);
      }
    } else {
      container.appendChild(slot);
    }
  }

  private clearSlotCleanups(): void {
    while (this.slotCleanups.length > 0) {
      this.slotCleanups.pop()?.();
    }
  }

  destroy(): void {
    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
    if (this.splashHideTimer !== null) {
      clearTimeout(this.splashHideTimer);
      this.splashHideTimer = null;
    }
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;

    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.toolbarResizeObserver?.disconnect();
    this.toolbarResizeObserver = null;
    this.clearSlotCleanups();

    if (this.root) {
      this.root.removeEventListener('keydown', this.handleKeyDown);
      this.root.remove();
      this.root = null;
    }
    if (this.host) {
      this.host.removeEventListener('pointerdown', this.handleHostPointerDown);
      this.host.removeEventListener('pointermove', this.handleActivity);
      this.host.removeEventListener('keydown', this.handleActivity);
      this.host.removeEventListener('focusin', this.handleActivity);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    }
    if (this.fullscreenRootNode) {
      this.fullscreenRootNode.removeEventListener(
        'fullscreenchange',
        this.handleFullscreenChange,
      );
      this.fullscreenRootNode = null;
    }
    this.host = null;
    this.book = null;
    this.renderedLocale = null;
  }
}

export function createDefaultUI(options: PaivaBookUIOptions = {}): PaivaBookUIController {
  return new DefaultReaderUI(options);
}
