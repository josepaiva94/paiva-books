---
name: paiva-books-integrate
description: >-
  Integration and white-label customization guide for embedding PaivaBooks in Vanilla JS,
  Web Components (<paiva-book>), React 18/19, or Vue 3/Nuxt apps. Use when configuring
  PDF.js workerSrc, image sets, HTML interactive spreads, custom brand themes, watermarks,
  physical hardcover/softcover materials, headless mode, or SSR/mobile touch setups.
---

# PaivaBooks Integration & White-Labeling Guide

Use this runbook when integrating `@paiva-books/core`, `@paiva-books/react`, or `@paiva-books/vue` into an application.

## 1. Choose the Right Source Adapter (Tree-Shakeable)

Only import the subpath your bundle needs:

- **Images** (`@paiva-books/core/images`):
  ```ts
  import { PaivaBook } from '@paiva-books/core';
  import { createImageSource } from '@paiva-books/core/images';

  const source = createImageSource({
    pages: [
      { thumb: '/pages/01-sm.webp', full: '/pages/01.webp', aspectRatio: 0.72 },
      '/pages/02.webp',
    ],
  });
  ```
- **PDF** (`@paiva-books/core/pdf`, requires `pdfjs-dist` peer dependency and explicit `workerSrc`):
  ```ts
  import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
  import { createPdfSource } from '@paiva-books/core/pdf';

  const source = createPdfSource({
    src: '/catalog.pdf',
    workerSrc: workerUrl,
    maxRenderDimension: 2048,
  });
  ```
- **HTML Layouts** (`@paiva-books/core/html`, supports interactive resting DOM overlay):
  ```ts
  import { createHtmlSource } from '@paiva-books/core/html';

  const source = createHtmlSource({
    pageWidth: 800,
    pageHeight: 1130,
    interactiveOverlay: true,
    pages: ['<section><h1>Interactive Page</h1><a href="https://example.com">Read more</a></section>'],
  });
  ```

## 2. White-Label Branding & Physical Materials

1. **Zero third-party branding:** PaivaBooks adds no badges or watermarks unless configured in `branding`.
2. **Dynamic per-user watermarks & protection:**
   ```ts
   branding: {
     title: 'Annual Report',
     watermark: {
       enabled: true,
       type: 'text',
       content: (pageIndex) => `Licensed to reader@acme.com · p.${pageIndex + 1}`,
       opacity: 0.12,
       excludeCovers: true,
     },
     protection: {
       disableContextMenu: true,
       disablePrint: true,
       disableSave: true,
     },
   }
   ```
3. **Physical Book Finish:**
   ```ts
   materials: {
     binding: 'hardcover',
     cover: { finish: 'leather', color: '#1b365d', foilMaskMap: '/foil-mask.png' },
     pageEdges: { style: 'gilded', color: '#d4af37' },
     endpapers: { front: { pattern: 'marbled', color: '#f3ede0', accentColor: '#1b365d' } },
     ribbonBookmark: { enabled: true, color: '#991b1b' },
   }
   ```

## 3. Lifecycle & Common Pitfalls

- **Always call `book.destroy()` on unmount** (handled automatically by `<PaivaBook />` in React/Vue and `usePaivaBook`).
- **Missing `workerSrc`:** `createPdfSource()` throws immediately if `workerSrc` is empty. Always pass Vite `?url` or a pinned CDN worker matching the installed `pdfjs-dist` version.
- **Container sizing:** Ensure the host container has explicit dimensions (e.g. `width: 100%; height: 640px;`), or WebGL canvas height collapses to 0.
- **SSR (Next.js / Nuxt):** Import components normally; never instantiate `new PaivaBook(...)` directly outside `useEffect` / `onMounted`.
- **Headless Mode:** Pass `ui: false` (or omit `ui` in vanilla core) and drive navigation via `next()`, `prev()`, `goToPage(index)`, and event listeners (`ready`, `pageChange`, `flipStart`, `flipEnd`).
- **Web Component Slots & Parts:** With `<paiva-book>`, attach `<div slot="toolbar">` in light DOM and style Shadow DOM parts via `paiva-book::part(toolbar) { ... }`. React uses `renderToolbar` (`createPortal`), and Vue uses `#toolbar` (`<Teleport>`).
- **Runtime Material Switching:** Call `book.setMaterials(...)` (or update the `materials` prop in React/Vue) to switch between `hardcover`/`softcover`, finishes, page edge foil, and ribbon bookmark without recreating the WebGL context.
