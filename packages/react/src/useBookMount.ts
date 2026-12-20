import type { PageSource } from '@paiva-books/core';
import { useEffect } from 'react';

/** Skip React's synchronous Strict Mode probe before taking ownership of a source. */
export function useBookMount(source: PageSource, mount: () => (() => void) | undefined): void {
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;
    queueMicrotask(() => {
      if (!cancelled) destroy = mount();
    });
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [source]);
}
