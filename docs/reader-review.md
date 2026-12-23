# Reader review and walkthrough

The review covered the shared renderer and input handling, source adapters, reader controls, Vanilla and the custom element, React and Vue. The illustrated *Architectura* edition and its wood desk belong to the demos. Consumers keep their own pages, branding and choice of controls.

## Try the reader

Run `pnpm build`, then `pnpm --filter @paiva-books/example-vanilla dev`. The React and Vue examples use the same editions. The settings button opens the material presets and the controls specific to the current example.

1. **Images** opens an illustrated monograph. Tap the outer edge of the cover. Drag a bottom corner, hold it short of the spine, and let go. Then drag across the spine and release. A bookmark in the Atelier preset places a ribbon on the spread. Switch to **Glossy Magazine** to check that the softcover sits flush with the pages and the edges match the white paper.
2. **Interactive HTML** opens *Field Notes*. Turn to the first spread, like the plate, select text and type in the margin. Turn away and back. The demo keeps the vote and note in memory until the source is replaced or the page reloads.
3. **Live PDF** opens *The Courtyard*. Choose *The Garden* in the contents or search for “fountain”. The latter takes you to page 2. At phone widths, open **More controls** for contents, search or **Text view**. In text view, zoom to enlarge type and use the highlighted T or Escape to return to the art.
4. In Vanilla, switch the direction and check both the paper edges and the keyboard arrows. Switch between the imperative reader and `<paiva-book>`. In React and Vue, toggle the custom toolbar while reading and check that the current page is retained.

### Compare the bindings

In **Images**, switch presets on the front cover, an open spread and the back cover. The same six plates stay in order and the reader keeps your place. The front and back prints change together with their image descriptions, including in single-page mode. The **Interactive HTML** and **Live PDF** editions keep their own cover artwork.

| Preset | Details to check |
| --- | --- |
| Atelier Luxury | The rounded leather case sits just beyond the warm satin pages. A narrow green edge surrounds the paper. Gilding follows the page stack and the ribbon marks a saved page. |
| Nordic Minimal | Pale linen, a squared spine and an arch print sit on a fine slate surface. The natural paper edges match the uncoated stock. |
| Glossy Magazine | The full-bleed illustration runs to the edge of the flexible cover. Glossy white leaves share its flush trim. |
| Enterprise DRM | A slim matte report has a square spine and plain, cool white edges. The interior still carries the tiled watermark. Changing back to another preset releases the print guard. |

Drag an interior corner slowly to compare paper stiffness. The magazine leaves bend most readily, followed by the report, the linen journal and finally the thicker monograph stock. The magazine cover is a little stiffer than its pages.

With sound on, hold the corner still until the rustle fades. Release it before halfway, then turn the page fully. The return should sound quieter. Compare the long rustle of satin stock with the short flick of a glossy leaf. Close the magazine and then the leather case to hear the difference between flexible paper and a rigid board.

Keyboard focus uses the same brass outline as the settings button. The outline follows the focused control or reader region.

## Repeatable browser checks

Run `pnpm build` and `pnpm test:browser`, then open the printed loopback address in each target browser. Keep the tab in the foreground. The test builds a separate Vanilla fixture in a temporary directory. It reports its result in the page and the local terminal. Stop the fixture with Ctrl+C. The test route is excluded from normal example builds.

The checks turn the cover, use the RTL keyboard shortcut, exercise 320 × 568 and 844 × 390 layouts, open the PDF text view and check search through all 120 pages of a generated PDF. They also exercise the settings fallback without native popovers and render the page-turn synthesizer into an offline audio buffer. With WebGL2 and motion enabled, inspect the captured frame for a raised sheet, continuous spine and two printed pages. The test checks that the capture contains pixels and that releasing the drag lands on the correct page.

The custom element checks switch all four bindings, render the alternate cover previews and verify the paper edges, cover descriptions and reading position. With WebGL2 and motion enabled, they open and close each cover in a phone layout and check the visible angle in both directions. They also check that the print guard follows the Enterprise preset. The offline audio checks compare the decay of all four paper finishes and detect silent or clipped turns.

## Loading optional editions

The shared demos create the image source immediately. The other editions load their example content and adapter when selected. The Vanilla custom element also loads on first use and gets its minified shadow styles from Vite's inline CSS import. The browser test switches formats while a module is loading, then checks the element's computed toolbar styles.

