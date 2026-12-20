<script setup lang="ts">
import {
  createBrandPresets,
  installSettingsFallback,
  createExampleSource,
  type Edition,
} from '@paiva-books/example-shared';
import { PaivaBook } from '@paiva-books/vue';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

let cleanupSettings: (() => void) | undefined;
onMounted(() => { cleanupSettings = installSettingsFallback(); });
onUnmounted(() => cleanupSettings?.());

const presets = createBrandPresets();
const presetIdx = ref(0);
const sourceKind = ref<Edition>('images');
const customSlots = ref(false);
const page = ref(0);
const bookRef = ref<InstanceType<typeof PaivaBook> | null>(null);

const activePreset = computed(() => presets[presetIdx.value]!);

const source = computed(() => createExampleSource(sourceKind.value, pdfWorkerUrl));
watch([source, activePreset], ([edition, preset]) => {
  edition.setCovers?.(preset.covers, bookRef.value);
}, { flush: 'post' });

function switchSource(kind: Edition) {
  if (kind === sourceKind.value) return;
  page.value = 0;
  sourceKind.value = kind;
}
</script>

<template>
  <div class="layout">
    <header class="masthead">
      <h1>PaivaBooks <small>Vue 3</small></h1>
      <div class="sources" role="group" aria-label="Content source">
        <button
          v-for="kind in ['images', 'html', 'pdf'] as const"
          :key="kind"
          type="button"
          :aria-pressed="sourceKind === kind"
          @click="switchSource(kind)"
        >
          {{ kind === 'images' ? 'Images' : kind === 'html' ? 'Interactive HTML' : 'Live PDF' }}
        </button>
      </div>
      <button class="settings" type="button" popovertarget="settings" aria-label="Book settings">
        <span>{{ activePreset.name }}</span>
      </button>
    </header>

    <aside id="settings" popover="auto" aria-label="Book settings">
      <h2>Book settings</h2>
      <div class="preset-list" role="group" aria-label="Brand preset">
        <button
          v-for="(p, idx) in presets"
          :key="p.id"
          type="button"
          class="preset-card"
          :data-preset-id="p.id"
          :aria-pressed="idx === presetIdx"
          @click="presetIdx = idx"
        >
          <strong>{{ p.name }}</strong>
          <small>{{ p.tagline }}</small>
        </button>
      </div>
      <h3>Vue controls</h3>
      <div class="btn-row">
        <button type="button" :aria-pressed="customSlots" @click="customSlots = !customSlots">
          Custom toolbar slot
        </button>
        <button type="button" @click="bookRef?.goToPage(0)">Cover</button>
      </div>
      <p>Drag a corner or tap the edge to turn a page. Double-tap to zoom.</p>
    </aside>

    <main class="stage-wrap">
      <PaivaBook
        ref="bookRef"
        v-model:page="page"
        :source="source"
        :theme="activePreset.theme"
        :materials="activePreset.materials"
        :physics="activePreset.physics"
        :branding="activePreset.branding"
        style="width: 100%; height: 100%"
      >
        <template v-if="customSlots" #toolbar="{ book, state }">
          <div class="custom-bar">
            <button type="button" @click="book.prev()">Previous</button>
            <button type="button" @click="book.next()">Next</button>
            <span class="pill">
              {{ activePreset.name }} · Page {{ state.currentPage + 1 }} / {{ state.pageCount }}
            </span>
          </div>
        </template>
      </PaivaBook>
    </main>
  </div>
</template>
