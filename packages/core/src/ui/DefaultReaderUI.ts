import type { PaivaBookBranding } from '../types/branding';
import type { PaivaBookLocale } from '../types/locale';
import type { PaivaBookInstance, PaivaBookState } from '../types/options';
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
  'thumbnails',
  'divider',
  'prev',
  'page-counter',
  'next',
  'progress',
  'spacer',
  'zoom-out',
  'zoom-reset',
  'zoom-in',
  'spread-mode',
  'sound',
  'fullscreen',
  'download',
  'share',
  'print',
];

export class DefaultReaderUI implements PaivaBookUIController {
  private readonly options: PaivaBookUIOptions;
  private readonly instanceId: number;

  private host: HTMLElement | null = null;
  private book: PaivaBookInstance | null = null;
  private root: HTMLDivElement | null = null;
  private toolbarEl: HTMLDivElement | null = null;
  private cornerBrandEl: HTMLDivElement | null = null;
  private tocDrawer: HTMLElement | null = null;
  private thumbsDrawer: HTMLElement | null = null;
  private splashEl: HTMLDivElement | null = null;
  private bookplateEl: HTMLDivElement | null = null;
  private errorEl: HTMLDivElement | null = null;
  private emptyEl: HTMLDivElement | null = null;

  private pageInput: HTMLInputElement | null = null;
  private pageTotalSpan: HTMLSpanElement | null = null;
  private progressInput: HTMLInputElement | null = null;
  private progressPreviewEl: HTMLSpanElement | null = null;

  private tocBtn: HTMLButtonElement | null = null;
  private thumbsBtn: HTMLButtonElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private zoomResetBtn: HTMLButtonElement | null = null;
  private modeBtn: HTMLButtonElement | null = null;
  private soundBtn: HTMLButtonElement | null = null;
  private fullscreenBtn: HTMLButtonElement | null = null;

  private openDrawer: 'toc' | 'thumbnails' | null = null;
  private tocLoaded = false;
  private thumbsBuilt = false;
  private bookplateDismissed = false;
  private autoHideTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly unsubs: Array<() => void> = [];
  private readonly slotCleanups: Array<() => void> = [];
  private thumbObserver: IntersectionObserver | null = null;

  private readonly handleActivity = () => {
    this.showToolbarTemporarily();
  };

