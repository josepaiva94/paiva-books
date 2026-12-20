import { describe, expect, it, vi } from 'vitest';
import { PaivaBook } from '../src/engine/PaivaBook';
import { createDefaultUI } from '../src/ui/index';
import type { PageSource } from '../src/types/source';

function createUiTestSource(pageCount = 6): PageSource {
  return {
    getPageCount: () => pageCount,
    getPageAspectRatio: () => 0.75,
    async renderPage(_index, opts) {
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 160;
      return {
        surface: canvas,
        width: 120,
        height: 160,
        scale: opts.scale,
        quality: opts.quality,
      };
    },
    async getOutline() {
      return [
        { id: 'c1', title: 'Introduction', pageIndex: 0 },
        {
          id: 'c2',
          title: 'Chapter 1',
          pageIndex: 1,
          children: [{ id: 'c2-1', title: 'Section 1.1', pageIndex: 3 }],
        },
      ];
    },
    dispose: vi.fn(),
  };
}

describe('DefaultReaderUI', () => {
  it('offers text view, keeps logical RTL order, and ignores stale text while navigating', async () => {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 390 });
    document.body.appendChild(host);
    const context = { drawImage: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn() };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(function (this: HTMLCanvasElement, type: string) {
        return type === '2d' && this.hasAttribute('data-pb-canvas')
          ? context as unknown as CanvasRenderingContext2D : null;
      });
    const source = createUiTestSource();
    let finish!: (value: { blocks: { text: string }[] }) => void;
    const pending = new Promise<{ blocks: { text: string }[] }>(resolve => { finish = resolve; });
    source.getPageText = async index => index === 0 ? pending : {
      lang: 'ar', blocks: [{ text: 'Chapter ' + index, headingLevel: 2 }, { text: '<em>word</em>' }],
    };
    source.getInteractiveOverlay = async () => ({
      logicalWidth: 100, logicalHeight: 140,
      links: [{ rect: [0, 0, 0.2, 0.1], href: 'https://example.org/', title: 'Source' }],
    });
    const book = new PaivaBook(host, {
      source, ui: createDefaultUI(), interaction: { mode: 'double', direction: 'rtl' },
    });
    try {
      await vi.waitFor(() => expect(book.getState().ready).toBe(true));
      const button = host.querySelector<HTMLButtonElement>('[aria-label="Text view"][aria-pressed]')!;
      const section = host.querySelector<HTMLElement>('[data-pb-text]')!;
      expect(button.getAttribute('aria-pressed')).toBe('false');
      expect(section.hasAttribute('data-pb-reflow')).toBe(false);
      button.click();
      expect(button.getAttribute('aria-pressed')).toBe('true');
      expect(button.parentElement).toBe(host.querySelector('.pb-toolbar'));
      expect(document.activeElement).toBe(section);
      book.setStageInset({ bottom: 84 });
      expect(section.style.borderBottomWidth).toBe('84px');
      await book.next();
      finish({ blocks: [{ text: 'Cover' }] });
      await vi.waitFor(() => expect(section.querySelectorAll('h2')).toHaveLength(2));
      expect([...section.querySelectorAll('h2')].map(h => h.textContent)).toEqual(['Chapter 1', 'Chapter 2']);
      expect(section.textContent).not.toContain('Cover');
      expect(section.querySelector('article')?.lang).toBe('ar');
      expect(section.querySelector('p')?.textContent).toBe('<em>word</em>');
      expect(section.querySelector('em')).toBeNull();
      expect(section.querySelector('a')?.textContent).toBe('Source');
      const scroll = new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true });
      section.dispatchEvent(scroll);
      expect(scroll.defaultPrevented).toBe(false);
      book.setZoom(2);
      expect(section.style.fontSize).toBe('2.25rem');
      book.resetView();
      expect(section.style.fontSize).toBe('1.125rem');
      button.click();
      expect(book.getState().textView).toBe(false);
      expect(section.hasAttribute('data-pb-reflow')).toBe(false);
      expect(button.parentElement).toBe(host.querySelector('.pb-tools'));
      button.click();
      section.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(book.getState().textView).toBe(false);
      expect(document.activeElement).toBe(host.querySelector('.pb-more'));
    } finally {
      book.destroy();
      getContext.mockRestore();
      host.remove();
    }
    expect(host.querySelector('[data-pb-text]')).toBeNull();
  });

  it('respects a stage positioned by the host stylesheet with and without the toolbar', () => {
    const style = document.createElement('style');
    style.textContent = '.book-stage { position: absolute; inset: 0 }';
    const stage = document.createElement('div');
    stage.className = 'book-stage';
    document.head.append(style);
    document.body.append(stage);
    const book = new PaivaBook(stage, { source: createUiTestSource() });
    try {
      expect(getComputedStyle(stage).position).toBe('absolute');
      book.setUI(createDefaultUI());
      expect(getComputedStyle(stage).position).toBe('absolute');
      expect(stage.style.position).toBe('');
    } finally {
      book.destroy();
      stage.remove();
      style.remove();
    }
  });

  it('keeps controls live across phone and desktop layouts and returns focus on Escape', async () => {
    const host = document.createElement('div');
    let width = 320;
    Object.defineProperty(host, 'clientWidth', { get: () => width });
    Object.defineProperty(host, 'clientHeight', { value: 640 });
    document.body.append(host);
    const ui = createDefaultUI();
    const book = new PaivaBook(host, {
      source: { ...createUiTestSource(), searchText: async () => [] },
      ui,
      sound: { enabled: false },
      locale: { moreControls: 'Reader options' },
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      const more = host.querySelector<HTMLButtonElement>('[aria-label="Reader options"]')!;
      const panel = host.querySelector<HTMLElement>('.pb-tools')!;
      const toc = panel.querySelector<HTMLButtonElement>('[aria-label="Table of contents"]')!;
      const sound = panel.querySelector<HTMLButtonElement>('[aria-label="Unmute page turn sound"]')!;
      expect(more.getAttribute('aria-controls')).toBe(panel.id);
      expect(panel.getAttribute('role')).toBe('group');
      expect(panel.getAttribute('aria-label')).toBe('Reader options');
      expect(panel.querySelector('[aria-label="Search book"]')).toBeTruthy();
      expect(panel.querySelector('[aria-label="Bookmark this spread"]')).toBeTruthy();
      expect(host.querySelector('.pb-progress-range')?.getAttribute('aria-valuetext')).toBe('Page 1 of 6');
      panel.scrollTop = 90;
      more.click();
      expect(more.getAttribute('aria-expanded')).toBe('true');
      expect(panel.scrollTop).toBe(0);
      expect(document.activeElement).toBe(toc);
      sound.click();
      expect(book.getState().soundEnabled).toBe(true);
      toc.click();
      expect(more.getAttribute('aria-expanded')).toBe('false');
      expect(ui.handleEscape?.()).toBe(true);
      expect(document.activeElement).toBe(more);
      more.click();
      host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      expect(more.getAttribute('aria-expanded')).toBe('false');

      width = 1200;
      ui.update?.({});
      expect(toc.parentElement).toBe(host.querySelector('.pb-toolbar'));
      expect(host.querySelector('[aria-label="Mute page turn sound"]')).toBe(sound);
      expect(host.querySelectorAll('button[aria-label="Table of contents"]')).toHaveLength(1);
      book.setLocale({ moreControls: 'More options', nextPage: 'Turn forward' });
      expect(host.querySelector('.pb-more')?.getAttribute('aria-label')).toBe('More options');
      expect(host.querySelector('.pb-toolbar [aria-label="Turn forward"]')).toBeTruthy();
    } finally {
      book.destroy();
      host.remove();
    }
  });

  it('renders customizable white-label toolbar, handles custom actions, jump input, scrubber, TOC/thumbnails drawers, and cleans up', async () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1024 });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    const customActionSpy = vi.fn();
    const downloadSpy = vi.fn();
    const printSpy = vi.fn();

    const ui = createDefaultUI({
      toolbar: {
        position: 'bottom',
        variant: 'floating',
        items: [
          'brand',
          'toc',
          'thumbnails',
          'prev',
          'page-counter',
          'next',
          'progress',
          {
            id: 'bookmark',
            icon: '<svg></svg>',
            label: 'Bookmark',
            onClick: customActionSpy,
          },
          'download',
          'print',
        ],
      },
      actions: {
        onDownload: downloadSpy,
        onPrint: printSpy,
      },
    });

    const book = new PaivaBook(container, {
      source: createUiTestSource(6),
      ui,
      theme: { preset: 'light' },
      branding: {
        title: 'Acme Catalog',
        logo: {
          src: '/logo-light.svg',
          darkSrc: '/logo-dark.svg',
          alt: 'Acme',
          placement: 'toolbar-start',
        },
        splash: {
          enabled: true,
          title: 'Loading Acme...',
        },
        protection: {
          disablePrint: true,
        },
      },
    });

    // Splash renders prior to ready
    expect(container.querySelector('[part="splash"]')).not.toBeNull();

    await new Promise((r) => setTimeout(r, 25));

    // Splash dismisses after ready
    expect(container.querySelector('[part="splash"]')).toBeNull();

    // Logo switches to darkSrc when dark theme applied
    const logoImg = container.querySelector<HTMLImageElement>('.pb-brand-img');
    expect(logoImg?.getAttribute('src')).toBe('/logo-light.svg');
    book.setTheme({ preset: 'dark' });
    expect(container.querySelector<HTMLImageElement>('.pb-brand-img')?.getAttribute('src')).toBe(
      '/logo-dark.svg',
    );

    // Protection hides print button while keeping download button
    expect(container.querySelector('button[aria-label="Print"]')).toBeNull();
    const dlBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Download"]');
    expect(dlBtn).not.toBeNull();
    dlBtn?.click();
    expect(downloadSpy).toHaveBeenCalledTimes(1);

    // Custom action button triggers callback with book instance
    const customBtn = container.querySelector<HTMLButtonElement>('[data-pb-action-id="bookmark"]');
    customBtn?.click();
    expect(customActionSpy).toHaveBeenCalledWith(book);

    // Jump input navigates (1-based input -> 0-based page)
    const jumpInput = container.querySelector<HTMLInputElement>('.pb-page-input')!;
    jumpInput.value = '4';
    jumpInput.dispatchEvent(new Event('change'));
    expect(book.getState().currentPage).toBe(3);

    // Progress scrubber navigates
    const range = container.querySelector<HTMLInputElement>('.pb-progress-range')!;
    range.value = '1';
    range.dispatchEvent(new Event('change'));
    expect(book.getState().currentPage).toBe(1);

    // TOC drawer opens, loads outline, and Escape closes & returns focus
    const tocBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Table of contents"]')!;
    tocBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    const tocDrawer = container.querySelector<HTMLElement>('[part="toc"]')!;
    expect(tocDrawer.hidden).toBe(false);
    expect(tocDrawer.textContent).toContain('Section 1.1');

    tocDrawer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tocDrawer.hidden).toBe(true);

    // Thumbnails drawer opens and creates 6 thumbnail buttons
    const thumbsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Page thumbnails"]')!;
    thumbsBtn.click();
    const thumbsDrawer = container.querySelector<HTMLElement>('[part="thumbnails"]')!;
    expect(thumbsDrawer.hidden).toBe(false);
    expect(thumbsDrawer.querySelectorAll('.pb-thumb-btn').length).toBe(6);

    book.destroy();
    expect(container.querySelector('[data-pb-ui]')).toBeNull();
  });

  it('supports custom slots.toolbar override cleanly', async () => {
    const container = document.createElement('div');
    const cleanupSpy = vi.fn();

    const ui = createDefaultUI({
      slots: {
        toolbar: (el, ctx) => {
          const btn = document.createElement('button');
          btn.textContent = `Custom Next (${ctx.state.pageCount})`;
          btn.addEventListener('click', () => void ctx.book.next());
          el.appendChild(btn);
          return cleanupSpy;
        },
      },
    });

    const book = new PaivaBook(container, {
      source: createUiTestSource(4),
      ui,
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('[part="toolbar"] button')?.textContent).toContain('Custom Next');
    book.destroy();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it('supports search drawer, bookmark toggle, watermarked thumbnails, active highlights, Escape/click-outside dismissal, and bookplate sanitization', async () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1024 });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    const beforeRenderSpy = vi.fn();
    const source: PageSource = {
      ...createUiTestSource(6),
      searchText: vi.fn(async (q: string) => [
        { pageIndex: 4, snippet: `Result for ${q} on page 5` },
      ]),
    };

    const ui = createDefaultUI({
      thumbnails: { position: 'bottom' },
      toolbar: {
        items: ['toc', 'thumbnails', 'search', 'bookmark', 'prev', 'next'],
      },
    });

    const book = new PaivaBook(container, {
      source,
      ui,
      showCover: true,
      plugins: [
        {
          name: 'thumb-wm-spy',
          onBeforePageRender: beforeRenderSpy,
        },
      ],
      branding: {
        bookplate: {
          enabled: true,
          placement: 'overlay',
          customHtml:
            '<p onclick="alert(1)">Hello</p><script>window.__xss=1</script><a href="javascript:alert(1)">bad</a>',
        },
      },
    });

    await new Promise((r) => setTimeout(r, 30));

    // Bookplate HTML sanitization
    const bpBody = container.querySelector('.pb-bookplate-body');
    expect(bpBody?.innerHTML).toContain('<p>Hello</p>');
    expect(bpBody?.querySelector('script')).toBeNull();
    expect(bpBody?.querySelector('p')?.getAttribute('onclick')).toBeNull();
    expect(bpBody?.querySelector('a')?.getAttribute('href')).toBeNull();

    // Bookmark toggle updates aria-pressed & state
    const bookmarkBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Bookmark this spread"]',
    )!;
    bookmarkBtn.click();
    expect(book.getState().bookmarkedPage).toBe(0);
    expect(bookmarkBtn.getAttribute('aria-pressed')).toBe('true');

    // TOC aria-controls, active highlight, click-outside dismissal, and Escape from container focus
    const tocBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Table of contents"]')!;
    const tocDrawer = container.querySelector<HTMLElement>('[part="toc"]')!;
    expect(tocBtn.getAttribute('aria-controls')).toBe(tocDrawer.id);

    tocBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(tocDrawer.hidden).toBe(false);
    expect(tocDrawer.querySelector('.pb-toc-item[aria-current="page"]')?.textContent).toContain(
      'Introduction',
    );

    // Clicking outside on host closes open drawer
    container.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(tocDrawer.hidden).toBe(true);

    // Re-open TOC and press Escape on container (KeyboardA11y -> ui.handleEscape) without resetting zoom
    book.setZoom(2);
    tocBtn.click();
    expect(tocDrawer.hidden).toBe(false);
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(tocDrawer.hidden).toBe(true);
    expect(book.getState().zoom).toBeCloseTo(2, 4);

    // Thumbnails position="bottom", active page highlight, and pipeline hook invocation
    const origIntersectionObserver = globalThis.IntersectionObserver;
    class ImmediateIntersectionObserver {
      private readonly cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element) {
        this.cb(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    globalThis.IntersectionObserver =
      ImmediateIntersectionObserver as unknown as typeof IntersectionObserver;

    try {
      const thumbsBtn = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Page thumbnails"]',
      )!;
      const thumbsDrawer = container.querySelector<HTMLElement>('[part="thumbnails"]')!;
      expect(thumbsDrawer.getAttribute('data-pb-drawer-pos')).toBe('bottom');
      const callsBeforeThumbs = beforeRenderSpy.mock.calls.length;
      thumbsBtn.click();
      await new Promise((r) => setTimeout(r, 20));
      expect(beforeRenderSpy.mock.calls.length).toBeGreaterThan(callsBeforeThumbs);
      expect(
        thumbsDrawer.querySelector('.pb-thumb-btn[aria-current="page"]')?.getAttribute('data-page-index'),
      ).toBe('0');
      expect(
        thumbsDrawer.querySelector('.pb-thumb-btn[data-page-index="0"]')?.getAttribute('data-pb-bookmarked'),
      ).toBe('true');

      book.setBookmark(4);
      expect(
        thumbsDrawer.querySelector('.pb-thumb-btn[data-page-index="0"]')?.hasAttribute('data-pb-bookmarked'),
      ).toBe(false);
      expect(
        thumbsDrawer.querySelector('.pb-thumb-btn[data-page-index="4"]')?.getAttribute('data-pb-bookmarked'),
      ).toBe('true');
      book.setBookmark(0);
    } finally {
      globalThis.IntersectionObserver = origIntersectionObserver;
    }

    // Search drawer submits query and navigates on hit click
    const searchBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Search book"]')!;
    searchBtn.click();
    const searchDrawer = container.querySelector<HTMLElement>('[part="search"]')!;
    const searchInput = searchDrawer.querySelector<HTMLInputElement>('.pb-search-input')!;
    const searchForm = searchDrawer.querySelector<HTMLFormElement>('.pb-search-form')!;
    expect(searchInput.id).toBeTruthy();
    expect(searchInput.name).toBe('pb-search');
    searchInput.value = 'anatomy';
    searchForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));

    const hitBtn = searchDrawer.querySelector<HTMLButtonElement>('.pb-search-hit');
    expect(hitBtn?.textContent).toContain('Result for anatomy');
    hitBtn?.click();
    expect(book.getState().currentPage).toBe(3);

    book.destroy();
  });

  it('supports Shadow DOM fullscreen detection and displays a recoverable error toast on page render failure', async () => {
    const hostParent = document.createElement('div');
    const shadow = hostParent.attachShadow({ mode: 'open' });
    const stage = document.createElement('div');
    Object.defineProperty(stage, 'clientWidth', { value: 1024 });
    Object.defineProperty(stage, 'clientHeight', { value: 768 });
    shadow.appendChild(stage);
    document.body.appendChild(hostParent);

    let fsEl: Element | null = null;
    Object.defineProperty(shadow, 'fullscreenElement', {
      configurable: true,
      get: () => fsEl,
    });
    stage.requestFullscreen = vi.fn(async () => {
      fsEl = stage;
      shadow.dispatchEvent(new Event('fullscreenchange'));
    });
    const prevExitFs = document.exitFullscreen;
    document.exitFullscreen = vi.fn(async () => {
      fsEl = null;
      shadow.dispatchEvent(new Event('fullscreenchange'));
    });

    try {
      const ui = createDefaultUI({ toolbar: { items: ['fullscreen', 'prev', 'next'] } });
      const book = new PaivaBook(stage, {
        source: createUiTestSource(4),
        ui,
      });

      await new Promise((r) => setTimeout(r, 25));

      const fsBtn = stage.querySelector<HTMLButtonElement>('button[aria-label="Enter fullscreen"]')!;
      fsBtn.click();
      await new Promise((r) => setTimeout(r, 10));
      expect(stage.querySelector('button[aria-label="Exit fullscreen"]')?.getAttribute('aria-pressed')).toBe(
        'true',
      );

      // Click again to exit fullscreen using shadowRoot.fullscreenElement detection
      stage.querySelector<HTMLButtonElement>('button[aria-label="Exit fullscreen"]')!.click();
      await new Promise((r) => setTimeout(r, 10));
      expect(stage.querySelector('button[aria-label="Enter fullscreen"]')?.getAttribute('aria-pressed')).toBe(
        'false',
      );

      // Recoverable render error shows .pb-toast instead of wiping the stage with .pb-error-card
      (book as unknown as { bus: { emit: (k: string, v: unknown) => void } }).bus.emit('sourceError', {
        error: new Error('Page decode timeout'),
        pageIndex: 1,
        recoverable: true,
        phase: 'render',
      });
      expect(stage.querySelector('.pb-toast')?.textContent).toContain('Page decode timeout');
      expect(stage.querySelector('.pb-error-card')).toBeNull();

      book.destroy();
    } finally {
      document.exitFullscreen = prevExitFs;
      hostParent.remove();
    }
  });

  it('keeps pseudo-elements outside :where() in theme.css so browser selectors remain valid', async () => {
    const fsModuleId = 'node:fs';
    const { existsSync, readFileSync } = (await import(/* @vite-ignore */ fsModuleId)) as {
      existsSync: (path: string) => boolean;
      readFileSync: (path: string, encoding: 'utf8') => string;
    };
    const cssPath = existsSync('src/ui/styles/theme.css')
      ? 'src/ui/styles/theme.css'
      : 'packages/core/src/ui/styles/theme.css';
    const themeCss = readFileSync(cssPath, 'utf8');
    expect(themeCss).not.toMatch(/:where\([^)]*::/);
    expect(themeCss).toContain(':where(.pb-thumb-btn[data-pb-bookmarked="true"])::after');
  });
});
