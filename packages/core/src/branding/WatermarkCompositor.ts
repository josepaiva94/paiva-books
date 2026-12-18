import type { WatermarkOptions } from '../types/branding';
import type { PageImageBuffer } from '../types/source';

export function ensureWritableCanvas(
  surface: PageImageBuffer,
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; copied: boolean } {
  if (typeof HTMLCanvasElement !== 'undefined' && surface instanceof HTMLCanvasElement) {
    const ctx = surface.getContext('2d');
    if (ctx) {
      return { canvas: surface, ctx, copied: false };
    }
  }

  if (typeof document === 'undefined') {
    throw new Error('Cannot create writable canvas without DOM document.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }
  ctx.drawImage(surface as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx, copied: true };
}

export class WatermarkCompositor {
  private options?: WatermarkOptions;
  private readonly imageCache = new Map<string, Promise<HTMLImageElement | null>>();

  constructor(options?: WatermarkOptions) {
    this.options = options;
  }

  update(options?: WatermarkOptions): void {
    this.options = options;
  }

  isEnabled(): boolean {
    return Boolean(this.options?.enabled);
  }

  isActiveForPage(pageIndex: number, totalPages: number): boolean {
    if (!this.options?.enabled) return false;
    const excludeCovers = this.options.excludeCovers ?? true;
    if (excludeCovers) {
      if (pageIndex === 0) return false;
      if (totalPages >= 2 && totalPages % 2 === 0 && pageIndex === totalPages - 1) {
        return false;
      }
    }
    return true;
  }

  async apply(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    pageIndex: number,
    totalPages: number,
  ): Promise<void> {
    if (!this.isActiveForPage(pageIndex, totalPages) || !this.options) return;

    const opts = this.options;
    const rawContent =
      typeof opts.content === 'function' ? opts.content(pageIndex) : opts.content;
    if (!rawContent) return;

    const type = opts.type ?? 'text';
    const opacity = Math.min(1, Math.max(0, opts.opacity ?? 0.12));
    const angleRad = ((opts.rotationDeg ?? -32) * Math.PI) / 180;
    const scale = Math.max(0.1, opts.scale ?? 1);
    const tiled = opts.tiled ?? true;

    let imageElement: HTMLImageElement | null = null;
    if (type === 'image' || type === 'svg') {
      const src =
        type === 'svg' && rawContent.trim().startsWith('<')
          ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawContent)}`
          : rawContent;
      imageElement = await this.loadImage(src);
    }

    ctx.save();
    ctx.globalAlpha = opacity;

    const w = canvas.width;
    const h = canvas.height;
    const fontSize = Math.round(Math.max(14, w * 0.042 * scale));
    ctx.font = opts.font ?? `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = opts.color ?? 'rgba(15, 23, 42, 0.72)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawMark = (cx: number, cy: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angleRad);
      if (imageElement) {
        const targetW = w * 0.24 * scale;
        const aspect =
          imageElement.naturalWidth > 0 && imageElement.naturalHeight > 0
            ? imageElement.naturalWidth / imageElement.naturalHeight
            : 1;
        const targetH = targetW / aspect;
        ctx.drawImage(imageElement, -targetW / 2, -targetH / 2, targetW, targetH);
      } else {
        ctx.fillText(rawContent, 0, 0);
      }
      ctx.restore();
    };

    if (!tiled) {
      drawMark(w / 2, h / 2);
    } else {
      const gapRatio = Math.min(0.8, Math.max(0.15, opts.tileGap ?? 0.34));
      const stepX = Math.max(90, w * gapRatio);
      const stepY = Math.max(90, h * gapRatio * 0.85);
      for (let y = -h * 0.2; y <= h * 1.2; y += stepY) {
        const rowOffset = Math.round(y / stepY) % 2 === 0 ? 0 : stepX * 0.5;
        for (let x = -w * 0.2; x <= w * 1.2; x += stepX) {
          drawMark(x + rowOffset, y);
        }
      }
    }

    ctx.restore();
  }

  private loadImage(src: string): Promise<HTMLImageElement | null> {
    const cached = this.imageCache.get(src);
    if (cached) return cached;

    if (typeof Image === 'undefined') {
      return Promise.resolve(null);
    }

    const promise = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });

    this.imageCache.set(src, promise);
    return promise;
  }

  dispose(): void {
    this.imageCache.clear();
  }
}
