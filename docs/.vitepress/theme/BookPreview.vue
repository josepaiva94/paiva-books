<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import type { PaivaBook } from '@paiva-books/core'
import '@paiva-books/core/theme.css'
import { withBase } from 'vitepress'
import { createEditorialImagePages } from '../../../examples/shared/src/architectura'

const stage = ref<HTMLElement>()
const message = ref('Opening the book…')
const first = ref(true)
const last = ref(true)
const failed = ref(false)
let book: PaivaBook | undefined

function syncPages() {
  if (!book) return
  const { visiblePages, pageCount } = book.getState()
  first.value = visiblePages.includes(0)
  last.value = visiblePages.includes(pageCount - 1)
  message.value = visiblePages.map(i => i + 1).join('–') + ' of ' + pageCount
}

onMounted(async () => {
  try {
    const [{ PaivaBook }, { createImageSource }] = await Promise.all([
      import('@paiva-books/core'),
      import('@paiva-books/core/images'),
    ])
    if (!stage.value) return
    book = new PaivaBook(stage.value, {
      source: createImageSource({ pages: createEditorialImagePages() }),
      initialPage: 3,
      branding: { title: 'Architectura' },
      sound: { enabled: false },
      interaction: { singlePageBreakpoint: 420, wheelZoom: false },
      theme: { lighting: { castShadows: false }, backdrop: { type: 'transparent' } },
      materials: {
        binding: 'hardcover',
        boardOverhang: 0.011,
        cover: { finish: 'leather', color: '#0d3532' },
        paper: { finish: 'satin', tint: '#fcf7eb' },
        pageEdges: { style: 'gilded', color: '#dabb79' },
      },
      physics: { paperStiffness: 0.68, gravitySag: 0.1, springFrequency: 11, damping: 0.88 },
    })
    book.on('ready', syncPages)
    book.on('pageChange', syncPages)
    book.on('modeChange', syncPages)
    book.on('sourceError', () => { failed.value = true })
  } catch {
    failed.value = true
  }
})

onBeforeUnmount(() => book?.destroy())
</script>

<template>
  <figure class="specimen">
    <div ref="stage" class="book-stage"></div>
    <figcaption v-if="failed">
      Preview unavailable. <a :href="withBase('/demo/')" target="_blank" rel="noopener">Try the full reader</a>
    </figcaption>
    <figcaption v-else>
      <button aria-label="Previous page" :disabled="first" @click="book?.prev()">
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M17 10H3M9 4L3 10L9 16"/></svg>
      </button>
      <span>{{ message }}</span>
      <button aria-label="Next page" :disabled="last" @click="book?.next()">
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M3 10H17M11 4L17 10L11 16"/></svg>
      </button>
    </figcaption>
  </figure>
</template>
