# Reader review and walkthrough

The review covered the shared renderer and input handling, source adapters, reader controls, Vanilla and the custom element, React and Vue. The illustrated *Architectura* edition and its wood desk belong to the demos. Consumers keep their own pages, branding and choice of controls.

## Try the reader

Run `pnpm build`, then `pnpm --filter @paiva-books/example-vanilla dev`. The React and Vue examples use the same editions. The settings button opens the material presets and the controls specific to the current example.

1. **Images** opens an illustrated monograph. Tap the outer edge of the cover. Drag a bottom corner, hold it short of the spine, and let go. Then drag across the spine and release. A bookmark in the Atelier preset places a ribbon on the spread.
2. **Interactive HTML** opens *Field Notes*. Turn to the first spread, like the plate, select text and type in the margin. Turn away and back. The demo keeps the vote and note in memory until the source is replaced or the page reloads.
3. **Live PDF** opens *The Courtyard*. Choose *The Garden* in the contents or search for “fountain”. The latter takes you to page 2. At phone widths, open **More controls** for contents and search.
4. In Vanilla, switch the direction and check both the paper edges and the keyboard arrows. Switch between the imperative reader and `<paiva-book>`. In React and Vue, toggle the custom toolbar while reading and check that the current page is retained.

## Repeatable browser checks

Run `pnpm build` and `pnpm test:browser`, then open the printed loopback address in each target browser. Keep the tab in the foreground. The test builds a separate Vanilla fixture in a temporary directory. It reports its result in the page and the local terminal. Stop the fixture with Ctrl+C. The test route is excluded from normal example builds.

The checks turn the cover, use the RTL keyboard shortcut, exercise 320 × 568 and 844 × 390 layouts, open the PDF text view and check search through all 120 pages of a generated PDF. They also exercise the settings fallback without native popovers and render the page-turn synthesizer into an offline audio buffer. With WebGL2 and motion enabled, inspect the captured frame for a raised sheet, continuous spine and two printed pages. The test checks that the capture contains pixels and that releasing the drag lands on the correct page.

## Loading optional editions

The shared demos create the image source immediately. The other editions load their example content and adapter when selected. The Vanilla custom element also loads on first use and gets its minified shadow styles from Vite's inline CSS import. The browser test switches formats while a module is loading, then checks the element's computed toolbar styles. Vite builds the Three.js core and WebGL modules as separate cacheable files shared by the three demos. The demo build resolves the core imports against Three.js's matching core module. Verify that split when changing Three.js or Vite. Library consumers decide how to bundle the Three.js dependency.

Run `pnpm test:bundles` after building the examples. It walks each production manifest, counts every imported JavaScript file once and measures both minified and gzipped bytes. It checks the complete 3D startup total against the previous production build and verifies that the PDF runtime, optional editions and custom element stay off the initial path.

## Findings and changes

| What the reader experienced | Change | Regression coverage |
| --- | --- | --- |
| A blank Vanilla stage when a stylesheet sized it with absolute positioning | Preserve host positioning and set a relative anchor only for an unpositioned stage. | `defaultUI.test.ts` |
| React Strict Mode could dispose the source before its first real render. A custom element could do the same when its options changed. | Skip the synchronous React probe. Transfer the source across connected element reconfiguration and dispose it on replacement or teardown. | React `PaivaBook.test.tsx`, `element.test.ts` |
| Raster images could appear upside down while SVG pages looked correct. | Apply the bitmap UV transform on covers, resting pages and both sides of a turning sheet. | `textureCache.test.ts` and a labeled PNG in Chromium |
| A turn could reverse near the spine, clip the lifted corner or finish on an outdated spread. | Keep the bend continuous, reserve space for a raised sheet, and cancel old turns when layout or direction changes. | `curlMath.test.ts`, `coverKinematics.test.ts` |
| The book looked flat and detached from the surface. | Add a recessed cover joint, curved gutter, paper grain, fanned leaf edges and contact shadows that follow the resting boards. | `coverKinematics.test.ts` and visual checks |
| Page edges could miss a tap, while empty desk space could turn a page. | Use the projected book bounds for both pointer and touch input. Keep HTML controls clickable, mirror RTL and honor reduced motion. | `themeAndA11y.test.ts` |
| Loading neighboring pages could displace a visible texture or return an already released one. | Pin the origin, destination and covers, prioritize nearby previews and check texture ownership before binding. | `textureCache.test.ts`, `bookEngine.test.ts` |
| The toolbar crowded small screens, sound could stay off, and a late outline could update an unmounted drawer. | Group secondary controls, restore focus on Escape, refresh localized labels and ignore stale outlines. | `defaultUI.test.ts` |
| Image descriptions were unused and the stage could be blank without WebGL2. | Label the canvas in logical reading order and draw flat spreads when a 2D context is available. | `adapters.test.ts`, `bookEngine.test.ts` |
| Opening an image demo also loaded the PDF runtime. A failed PDF load could leave retries stuck. | Import PDF.js on demand, cancel unfinished loads on disposal and allow fresh retries. | `adapters.test.ts` and the built Vanilla demo |

## Remaining work

- **Browser and device coverage.** The automated suite uses happy-dom. Chromium checks used software WebGL and emulated touch. Verify Safari, Firefox, real touch hardware, audio and integrated GPU performance before release. A browser screenshot test for the turn midpoint and a long PDF would help catch regressions.
- **Accessible content.** The canvas description is only as complete as the supplied image text. PDF search and page announcements do not provide a full semantic PDF text layer. Provide an accessible document alternative where readers need to navigate the text itself.
- **Bundle size.** In the local production build, deferring PDF.js moved about 333 kB of minified JavaScript into an on-demand chunk. The entry bundles still range from about 762 to 961 kB. Measure startup on target devices before choosing additional split points.
- **Source lifetime.** Removing a custom element destroys its live reader. Supply a fresh source before reattaching a removed element if the previous source rejects work after disposal. The React and Vue examples also use a fresh source when changing editions.
- **Fallback limits.** Canvas2D displays flat pages and cannot reproduce the physical materials. A browser that disables both rendering contexts needs an alternative reader. The demo settings use native HTML popovers.

See [architecture](./architecture.md), [adapters](./adapters.md), [customization](./customization.md) and [sound and physics](./sound-and-physics.md) for implementation details.
