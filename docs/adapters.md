# Content Source Adapters

PaivaBooks decouples rendering from content acquisition through the async `PageSource` interface (`packages/core/src/types/source.ts`), allowing each adapter to live in its own tree-shakeable subpath export.

---

## 1. PDF Adapter (`@paiva-books/core/pdf`)

Requires `pdfjs-dist` (`>=4.0.0 <6.0.0`) as a peer dependency and an explicit `workerSrc`.

The adapter imports PDF.js during initialization, so an application can offer several formats without loading the PDF runtime on its first image page. Concurrent callers share the load. Disposing the source cancels a pending document load, and a failed load can be retried with `book.reload()`.

```ts
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PaivaBook } from '@paiva-books/core';
import { createPdfSource } from '@paiva-books/core/pdf';

const source = createPdfSource({
  src: '/brochure.pdf', // string | URL | ArrayBuffer | Uint8Array
  workerSrc: workerUrl,
  maxRenderDimension: 2048,
  enableLinks: true,
  enableOutline: true,
});

const book = new PaivaBook(container, { source });
```

### Accessible PDF content

`await source.getPageText?.(index)` returns a language (when present) and plain text blocks with optional heading levels. PDF.js supplies the marked content and document structure. The adapter follows tagged order, including H1 through H6 and figure descriptions, for fully mapped pages. Figure descriptions carry `figure: true` and appear as labeled images in the accessibility tree. Tagged running headers and footers marked as artifacts are omitted. The generated *Courtyard* edition exercises these features with a real structure tree. If the structure is missing or incomplete, it preserves the PDF's text stream in line order. Links use annotation descriptions and resolved destinations. Disabling links leaves text available.

The adapter shares concurrent reads and keeps at most four pages of text per document. Extraction requires a text layer or author-provided descriptions. Scans may need OCR, and complex layouts, tables and forms may need a separate accessible edition. A PDF with no extractable text returns an empty list of blocks.

The reader exposes a labeled article for each visible page in logical reading order, including in RTL books. The **Text view** control opens these articles as selectable, reflowing text with the original page navigation and zoom controls. On narrow screens the control is under **More controls**. While reading text on a phone, the toggle stays on the main toolbar and thumbnails move under **More controls**. Tap the toggle again or press Escape to return to the book. Use `text-view` in a custom toolbar or call `book.setTextView(true)` in a headless reader. Use `book.getState().textView` to check the mode. The `textView` and `noPageText` locale keys label the control and empty pages.

When neither WebGL2 nor Canvas2D is available, the reader displays page text or supplied image descriptions automatically. Sources with their own interactive HTML overlays retain those overlays. Provide meaningful image descriptions and an accessible alternative for content without text.

### Features
- **Progressive resolution:** Neighbor spreads rasterize at `scale <= 0.65` (`preview`); resting spreads and zoomed views render up to `maxRenderDimension`.
- **Cancellation:** Aborting an off-window page cancels the underlying PDF.js `RenderTask` immediately and calls `page.cleanup()`.
- **Outline, Links & Search:** Implements `getOutline()`, `getInteractiveOverlay()` (normalizing PDF internal destination & external `href` link boxes for `RestingOverlayManager`), and `searchText(query)`.

---

## 2. Image Set Adapter (`@paiva-books/core/images`)

Zero external dependencies. Accepts URLs, `Blob`s, `ImageBitmap`s, or `{ thumb, full, aspectRatio, alt }` entries.

```ts
import { createImageSource } from '@paiva-books/core/images';

const source = createImageSource({
  pages: [
    { thumb: '/p0-thumb.webp', full: '/p0.webp', aspectRatio: 0.72, alt: 'A stone arcade at noon' },
    '/p1.webp',
    blobPage,
  ],
  crossOrigin: 'anonymous',
  fallbackAspectRatio: 800 / 1120,
});
```

- Uses `thumb` during `quality: 'preview'` and `full` for resting spreads.
- Provide `alt` for images containing text or meaningful illustrations. The reader labels the canvas with the visible descriptions in reading order. Custom sources can implement `getPageAlt(index)` to supply a string or `undefined`.
- Supply upright bitmaps. The texture cache corrects the WebGL orientation of `ImageBitmap` in UV space, preserving the original pixels for thumbnails, plugins and the Canvas2D fallback.
- Fetches URLs with `AbortSignal`, decodes off-main-thread via `createImageBitmap()` when supported (falling back to `HTMLImageElement`), and closes owned bitmaps / revokes object URLs upon LRU eviction or `dispose()`.

---

## 3. HTML Layout Adapter (`@paiva-books/core/html`)

Accepts HTML strings, DOM nodes, or `(context) => string | HTMLElement` factories with explicit logical page dimensions (`pageWidth = 800`, `pageHeight = 1130` default).

```ts
import { createHtmlSource } from '@paiva-books/core/html';

const source = createHtmlSource({
  pageWidth: 800,
  pageHeight: 1130,
  stylesheets: ['.card { font-family: system-ui; padding: 48px; }'],
  interactiveOverlay: true,
  pages: [
    `<div class="card"><h1>Interactive HTML</h1><button onclick="alert(1)">Sanitized during SVG snapshot</button></div>`,
    ({ pageIndex }) => `<div class="card"><p>Page ${pageIndex + 1}</p></div>`,
  ],
});
```

### Interactive Resting DOM Overlay
When `interactiveOverlay` is enabled (`true` by default):
- While a spread rests still, `RestingOverlayManager` computes a 2D projective homography (`computePerspectiveHomography`) projecting the 3D left/right page corners into CSS `matrix3d(...)` transforms so links, buttons, inputs, and selectable text remain natively interactive.
- The moment a user drags or flips a page (`flipStart`), the overlay immediately hides (`visibility: hidden; pointer-events: none`) and restores smoothly once the next spread settles.
- You can supply a custom `HtmlRasterizer` (for example wrapping `html-to-image`) via `options.rasterizer` to replace the built-in SVG `foreignObject` rasterizer.

---

## 4. Implementing a Custom `PageSource`

```ts
import type { PageSource } from '@paiva-books/core';

export const myCustomSource: PageSource = {
  getPageCount: () => 16,
  getPageAspectRatio: () => 0.75,
  async renderPage(index, { scale, quality, signal }) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(600 * scale);
    canvas.height = Math.round(800 * scale);
    // Draw custom procedural or tiled page content...
    return {
      surface: canvas,
      width: canvas.width,
      height: canvas.height,
      scale,
      quality,
      release: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  },
  dispose() {},
};
```
