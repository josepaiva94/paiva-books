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
            alt: 'The orchard',
          },
          'https://example.com/p2.jpg',
        ],
      });

      expect(source.getPageCount()).toBe(2);
      expect(source.getPageAlt?.(0)).toBe('The orchard');
      expect(source.getPageAlt?.(1)).toBeUndefined();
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

  it('decodes SVG data URLs, SVG blobs, and createImageBitmap failures cleanly via HTMLImageElement + canvas rasterization', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const origCreateBitmap = globalThis.createImageBitmap;
    const createBitmapSpy = vi.fn(async () => {
      throw new DOMException('The source image could not be decoded.', 'EncodingError');
    });
    globalThis.createImageBitmap = createBitmapSpy as unknown as typeof createImageBitmap;

    const origCreateUrl = URL.createObjectURL;
    const origRevokeUrl = URL.revokeObjectURL;
    const createUrlSpy = vi.fn(() => 'blob:svg-fallback');
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = createUrlSpy;
    URL.revokeObjectURL = revokeUrlSpy;

    const origImage = globalThis.Image;
    class MockSvgImage {
      naturalWidth = 800;
      naturalHeight = 1120;
      width = 800;
      height = 1120;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockSvgImage as unknown as typeof Image;

    const drawImageSpy = vi.fn();
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => ({ drawImage: drawImageSpy }) as unknown as CanvasRenderingContext2D);

    try {
      const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1120"></svg>',
      )}`;
      const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], {
        type: 'image/svg+xml',
      });
      const genericBlob = new Blob(['fake-bytes'], { type: 'application/octet-stream' });

      const source = createImageSource({
        pages: [svgDataUrl, svgBlob, genericBlob],
      });

      // 1. SVG data URL bypasses fetch & createImageBitmap and rasterizes onto scaled canvas
      const svgRes = await source.renderPage(0, { scale: 1.5, quality: 'full' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(createBitmapSpy).not.toHaveBeenCalled();
      expect(svgRes.surface).toBeInstanceOf(HTMLCanvasElement);
      expect(svgRes.width).toBe(1200);
      expect(svgRes.height).toBe(1680);
      expect(drawImageSpy).toHaveBeenCalledTimes(1);
      svgRes.release?.();

      // 2. SVG Blob skips createImageBitmap, revokes object URL, and rasterizes cleanly
      const svgBlobRes = await source.renderPage(1, { scale: 0.5, quality: 'preview' });
      expect(createBitmapSpy).not.toHaveBeenCalled();
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:svg-fallback');
      expect(svgBlobRes.width).toBe(400);
      expect(svgBlobRes.height).toBe(560);
      svgBlobRes.release?.();

      // 3. Non-SVG blob where createImageBitmap throws EncodingError falls back to <img> + canvas
      const fallbackRes = await source.renderPage(2, { scale: 1, quality: 'full' });
      expect(createBitmapSpy).toHaveBeenCalledTimes(1);
      expect(fallbackRes.surface).toBeInstanceOf(HTMLCanvasElement);
      expect(fallbackRes.width).toBe(800);
      expect(fallbackRes.height).toBe(1120);
      fallbackRes.release?.();

      source.dispose();
    } finally {
      getCtxSpy.mockRestore();
      fetchSpy.mockRestore();
      globalThis.createImageBitmap = origCreateBitmap;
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

  it('normalizes HTML5 void tags and sanitizes HTMLElement inputs into XHTML foreignObject SVG and injects stylesheets into overlays', async () => {
    const capturedSvgs: string[] = [];
    const origImage = globalThis.Image;
    class CapturingImage {
      naturalWidth = 400;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(val: string) {
        if (val.startsWith('data:image/svg+xml')) {
          const comma = val.indexOf(',');
          capturedSvgs.push(decodeURIComponent(val.slice(comma + 1)));
        }
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = CapturingImage as unknown as typeof Image;

    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(
        () => ({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
      );

    const maliciousEl = document.createElement('section');
    maliciousEl.setAttribute('onclick', 'alert(1)');
    maliciousEl.innerHTML = '<p>El Page</p><br><script>window.__bad=1</script>';

    try {
      const source = createHtmlSource({
        pageWidth: 400,
        pageHeight: 600,
        stylesheets: ['.card { color: red; }'],
        pages: ['<div class="card">Hello<br><hr><input type="text"></div>', maliciousEl],
      });

      const res0 = await source.renderPage(0, { scale: 1, quality: 'full' });
      res0.release?.();
      const res1 = await source.renderPage(1, { scale: 1, quality: 'full' });
      res1.release?.();

      expect(capturedSvgs.length).toBe(2);
      expect(capturedSvgs[0]).toContain('<br />');
      expect(capturedSvgs[0]).toContain('<hr />');
      expect(capturedSvgs[0]).toContain('type="text" />');
      expect(capturedSvgs[0]).toContain('.card { color: red; }');
      expect(capturedSvgs[1]).toContain('El Page');
      expect(capturedSvgs[1]).not.toContain('<script');
      expect(capturedSvgs[1]).not.toContain('onclick=');

      const overlay = await source.getInteractiveOverlay?.(0);
      const host = document.createElement('div');
      const unmount = overlay?.mount?.(host) as (() => void) | undefined;
      expect(host.querySelector('style')?.textContent).toContain('.card { color: red; }');
      unmount?.();

      source.dispose();
    } finally {
      getCtxSpy.mockRestore();
      globalThis.Image = origImage;
    }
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
  it('loads PDF.js on demand, shares initialization, and cancels an unfinished document', async () => {
    let rejectLoad!: (error: Error) => void;
    const promise = new Promise((_, reject) => { rejectLoad = reject; });
    const destroy = vi.fn(async () => rejectLoad(new Error('Loading cancelled')));
    const getDocument = vi.fn(() => ({ promise, destroy }));
    const loadModule = vi.fn(() => ({ GlobalWorkerOptions: {}, getDocument }));
    vi.doMock('pdfjs-dist', loadModule);
    try {
      const pdf = createPdfSource({ src: '/sample.pdf', workerSrc: '/worker.mjs' });
      expect(loadModule).not.toHaveBeenCalled();
      const init = pdf.init?.();
      const count = pdf.getPageCount();
      await vi.waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
      await pdf.dispose();
      await init;
      expect(await count).toBe(0);
      await pdf.dispose();
      expect(destroy).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('pdfjs-dist');
    }
  });

  it('restarts a failed PDF load on retry and releases the successful document', async () => {
    const destroy = vi.fn();
    const failed = vi.fn();
    const getDocument = vi.fn()
      .mockImplementationOnce(() => ({ promise: Promise.reject(new Error('offline')), destroy: failed }))
      .mockImplementationOnce(() => ({ promise: Promise.resolve({ numPages: 0, destroy }), destroy }));
    vi.doMock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
    try {
      const pdf = createPdfSource({ src: '/sample.pdf', workerSrc: '/worker.mjs' });
      await expect(pdf.getPageCount()).rejects.toThrow('offline');
      expect(failed).toHaveBeenCalledOnce();
      expect(await pdf.getPageCount()).toBe(0);
      expect(getDocument).toHaveBeenCalledTimes(2);
      await pdf.dispose();
      expect(destroy).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('pdfjs-dist');
    }
  });

  it('reads tagged pages in semantic order with links disabled and bounds the text cache', async () => {
    const marked = (id: string, str: string) => [
      { type: 'beginMarkedContentProps', id }, { str }, { type: 'endMarkedContent' },
    ];
    const page = {
      getViewport: () => ({ width: 10, height: 20 }),
      getTextContent: vi.fn(async () => ({
        lang: 'pt', items: [
          { type: 'beginMarkedContent', tag: 'Artifact' }, { str: 'Folio', hasEOL: true },
          { type: 'endMarkedContent' }, ...marked('p', 'Texto'), ...marked('h', 'Título'),
        ],
      })),
      getStructTree: vi.fn(async () => ({ role: 'Root', children: [
        { role: 'H2', children: [{ type: 'content', id: 'h' }] },
        { role: 'P', children: [{ type: 'content', id: 'p' }] },
        { role: 'Figure', alt: 'Árvore', children: [] },
      ] })),
    };
    const getPage = vi.fn(async (_number: number) => page);
    const doc = { numPages: 120, getPage, destroy: vi.fn() };
    const getDocument = () => ({ promise: Promise.resolve(doc) });
    vi.doMock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
    const pdf = createPdfSource({ src: '/sample.pdf', workerSrc: '/worker.mjs', enableLinks: false });
    try {
      expect(await pdf.getInteractiveOverlay?.(0)).toBeNull();
      const [a, b] = await Promise.all([pdf.getPageText!(0), pdf.getPageText!(0)]);
      expect(a).toEqual({ lang: 'pt', blocks: [
        { text: 'Título', headingLevel: 2 }, { text: 'Texto' }, { text: 'Árvore', figure: true },
      ] });
      expect(a).toBe(b);
      expect(page.getTextContent).toHaveBeenCalledOnce();
      expect(page.getTextContent).toHaveBeenCalledWith({ includeMarkedContent: true });
      for (const index of [1, 2, 3, 119]) await pdf.getPageText!(index);
      expect(getPage).toHaveBeenLastCalledWith(120);
      page.getStructTree.mockRejectedValueOnce(new Error('untagged'));
      expect((await pdf.getPageText!(0)).blocks).toEqual([{ text: 'Folio' }, { text: 'TextoTítulo' }]);
      expect(page.getTextContent).toHaveBeenCalledTimes(6);
      expect((await pdf.getPageText!(120)).blocks).toEqual([]);
    } finally {
      await pdf.dispose();
      vi.doUnmock('pdfjs-dist');
    }
  });

  it('retains untagged lines and exposes named link annotations alongside text', async () => {
    const page = {
      getViewport: () => ({ width: 10, height: 20, convertToViewportRectangle: () => [0, 0, 5, 2] }),
      getTextContent: async () => ({ items: [{ str: 'One', hasEOL: true }, { str: 'Two' }] }),
      getStructTree: async () => ({ role: 'Root', children: [] }),
      getAnnotations: async () => [
        { subtype: 'Link', rect: [0, 0, 5, 2], contentsObj: { str: 'Go to index' }, dest: [1] },
        { subtype: 'Link', rect: [0, 0, 5, 2], titleObj: { str: 'Publisher' }, url: 'https://example.org/' },
      ],
    };
    const doc = { numPages: 2, getPage: async () => page, destroy: vi.fn() };
    const getDocument = () => ({ promise: Promise.resolve(doc) });
    vi.doMock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
    const pdf = createPdfSource({ src: '/sample.pdf', workerSrc: '/worker.mjs' });
    try {
      expect((await pdf.getPageText!(0)).blocks).toEqual([{ text: 'One' }, { text: 'Two' }]);
      expect((await pdf.getInteractiveOverlay!(0))?.links?.map(link => link.title))
        .toEqual(['Go to index', 'Publisher']);
    } finally {
      await pdf.dispose();
      vi.doUnmock('pdfjs-dist');
    }
  });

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
