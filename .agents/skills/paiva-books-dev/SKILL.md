---
name: paiva-books-dev
description: >-
  Contributor development workflow for the PaivaBooks monorepo (@paiva-books/core,
  @paiva-books/react, @paiva-books/vue). Use when modifying 3D curl math, GLSL shaders,
  Three.js book rig, LRU texture cache, content adapters, Web Audio synth, theming,
  or framework wrappers.
---

# PaivaBooks Developer Runbook

Follow these procedures whenever modifying or extending packages inside `paiva-books`.

## 1. Modifying 3D Page-Curl Physics or Shaders

1. Update pure math first in `packages/core/src/renderer/curlMath.ts` (`evaluatePageCurl`, `evaluatePageNormal`, `computeCurlFromDrag`, `stepSpringDamper`). Keep `curlMath.ts` free of `three` and DOM imports.
2. Mirror the exact mathematical change in `packages/core/src/renderer/shaders/pageCurl.glsl.ts` inside `CURL_VERTEX_COMMON` and `paivaEvaluateCurl`.
3. Verify that both `createPageCurlMaterial` (standard double-sided recto/verso material) and `createPageCurlDepthMaterial` (cast-shadow depth material) consume the shared `PageCurlUniforms`.
4. Add or update mathematical assertions in `packages/core/tests/curlMath.test.ts` (spine anchoring at `u = 0`, cone radius conservation, flat boundary limits at `0` and `1`, normal orientation).

## 2. Adding or Updating Content Adapters

1. Place each adapter in its own subpath directory (`packages/core/src/adapters/<name>/index.ts`) and expose it via `packages/core/package.json` `exports` and `packages/core/vite.config.ts` `build.lib.entry`.
2. Implement `PageSource` (`getPageCount`, `getPageAspectRatio`, `renderPage`, `dispose`, and optional `init`, `getOutline`, `getInteractiveOverlay`, `searchText`).
3. Honor `PageRenderOptions.signal` (`AbortSignal`) and clean up off-thread workers/bitmaps/canvas buffers in `release()` and `dispose()`.
4. Never statically import adapters or third-party dependencies (`pdfjs-dist`) from `packages/core/src/index.ts`.
5. Add unit tests in `packages/core/tests/adapters.test.ts`.

## 3. Working on Theme, Branding & CSS

1. Add new CSS tokens to both `PaivaBookThemeTokens` (`packages/core/src/types/theme.ts`), `THEME_TOKEN_CSS_VARS` + `THEME_PRESETS` (`packages/core/src/branding/themeDefaults.ts`), and `packages/core/src/ui/styles/theme.css`.
2. Keep all rules inside `@layer paiva-books` using `:where(...)` selectors so host Tailwind/CSS frameworks override cleanly without `!important`.
3. Pair `color-scheme` declarations with explicit `background-color` and update `packages/core/tests/themeMerge.test.ts`.

## 4. Verification Gate (Required Before Any Commit)

Run all checks from the repository root:

```bash
pnpm typecheck
pnpm build
grep -nE "pdfjs|ui/index|createDefaultUI|createPdfSource|HtmlPageSource|ImagePageSource" packages/core/dist/index.js || echo "TREE_SHAKE_OK"
pnpm test
```

Confirm:
- `pnpm typecheck` passes (`core`, `react`, and `vue` via `vue-tsc`).
- `pnpm build` emits all ESM entries, `.d.ts` files, `paiva-books.umd.cjs`, and `dist/theme.css`.
- Tree-shaking check prints `TREE_SHAKE_OK`.
- All Vitest suites pass with zero skipped assertions.