The demos use the [optional Vite plugin](./getting-started.md#building-with-vite) to separate Three.js core from the renderer. Rollup needs help resolving the engine's static imports to the same core file that Three.js re-exports. Rolldown defers the renderer on its own. Both builds can cache the core file separately. Verify that split when changing Three.js or Vite.

Run `pnpm test:bundles` after building the examples. It walks each production manifest, counts every imported JavaScript file once and measures both minified and gzipped bytes. Both the 2D and complete 3D startup totals must be smaller than the 0.1.2 builds. Each startup chunk must stay under 500 kB. The checks also verify that the PDF runtime, optional editions and custom element stay off the initial path.

## Findings and changes

| What the reader experienced | Change | Regression coverage |
| --- | --- | --- |
| A blank Vanilla stage when a stylesheet sized it with absolute positioning | Preserve host positioning and set a relative anchor only for an unpositioned stage. | `defaultUI.test.ts` |
| React Strict Mode could dispose the source before its first real render. A custom element could do the same when its options changed. | Skip the synchronous React probe. Transfer the source across connected element reconfiguration and dispose it on replacement or teardown. | React `PaivaBook.test.tsx`, `element.test.ts` |
| Raster images could appear upside down while SVG pages looked correct. | Apply the bitmap UV transform on covers, resting pages and both sides of a turning sheet. | `textureCache.test.ts` and a labeled PNG in Chromium |
| A turn could reverse near the spine, clip the lifted corner or finish on an outdated spread. | Keep the bend continuous, reserve space for a raised sheet, and cancel old turns when layout or direction changes. | `curlMath.test.ts`, `coverKinematics.test.ts` |
| Single-page turns spent half their travel out of sight. A short backward pull could commit a turn. | Map the gesture to the visible half of the arc, keep hard boards rigid and use the same release threshold in both directions. | `coverKinematics.test.ts`, `themeAndA11y.test.ts` and phone browser checks |
| Turns shared a pitched sound, a held page kept rustling and rapid jumps sounded all at once. | Give each paper finish a distinct sound and time the lift and landing of each sheet to its motion. | `audioController.test.ts`, `bookEngine.test.ts` and offline Web Audio checks |
| The book looked flat and detached from the surface. | Add a recessed cover joint, curved gutter, paper grain, fanned leaf edges and contact shadows that follow the resting boards. | `coverKinematics.test.ts` and visual checks |
| Page edges could miss a tap, while empty desk space could turn a page. | Use the projected book bounds for both pointer and touch input. Keep HTML controls clickable, mirror RTL and honor reduced motion. | `themeAndA11y.test.ts` |
| Loading neighboring pages could displace a visible texture or return an already released one. | Pin the origin, destination and covers, prioritize nearby previews and check texture ownership before binding. | `textureCache.test.ts`, `bookEngine.test.ts` |
| The toolbar crowded small screens, sound could stay off, and a late outline could update an unmounted drawer. | Group secondary controls, restore focus on Escape, refresh localized labels and ignore stale outlines. | `defaultUI.test.ts` |
| Image descriptions were unused and the stage could be blank without WebGL2. | Label the canvas in logical reading order and draw flat spreads when a 2D context is available. | `adapters.test.ts`, `bookEngine.test.ts` |
| Opening an image demo also loaded the PDF runtime. A failed PDF load could leave retries stuck. | Import PDF.js on demand, cancel unfinished loads on disposal and allow fresh retries. | `adapters.test.ts` and the built Vanilla demo |
| Reattaching an element could reuse a disposed source. | `sourceFactory` provides a fresh source per connection. State-preserving moves keep the current reader. | `element.test.ts` |
| The PDF canvas offered page announcements without readable paragraphs. | Add labeled page articles in reading order, tagged headings, figure descriptions, named links and a scrollable text view. | `adapters.test.ts`, `defaultUI.test.ts` and the tagged PDF browser fixture |
| Controls could crowd a short viewport or overlap the system UI. | Give the menu visible labels, scrolling and keyboard focus. Reserve space around safe areas and provide a settings fallback. | `defaultUI.test.ts` and browser checks |
| A reader with neither canvas context had a blank stage. | Display available page text or image descriptions. A failed WebGL import also falls back to 2D or text. | `bookEngine.test.ts` and Chromium with canvas contexts disabled |

## Verification results

| Environment | Result |
| --- | --- |
| Safari 27.2 on macOS | Passed the WebGL2 turn, RTL, tagged PDF, phone layouts, element, long document and offline audio checks. |
| Firefox 162.0 on macOS | Passed the same checks in an isolated profile. A background tab stalled a turn during an earlier run. Keep the fixture visible because the renderer pauses on hidden documents. |
| Safari 27.0 on the iPhone 17e simulator | Passed the same checks. The production cover and controls also fit the phone viewport in Safari. |
| Chromium 159 with software WebGL | Passed the browser fixture. Additional checks covered the Vanilla, React and Vue demos, HTML controls, navigation, custom toolbars and the image and text fallbacks. |

The full unit suite passed 133 tests in 14 files. The browser fixture checks the midpoint canvas and landing page. It leaves the frame visible for inspection. It does not compare the image to a pixel baseline.

### Measured startup JavaScript

The table uses decimal kB and counts the production image edition's full startup JavaScript, including the deferred renderer on WebGL2 devices. These figures exclude CSS, artwork, source maps and later interactions.

| Demo | 0.1.2 3D | Current 3D | Current 3D gzip | Without WebGL2 | Without WebGL2 gzip |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vanilla | 722.18 | 708.24 | 184.91 | 385.45 | 106.84 |
| Vue | 798.34 | 783.64 | 213.76 | 460.85 | 135.69 |
| React | 952.75 | 937.49 | 255.54 | 614.69 | 177.47 |

The renderer costs 322.79 kB (78.07 kB gzip) when needed. Chromium with WebGL disabled fetched only the Vanilla entry and Three.js core at startup. The alternate SVG covers load when the reader selects their preset in **Images**. The PDF edition loads the adapter, PDF.js and the worker separately. The worker alone is about 1.38 MB before transfer compression.

## Release checks that still need hardware or source material

- Check touch gestures, sustained GPU performance and sound through speakers on physical devices. The browser checks use synthetic input and render the synthesizer to an offline buffer.
- Check representative documents with screen readers such as VoiceOver and NVDA. Reading order depends on authoring quality. Scans may require OCR. Complex tables and forms may need a separate accessible edition.
- Canvas2D shows flat pages. The text fallback needs source text or meaningful image descriptions. PDF extraction cannot create missing descriptions.

See [architecture](./architecture.md), [adapters](./adapters.md), [customization](./customization.md) and [sound and physics](./sound-and-physics.md) for implementation details.
