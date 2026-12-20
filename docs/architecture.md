# Architecture & 3D Engine Internals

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

The resting book sits on the desk plane $y = 0$, spine aligned along the $Z$-axis ($z \in [-H/2, +H/2]$), normalized page width $W = 1.0$, height $H = W / \text{aspect}$.

### 2.1 Developable Conical Mapping (`curlMath.ts` & `pageCurl.glsl.ts`)
Each turnable sheet uses a single `48 × 32` subdivided unit plane (`x ∈ [0, 1]`, `z ∈ [-0.5, +0.5]`) deformed identically on GPU (GLSL vertex shader) and CPU (`evaluatePageCurl` for unit tests and pointer validation):

- A cone with apex $\mathbf{A} = (0, 0, z_A)$ on the spine line ($|z_A| \ge 0.65 H$) wraps vertices without stretching ($\|\mathbf{P}_c - \mathbf{A}\| = R$).
- When dragging the middle edge (`verticalBias = 0`), $|z_A|$ smoothly expands to $25 H$, converging seamlessly to a spine-parallel cylinder with zero singularities.
- The signed bend changes continuously at the midpoint. The apex follows the grabbed corner while the hinge lags behind the lifted edge. The CPU evaluator, surface shader and depth shader use the same deformation.
- The gutter rises near the spine and flattens toward the outer edge. The stack shader uses the same profile. Gravitational sag depends on stiffness and the sheet stays above the paper beneath it.
- Central-difference tangents inside `#include <beginnormal_vertex>` compute accurate surface normals, while `customDepthMaterial` (`createPageCurlDepthMaterial`) shares the exact uniform dictionary so cast shadows curl in real time.
- Fragment shading branches on `gl_FrontFacing` and `uSideSign` to sample `uMapFront` (recto) and `uMapBack` (verso) in a single draw call with zero z-fighting.

---

## 3. Volumetric Book Stacks & Cover Kinematics

`BookStateModel` tracks 0-based spreads across `single` / `double` view modes and `ltr` / `rtl` reading directions:

- Interior sheet count $S$ drives clamped block thickness (`minThickness` to `maxThickness`), split dynamically into `leftHeight` and `rightHeight`.
- `PageStackMesh` fans the lower leaves within the board overhang. The edge shader uses pixel derivatives to fade individual lines when they would alias.
- The camera reserves space for the lifted sheet and toolbar at normal zoom. Its aim follows the boards as the book closes. Contact shadows track the resting boards and respect `lighting.castShadows`.
- If WebGL2 initialization fails and Canvas2D is available, the renderer draws the cached page images using the projected page bounds. Links, page navigation, zoom and pan remain available. This mode omits the 3D materials, curl and ribbon.
- `CoverMesh` links front and back boards to a rounded or flat spine via `getOpenFactor()`, smoothly lifting the closed cover board onto the stack thickness and keeping outer `-Y` cover UVs upright in both LTR and RTL.

---

## 4. Sliding-Window LRU Cache & Progressive Resolution

`TextureCache` (`packages/core/src/engine/TextureCache.ts`) keeps GPU memory bounded even for large PDFs:

- **Pinned pages:** Active spread pages and visible covers are pinned so LRU eviction never drops visible textures.
- **Abort on scrub:** Moving spreads calls `abortOutsideWindow(keepPages)` to cancel off-screen fetch/PDF render tasks via `AbortSignal`.
- **Progressive scaling:** Neighboring pages (`±1..2` spreads) rasterize quickly at `quality: 'preview'` (`scale: 0.65`); active resting pages upgrade to `quality: 'full'` and re-rasterize when zooming past `1.2x`.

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
