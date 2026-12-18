import { describe, expect, it, vi } from 'vitest';
import { PaivaBook, createPlaceholderSource } from '../src/index';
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
});