  private readonly handleFullscreenChange = () => {
    this.syncButtons();
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.openDrawer) {
      e.stopPropagation();
      const prevDrawer = this.openDrawer;
      this.closeDrawers();
      if (prevDrawer === 'toc') this.tocBtn?.focus();
      else if (prevDrawer === 'thumbnails') this.thumbsBtn?.focus();
    }
  };

  constructor(options: PaivaBookUIOptions = {}) {
    this.options = options;
    this.instanceId = ++uiInstanceCounter;
  }

  mount(host: HTMLElement, book: PaivaBookInstance): void {
    this.destroy();
    this.host = host;
    this.book = book;

    if (!host.style.position) {
      host.style.position = 'relative';
    }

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
        this.syncAll();
        if (book.getState().pageCount === 0) {
          this.showEmptyState();
        }
      }),
      book.on('pageChange', () => this.syncAll()),
      book.on('zoomChange', () => this.syncButtons()),
      book.on('modeChange', () => this.syncButtons()),
      book.on('themeChange', () => {
        this.renderBrandLogo();
        this.syncAll();
      }),
      book.on('sourceError', (err) => {
        if (!err.recoverable) {
          this.hideSplash();
          this.showErrorState(err.error);
        }
      }),
    );

    root.addEventListener('keydown', this.handleKeyDown);
    host.addEventListener('pointermove', this.handleActivity, { passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', this.handleFullscreenChange);
    }

    if (book.getState().ready) {
      this.hideSplash();
      if (book.getState().pageCount === 0) {
        this.showEmptyState();
      }
    }

    this.syncAll();
    this.showToolbarTemporarily();
  }

  update(patch: Partial<PaivaBookUIOptions>): void {
    if (!this.root || !this.book) return;
    if (Object.keys(patch).length > 0) {
      Object.assign(this.options, patch);
      this.tocLoaded = false;
      this.thumbsBuilt = false;
      this.buildChrome();
    } else {
      this.renderBrandLogo();
    }
    this.syncAll();
  }

  private buildChrome(): void {
    if (!this.root || !this.book) return;
    this.clearSlotCleanups();
    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.root.replaceChildren();

    this.toolbarEl = null;
    this.cornerBrandEl = null;
    this.tocDrawer = null;
    this.thumbsDrawer = null;
    this.splashEl = null;
    this.bookplateEl = null;
    this.errorEl = null;
    this.emptyEl = null;
    this.pageInput = null;
    this.pageTotalSpan = null;
    this.progressInput = null;
    this.progressPreviewEl = null;

    // 1. Corner brand placement (if outside toolbar)
    this.cornerBrandEl = document.createElement('div');
    this.cornerBrandEl.className = 'pb-corner-brand';
    this.cornerBrandEl.setAttribute('part', 'brand');
    this.root.appendChild(this.cornerBrandEl);

    // 2. TOC Drawer
    if (this.options.toc?.enabled !== false) {
      this.tocDrawer = this.createDrawer('toc', this.book.getLocale().tableOfContents);
      this.root.appendChild(this.tocDrawer);
    }

    // 3. Thumbnails Drawer
    if (this.options.thumbnails?.enabled !== false) {
      this.thumbsDrawer = this.createDrawer('thumbnails', this.book.getLocale().thumbnails);
      this.root.appendChild(this.thumbsDrawer);
    }

    // 4. Toolbar
    if (this.options.toolbar?.visible !== false) {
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
        this.mountSlot(toolbarHost, this.options.slots.toolbar, {
          book: this.book,
          state: this.book.getState(),
        });
      } else {
        this.populateToolbar(toolbarHost);
      }
      this.root.appendChild(toolbarHost);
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

      const node = this.createBuiltinItem(item, locale, branding);
      if (node) toolbar.appendChild(node);
    }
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
        this.tocBtn = btn;
        return btn;
      }
      case 'thumbnails': {
        if (this.options.thumbnails?.enabled === false) return null;
        const btn = this.makeIconButton(UI_ICONS.thumbnails, locale.thumbnails, () =>
          this.toggleDrawer('thumbnails'),
        );
        btn.setAttribute('aria-expanded', 'false');
        this.thumbsBtn = btn;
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
        input.className = 'pb-page-input';
        input.setAttribute('aria-label', locale.jumpToPage);
        input.addEventListener('change', () => {
          const val = Number(input.value);
          const total = book.getState().pageCount;
          if (Number.isFinite(val) && total > 0) {
            const target = Math.max(0, Math.min(total - 1, Math.round(val) - 1));
            void book.goToPage(target, { animate: true });
          }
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
          const idx = Number(range.value);
          if (this.options.progressBar?.showPagePreview !== false) {
            preview.hidden = false;
            preview.textContent = String(idx + 1);
          }
        });
        range.addEventListener('change', () => {
          preview.hidden = true;
          const idx = Number(range.value);
          if (Number.isFinite(idx)) {
            void book.goToPage(idx, { animate: true });
          }
        });

        this.progressInput = range;
        this.progressPreviewEl = preview;
        wrap.append(label, range, preview);
        return wrap;
      }
      case 'zoom-out':
        return this.makeIconButton(UI_ICONS.zoomOut, locale.zoomOut, () => {
          book.setZoom(book.getState().zoom - 0.35);
        });
      case 'zoom-reset': {
        const btn = this.makeIconButton(UI_ICONS.zoomReset, locale.resetZoom, () => {
          book.resetView();
        });
        this.zoomResetBtn = btn;
        return btn;
      }
      case 'zoom-in':
        return this.makeIconButton(UI_ICONS.zoomIn, locale.zoomIn, () => {
          book.setZoom(book.getState().zoom + 0.35);
        });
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
          book.setSound({ muted: enabled });
          this.syncButtons();
        });
        this.soundBtn = btn;
        return btn;
      }
      case 'fullscreen': {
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
      btn.innerHTML = action.icon;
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

  private createDrawer(kind: 'toc' | 'thumbnails', title: string): HTMLElement {
    const drawer = document.createElement('aside');
    drawer.className = 'pb-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', title);
    drawer.setAttribute('part', kind);
    drawer.hidden = true;

    const pos =
      kind === 'toc'
        ? (this.options.toc?.position ?? 'start')
        : (this.options.thumbnails?.position ?? 'end');
    drawer.setAttribute('data-pb-drawer-pos', pos);

    const header = document.createElement('div');
    header.className = 'pb-drawer-header';

    const heading = document.createElement('h2');
    heading.className = 'pb-drawer-title';
    heading.textContent = title;

    const closeBtn = this.makeIconButton(UI_ICONS.close, `Close ${title}`, () => {
      this.closeDrawers();
      if (kind === 'toc') this.tocBtn?.focus();
      else this.thumbsBtn?.focus();
    });

    header.append(heading, closeBtn);

    const body = document.createElement('div');
    body.className = 'pb-drawer-body';
    drawer.append(header, body);
    return drawer;
  }

  private toggleDrawer(kind: 'toc' | 'thumbnails'): void {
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
      const firstFocusable = this.tocDrawer.querySelector<HTMLElement>('button, a, [tabindex]');
      firstFocusable?.focus();
    } else if (kind === 'thumbnails' && this.thumbsDrawer) {
      this.thumbsDrawer.hidden = false;
      this.thumbsBtn?.setAttribute('aria-expanded', 'true');
      this.populateThumbnailsDrawer();
      const firstFocusable = this.thumbsDrawer.querySelector<HTMLElement>('button, a, [tabindex]');
      firstFocusable?.focus();
    }
  }

  private closeDrawers(): void {
    this.openDrawer = null;
    if (this.tocDrawer) this.tocDrawer.hidden = true;
    if (this.thumbsDrawer) this.thumbsDrawer.hidden = true;
    this.tocBtn?.setAttribute('aria-expanded', 'false');
    this.thumbsBtn?.setAttribute('aria-expanded', 'false');
  }

  private async populateTocDrawer(): Promise<void> {
    if (!this.tocDrawer || !this.book || this.tocLoaded) return;
    const body = this.tocDrawer.querySelector<HTMLElement>('.pb-drawer-body');
    if (!body) return;
    this.tocLoaded = true;

    const source = this.book.getSource();
    const items = source.getOutline ? await source.getOutline().catch(() => []) : [];

    if (this.options.slots?.toc) {
      this.mountSlot(body, this.options.slots.toc, { book: this.book, items });
      return;
    }

    body.replaceChildren();
    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'pb-drawer-empty';
      empty.textContent = 'No table of contents available.';
      body.appendChild(empty);
      return;
    }

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', this.book.getLocale().tableOfContents);
    nav.appendChild(this.buildOutlineList(items));
    body.appendChild(nav);
  }

  private buildOutlineList(items: OutlineItem[]): HTMLUListElement {
    const ul = document.createElement('ul');
    ul.className = 'pb-toc-list';
    for (const item of items) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pb-toc-item';
      btn.textContent = item.title;
      const pageBadge = document.createElement('span');
      pageBadge.className = 'pb-toc-page';
      pageBadge.textContent = String(item.pageIndex + 1);
      btn.appendChild(pageBadge);
      btn.addEventListener('click', () => {
        void this.book?.goToPage(item.pageIndex, { animate: true });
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
    this.thumbsBuilt = true;

    const pageCount = this.book.getState().pageCount;
    if (this.options.slots?.thumbnails) {
      this.mountSlot(body, this.options.slots.thumbnails, { book: this.book, pageCount });
      return;
    }

    body.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'pb-thumb-grid';
    body.appendChild(grid);

    const source = this.book.getSource();
    const renderThumb = async (pageIndex: number, btn: HTMLButtonElement) => {
      if (btn.dataset.rendered === 'true') return;
      btn.dataset.rendered = 'true';
      try {
        const res = await source.renderPage(pageIndex, { scale: 0.22, quality: 'preview' });
        const canvas = btn.querySelector('canvas');
        if (canvas) {
          canvas.width = Math.max(1, res.width);
          canvas.height = Math.max(1, res.height);
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(res.surface as CanvasImageSource, 0, 0, canvas.width, canvas.height);
        }
        res.release?.();
      } catch {
        // Leave placeholder frame if thumbnail render fails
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
      btn.setAttribute('aria-label', `Page ${i + 1}`);

      const canvas = document.createElement('canvas');
      canvas.className = 'pb-thumb-canvas';

      const caption = document.createElement('span');
      caption.className = 'pb-thumb-label';
      caption.textContent = String(i + 1);

      btn.append(canvas, caption);
      btn.addEventListener('click', () => {
        void this.book?.goToPage(i, { animate: true });
      });

      grid.appendChild(btn);
      if (this.thumbObserver) {
        this.thumbObserver.observe(btn);
      } else if (i < 12) {
        void renderThumb(i, btn);
      }
    }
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
    if (this.splashEl) {
      this.splashEl.remove();
      this.splashEl = null;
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

    const closeBtn = this.makeIconButton(UI_ICONS.close, 'Dismiss bookplate', () => {
      this.bookplateDismissed = true;
      card.remove();
      this.bookplateEl = null;
    });
    closeBtn.className = 'pb-btn pb-bookplate-close';
    card.appendChild(closeBtn);

    if (bp.customHtml) {
      const body = document.createElement('div');
      body.className = 'pb-bookplate-body';
      body.innerHTML = bp.customHtml;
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
      el.textContent = 'No pages to display.';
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
      void this.book?.goToPage(this.book.getState().currentPage, { animate: false });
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

  private syncAll(): void {
    this.syncButtons();
  }

  private syncButtons(): void {
    if (!this.book) return;
    const state = this.book.getState();
    const locale = this.book.getLocale();

    if (this.pageInput) {
      this.pageInput.max = String(Math.max(1, state.pageCount));
      this.pageInput.value = String(state.pageCount > 0 ? state.currentPage + 1 : 0);
    }
    if (this.pageTotalSpan) {
      this.pageTotalSpan.textContent = `/ ${state.pageCount}`;
    }
    if (this.progressInput) {
      this.progressInput.max = String(Math.max(0, state.pageCount - 1));
      this.progressInput.value = String(state.currentPage);
    }
    if (this.prevBtn) {
      this.prevBtn.disabled = state.currentPage <= 0;
    }
    if (this.nextBtn) {
      const maxVisible =
        state.visiblePages.length > 0
          ? (state.visiblePages[state.visiblePages.length - 1] ?? state.currentPage)
          : state.currentPage;
      this.nextBtn.disabled = state.pageCount <= 0 || maxVisible >= state.pageCount - 1;
    }
    if (this.zoomResetBtn) {
      this.zoomResetBtn.disabled = state.zoom <= 1.02;
    }
    if (this.modeBtn) {
      const isSingle = state.mode === 'single';
      const label = isSingle ? locale.doublePageMode : locale.singlePageMode;
      this.modeBtn.innerHTML = isSingle ? UI_ICONS.doublePage : UI_ICONS.singlePage;
      this.modeBtn.setAttribute('aria-label', label);
      this.modeBtn.title = label;
      this.modeBtn.setAttribute('aria-pressed', String(isSingle));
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
      const isFs = typeof document !== 'undefined' && document.fullscreenElement === this.host;
      const label = isFs ? locale.exitFullscreen : locale.enterFullscreen;
      this.fullscreenBtn.innerHTML = isFs ? UI_ICONS.exitFullscreen : UI_ICONS.fullscreen;
      this.fullscreenBtn.setAttribute('aria-label', label);
      this.fullscreenBtn.title = label;
      this.fullscreenBtn.setAttribute('aria-pressed', String(isFs));
    }
  }

  private toggleFullscreen(): void {
    if (!this.host || typeof document === 'undefined') return;
    if (document.fullscreenElement === this.host) {
      void document.exitFullscreen?.();
    } else {
      void this.host.requestFullscreen?.();
    }
  }

  private showToolbarTemporarily(): void {
    if (!this.toolbarEl) return;
    this.toolbarEl.removeAttribute('data-pb-hidden');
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
        if (!hovered && !focused && !this.openDrawer) {
          this.toolbarEl.setAttribute('data-pb-hidden', 'true');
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
    for (const unsub of this.unsubs) unsub();
    this.unsubs.length = 0;

    this.thumbObserver?.disconnect();
    this.thumbObserver = null;
    this.clearSlotCleanups();

    if (this.root) {
      this.root.removeEventListener('keydown', this.handleKeyDown);
      this.root.remove();
      this.root = null;
    }
    if (this.host) {
      this.host.removeEventListener('pointermove', this.handleActivity);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('fullscreenchange', this.handleFullscreenChange);
    }
    this.host = null;
    this.book = null;
  }
}

export function createDefaultUI(options: PaivaBookUIOptions = {}): PaivaBookUIController {
  return new DefaultReaderUI(options);
}
