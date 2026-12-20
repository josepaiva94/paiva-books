import * as THREE from 'three';
import type { PageRenderQuality, PageRenderResult } from '../types/source';

export interface TextureCacheEntry {
  pageIndex: number;
  texture: THREE.Texture;
  scale: number;
  quality: PageRenderQuality;
  lastUsed: number;
  release?: () => void;
}

interface InFlightRender {
  controller: AbortController;
  quality: PageRenderQuality;
  scale: number;
  promise: Promise<THREE.Texture | null>;
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'AbortError' || name === 'RenderingCancelledException';
}

export class TextureCache {
  private readonly entries = new Map<number, TextureCacheEntry>();
  private readonly pinnedPages = new Set<number>();
  private readonly inFlight = new Map<number, InFlightRender>();
  private readonly maxSize: number;
  private touchTick = 0;
  private disposed = false;

  constructor(maxSize = 8) {
    this.maxSize = Math.max(2, Math.floor(maxSize));
  }

  getSize(): number {
    return this.entries.size;
  }

  getMaxSize(): number {
    return this.maxSize;
  }

  setPinnedPages(pages: Iterable<number>, onEvict?: (pageIndex: number) => void): void {
    this.pinnedPages.clear();
    for (const p of pages) {
      this.pinnedPages.add(p);
    }
    // Both sides of a turn may temporarily need more than the cache budget.
    this.evictIfNeeded(onEvict);
  }

  isCurrent(pageIndex: number, texture: THREE.Texture): boolean {
    return this.entries.get(pageIndex)?.texture === texture;
  }

  get(pageIndex: number): TextureCacheEntry | undefined {
    const entry = this.entries.get(pageIndex);
    if (!entry) return undefined;
    entry.lastUsed = ++this.touchTick;
    return entry;
  }

  needsRender(
    pageIndex: number,
    targetScale: number,
    quality: PageRenderQuality,
  ): boolean {
    const entry = this.entries.get(pageIndex);
    if (!entry) return true;
    if (entry.quality === 'preview' && quality === 'full') return true;
    if (quality === 'full' && targetScale > entry.scale * 1.25) return true;
    return false;
  }

  abortOutsideWindow(keepPages: Set<number>): void {
    for (const [pageIndex, flight] of this.inFlight.entries()) {
      if (!keepPages.has(pageIndex)) {
        flight.controller.abort();
        this.inFlight.delete(pageIndex);
      }
    }
  }

  async ensurePage(
    pageIndex: number,
    targetScale: number,
    quality: PageRenderQuality,
    renderer: (signal: AbortSignal) => Promise<PageRenderResult | null>,
    options?: {
      anisotropy?: number;
      onEvict?: (evictedPageIndex: number) => void;
    },
  ): Promise<THREE.Texture | null> {
    if (this.disposed) return null;

    const existing = this.get(pageIndex);
    if (existing && !this.needsRender(pageIndex, targetScale, quality)) {
      return existing.texture;
    }

    const activeFlight = this.inFlight.get(pageIndex);
    if (activeFlight) {
      const sameOrBetter =
        (activeFlight.quality === 'full' && quality === 'preview') ||
        (activeFlight.quality === quality && activeFlight.scale >= targetScale * 0.95);
      if (sameOrBetter) {
        return activeFlight.promise;
      }
      // Supersede lower-quality in-flight render
      activeFlight.controller.abort();
      this.inFlight.delete(pageIndex);
    }

    const controller = new AbortController();
    const promise = (async (): Promise<THREE.Texture | null> => {
      try {
        const result = await renderer(controller.signal);
        if (!result || controller.signal.aborted || this.disposed) {
          result?.release?.();
          return null;
        }

        const texture = new THREE.Texture(result.surface as TexImageSource);
        // WebGL ignores UNPACK_FLIP_Y_WEBGL for ImageBitmap. Apply the same
        // orientation in UV space without copying pixels or changing thumbnails.
        if (typeof ImageBitmap !== 'undefined' && result.surface instanceof ImageBitmap) {
          texture.flipY = false;
          texture.repeat.y = -1;
          texture.offset.y = 1;
          texture.updateMatrix();
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = options?.anisotropy ?? 1;
        texture.needsUpdate = true;

        const prev = this.entries.get(pageIndex);
        if (prev) {
          prev.texture.dispose();
          prev.release?.();
        }

        this.entries.set(pageIndex, {
          pageIndex,
          texture,
          scale: result.scale,
          quality: result.quality,
          lastUsed: ++this.touchTick,
          release: result.release,
        });

        this.evictIfNeeded(options?.onEvict);
        return this.isCurrent(pageIndex, texture) ? texture : null;
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || this.disposed) {
          return null;
        }
        throw err;
      } finally {
        const currentFlight = this.inFlight.get(pageIndex);
        if (currentFlight?.controller === controller) {
          this.inFlight.delete(pageIndex);
        }
      }
    })();

    this.inFlight.set(pageIndex, {
      controller,
      quality,
      scale: targetScale,
      promise,
    });

    return promise;
  }

  private evictIfNeeded(onEvict?: (evictedPageIndex: number) => void): void {
    while (this.entries.size > this.maxSize) {
      let oldestUnpinned: TextureCacheEntry | null = null;
      for (const entry of this.entries.values()) {
        if (this.pinnedPages.has(entry.pageIndex)) continue;
        if (!oldestUnpinned || entry.lastUsed < oldestUnpinned.lastUsed) {
          oldestUnpinned = entry;
        }
      }
      if (!oldestUnpinned) {
        break;
      }
      this.entries.delete(oldestUnpinned.pageIndex);
      oldestUnpinned.texture.dispose();
      oldestUnpinned.release?.();
      onEvict?.(oldestUnpinned.pageIndex);
    }
  }

  invalidateAll(): void {
    for (const flight of this.inFlight.values()) {
      flight.controller.abort();
    }
    this.inFlight.clear();

    for (const entry of this.entries.values()) {
      entry.texture.dispose();
      entry.release?.();
    }
    this.entries.clear();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.invalidateAll();
    this.pinnedPages.clear();
  }
}
