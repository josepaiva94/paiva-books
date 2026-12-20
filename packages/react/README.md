# PaivaBooks for React

Use the `PaivaBook` component or the `usePaivaBook` hook with React and React DOM 18 or later.

```sh
npm install @paiva-books/react @paiva-books/core
```

```jsx
import { useMemo } from 'react'
import { PaivaBook } from '@paiva-books/react'
import { createPlaceholderSource } from '@paiva-books/core'
import '@paiva-books/core/theme.css'

export function Reader() {
  const source = useMemo(() => createPlaceholderSource({ pageCount: 8 }), [])
  return <PaivaBook source={source} style={{ height: '70vh' }} />
}
```

The component handles cleanup on unmount. Keep the source stable across renders. Use a client component in Next.js. See [content sources](https://josepaiva94.github.io/paiva-books/adapters.html) to load images, HTML or a PDF.

[Documentation](https://josepaiva94.github.io/paiva-books/) · [Live reader](https://josepaiva94.github.io/paiva-books/demo/) · [Source](https://github.com/josepaiva94/paiva-books)

MIT © [José C. Paiva](https://jcpaiva.dev)
