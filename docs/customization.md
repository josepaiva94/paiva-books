# Customization, White-Labeling & Theming

PaivaBooks ships **100% white-label by default**—zero forced badges, watermarks, or third-party branding.

---

## 1. Branding & Content Protection (`branding`)

```ts
const book = new PaivaBook(container, {
  source,
  branding: {
    title: 'Q4 Investor Report',
    author: 'Acme Publishing',
    logo: {
      src: '/brand-light.svg',
      darkSrc: '/brand-dark.svg',
      alt: 'Acme',
      href: 'https://acme.example',
      placement: 'toolbar-start',
    },
    watermark: {
      enabled: true,
      type: 'text', // 'text' | 'svg' | 'image'
      content: (pageIndex) => `CONFIDENTIAL · user@acme.com · p.${pageIndex + 1}`,
      opacity: 0.12,
      rotationDeg: -32,
      tiled: true,
      excludeCovers: true,
    },
    protection: {
      disableContextMenu: true,
      disableSave: true,
      disablePrint: true,
      disableTextSelection: true,
    },
  },
});
```

Runtime updates:
```ts
book.setBranding({
  watermark: { enabled: true, content: 'Updated Watermark' },
  protection: { disablePrint: false },
});
```
Changing `watermark` automatically invalidates cached GPU page textures and re-renders the active spread.

---

## 2. CSS Design Tokens & Theme Presets (`theme`)

Import `@paiva-books/core/theme.css` once in your app. All styles live inside `@layer paiva-books` with `:where(...)` zero-specificity selectors and `@media (forced-colors: active)` fallbacks.

### CSS Custom Properties
- `--pb-brand-primary`
- `--pb-brand-on-primary`
- `--pb-brand-secondary`
- `--pb-bg-stage`
- `--pb-surface`
- `--pb-surface-glass`
- `--pb-hover-bg`
- `--pb-text`
- `--pb-text-muted`
- `--pb-border`
- `--pb-radius`
- `--pb-font-family`
- `--pb-shadow`
- `--pb-z-index`

### Built-In Presets & Lighting
- **Presets (`theme.preset`):** `'light' | 'dark' | 'sepia' | 'high-contrast' | 'system'`
- **Built-in toolbar items:** `'brand'`, `'toc'`, `'thumbnails'`, `'search'` (auto-shown when `source.searchText` exists), `'prev'`, `'page-counter'`, `'next'`, `'progress'`, `'zoom-out'`, `'zoom-reset'`, `'zoom-in'`, `'spread-mode'`, `'bookmark'`, `'sound'`, `'fullscreen'`, `'download'`, `'share'`, `'print'`, `'spacer'`, `'divider'`.
- **Lighting (`theme.lighting`):** `'studio' | 'warm' | 'dramatic' | 'flat'` or a `CustomLightingRig` object
- **Stage Backdrops (`theme.backdrop`):**
  - `{ type: 'transparent' }`
  - `{ type: 'solid', color: '#0f172a' }`
  - `{ type: 'gradient', css: 'radial-gradient(circle at top, #1e293b, #020617)' }`
  - `{ type: 'desk', surface: 'wood' | 'slate' | 'linen' | 'custom', texture?, tint? }`
  - `{ type: 'envMap', url: '/studio.jpg', backgroundBlurriness: 0.25 }`

The slate desk adds fine stone grain to the selected tint. Its mineral layers repeat continuously across the surface.

Switch themes at runtime without recreating the WebGL context:
```ts
book.setTheme({ preset: 'sepia', lighting: 'warm' });
```

---

## 3. Physical Book Materials (`materials`)

For printed covers, `cover.normalScale` controls how strongly the weave of linen or the grain of leather shows through the artwork. Procedural finishes soften to `0.16` on page artwork by default. Set it to `0` for a smooth print.

The page stack fans out within `boardOverhang` on interior pages. Both single and double layouts tuck the leaves under a closed front or back cover. Use `boardOverhang: 0` for a flush trim.

