# Reader API

Create a `PaivaBook` with a container and a source. The controller exposes [navigation](#navigation), [events](#events) and live settings. Page indices start at **zero**. A double-page spread can contain two indices.

```ts
import { PaivaBook, createPlaceholderSource } from '@paiva-books/core'

const stage = document.querySelector<HTMLElement>('#book')!
const book = new PaivaBook(stage, {
  source: createPlaceholderSource({ pageCount: 8 }),
  initialPage: 0,
  interaction: { mode: 'auto', direction: 'ltr' },
})

book.on('ready', ({ pageCount }) => console.log(pageCount))
```

The [getting started guide](./getting-started.md) adds the default toolbar and theme. Without a toolbar, connect your own buttons to the methods below.

## Navigation

| Method | Effect |
| --- | --- |
| `next()`, `prev()` | Move by a spread or by a single page in phone mode. |
| `goToPage(index, { animate: false })` | Jump directly to the spread containing an index. Omit the options for a normal turn. |
| `getState()` | Read readiness, visible page indices, current page, page count, mode, zoom and sound settings. |
| `setMode(mode)` | Choose `'single'`, `'double'` or `'auto'`. The default automatic breakpoint is 768 CSS pixels. |
| `setZoom(level)`, `resetView()` | Zoom in or restore the original framing. |
| `setBookmark(index)`, `toggleBookmark()` | Set a bookmark or toggle it on the current page. Pass `null` to clear. |
| `search(query)` | Get a promise for matching page indices and snippets on searchable sources. |
| `setTextView(true)` | Open selectable text when available. Pass `false` to return to the book. |

## Events

`on` returns a function that removes the listener. `once` handles just the next occurrence. Use `pageChange` to persist a reading position after the page changes.

```ts
const unsubscribe = book.on('pageChange', ({ visiblePages, totalPages }) => {
  const pages = visiblePages.map(i => i + 1).join('–')
  console.log(pages + ' of ' + totalPages)
})

// Later, when this listener is no longer needed
unsubscribe()
```

| Event | Useful fields |
| --- | --- |
| `ready` | `pageCount`, `currentPage`, `mode`, `aspectRatio` |
| `pageChange` | `page`, `previousPage`, `visiblePages`, `spreadIndex`, `totalPages` |
| `flipStart` | `fromPage`, `toPage`, `corner`, `direction` |
| `flipProgress` | `progress` from 0 to 1, `curlAngle` in radians, `velocity` |
| `flipEnd` | `completed`, `currentPage`, `direction` |
| `sourceError` | `error`, `phase`, `recoverable`, optional `pageIndex` |

A drag can end with `completed: false`. Use `ready` and `pageChange` for navigation that also works with reduced motion.

## Live settings

- Use `setMaterials()`, `setTheme()` and `setBranding()` to change the [appearance](./customization.md).
- Use `setPhysics()` and `setSound()` to change [page motion and audio](./sound-and-physics.md).
- Use `setInteraction({ direction: 'rtl' })` to switch reading direction and `setLocale()` to change labels.
- Use `setUI(false)` to remove reader controls or pass a UI controller to replace them.

## Lifecycle

Call `resize()` after showing a hidden reader and `reload()` to refresh its source. Call `destroy()` when the host unmounts. The reader releases its source, listeners, audio context and rendering resources.

The [options and instance types](https://github.com/josepaiva94/paiva-books/blob/main/packages/core/src/types/options.ts) and [event definitions](https://github.com/josepaiva94/paiva-books/blob/main/packages/core/src/types/events.ts) describe the complete signatures.
