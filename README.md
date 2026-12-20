# PaivaBooks (`paiva-books`)

A framework-agnostic, white-label 3D interactive ebook & publication flipbook library built on **TypeScript**, **Three.js (WebGL2)**, and the **Web Audio API**.

Convert **PDF documents**, **image sets**, or **HTML layouts** into tactile 3D books with isometric conical page-curl physics, dynamic left/right paper stack thickness, physical hardcover/softcover bindings, procedural page-turn audio, and deep branding/theming customization.

Try the [reader walkthrough and review](./docs/reader-review.md) in the Vanilla, React or Vue demo. Open the cover at its outer edge, drag a corner across the spine or use the arrow keys while the reader has focus. The demos include an illustrated monograph, an interactive notebook and a searchable PDF.

---

## Packages & Subpath Exports

| Import | Description |
| :--- | :--- |
| `@paiva-books/core` | Pure TypeScript 3D engine (`PaivaBook`), types, theme/locale helpers, `TextureCache`, `AudioController` |
| `@paiva-books/core/images` | Tree-shakeable Image Set adapter (`createImageSource`) |
| `@paiva-books/core/pdf` | Tree-shakeable PDF.js adapter (`createPdfSource`, optional `pdfjs-dist` peer) |
| `@paiva-books/core/html` | Tree-shakeable HTML layout rasterizer + perspective DOM overlay (`createHtmlSource`) |
| `@paiva-books/core/element` | `<paiva-book>` Custom Element (`definePaivaBookElement`) |
| `@paiva-books/core/ui` | Optional modular reader chrome (`createDefaultUI`) |
| `@paiva-books/core/theme.css` | Zero-specificity `@layer paiva-books` CSS custom properties (`--pb-*`) |
| `@paiva-books/react` | React 18/19+ `<PaivaBook />` component (`forwardRef`) & `usePaivaBook()` hook |
| `@paiva-books/vue` | Vue 3 `<PaivaBook />` SFC (`v-model:page`, slots, emits) & `usePaivaBook()` composable |

> **Tree-shaking guarantee:** `@paiva-books/core` never statically imports `pdfjs-dist` or `@paiva-books/core/ui`. Headless and image-only consumers never bundle PDF.js or default UI chrome.

---

## Quick Start (Vanilla ESM)

```ts
import { PaivaBook } from '@paiva-books/core';
import { createImageSource } from '@paiva-books/core/images';
import '@paiva-books/core/theme.css';

const container = document.getElementById('book-stage')!;

const book = new PaivaBook(container, {
  source: createImageSource({
    pages: [
      { thumb: '/pages/cover-sm.webp', full: '/pages/cover.webp' },
      '/pages/01.webp',
      '/pages/02.webp',
      '/pages/03.webp',
    ],
  }),
  materials: {
    binding: 'hardcover',
    cover: { finish: 'linen', color: '#1e293b' },
    pageEdges: { style: 'gilded', color: '#d4af37' },
    ribbonBookmark: { enabled: true, color: '#991b1b' },
  },
  theme: {
    preset: 'dark',
    lighting: 'studio',
    backdrop: { type: 'desk', surface: 'slate' },
  },
});

// Cleanup on unmount
// book.destroy();
```

### React 18 / 19+

```tsx
import { useMemo } from 'react';
import { PaivaBook } from '@paiva-books/react';
import { createImageSource } from '@paiva-books/core/images';

export function Reader({ pages }: { pages: string[] }) {
  const source = useMemo(() => createImageSource({ pages }), [pages]);
  return (
    <PaivaBook
      source={source}
      style={{ width: '100%', height: '640px' }}
      onPageChange={(e) => console.log('Current page:', e.page)}
    />
  );
}
```

### Vue 3

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { PaivaBook } from '@paiva-books/vue';
import { createImageSource } from '@paiva-books/core/images';

const page = ref(0);
const source = createImageSource({
  pages: ['/cover.webp', '/p1.webp', '/p2.webp', '/back.webp'],
});
</script>

<template>
  <PaivaBook v-model:page="page" :source="source" style="width: 100%; height: 640px" />
</template>
```

---

## Documentation

- [Architecture & 3D Math](./docs/architecture.md) — Isometric conical curl equations, stack thickness, LRU cache, and disposal lifecycle.
- [Customization & White-Labeling](./docs/customization.md) — Branding, watermarks, content protection, `--pb-*` CSS tokens, PBR book materials, i18n, and plugin hooks.
- [Content Source Adapters](./docs/adapters.md) — PDF.js (`workerSrc`), Image Sets, HTML layouts + perspective resting DOM overlays, and custom `PageSource` creation.
- [Sound & Physics Tuning](./docs/sound-and-physics.md) — Procedural Web Audio synthesizer, custom sound packs, and spring-damper physics parameters.
- [AGENTS.md](./AGENTS.md) & [`.agents/skills/`](./.agents/skills/) — Coding invariants and workspace skills for AI coding agents.

---

## Implementation Status

- **Phase 1 — Monorepo, Types & Build Pipeline:** Complete
- **Phase 2 — 3D Engine, Curl Physics & Physical Materials:** Complete (`BookRig`, GLSL curl + shadow shaders, `CoverMesh`, `PageStackMesh`, `RibbonMesh`, `CameraRig`, `LightingRig`, `SceneManager`)
- **Phase 3 — Content Adapters, Watermarking, Plugins & Sound:** Complete (`ImagePageSource`, `PdfPageSource`, `HtmlPageSource`, `RestingOverlayManager`, `TextureCache`, `WatermarkCompositor`, `ContentGuard`, `PluginManager`, `AudioController`)
- **Phase 4 — Default Reader UI Chrome, Mobile Pinch/Pan & Accessibility:** Complete (`DefaultReaderUI`, `theme.css`, `ThemeManager`, `GestureController`, `KeyboardA11y`, reduced-motion crossfade, responsive `auto` breakpoint)
- **Phase 5 — Full React/Vue Slot Portals, `<paiva-book>` Runtime & Example Apps:** Complete (`PaivaBookElement` with Shadow DOM/`::part()`/`<slot>`/`pb-*` events, React `createPortal` slot bridges, Vue `<Teleport>` slots, and Vanilla/React/Vue White-Label Showcase demos)

---

## Development & Demo Commands

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm build:examples
pnpm test
pnpm test:bundles
pnpm test:browser  # Open the printed local URL in each browser, then stop with Ctrl+C.

# Run interactive white-label showcase demos:
pnpm --filter @paiva-books/example-vanilla dev
pnpm --filter @paiva-books/example-react dev
pnpm --filter @paiva-books/example-vue dev
```
