# PaivaBooks for the web

Read images, PDF documents and HTML layouts with 3D page turns, keyboard navigation and touch controls. The engine is written in TypeScript. It can also run as a [custom element](https://books.jcpaiva.dev/getting-started.html#web-component).

```sh
npm install @paiva-books/core
```

Give the reader a container with a height.

```html
<div id="book" style="height: 70vh"></div>
```

```js
import { PaivaBook, createPlaceholderSource } from '@paiva-books/core'
import { createDefaultUI } from '@paiva-books/core/ui'
import '@paiva-books/core/theme.css'

const book = new PaivaBook(document.getElementById('book'), {
  source: createPlaceholderSource({ pageCount: 8 }),
  ui: createDefaultUI(),
})
```

Call `book.destroy()` when removing the reader. Replace the sample pages with a source from `@paiva-books/core/images`, `@paiva-books/core/html` or `@paiva-books/core/pdf`. The [PDF adapter](https://books.jcpaiva.dev/adapters.html) also needs `pdfjs-dist` version 4 or 5 and a matching worker.

For larger Vite apps, the [optional Vite plugin](https://books.jcpaiva.dev/getting-started.html#building-with-vite) splits Three.js core into a cacheable file and keeps WebGL loading on demand.

[Documentation](https://books.jcpaiva.dev/) · [Live reader](https://books.jcpaiva.dev/demo/) · [Source](https://github.com/josepaiva94/paiva-books)

MIT © [José C. Paiva](https://jcpaiva.dev)
