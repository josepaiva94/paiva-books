import { describe, expect, it, vi } from 'vitest';
import { Vector2 } from 'three';
import { createPageCurlUniforms, setPageMaps } from '../src/renderer/shaders/pageCurl.glsl';
import { TextureCache, isAbortError } from '../src/engine/TextureCache';
import type { PageRenderResult } from '../src/types/source';

function makeRenderResult(
  scale: number,
  quality: 'preview' | 'full',
  release = vi.fn(),
): PageRenderResult {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  return {
    surface: canvas,
    width: 64,
    height: 64,
    scale,
    quality,
    release,
  };
}

describe('TextureCache', () => {
  it('evicts least-recently-used unpinned entries while protecting pinned pages', async () => {
    const cache = new TextureCache(3);
    const release0 = vi.fn();
    const release1 = vi.fn();
    const release2 = vi.fn();
    const release3 = vi.fn();

    cache.setPinnedPages([0]);

    await cache.ensurePage(0, 1, 'full', async () => makeRenderResult(1, 'full', release0));
    await cache.ensurePage(1, 1, 'full', async () => makeRenderResult(1, 'full', release1));
    await cache.ensurePage(2, 1, 'full', async () => makeRenderResult(1, 'full', release2));

    // Touch page 1 so page 2 becomes LRU unpinned
    cache.get(1);

    const evicted: number[] = [];
    await cache.ensurePage(3, 1, 'full', async () => makeRenderResult(1, 'full', release3), {
      onEvict: (idx) => evicted.push(idx),
    });

    expect(evicted).toEqual([2]);
    expect(release2).toHaveBeenCalledTimes(1);
    expect(release0).not.toHaveBeenCalled();
    expect(cache.get(0)).toBeDefined();
    expect(cache.get(1)).toBeDefined();
    expect(cache.get(3)).toBeDefined();
    expect(cache.getSize()).toBe(3);

    cache.dispose();
    expect(release0).toHaveBeenCalledTimes(1);
    expect(release1).toHaveBeenCalledTimes(1);
    expect(release3).toHaveBeenCalledTimes(1);
  });

  it('never returns a released texture and trims temporary pins after landing', async () => {
    const cache = new TextureCache(2);
    const release = vi.fn();
    const evict = vi.fn();
    cache.setPinnedPages([0, 1]);
    const render = async () => makeRenderResult(1, 'full');
    const first = await cache.ensurePage(0, 1, 'full', render);
    await cache.ensurePage(1, 1, 'full', render);
    const overflow = await cache.ensurePage(2, 1, 'preview', async () =>
      makeRenderResult(1, 'preview', release),
    );
    expect(overflow).toBeNull();
    expect(release).toHaveBeenCalledOnce();
    expect(cache.isCurrent(0, first!)).toBe(true);
    cache.setPinnedPages([0, 1, 2]);
    await cache.ensurePage(2, 1, 'full', render);
    expect(cache.getSize()).toBe(3);
    cache.setPinnedPages([1, 2], evict);
    expect(evict).toHaveBeenCalledWith(0);
    expect(cache.getSize()).toBe(2);
    expect(cache.isCurrent(0, first!)).toBe(false);
    cache.dispose();
  });

  it('keeps bitmap and canvas pages upright on either side of a sheet without copying', async () => {
    class Bitmap {}
    vi.stubGlobal('ImageBitmap', Bitmap);
    const cache = new TextureCache();
    try {
      const surface = new Bitmap() as ImageBitmap;
      const bitmap = await cache.ensurePage(0, 1, 'full', async () => ({
        ...makeRenderResult(1, 'full'), surface,
      }));
      const canvas = await cache.ensurePage(1, 1, 'full', async () => makeRenderResult(1, 'full'));
      expect(bitmap!.image).toBe(surface);
      const uniforms = createPageCurlUniforms(1, 1.4);
      setPageMaps(uniforms, bitmap, canvas);
      const top = new Vector2(0.75, 1);
      expect(top.clone().applyMatrix3(uniforms.uFrontTransform.value).y).toBe(0);
      expect(top.clone().applyMatrix3(uniforms.uBackTransform.value).y).toBe(1);
      setPageMaps(uniforms, canvas, bitmap);
      expect(top.clone().applyMatrix3(uniforms.uFrontTransform.value).y).toBe(1);
      expect(top.clone().applyMatrix3(uniforms.uBackTransform.value).y).toBe(0);
      setPageMaps(uniforms, null);
      expect(top.clone().applyMatrix3(uniforms.uBackTransform.value).y).toBe(1);
    } finally {
      cache.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('upgrades preview cache entries to full and higher zoomed scales', async () => {
    const cache = new TextureCache(4);
    const releasePreview = vi.fn();
    const releaseFull = vi.fn();

    await cache.ensurePage(1, 0.5, 'preview', async () =>
      makeRenderResult(0.5, 'preview', releasePreview),
    );
    expect(cache.needsRender(1, 0.5, 'preview')).toBe(false);
    expect(cache.needsRender(1, 1, 'full')).toBe(true);

    await cache.ensurePage(1, 1, 'full', async () =>
      makeRenderResult(1, 'full', releaseFull),
    );
    expect(releasePreview).toHaveBeenCalledTimes(1);
    expect(cache.needsRender(1, 1.1, 'full')).toBe(false);
    expect(cache.needsRender(1, 2.0, 'full')).toBe(true);

    cache.dispose();
    expect(releaseFull).toHaveBeenCalledTimes(1);
  });

  it('aborts in-flight renders outside the active window cleanly', async () => {
    const cache = new TextureCache(4);
    let capturedSignal: AbortSignal | undefined;

    const pending = cache.ensurePage(
      9,
      1,
      'full',
      (signal) =>
        new Promise((resolve) => {
          capturedSignal = signal;
          signal.addEventListener('abort', () => resolve(null));
        }),
    );

    cache.abortOutsideWindow(new Set([0, 1, 2]));
    expect(capturedSignal?.aborted).toBe(true);
    expect(await pending).toBeNull();
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);

    cache.dispose();
  });
});
