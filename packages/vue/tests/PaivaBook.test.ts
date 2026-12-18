import type { PageSource } from '@paiva-books/core';
import { createApp, defineComponent, h, nextTick, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import { PaivaBook } from '../src/index';

function createMockSource(): PageSource & { dispose: ReturnType<typeof vi.fn> } {
  return {
    getPageCount: () => 6,
    getPageAspectRatio: () => 0.75,
    async renderPage(_index, opts) {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 85;
      return {
        surface: canvas,
        width: 64,
        height: 85,
        scale: opts.scale,
        quality: opts.quality,
      };
    },
    dispose: vi.fn(),
    async getOutline() {
      return [{ id: 'ch1', title: 'Chapter 1', pageIndex: 1 }];
    },
  };
}

describe('@paiva-books/vue', () => {
  it('renders cleanly during SSR with renderToString', async () => {
    const source = createMockSource();
    const app = createApp({
      render: () => h(PaivaBook, { source, theme: { preset: 'dark' } }),
    });
    const html = await renderToString(app);
    expect(html).toContain('data-pb-vue-host');
    expect(source.dispose).not.toHaveBeenCalled();
  });

  it('supports v-model:page, named Teleport toolbar slot, exposed methods, and disposes on unmount', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const source = createMockSource();
    const page = ref(0);
    const bookRef = ref<InstanceType<typeof PaivaBook> | null>(null);
    const onReady = vi.fn();

    const Wrapper = defineComponent({
      setup() {
        return () =>
          h(
            PaivaBook,
            {
              ref: bookRef,
              source,
              page: page.value,
              'onUpdate:page': (val: number) => {
                page.value = val;
              },
              onReady,
            },
            {
              toolbar: ({ state }: { state: { pageCount: number } }) =>
                h('div', { 'data-testid': 'vue-toolbar' }, `Vue Pages: ${state.pageCount}`),
            },
          );
      },
    });

    const app = createApp(Wrapper);
    app.mount(host);

    await new Promise((r) => setTimeout(r, 30));
    await nextTick();

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-testid="vue-toolbar"]')?.textContent).toBe('Vue Pages: 6');

    await bookRef.value?.next();
    await nextTick();
    expect(page.value).toBe(1);

    bookRef.value?.setMaterials({ binding: 'softcover' });
    bookRef.value?.setTheme({ preset: 'dark' });
    expect(host.querySelector('[data-pb-root]')?.getAttribute('data-pb-theme')).toBe('dark');

    app.unmount();
    expect(source.dispose).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('reactively updates slots/ui without remounting and passes book to #toc and #thumbnails slots', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const source = createMockSource();
    const bookRef = ref<InstanceType<typeof PaivaBook> | null>(null);
    const showCustomToolbar = ref(false);
    const tocBookSpy = vi.fn();
    const thumbsBookSpy = vi.fn();

    const Wrapper = defineComponent({
      setup() {
        return () => {
          const slots: Record<string, (ctx: any) => unknown> = {
            toc: ({ book, items }) => {
              tocBookSpy(book);
              return h('div', { 'data-testid': 'vue-toc' }, `TOC (${items.length})`);
            },
            thumbnails: ({ book, pageCount }) => {
              thumbsBookSpy(book);
              return h('div', { 'data-testid': 'vue-thumbs' }, `Thumbs (${pageCount})`);
            },
          };
          if (showCustomToolbar.value) {
            slots.toolbar = () => h('div', { 'data-testid': 'vue-dynamic-toolbar' }, 'Dynamic');
          }
          return h(
            PaivaBook,
            {
              ref: bookRef,
              source,
              ui: { toolbar: { items: ['toc', 'thumbnails', 'prev', 'next'] } },
            },
            slots,
          );
        };
      },
    });

    const app = createApp(Wrapper);
    app.mount(host);
    await new Promise((r) => setTimeout(r, 30));
    await nextTick();

    const initialInstance = bookRef.value?.getInstance();
    expect(initialInstance).not.toBeNull();
    expect(source.dispose).toHaveBeenCalledTimes(0);

    host.querySelector<HTMLButtonElement>('button[aria-label="Table of contents"]')?.click();
    await new Promise((r) => setTimeout(r, 15));
    await nextTick();
    expect(host.querySelector('[data-testid="vue-toc"]')?.textContent).toBe('TOC (1)');
    expect(tocBookSpy).toHaveBeenCalledWith(initialInstance);

    host.querySelector<HTMLButtonElement>('button[aria-label="Page thumbnails"]')?.click();
    await new Promise((r) => setTimeout(r, 15));
    await nextTick();
    expect(host.querySelector('[data-testid="vue-thumbs"]')?.textContent).toBe('Thumbs (6)');
    expect(thumbsBookSpy).toHaveBeenCalledWith(initialInstance);

    // Toggle #toolbar slot dynamically without remounting CorePaivaBook
    showCustomToolbar.value = true;
    await nextTick();
    await new Promise((r) => setTimeout(r, 20));
    await nextTick();

    expect(bookRef.value?.getInstance()).toBe(initialInstance);
    expect(source.dispose).toHaveBeenCalledTimes(0);
    expect(host.querySelector('[data-testid="vue-dynamic-toolbar"]')?.textContent).toBe('Dynamic');

    app.unmount();
    expect(source.dispose).toHaveBeenCalledTimes(1);
    host.remove();
  });
});
