import { describe, expect, it, vi } from 'vitest';
import { PaivaBookElement, definePaivaBookElement } from '../src/element';
import type { PageSource } from '../src/types/source';

function createElementTestSource(): PageSource {
  return {
    getPageCount: () => 4,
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

describe('<paiva-book> Custom Element', () => {
  it('registers <paiva-book>, mounts into Shadow DOM, projects named slots, emits pb-* events, and disposes cleanly', async () => {
    definePaivaBookElement();
    expect(customElements.get('paiva-book')).toBe(PaivaBookElement);

    const el = document.createElement('paiva-book') as PaivaBookElement;
    el.setAttribute('theme', 'dark');
    el.setAttribute('mode', 'single');

    const customToolbar = document.createElement('div');
    customToolbar.setAttribute('slot', 'toolbar');
    customToolbar.textContent = 'Custom Element Toolbar';
    el.appendChild(customToolbar);

    const readySpy = vi.fn();
    const pageSpy = vi.fn();
    el.addEventListener('pb-ready', readySpy);
    el.addEventListener('pb-page-change', pageSpy);

    const source = createElementTestSource();
    el.source = source;
    document.body.appendChild(el);

    await new Promise((r) => setTimeout(r, 30));

    expect(el.shadowRoot).not.toBeNull();
    const stage = el.shadowRoot?.querySelector('[part="stage"]');
    expect(stage?.getAttribute('data-pb-theme')).toBe('dark');

    // Named <slot name="toolbar"> projected into DefaultReaderUI toolbar host
    const slotEl = el.shadowRoot?.querySelector('slot[name="toolbar"]');
    expect(slotEl).not.toBeNull();

    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(el.getState()?.mode).toBe('single');

    // Attribute updates sync to instance
    el.setAttribute('page', '2');
    expect(el.getState()?.currentPage).toBe(2);
    expect(pageSpy).toHaveBeenCalled();

    el.setAttribute('theme', 'sepia');
    expect(stage?.getAttribute('data-pb-theme')).toBe('sepia');

    el.remove();
    expect(el.instance).toBeNull();
    expect(source.dispose).toHaveBeenCalledTimes(1);
  });

  it('retains the live source across option and cover changes until replacement or removal', async () => {
    definePaivaBookElement();
    const el = document.createElement('paiva-book') as PaivaBookElement;
    const source = createElementTestSource();
    const next = createElementTestSource();
    const ready = vi.fn();
    el.addEventListener('pb-ready', ready);
    el.source = source;
    document.body.append(el);
    try {
      await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
      const first = el.instance;
      el.source = source;
      expect(el.instance).toBe(first);
      el.setAttribute('show-cover', 'false');
      await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
      expect(el.getState()?.visiblePages).toEqual([0, 1]);
      el.options = { initialPage: 2 };
      await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(3));
      expect(el.getState()?.visiblePages).toEqual([2, 3]);
      expect(source.dispose).not.toHaveBeenCalled();
      el.source = next;
      await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(4));
      expect(source.dispose).toHaveBeenCalledTimes(1);
      expect(next.dispose).not.toHaveBeenCalled();
    } finally {
      el.remove();
    }
    expect(next.dispose).toHaveBeenCalledTimes(1);
  });

  it('creates one source per connection and never reuses a disposed direct source', () => {
    const el = document.createElement('paiva-book') as PaivaBookElement;
    const factory = vi.fn(createElementTestSource);
    el.sourceFactory = factory;
    expect(factory).not.toHaveBeenCalled();
    document.body.append(el);
    const first = el.source!;
    const book = el.instance;
    el.connectedMoveCallback();
    expect(el.instance).toBe(book);
    el.options = { initialPage: 1 };
    expect(factory).toHaveBeenCalledTimes(1);
    expect(first.dispose).not.toHaveBeenCalled();
    el.remove();
    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(el.source).toBeNull();

    document.body.append(el);
    const second = el.source!;
    expect(second).not.toBe(first);
    expect(el.instance?.getSource()).toBe(second);
    const direct = createElementTestSource();
    el.source = direct;
    expect(second.dispose).toHaveBeenCalledTimes(1);
    expect(el.sourceFactory).toBeNull();
    el.remove();
    document.body.append(el);
    expect(el.instance).toBeNull();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(direct.dispose).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('propagates book-title attribute and updates UI when named slots change dynamically without recreating source', async () => {
    definePaivaBookElement();

    const el = document.createElement('paiva-book') as PaivaBookElement;
    el.setAttribute('book-title', 'Edition I');
    const source = createElementTestSource();
    el.source = source;

    // happy-dom 17 holds its MutationObserver listener only through a WeakRef.
    // Keep callbacks alive during this test without replacing the observer or its delivery.
    class RetainedRef<T extends object> extends WeakRef<T> {
      constructor(readonly referent: T) { super(referent); }
    }
    vi.stubGlobal('WeakRef', RetainedRef);
    try {
      document.body.appendChild(el);
    } finally {
      vi.unstubAllGlobals();
    }

    await new Promise((r) => setTimeout(r, 30));

    expect(el.instance?.getBranding().title).toBe('Edition I');
    el.setAttribute('book-title', 'Edition II');
    expect(el.instance?.getBranding().title).toBe('Edition II');

    const initialInstance = el.instance;
    const toolbarSlotNode = document.createElement('div');
    toolbarSlotNode.setAttribute('slot', 'toolbar');
    toolbarSlotNode.textContent = 'Injected Toolbar';
    el.appendChild(toolbarSlotNode);

    await vi.waitFor(() => {
      expect(el.shadowRoot?.querySelector('slot[name="toolbar"]')).toBeInstanceOf(HTMLSlotElement);
    });

    expect(el.instance).toBe(initialInstance);
    expect(source.dispose).not.toHaveBeenCalled();

    toolbarSlotNode.remove();
    await vi.waitFor(() => {
      expect(el.shadowRoot?.querySelector('slot[name="toolbar"]')).toBeNull();
    });
    expect(el.instance).toBe(initialInstance);
    expect(source.dispose).not.toHaveBeenCalled();

    el.remove();
    expect(source.dispose).toHaveBeenCalledTimes(1);
  });
});
