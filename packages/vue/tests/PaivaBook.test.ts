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
});
