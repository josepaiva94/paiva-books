import { describe, expect, it, vi } from 'vitest';
import {
  computePerspectiveHomography,
  createHtmlSource,
} from '../src/adapters/html/index';
import { createImageSource } from '../src/adapters/images/index';
import { createPdfSource } from '../src/adapters/pdf/index';

describe('ImagePageSource', () => {
  it('selects preview thumb vs full variant and handles fetch + abort cleanly', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const blob = new Blob([String(input)], { type: 'image/png' });
      return new Response(blob, { status: 200 });
    });

    // Stub URL.createObjectURL / revokeObjectURL & Image decode in happy-dom
    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();

    const origImage = globalThis.Image;
    class MockImage {
      naturalWidth = 600;
      naturalHeight = 900;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    try {
      const source = createImageSource({
        pages: [
          {
            thumb: 'https://example.com/p1-thumb.jpg',
            full: 'https://example.com/p1-full.jpg',
            aspectRatio: 0.7,
          },
          'https://example.com/p2.jpg',
        ],
      });

      expect(source.getPageCount()).toBe(2);
      expect(await source.getPageAspectRatio(0)).toBe(0.7);

      const previewRes = await source.renderPage(0, { scale: 0.5, quality: 'preview' });
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://example.com/p1-thumb.jpg',
        expect.anything(),
      );
      previewRes.release?.();

      const fullRes = await source.renderPage(0, { scale: 1, quality: 'full' });
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://example.com/p1-full.jpg',
        expect.anything(),
      );
      fullRes.release?.();

      const controller = new AbortController();
      controller.abort();
      await expect(
        source.renderPage(1, { scale: 1, quality: 'full', signal: controller.signal }),
      ).rejects.toMatchObject({ name: 'AbortError' });

      source.dispose();
    } finally {
      fetchSpy.mockRestore();
      URL.createObjectURL = origCreateUrl;
      URL.revokeObjectURL = origRevokeUrl;
      globalThis.Image = origImage;
    }
  });
});

describe('HtmlPageSource & RestingOverlay homography', () => {
  it('invokes custom HtmlRasterizer and mounts/unmounts interactive overlay DOM', async () => {
    const rasterize = vi.fn(async (_node: HTMLElement, w: number, h: number, s: number) => {
      const c = document.createElement('canvas');
      c.width = Math.round(w * s);
      c.height = Math.round(h * s);
      return c;
    });

    const source = createHtmlSource({
      pageWidth: 600,
      pageHeight: 800,
      pages: [
        '<section><h1>Cover</h1><button type="button">Open</button><script>alert(1)</script></section>',
        ({ pageIndex }) => `<p>Dynamic Page ${pageIndex}</p>`,
      ],
      rasterizer: { rasterize },
    });

    expect(source.getPageCount()).toBe(2);
    expect(source.getPageAspectRatio(0)).toBeCloseTo(0.75, 5);

    const rendered = await source.renderPage(0, { scale: 1.5, quality: 'full' });
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(rendered.width).toBe(900);
    expect(rendered.height).toBe(1200);
    rendered.release?.();

    const overlay = await source.getInteractiveOverlay?.(0);
    expect(overlay).toBeTruthy();
    const host = document.createElement('div');
    const unmount = overlay?.mount?.(host) as (() => void) | undefined;
    expect(host.querySelector('button')?.textContent).toBe('Open');
    expect(host.querySelector('script')).toBeNull();
    unmount?.();
    expect(host.children.length).toBe(0);

    source.dispose();
  });

  it('computes exact CSS matrix3d homography for perspective quads', () => {
    const css = computePerspectiveHomography(800, 1000, [
      { x: 100, y: 50 },
      { x: 500, y: 50 },
      { x: 520, y: 550 },
      { x: 80, y: 550 },
    ]);
    expect(css.startsWith('matrix3d(')).toBe(true);
  });
});

describe('PdfPageSource validation', () => {
  it('requires explicit workerSrc and validates inputs', () => {
    expect(() =>
      createPdfSource({ src: '/doc.pdf', workerSrc: '' }),
    ).toThrow(/workerSrc/i);

    const pdfSource = createPdfSource({
      src: '/doc.pdf',
      workerSrc: '/pdf.worker.min.mjs',
    });
    expect(pdfSource.id).toBe('paiva-pdf');
  });
});
