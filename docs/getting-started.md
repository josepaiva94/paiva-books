# Getting started

Use sample pages to get a working reader before connecting your own files. Pick the section for your application. Each example uses a bundler such as Vite and gives the reader a height so it has room to draw.

## JavaScript

```sh
npm install @paiva-books/core
```

Add the stage to your HTML.

```html
<div id="book" style="height: 70vh"></div>
```

Run this module after the stage exists. The sample source generates eight pages in the browser.

```js
import { PaivaBook, createPlaceholderSource } from '@paiva-books/core'
import { createDefaultUI } from '@paiva-books/core/ui'
import '@paiva-books/core/theme.css'

const book = new PaivaBook(document.getElementById('book'), {
  source: createPlaceholderSource({ pageCount: 8 }),
  ui: createDefaultUI(),
})
```

Tap the outer edge, drag a corner or focus the reader and press an arrow key. To build your own controls, omit `ui` and use the [reader API](./api.md). Call `book.destroy()` when removing the stage.

## React

In a React 18 or later application, install both packages. Use a client component if your framework renders pages on the server.

```sh
npm install @paiva-books/core @paiva-books/react
```

```jsx
'use client'

import { useMemo } from 'react'
import { PaivaBook } from '@paiva-books/react'
import { createPlaceholderSource } from '@paiva-books/core'
import '@paiva-books/core/theme.css'

export function Reader() {
  const source = useMemo(() => createPlaceholderSource({ pageCount: 8 }), [])
  return <PaivaBook source={source} style={{ height: '70vh' }} />
}
```

Keep the source stable when the parent re-renders. The component takes care of cleanup. Use `onPageChange` to store the current position.

## Vue

In Vue 3.3 or later, use a single-file component. The component handles mounting and cleanup, and `v-model:page` keeps your page index in sync.

```sh
npm install @paiva-books/core @paiva-books/vue
```

```vue
<script setup>
import { ref } from 'vue'
import { PaivaBook } from '@paiva-books/vue'
import { createPlaceholderSource } from '@paiva-books/core'
import '@paiva-books/core/theme.css'

const page = ref(0)
const source = createPlaceholderSource({ pageCount: 8 })
</script>

<template>
  <PaivaBook v-model:page="page" :source="source" style="height: 70vh" />
</template>
```

## Web component

Install `@paiva-books/core` and add a custom element to your page. The element includes its own styles.

```html
<paiva-book id="book" style="display: block; height: 70vh"></paiva-book>
```

Import the element in a browser module. Assign the source as a JavaScript property.

```js
import '@paiva-books/core/element'
import { createPlaceholderSource } from '@paiva-books/core'

const reader = document.getElementById('book')
reader.source = createPlaceholderSource({ pageCount: 8 })
```

Use [slots and CSS parts](./customization.md) to customize its controls.

## Bring your own pages

For images, replace the placeholder with an image source. Each entry describes one page, including the front and back covers. Set `showCover: false` for documents without covers.

```js
import { createImageSource } from '@paiva-books/core/images'

const source = createImageSource({
  pages: [
    { full: '/cover.webp', alt: 'Architectura, volume IV' },
    { full: '/arcade.webp', alt: 'A line of arches in the afternoon sun' },
    { full: '/dome.webp', alt: 'Elevation of a ribbed dome' },
    { full: '/back.webp', alt: 'Atelier Press' },
  ],
})
```

Replace the example paths with your own files. For PDFs, install `pdfjs-dist@^5` and supply the matching worker. The [content source guide](./adapters.md) covers worker setup, text access, interactive HTML and custom sources.

## Building with Vite

For a new project, use Node.js 24 and `npm install -D vite@8`. [Vite 8 uses Rolldown and Oxc](https://vite.dev/guide/migration.html) and the examples above install without esbuild. A plain JavaScript reader can use Vite's default production build.

If your app imports React DOM and the reader together, or you use Vite 6, add `paivaBooks()` alongside your existing plugins in `vite.config.mjs`. The plugin is available in builds after 0.1.2.

```js
import { paivaBooks } from '@paiva-books/core/vite'

export default {
  plugins: [paivaBooks()],
}
```

The plugin gives Three.js core its own cacheable file and keeps the WebGL renderer on demand. A device without WebGL2 can skip that download. It leaves existing manual chunk rules in control. Import the plugin only in your Vite config.

## Troubleshooting

- **Empty stage** — Check that the host has a nonzero width and height at mount time. Call `book.resize()` when revealing a hidden container.
- **Missing controls** — In plain JavaScript, import the theme CSS and provide `createDefaultUI()`. The framework components include the controls by default.
- **Flat pages** — Check the browser's WebGL2 support and reduced motion setting. The reader can display a flat spread when WebGL2 is unavailable.
- **Unexpected page number** — The first page has index `0`. Add one when displaying a page number to a reader.
- **npm asks about esbuild** — Run `npm explain esbuild` to identify the dependency. Vite 6 installs esbuild for builds. PaivaBooks itself has no install scripts. Check the [Vite migration guide](https://vite.dev/guide/migration.html) before upgrading an existing app.
