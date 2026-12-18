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
   ├──▶ SceneManager (WebGL2, DPR clamp <= 2, PCFShadowMap, NeutralToneMapping, procedural IBL, on-demand render)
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
- Spine rotation $\rho \in [0, \pi]$ rotates the curled sheet around the $Z$-axis, combined with an upward spine-valley arch (`gutterHeight`) and stiffness-weighted gravitational sag clamped above the resting paper stack.
- Central-difference tangents inside `#include <beginnormal_vertex>` compute accurate surface normals, while `customDepthMaterial` (`createPageCurlDepthMaterial`) shares the exact uniform dictionary so cast shadows curl in real time.
- Fragment shading branches on `gl_FrontFacing` and `uSideSign` to sample `uMapFront` (recto) and `uMapBack` (verso) in a single draw call with zero z-fighting.

---

## 3. Volumetric Book Stacks & Cover Kinematics

`BookStateModel` tracks 0-based spreads across `single` / `double` view modes and `ltr` / `rtl` reading directions:

- Interior sheet count $S$ drives clamped block thickness (`minThickness` to `maxThickness`), split dynamically into `leftHeight` and `rightHeight`.
- `PageStackMesh` scales side block heights smoothly while updating `uSheetCount` in `pageEdge.glsl.ts` so horizontal paper striations remain sharp for both thin pamphlets and 300+ page volumes.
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