```ts
materials: {
  binding: 'hardcover', // 'hardcover' | 'softcover'
  maxThickness: 0.14,
  minThickness: 0.012,
  boardOverhang: 0.032,
  boardThickness: 0.014,
  cover: {
    finish: 'leather', // 'matte' | 'glossy' | 'linen' | 'leather' | 'custom'
    color: '#2c1810',
    frontTexture: '/cover-front.webp',
    backTexture: '/cover-back.webp',
    foilMaskMap: '/foil-mask.png',
  },
  spine: {
    color: '#2c1810',
    rounded: true,
    widthScale: 1.06,
  },
  endpapers: {
    front: { pattern: 'marbled', color: '#efe9dc', accentColor: '#7c2d12' },
    back: { pattern: 'linen', color: '#efe9dc', accentColor: '#7c2d12' },
  },
  paper: {
    finish: 'satin', // 'matte' | 'satin' | 'glossy' | 'uncoated' | 'custom'
    tint: '#fcfaf5',
    grainIntensity: 0.15,
    gutterAOIntensity: 0.35,
  },
  pageEdges: {
    style: 'gilded', // 'natural' | 'sprayed' | 'gilded'
    color: '#d4af37',
    striationIntensity: 0.45,
  },
  ribbonBookmark: {
    enabled: true, // styles the silk bookmark ribbon (appears when a page is bookmarked; full ribbon on the bookmarked spread, clickable peeking tail on other spreads/covers)
    color: '#991b1b',
    width: 0.045,
    length: 1.08,
  },
}
```

---

## 4. Localization (`locale`) & Plugins (`plugins`)

Override any label or formatter with `locale` or `book.setLocale(partial)`:
- `bookRegionLabel`, `previousPage`, `nextPage`, `pageCounter(current, total)`, `pageAnnouncement(visiblePages, total)`, `jumpToPage`, `tableOfContents`, `thumbnails`, `zoomIn`, `zoomOut`, `resetZoom`, `singlePageMode`, `doublePageMode`, `muteSound`, `unmuteSound`, `enterFullscreen`, `exitFullscreen`, `download`, `share`, `print`, `loading`, `errorLoadingPage`, `retry`.

Extend lifecycle behavior with `PaivaBookPlugin`:
```ts
book.registerPlugin({
  name: 'drm-gate',
  onBeforePageRender(ctx) {
    if (ctx.pageIndex > 3 && !userHasLicense) {
      ctx.cancel = true;
    }
  },
  onAfterPageRender({ ctx, pageIndex }) {
    // Optional post-processing on the 2D canvas before GPU texture upload
  },
  onPageChange(payload) {
    analytics.track('book_page_view', payload);
  },
});
```

---

## 5. Modular, Slotted & Headless UI (`@paiva-books/core/ui`)

Use `ui: false` (or omit `ui`) for Headless Mode, or import `createDefaultUI` from `@paiva-books/core/ui` for the optional zero-specificity white-label reader chrome:

```ts
import { PaivaBook } from '@paiva-books/core';
import { createDefaultUI } from '@paiva-books/core/ui';
import '@paiva-books/core/theme.css';

const book = new PaivaBook(container, {
  source,
  ui: createDefaultUI({
    toolbar: {
      position: 'bottom',
      variant: 'floating',
      autoHideMs: 3500,
      items: [
        'brand',
        'toc',
        'thumbnails',
        'prev',
        'page-counter',
        'next',
        'progress',
        'spacer',
        {
          id: 'bookmark',
          icon: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 3h12v18l-6-4-6 4z" fill="currentColor"/></svg>',
          label: 'Bookmark spread',
          onClick: (instance) => console.log('Bookmarked page', instance.getState().currentPage + 1),
        },
        'zoom-out',
        'zoom-reset',
        'zoom-in',
        'spread-mode',
        'sound',
        'fullscreen',
      ],
    },
    slots: {
      // Override any region (`toolbar`, `loading`, `toc`, `thumbnails`, `emptyState`, `errorState`, `bookplate`)
      bookplate: (host, { branding }) => {
        host.textContent = `Ex Libris — ${branding.title ?? 'Edition'}`;
      },
    },
  }),
});
```

