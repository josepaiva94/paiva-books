# PaivaBooks for Vue

Use the `PaivaBook` component or the `usePaivaBook` composable with Vue 3.3 or later.

```sh
npm install @paiva-books/vue @paiva-books/core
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

The page index starts at zero. The component handles cleanup on unmount. See [content sources](https://josepaiva94.github.io/paiva-books/adapters.html) to load images, HTML or a PDF.

[Documentation](https://josepaiva94.github.io/paiva-books/) · [Live reader](https://josepaiva94.github.io/paiva-books/demo/) · [Source](https://github.com/josepaiva94/paiva-books)

MIT © [José C. Paiva](https://jcpaiva.dev)
