import type { PageSource } from '@paiva-books/core';
import { StrictMode, act, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PaivaBook, type PaivaBookRef } from '../src/index';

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
          />
        </StrictMode>,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(onReady).toHaveBeenCalled();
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

    // StrictMode runs mount -> cleanup -> mount, plus final unmount = 2 disposes
    expect(source.dispose).toHaveBeenCalledTimes(2);
    host.remove();
  });
});