The default toolbar adapts to the reader's width. At 1100 CSS pixels or less, **More controls** holds zoom, view mode, sound, fullscreen and any publishing actions. At 540 pixels or less it also holds the brand, contents and search, and at 360 pixels or less the bookmark moves there too. Escape closes the panel and returns focus to its button. Set `locale.moreControls` to translate the button. Calling `setLocale()` refreshes the control and drawer labels.

The default contents button appears when the source provides `getOutline`, when a table of contents slot is present or when `toc.enabled` is explicitly true. A custom `toolbar.items` list or toolbar slot keeps its own layout. The progress control announces the visible page numbers, starting at one.

The default **More controls** menu uses the translated toolbar labels. On opening, focus moves to its first available button. Escape returns focus to the trigger. Short readers can scroll the menu independently. On phones, use `viewport-fit=cover` to let the safe-area insets position floating controls around system UI. Unsupported fullscreen controls are omitted.

The demos keep the settings panel scrollable below the top safe area, collapse the header in landscape and use a dismissible menu when native popovers are unavailable. The browser checks in [the review](./reader-review.md) cover dismissal and focus return.

All UI sections expose CSS Shadow DOM parts (`part="ui"`, `part="toolbar"`, `part="progress"`, `part="toc"`, `part="thumbnails"`, `part="splash"`, `part="bookplate"`, `part="brand"`, `part="error"`, `part="empty"`).

---

## 6. `<paiva-book>` Web Component, React & Vue Slots

### `<paiva-book>` Custom Element (`@paiva-books/core/element`)

Use `element.sourceFactory = () => createImageSource({ pages })` for elements that will be removed and reattached. The factory runs once per connection. For PDF byte buffers, pass a fresh copy each time because the worker may take ownership. Setting `element.source` clears the factory. A disconnect destroys the reader immediately and clears its disposed source. Supply a new direct source before reconnecting if you do not use a factory.

Changing options or `show-cover` reuses the live source. Where supported, `parent.moveBefore(element, sibling)` also preserves the reader and its page during DOM moves.

- **Attributes:** `theme`, `mode`, `direction`, `page`, `show-cover`, `sound-enabled`, `volume`, `headless`, `binding`, `lighting`, `book-title` (legacy `title` attribute supported)
- **Properties:** `.source`, `.sourceFactory`, `.options`, `.theme`, `.branding`, `.materials`, `.ui`, `.instance`
- **Named Slots:** `toolbar`, `loading`, `toc`, `thumbnails`, `empty-state`, `error-state`, `bookplate`
- **DOM Events (`CustomEvent`):** `pb-ready`, `pb-page-change`, `pb-flip-start`, `pb-flip-progress`, `pb-flip-end`, `pb-zoom-change`, `pb-theme-change`, `pb-mode-change`, `pb-bookmark-change`, `pb-source-error`
- **Shadow Parts:** `::part(stage)`, `::part(ui)`, `::part(toolbar)`, `::part(progress)`, `::part(toc)`, `::part(thumbnails)`, `::part(splash)`, `::part(bookplate)`, `::part(brand)`, `::part(error)`, `::part(empty)`

### React (`@paiva-books/react`) & Vue (`@paiva-books/vue`)

Keep the source object stable across renders. The React component and hook create the reader one microtask after the mount effect, allowing the Strict Mode probe to clean up before the reader takes ownership of the source. Wait for readiness before calling methods through a ref. Replacing the source or unmounting a live reader disposes the previous source.

- **React:** Pass `renderToolbar`, `renderLoading`, `renderToc`, `renderThumbnails`, `renderEmptyState`, `renderErrorState`, or `renderBookplate`; each renders inside its matching UI container via `createPortal` and toggles reactively via `book.setUI()`.
- **Vue:** Use named scoped slots (`#toolbar`, `#loading`, `#toc`, `#thumbnails`, `#emptyState`, `#errorState`, `#bookplate`); each mounts inside its matching UI container via `<Teleport>` and updates reactively.
- Both wrappers expose `setMaterials()`, `setPhysics()`, `setInteraction()`, `reload()`, `setBookmark()`, `toggleBookmark()`, and `search()` on refs/`defineExpose` and sync `materials`, `physics`, `interaction`, `theme`, `branding`, `locale`, `sound`, `ui`, and controlled `page` / `v-model:page` reactively.
