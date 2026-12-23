# Architecture & 3D Engine Internals

The ESM packages target ES2022. They preserve class fields and optional chaining so the application bundler can transform them once for its supported browsers. The standalone UMD build retains its existing browser target. Importing only `BookStateModel` should let production bundlers remove Three.js and the renderer entirely.

## 1. Engine Pipeline Overview

```text
PageSource (PDF / Images / HTML / Custom)
   │
   ▼
PluginManager.onBeforePageRender (DRM / gating)
   │
   ▼
WatermarkCompositor + PluginManager.onAfterPageRender (optional 2D canvas pass)
   │
   ▼
TextureCache (Sliding-window LRU + pinned pages + AbortController)
   │
   ▼
BookRig (CoverMesh + PageStackMesh + TurningSheetPool + RibbonMesh)
   │
   ├──▶ SceneManager (WebGL2 or flat Canvas2D fallback, DPR clamp <= 2, on-demand render)
   ├──▶ RestingOverlayManager (CSS matrix3d projection when spread is resting)
   ├──▶ GestureController (touch-action: none, drag, swipe, pinch-zoom, double-tap)
   ├──▶ KeyboardA11y (ARIA region, polite live announcements, reduced-motion)
   ├──▶ ThemeManager (live --pb-* tokens & system color-scheme tracking)
   └──▶ AudioController (Web Audio procedural paper/hardcover synthesis)
```

---

## 2. Coordinate Space & Isometric Conical Page-Curl

The book rests on the desk plane `y = 0`. The spine follows the Z axis from `−H/2` to `+H/2`. Page width is normalized to `W = 1` and height is `H = W / aspect`.

### 2.1 Developable Conical Mapping (`curlMath.ts` & `pageCurl.glsl.ts`)
Each turnable sheet uses a single `48 × 32` subdivided unit plane (`x ∈ [0, 1]`, `z ∈ [-0.5, +0.5]`) deformed identically on GPU (GLSL vertex shader) and CPU (`evaluatePageCurl` for unit tests and pointer validation):

- The cone apex `A = (0, 0, zA)` lies on the spine line with `|zA| ≥ 0.65 H`. Each curled vertex keeps its original distance from the apex, so the paper does not stretch.
- As the grab point approaches the middle of the edge (`verticalBias = 0`), `|zA|` increases to `25 H`. The curl approaches a cylinder parallel to the spine.
- The signed bend changes continuously at the midpoint. The apex follows the grabbed corner while the hinge lags behind the lifted edge. The CPU evaluator, surface shader and depth shader use the same deformation.
- The gutter rises near the spine and flattens toward the outer edge. The stack shader uses the same profile. Gravitational sag depends on stiffness and the sheet stays above the paper beneath it.
- Central-difference tangents inside `#include <beginnormal_vertex>` compute accurate surface normals, while `customDepthMaterial` (`createPageCurlDepthMaterial`) shares the exact uniform dictionary so cast shadows curl in real time.
- Fragment shading branches on `gl_FrontFacing` and `uSideSign` to sample `uMapFront` (recto) and `uMapBack` (verso) in a single draw call with zero z-fighting.

---

## 3. Volumetric Book Stacks & Cover Kinematics

`BookStateModel` tracks 0-based spreads across `single` / `double` view modes and `ltr` / `rtl` reading directions:

- The interior sheet count determines the block thickness, clamped between `minThickness` and `maxThickness` and split into `leftHeight` and `rightHeight`.
- `PageStackMesh` fans the lower leaves within the board overhang. The edge shader uses pixel derivatives to fade individual lines when they would alias.
- The camera reserves space for the lifted sheet and toolbar at normal zoom. Its aim follows the boards as the book closes. Contact shadows track the resting boards and respect `lighting.castShadows`.
- The ESM renderer tests the actual canvas for a WebGL2 context before importing the renderer and studio lighting. Source initialization and the module request run concurrently. A late module cannot mount after teardown. If a browser locks the canvas to WebGL and startup then fails, a second surface draws the 2D pages while the original canvas remains the input target. If this also fails, the reader switches to page text or image descriptions after initialization completes. The single-file UMD build still expects an external Three.js global.
- If WebGL2 initialization fails and Canvas2D is available, the renderer draws the cached page images using the projected page bounds. Links, page navigation, zoom and pan remain available. This mode omits the 3D materials, curl and ribbon.
- `CoverMesh` links front and back boards to a rounded or flat spine via `getOpenFactor()`, smoothly lifting the closed cover board onto the stack thickness and keeping outer `-Y` cover UVs upright in both LTR and RTL.

---

## 4. Sliding-Window LRU Cache & Progressive Resolution

`TextureCache` (`packages/core/src/engine/TextureCache.ts`) keeps GPU memory bounded even for large PDFs:

- The current spread, destination spread and covers stay pinned throughout a turn. Pins take priority over `textureCacheSize`. The cache trims excess entries when pins are released and verifies texture identity before binding asynchronous results.
- The spare budget goes to the closest neighbors first, up to two spreads in each direction. Previews render at scale 0.65. Active pages upgrade to full quality and render again when the requested scale exceeds the cached scale by more than 25%.
- Moving the window aborts out-of-range fetches and PDF renders. Changing layout or direction cancels old turns before their completion callbacks can settle on obsolete spreads.

---

## 5. Memory Hygiene (`destroy()`)

Calling `book.destroy()` guarantees deterministic cleanup:
1. Unregisters and calls `onDestroy()` on all plugins.
2. Removes pointer/keyboard listeners and `ResizeObserver`.
3. Unmounts interactive resting overlays and removes `ContentGuard` listeners/print styles.
4. Closes `AudioContext` and clears decoded audio buffers.
5. Disposes all cached `THREE.Texture`s and invokes `PageRenderResult.release?.()`.
6. Disposes Three.js geometries, materials, depth materials, environment maps, and the `WebGLRenderer`.
7. Calls `source.dispose()` (terminating PDF.js workers or revoking object URLs).
