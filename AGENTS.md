# PaivaBooks (`paiva-books`) — Agent Instructions

You are working in the **PaivaBooks** monorepo: a framework-agnostic 3D ebook flipbook library built with **TypeScript**, **Three.js (WebGL2)**, **Web Audio API**, **pnpm workspaces**, and **Vite Library Mode**.

---

## 1. Repository Layout & Subpath Architecture

| Path | Package / Purpose |
| :--- | :--- |
| `packages/core` | `@paiva-books/core` — Pure TS 3D engine, curl physics, audio, adapters, theming, `<paiva-book>` element |
| `packages/react` | `@paiva-books/react` — Thin SSR/StrictMode-safe React 18/19+ wrapper (`<PaivaBook />`, `usePaivaBook`) |
| `packages/vue` | `@paiva-books/vue` — Thin SSR/Nuxt-safe Vue 3 wrapper (`<PaivaBook />`, `usePaivaBook`) |
| `examples/` | Workspace demos (`shared`, `vanilla`, `react`, `vue`) |
| `docs/` | Architecture, customization, adapters, and sound/physics manuals |
| `.agents/skills/` | Task-specific agentic coding skills (`paiva-books-dev`, `paiva-books-integrate`) |

### Subpath Exports (`@paiva-books/core`)
- `@paiva-books/core` -> `packages/core/src/index.ts` (headless core engine + types + theme/locale helpers)
- `@paiva-books/core/element` -> `packages/core/src/element.ts` (`<paiva-book>` Custom Element)
- `@paiva-books/core/pdf` -> `packages/core/src/adapters/pdf/index.ts` (`pdfjs-dist` optional peer dependency)
- `@paiva-books/core/images` -> `packages/core/src/adapters/images/index.ts`
- `@paiva-books/core/html` -> `packages/core/src/adapters/html/index.ts`
- `@paiva-books/core/ui` -> `packages/core/src/ui/index.ts` (optional reader chrome)
- `@paiva-books/core/theme.css` -> `packages/core/src/ui/styles/theme.css` (`@layer paiva-books`)

---

## 2. Non-Negotiable Architectural Invariants

1. **Strict Tree-Shaking Boundaries:**
   - `packages/core/src/index.ts` and `PaivaBook.ts` **MUST NEVER** statically import `pdfjs-dist`, `./adapters/pdf/*`, `./adapters/images/*`, `./adapters/html/HtmlPageSource`, or `./ui/*`.
   - `packages/core` **MUST NEVER** depend on React or Vue.
   - Verify after every build that `packages/core/dist/index.js` has zero references to `pdfjs` or `ui/index`.

2. **3D Curl Math & Shader Parity:**
   - `packages/core/src/renderer/curlMath.ts` (pure TS, zero Three.js/DOM imports) and `packages/core/src/renderer/shaders/pageCurl.glsl.ts` MUST stay mathematically identical (isometric conical deformation + gutter arch + spine rotation + gravity sag).
   - `TurningSheet` uses one double-sided `MeshStandardMaterial` patched via `onBeforeCompile` (`customProgramCacheKey`) and a synchronized `MeshDepthMaterial` sharing the exact `PageCurlUniforms` object so real-time cast shadows deform identically.
   - Resting top pages in `PageStackMesh.ts` share `createPageCurlMaterial` uniforms (`uPaperTint`, `uGrainIntensity`, `uGutterAO`, `uGutterHeight`) so landed pages match turning sheets with zero visual pop.
   - `CoverMesh.ts` flips `(1 - u, 1 - v)` on the `-Y` face of `boardGeometry` so closing front/back boards (`±PI` rotation around Z) presents cover artwork upright and unmirrored in both LTR and RTL.

3. **0-Based Indexing & RTL Symmetry:**
   - All internal page indices (`currentPage`, `visiblePages`, `renderPage(index)`, `getPageAspectRatio(index)`, `OutlineItem.pageIndex`) are **0-based** (`0 .. pageCount - 1`). Convert to 1-based only in UI display/ARIA announcement formatters.
   - Maintain symmetric `ltr` / `rtl` support in `BookStateModel`, `CoverMesh`, `BookRig`, `GestureController`, and `KeyboardA11y` without branching shaders.

4. **SSR Safety & Zero-Specificity CSS:**
   - Guard all browser globals (`window`, `document`, `HTMLElement`, `customElements`, `ResizeObserver`, `AudioContext`) in module top-level code (`element.ts`, `@paiva-books/react`, `@paiva-books/vue`).
   - Keep `theme.css` inside `@layer paiva-books` using `:where(...)` selectors, paired `background-color` + `color-scheme`, and `@media (forced-colors: active)` fallbacks. Never add global `*` resets.

5. **Strict Resource & GPU Memory Hygiene:**
   - Clamp WebGL DPR to `Math.min(devicePixelRatio, maxPixelRatio)` (`maxPixelRatio = 2` default).
   - Every `THREE.BufferGeometry`, `THREE.Material`, `THREE.Texture`, `ResizeObserver`, DOM listener, `AudioContext`, `ContentGuard` print style, and `PageSource` must be disposed in `destroy()`.
   - When modifying `TextureCache`, always protect `pinnedPages` from LRU eviction and abort off-window in-flight renders cleanly (swallowing `AbortError` / `RenderingCancelledException`).

---

## 3. Commands & Verification Gates

Run all verification commands before committing changes:

```bash
pnpm typecheck   # tsc --noEmit (core, react) + vue-tsc --noEmit (vue)
pnpm build       # Vite ESM + UMD + .d.ts + theme.css across all packages
pnpm test        # Vitest suite (happy-dom)
```

Tree-shaking boundary check:
```bash
grep -nE "pdfjs|ui/index|createDefaultUI|createPdfSource|HtmlPageSource|ImagePageSource" packages/core/dist/index.js || echo "TREE_SHAKE_OK"
```

---

## 4. Coding & Git Conventions

- TypeScript `verbatimModuleSyntax: true` and `noUncheckedIndexedAccess: true` are active in `tsconfig.base.json` — always use `import type` / `export type` for type-only imports and handle `T | undefined` from index lookups cleanly.
- Use **logical, scoped Conventional Commits** (`feat(core): ...`, `fix(react): ...`, `docs: ...`, `test: ...`) — never bundle unrelated subsystems into one giant commit.
- Never silently relax or skip failing assertions in tests; if a browser API like Canvas2D or `AudioContext` is absent in `happy-dom`, inject an explicit test stub and verify the real call path.
- Activate workspace skills in `.agents/skills/` (`paiva-books-dev` for library changes, `paiva-books-integrate` for embedding/customization tasks).
