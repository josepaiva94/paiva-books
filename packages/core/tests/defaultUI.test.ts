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
});
