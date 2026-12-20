import { describe, expect, it, vi } from 'vitest';
import { AudioController, PaivaBook, createPlaceholderSource } from '../src/index';
import type { BookRig } from '../src/renderer/BookRig';
import type { PageSource } from '../src/types/source';

function createMockSource(pageCount = 6): PageSource {
  const dispose = vi.fn();
  return {
    getPageCount: () => pageCount,
    getPageAspectRatio: () => 0.75,
    async renderPage(index, opts) {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 133;
      return {
        surface: canvas,
        width: 100,
        height: 133,
        scale: opts.scale,
        quality: opts.quality,
      };
    },
    dispose,
  };
}

describe('PaivaBook engine lifecycle', () => {
  it('synchronizes queued sounds with visible motion and treats both boards symmetrically', async () => {
    const container = document.createElement('div');
    const book = new PaivaBook(container, {
      source: createMockSource(8),
      interaction: { mode: 'double' },
    });
    const rig = (book as unknown as { bookRig: BookRig }).bookRig;
    const open = vi.spyOn(AudioController.prototype, 'playHardcoverOpen');
    const close = vi.spyOn(AudioController.prototype, 'playHardcoverClose');
    const page = vi.spyOn(AudioController.prototype, 'playPageFlip');
    const step = (frames: number) => {
      for (let i = 0; i < frames; i++) rig.update(1 / 60);
    };
    try {
      await new Promise<void>(resolve => book.on('ready', () => resolve()));
      rig.jumpToSpread(4, true);
      expect(open).not.toHaveBeenCalled();
      expect(page).not.toHaveBeenCalled();
      step(4);
      expect(open).toHaveBeenCalledTimes(1);
      expect(page).not.toHaveBeenCalled();
      step(6);
      expect(page).toHaveBeenCalledTimes(1);
      step(60);
      expect(page).toHaveBeenCalledTimes(2);
      expect(close).toHaveBeenCalledTimes(1);
      rig.jumpToSpread(3, true);
      step(60);
      expect(open).toHaveBeenCalledTimes(2);
      book.setMaterials({ binding: 'softcover', paper: { finish: 'glossy' } });
      rig.jumpToSpread(4, true);
      step(60);
      expect(page).toHaveBeenCalledTimes(3);
      expect(close).toHaveBeenCalledTimes(1);
      // Interrupting a queued jump before the first frame cannot make a sound.
      rig.jumpToSpread(1, true);
      rig.jumpToSpread(0, false);
      step(60);
      expect(page).toHaveBeenCalledTimes(3);

      // On phones the last leaf moves over a stationary back cover.
      book.setMaterials({ binding: 'hardcover' });
      book.setMode('single');
      rig.jumpToSpread(6, false);
      rig.jumpToSpread(7, true);
      step(60);
      rig.jumpToSpread(6, true);
      step(60);
      expect(page).toHaveBeenCalledTimes(5);
      expect(open).toHaveBeenCalledTimes(2);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      book.destroy();
      open.mockRestore();
      close.mockRestore();
      page.mockRestore();
    }
  });

  it('initializes source, emits ready, navigates spreads, and cleans up on destroy', async () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1024 });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    const source = createMockSource(6);
    const readySpy = vi.fn();
    const pageSpy = vi.fn();
    const themeSpy = vi.fn();
    const zoomSpy = vi.fn();
    const modeSpy = vi.fn();

    const book = new PaivaBook(container, {
      source,
      showCover: true,
    });

    book.on('ready', readySpy);
    book.on('pageChange', pageSpy);
    book.on('themeChange', themeSpy);
    book.on('zoomChange', zoomSpy);
    book.on('modeChange', modeSpy);

    // Wait for async source initialization microtasks
    await new Promise((r) => setTimeout(r, 20));

    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(readySpy).toHaveBeenCalledWith({
      pageCount: 6,
      currentPage: 0,
      mode: 'double',
      aspectRatio: 0.75,
    });

    await book.next();
    expect(book.getState().currentPage).toBe(1);
    expect(book.getState().visiblePages).toEqual([1, 2]);
    expect(pageSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        previousPage: 0,
        visiblePages: [1, 2],
        spreadIndex: 1,
        totalPages: 6,
      }),
    );

    await book.goToPage(4, { animate: false });
    expect(book.getState().currentPage).toBe(3);
    expect(book.getState().visiblePages).toEqual([3, 4]);

    book.setZoom(2.2, { x: 0.1, y: -0.1 });
    expect(book.getState().zoom).toBeCloseTo(2.2, 5);
    expect(zoomSpy).toHaveBeenCalled();

    book.resetView();
    expect(book.getState().zoom).toBe(1);

    book.setMode('single');
    expect(book.getState().mode).toBe('single');
    expect(modeSpy).toHaveBeenCalledWith({ mode: 'single' });

    book.setTheme({ preset: 'sepia' });
    expect(container.getAttribute('data-pb-theme')).toBe('sepia');
    expect(themeSpy).toHaveBeenCalled();

    book.destroy();
    expect(source.dispose).toHaveBeenCalledTimes(1);
    expect(() => book.resize()).toThrow();
    // Second destroy should be a safe no-op
    book.destroy();
  });

  it('announces the current spread when a reader navigates while the cover is decoding', async () => {
    const host = document.createElement('div');
    const source = createMockSource(6);
    source.getPageAlt = (i) => ['Cover', 'Morning', 'Evening'][i];
    const render = source.renderPage;
    let finishCover!: () => void;
    const pending = new Promise<void>((resolve) => { finishCover = resolve; });
    let started!: () => void;
    const loading = new Promise<void>((resolve) => { started = resolve; });
    source.renderPage = async (index, options) => {
      if (index === 0) {
        started();
        await pending;
      }
      return render(index, options);
    };
    const book = new PaivaBook(host, { source, interaction: { mode: 'double', direction: 'rtl' } });
    try {
      const ready = new Promise<number>((resolve) => book.on('ready', e => resolve(e.currentPage)));
      await loading;
      await book.goToPage(1, { animate: false });
      finishCover();
      expect(await ready).toBe(1);
      const canvas = host.querySelector('canvas')!;
      expect(canvas.getAttribute('role')).toBe('img');
      expect(canvas.getAttribute('aria-label')).toBe('Morning · Evening');
      await book.goToPage(3, { animate: false });
      expect(canvas.hasAttribute('aria-label')).toBe(false);
    } finally {
      finishCover();
      book.destroy();
    }
  });

  it('uses localized text and image descriptions when neither canvas context is available', async () => {
    const host = document.createElement('div');
    const source = createMockSource();
    source.getPageText = async index => ({ blocks: index === 0 ? [{ text: 'A garden' }] : [] });
    source.getPageAlt = index => index === 1 ? 'A fountain' : undefined;
    const render = vi.spyOn(source, 'renderPage');
    const book = new PaivaBook(host, { source, interaction: { mode: 'single' } });
    try {
      await vi.waitFor(() => expect(host.querySelector('[data-pb-reflow]')?.textContent).toContain('A garden'));
      expect(host.querySelector('canvas')?.dataset.pbRenderer).toBe('text');
      book.setTextView(false);
      expect(book.getState().textView).toBe(true);
      await book.next();
      await vi.waitFor(() => expect(host.querySelector('article')?.textContent).toContain('A fountain'));
      await book.next();
      await vi.waitFor(() => expect(host.querySelector('[data-pb-no-text]')).not.toBeNull());
      book.setLocale({ noPageText: 'Sem texto', pageLabel: n => 'Página ' + n });
      expect(host.querySelector('article')?.getAttribute('aria-label')).toBe('Página 3');
      expect(host.querySelector('article')?.textContent).toContain('Sem texto');
      expect(render).not.toHaveBeenCalled();
    } finally {
      book.destroy();
    }
  });

  it('avoids loading the WebGL renderer when no context exists or the host was removed', async () => {
    const createRenderer = vi.fn();
    const load = vi.fn(() => ({ createRenderer, createStudioEnvironment: vi.fn() }));
    vi.doMock('../src/renderer/webgl', load);
    const host = document.createElement('div');
    let supported = false;
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(type => type === 'webgl2' && supported ? {} as WebGL2RenderingContext : null);
    try {
      const first = new PaivaBook(host, { source: createMockSource() });
      await new Promise(resolve => first.on('ready', resolve));
      expect(load).not.toHaveBeenCalled();
      first.destroy();
      supported = true;
      const second = new PaivaBook(host, { source: createMockSource() });
      second.destroy();
      await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
      expect(createRenderer).not.toHaveBeenCalled();
      expect(host.querySelector('canvas')).toBeNull();
    } finally {
      context.mockRestore();
      vi.doUnmock('../src/renderer/webgl');
    }
  });

  it('recovers on a clean 2D surface if WebGL setup fails after acquiring a context', async () => {
    const createRenderer = vi.fn(() => { throw new Error('Renderer setup failed'); });
    vi.doMock('../src/renderer/webgl', () => ({ createRenderer, createStudioEnvironment: vi.fn() }));
    const host = document.createElement('div');
    const drawImage = vi.fn();
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(function (this: HTMLCanvasElement, type: string) {
        if (type === 'webgl2') return {} as WebGL2RenderingContext;
        if (type === '2d' && this.getAttribute('aria-hidden') === 'true') {
          return { drawImage, save: vi.fn(), restore: vi.fn(), clearRect: vi.fn() } as unknown as CanvasRenderingContext2D;
        }
        return null;
      });
    const book = new PaivaBook(host, { source: createMockSource() });
    try {
      await vi.waitFor(() => expect(drawImage).toHaveBeenCalled());
      expect(createRenderer).toHaveBeenCalledOnce();
      expect(host.querySelector('canvas')?.dataset.pbRenderer).toBe('2d');
      expect(host.querySelectorAll('canvas')).toHaveLength(2);
      await book.next();
      expect(book.getState().currentPage).toBe(1);
    } finally {
      context.mockRestore();
      book.destroy();
      vi.doUnmock('../src/renderer/webgl');
    }
    expect(host.querySelector('canvas')).toBeNull();
  });

  it('enables text after a renderer import fails and no 2D surface is available', async () => {
    vi.doMock('../src/renderer/webgl', () => { throw new Error('Chunk unavailable'); });
    const host = document.createElement('div');
    const source = createMockSource();
    source.getPageText = async () => ({ blocks: [{ text: 'Read offline' }] });
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(type => type === 'webgl2' ? {} as WebGL2RenderingContext : null);
    const book = new PaivaBook(host, { source });
    try {
      await vi.waitFor(() => expect(host.querySelector('[data-pb-reflow]')?.textContent).toContain('Read offline'));
      expect(host.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
      book.setTextView(false);
      expect(book.getState().textView).toBe(true);
    } finally {
      book.destroy();
      context.mockRestore();
      vi.doUnmock('../src/renderer/webgl');
    }
  });

  it('draws the current spread in reading order with Canvas2D when WebGL2 is unavailable', async () => {
    const host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { value: 1024 });
    Object.defineProperty(host, 'clientHeight', { value: 768 });
    const drawImage = vi.fn();
    const context = {
      drawImage, clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(function (this: HTMLCanvasElement, type: string) {
        return type === '2d' && this.hasAttribute('data-pb-canvas') ? context : null;
      });
    const source = createMockSource();
    const original = source.renderPage;
    source.renderPage = async (index, options) => {
      const result = await original(index, options);
      (result.surface as HTMLCanvasElement).dataset.index = String(index);
      return result;
    };
    const book = new PaivaBook(host, { source, showCover: true });
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const pages = () => drawImage.mock.calls.map(([surface]) => surface.dataset.index);
    try {
      await new Promise<void>((resolve) => book.on('ready', () => resolve()));
      await frame();
      expect(host.querySelector('[data-pb-renderer="2d"]')).toBeTruthy();
      expect(pages()).toEqual(['0']);
      drawImage.mockClear();
      await book.next();
      await frame();
      expect(pages()).toEqual(['1', '2']);
      expect(drawImage.mock.calls[0]![1]).toBeLessThan(drawImage.mock.calls[1]![1]);
      drawImage.mockClear();
      book.setInteraction({ direction: 'rtl' });
      await frame();
      expect(pages()).toEqual(['2', '1']);
    } finally {
      book.destroy();
      getContext.mockRestore();
    }
    expect(host.querySelector('canvas')).toBeNull();
  });

  it('loads the visible spread, covers and closest neighbours within the cache budget', async () => {
    const source = createMockSource(24);
    const render = vi.spyOn(source, 'renderPage');
    const book = new PaivaBook(document.createElement('div'), {
      source, initialPage: 9, interaction: { mode: 'double' }, showCover: true, textureCacheSize: 8,
    });
    try {
      await new Promise<void>((resolve) => book.on('ready', () => resolve()));
      const calls = render.mock.calls;
      expect(calls.map(([index]) => index).sort((a, b) => a - b)).toEqual([0, 7, 8, 9, 10, 11, 12, 23]);
      expect(calls.filter(([, opts]) => opts.quality === 'full').map(([index]) => index))
        .toEqual([9, 10, 0, 23]);
    } finally {
      book.destroy();
    }
  });

  it('runs plugin render pipeline, sound updates, and branding updates safely', async () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1024 });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    const source = createMockSource(4);
    const beforeSpy = vi.fn((ctx) => {
      if (ctx.pageIndex === 1) ctx.cancel = true;
    });
    const pageChangeSpy = vi.fn();

    const book = new PaivaBook(container, {
      source,
      showCover: true,
      plugins: [
        {
          name: 'drm-test',
          onBeforePageRender: beforeSpy,
          onPageChange: pageChangeSpy,
        },
      ],
    });

    await new Promise((r) => setTimeout(r, 30));

    expect(beforeSpy).toHaveBeenCalled();
    book.setSound({ muted: true, volume: 0.35 });
    expect(book.getState().soundEnabled).toBe(false);
    expect(book.getState().volume).toBe(0.35);

    book.setBranding({
      protection: { disableContextMenu: true, disableTextSelection: true },
      watermark: { enabled: true, content: 'Confidential' },
    });
    expect(container.style.userSelect).toBe('none');

    await book.next();
    expect(pageChangeSpy).toHaveBeenCalledTimes(1);

    book.destroy();
    expect(container.style.userSelect).toBe('');
  });

  it('switches auto mode across singlePageBreakpoint on resize and handles reducedMotion crossfade', async () => {
    const container = document.createElement('div');
    let width = 1024;
    Object.defineProperty(container, 'clientWidth', { get: () => width });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    const modeSpy = vi.fn();
    const book = new PaivaBook(container, {
      source: createMockSource(6),
      interaction: {
        mode: 'auto',
        singlePageBreakpoint: 768,
        reducedMotion: 'always',
      },
    });
    book.on('modeChange', modeSpy);

    await new Promise((r) => setTimeout(r, 25));
    expect(book.getState().mode).toBe('double');
    expect(book.getTheme().preset).toBe('light');
    expect(book.getLocale().nextPage).toBe('Next page');
    expect(book.getSource().getPageCount()).toBe(6);

    width = 500;
    book.resize();
    expect(book.getState().mode).toBe('single');
    expect(modeSpy).toHaveBeenCalledWith({ mode: 'single' });

    await book.goToPage(2, { animate: true });
    expect(book.getState().currentPage).toBe(2);

    book.destroy();
  });

  it('exposes createPlaceholderSource returning valid dimensions', () => {
    const placeholder = createPlaceholderSource({ pageCount: 10, aspectRatio: 0.7 });
    expect(placeholder.getPageCount()).toBe(10);
    expect(placeholder.getPageAspectRatio(0)).toBe(0.7);
  });

  it('syncs dynamic Page 0 aspect ratio after decode, recovers via reload(), manages bookmarks, and supports runtime setters & search', async () => {
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1024 });
    Object.defineProperty(container, 'clientHeight', { value: 768 });

    let initAttempts = 0;
    let page0Ratio = 0.75;

    const dynamicSource: PageSource = {
      init: vi.fn(async () => {
        initAttempts += 1;
        if (initAttempts === 1) {
          throw new Error('Transient network failure');
        }
      }),
      getPageCount: () => 6,
      getPageAspectRatio: (idx) => (idx === 0 ? page0Ratio : 0.75),
      async renderPage(index, opts) {
        if (index === 0) {
          page0Ratio = 1.25;
        }
        const canvas = document.createElement('canvas');
        canvas.width = index === 0 ? 125 : 75;
        canvas.height = 100;
        return {
          surface: canvas,
          width: canvas.width,
          height: canvas.height,
          scale: opts.scale,
          quality: opts.quality,
        };
      },
      searchText: vi.fn(async (q: string) => [{ pageIndex: 2, snippet: `Match for ${q}` }]),
      dispose: vi.fn(),
    };

    const errorSpy = vi.fn();
    const readySpy = vi.fn();
    const bookmarkSpy = vi.fn();

    const book = new PaivaBook(container, { source: dynamicSource });
    book.on('sourceError', errorSpy);
    book.on('ready', readySpy);
    book.on('bookmarkChange', bookmarkSpy);

    await new Promise((r) => setTimeout(r, 25));
    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'init', recoverable: false }),
    );
    expect(readySpy).not.toHaveBeenCalled();

    // Reload recovers and syncs decoded Page 0 aspect ratio (1.25)
    await book.reload();
    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(book.getAspectRatio()).toBeCloseTo(1.25, 4);

    // Bookmark state + events
    book.setBookmark(2);
    expect(book.getState().bookmarkedPage).toBe(2);
    expect(bookmarkSpy).toHaveBeenLastCalledWith({ page: 2 });

    await book.goToPage(2, { animate: false });
    book.toggleBookmark();
    expect(book.getState().bookmarkedPage).toBeNull();
    expect(bookmarkSpy).toHaveBeenLastCalledWith({ page: null });

    // Runtime mutators & search
    book.setPhysics({ damping: 0.9, paperStiffness: 0.25 });
    book.setInteraction({ wheelZoom: true, maxZoom: 4, minZoom: 0.8 });
    expect(book.getZoomLimits()).toEqual({ minZoom: 0.8, maxZoom: 4 });
    book.setStageInset({ top: 10, bottom: 56 });

    const fakeUI = { mount: vi.fn(), update: vi.fn(), destroy: vi.fn() };
    book.setUI(fakeUI);
    expect(fakeUI.mount).toHaveBeenCalledTimes(1);
    book.setUI(false);
    expect(fakeUI.destroy).toHaveBeenCalledTimes(1);

    const hits = await book.search('chapter');
    expect(hits).toEqual([{ pageIndex: 2, snippet: 'Match for chapter' }]);

    book.destroy();
  });
});
