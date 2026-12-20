import type { PageSource } from '@paiva-books/core';
import { StrictMode, act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PaivaBook, usePaivaBook, type PaivaBookRef } from '../src/index';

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

describe('@paiva-books/react', () => {
  it('renders cleanly during SSR with renderToString', () => {
    const source = createMockSource();
    const html = renderToString(<PaivaBook source={source} theme={{ preset: 'dark' }} />);
    expect(html).toContain('data-pb-react-host');
    expect(source.dispose).not.toHaveBeenCalled();
  });

  it('mounts cleanly under React.StrictMode, exposes imperative ref, renders toolbar portal, and disposes on unmount', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);

    const source = createMockSource();
    const bookRef = createRef<PaivaBookRef>();
    const onReady = vi.fn();
    const renderPage = vi.spyOn(source, 'renderPage');
    const onSourceError = vi.fn();

    const root = createRoot(host);
    await act(async () => {
      root.render(
        <StrictMode>
          <PaivaBook
            ref={bookRef}
            source={source}
            theme={{ preset: 'light' }}
            renderToolbar={({ book, state }) => (
              <div data-testid="react-toolbar">
                <span>Pages: {state.pageCount}</span>
                <button type="button" onClick={() => void book.next()}>
                  React Next
                </button>
              </div>
            )}
            onReady={onReady}
            onSourceError={onSourceError}
          />
        </StrictMode>,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(onReady).toHaveBeenCalledTimes(1);
    expect(renderPage).toHaveBeenCalled();
    expect(onSourceError).not.toHaveBeenCalled();
    expect(source.dispose).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="react-toolbar"]')?.textContent).toContain('Pages: 6');

    await act(async () => {
      await bookRef.current?.next();
      bookRef.current?.setTheme({ preset: 'sepia' });
      bookRef.current?.setMaterials({ binding: 'softcover' });
    });

    expect(bookRef.current?.getState()?.currentPage).toBe(1);
    expect(host.querySelector('[data-pb-root]')?.getAttribute('data-pb-theme')).toBe('sepia');

    await act(async () => {
      root.unmount();
    });

    expect(source.dispose).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('keeps the hook source alive through Strict Mode and releases each replaced source once', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const first = createMockSource();
    const second = createMockSource();
    const init = vi.fn(async () => {});
    first.init = init;
    function Reader({ source }: { source: PageSource }) {
      const { containerRef, state } = usePaivaBook({ source });
      return <div ref={containerRef} data-ready={state.ready} />;
    }

    await act(async () => root.render(<StrictMode><Reader source={first} /></StrictMode>));
    expect(init).toHaveBeenCalledTimes(1);
    expect(first.dispose).not.toHaveBeenCalled();
    expect(host.querySelector('[data-ready="true"]')).not.toBeNull();
    await act(async () => root.render(<StrictMode><Reader source={second} /></StrictMode>));
    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(second.dispose).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    expect(second.dispose).toHaveBeenCalledTimes(1);
    host.remove();
  });

  it('reactively updates renderToolbar and ui without remounting CorePaivaBook, and passes book to renderToc and renderThumbnails', async () => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div');
    document.body.appendChild(host);

    const source = createMockSource();
    const bookRef = createRef<PaivaBookRef>();
    const tocBookSpy = vi.fn();
    const thumbsBookSpy = vi.fn();

    const root = createRoot(host);
    await act(async () => {
      root.render(
        <PaivaBook
          ref={bookRef}
          source={source}
          ui={{ toolbar: { items: ['toc', 'thumbnails', 'prev', 'next'] } }}
          renderToc={({ book, items }) => {
            tocBookSpy(book);
            return <div data-testid="custom-toc">TOC ({items.length})</div>;
          }}
          renderThumbnails={({ book, pageCount }) => {
            thumbsBookSpy(book);
            return <div data-testid="custom-thumbs">Thumbs ({pageCount})</div>;
          }}
        />,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const initialInstance = bookRef.current?.getInstance();
    expect(initialInstance).not.toBeNull();
    expect(source.dispose).toHaveBeenCalledTimes(0);

    // Open TOC and thumbnails drawers and confirm book instance is passed to custom renderers
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="Table of contents"]')?.click();
      await new Promise((r) => setTimeout(r, 15));
    });
    expect(host.querySelector('[data-testid="custom-toc"]')?.textContent).toBe('TOC (1)');
    expect(tocBookSpy).toHaveBeenCalledWith(initialInstance);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="Page thumbnails"]')?.click();
      await new Promise((r) => setTimeout(r, 15));
    });
    expect(host.querySelector('[data-testid="custom-thumbs"]')?.textContent).toBe('Thumbs (6)');
    expect(thumbsBookSpy).toHaveBeenCalledWith(initialInstance);

    // Toggle renderToolbar on without unmounting/remounting CorePaivaBook
    await act(async () => {
      root.render(
        <PaivaBook
          ref={bookRef}
          source={source}
          renderToolbar={({ book }) => (
            <button type="button" data-testid="toggled-toolbar" onClick={() => void book.next()}>
              Injected
            </button>
          )}
        />,
      );
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(bookRef.current?.getInstance()).toBe(initialInstance);
    expect(source.dispose).toHaveBeenCalledTimes(0);
    expect(host.querySelector('[data-testid="toggled-toolbar"]')?.textContent).toBe('Injected');

    await act(async () => {
      root.unmount();
    });
    expect(source.dispose).toHaveBeenCalledTimes(1);
    host.remove();
  });
});
