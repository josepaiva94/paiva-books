<script setup lang="ts">
import {
  PaivaBook as CorePaivaBook,
  type BookMaterialOptions,
  type BookViewMode,
  type InteractionOptions,
  type OutlineItem,
  type PageSource,
  type PaivaBookBranding,
  type PaivaBookEvents,
  type PaivaBookInstance,
  type PaivaBookLocale,
  type PaivaBookPlugin,
  type PaivaBookState,
  type PaivaBookTheme,
  type PaivaBookUIController,
  type PaivaBookUIOptions,
  type PhysicsOptions,
  type SoundOptions,
} from '@paiva-books/core';
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';

export interface PaivaBookProps {
  source: PageSource;
  page?: number;
  defaultPage?: number;
  showCover?: boolean;
  materials?: BookMaterialOptions;
  theme?: PaivaBookTheme;
  branding?: PaivaBookBranding;
  ui?: boolean | PaivaBookUIOptions | PaivaBookUIController;
  sound?: SoundOptions;
  physics?: PhysicsOptions;
  interaction?: InteractionOptions;
  locale?: Partial<PaivaBookLocale>;
  plugins?: PaivaBookPlugin[];
  textureCacheSize?: number;
  maxPixelRatio?: number;
}

const props = withDefaults(defineProps<PaivaBookProps>(), {
  showCover: true,
  ui: true,
});

const emit = defineEmits<{
  'update:page': [page: number];
  ready: [payload: PaivaBookEvents['ready']];
  pageChange: [payload: PaivaBookEvents['pageChange']];
  flipStart: [payload: PaivaBookEvents['flipStart']];
  flipProgress: [payload: PaivaBookEvents['flipProgress']];
  flipEnd: [payload: PaivaBookEvents['flipEnd']];
  zoomChange: [payload: PaivaBookEvents['zoomChange']];
  themeChange: [payload: PaivaBookEvents['themeChange']];
  modeChange: [payload: PaivaBookEvents['modeChange']];
  sourceError: [payload: PaivaBookEvents['sourceError']];
}>();

defineSlots<{
  toolbar?: (props: { book: PaivaBookInstance; state: PaivaBookState }) => unknown;
  loading?: (props: { progress: number }) => unknown;
  toc?: (props: { items: OutlineItem[] }) => unknown;
  thumbnails?: (props: { pageCount: number }) => unknown;
  emptyState?: () => unknown;
  errorState?: (props: { error: Error; retry: () => void }) => unknown;
  bookplate?: (props: { branding: PaivaBookBranding }) => unknown;
}>();

const containerRef = ref<HTMLElement | null>(null);
const instance = shallowRef<PaivaBookInstance | null>(null);
const unsubs: Array<() => void> = [];

function isUIController(value: unknown): value is PaivaBookUIController {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mount' in value &&
    typeof (value as PaivaBookUIController).mount === 'function'
  );
}

function mountBook() {
  const el = containerRef.value;
  if (!el || typeof window === 'undefined') return;

  cleanupBook();

  const book = new CorePaivaBook(el, {
    source: props.source,
    initialPage: props.page ?? props.defaultPage ?? 0,
    showCover: props.showCover,
    materials: props.materials,
    theme: props.theme,
    branding: props.branding,
    ui: props.ui === false ? false : isUIController(props.ui) ? props.ui : undefined,
    sound: props.sound,
    physics: props.physics,
    interaction: props.interaction,
    locale: props.locale,
    plugins: props.plugins,
    textureCacheSize: props.textureCacheSize,
    maxPixelRatio: props.maxPixelRatio,
  });

  instance.value = book;

  unsubs.push(
    book.on('ready', (payload) => emit('ready', payload)),
    book.on('pageChange', (payload) => {
      emit('update:page', payload.page);
      emit('pageChange', payload);
    }),
    book.on('flipStart', (payload) => emit('flipStart', payload)),
    book.on('flipProgress', (payload) => emit('flipProgress', payload)),
    book.on('flipEnd', (payload) => emit('flipEnd', payload)),
    book.on('zoomChange', (payload) => emit('zoomChange', payload)),
    book.on('themeChange', (payload) => emit('themeChange', payload)),
    book.on('modeChange', (payload) => emit('modeChange', payload)),
    book.on('sourceError', (payload) => emit('sourceError', payload)),
  );
}

function cleanupBook() {
  for (const unsub of unsubs) unsub();
  unsubs.length = 0;
  instance.value?.destroy();
  instance.value = null;
}

onMounted(mountBook);
onBeforeUnmount(cleanupBook);

watch(
  () => props.source,
  () => mountBook(),
);

watch(
  () => props.page,
  (nextPage) => {
    if (nextPage !== undefined && instance.value) {
      if (instance.value.getState().currentPage !== nextPage) {
        void instance.value.goToPage(nextPage, { animate: true });
      }
    }
  },
);

watch(
  () => props.theme,
  (nextTheme) => {
    if (nextTheme) instance.value?.setTheme(nextTheme);
  },
  { deep: true },
);

watch(
  () => props.branding,
  (nextBranding) => {
    if (nextBranding) instance.value?.setBranding(nextBranding);
  },
  { deep: true },
);

watch(
  () => props.locale,
  (nextLocale) => {
    if (nextLocale) instance.value?.setLocale(nextLocale);
  },
  { deep: true },
);

watch(
  () => props.sound,
  (nextSound) => {
    if (nextSound) instance.value?.setSound(nextSound);
  },
  { deep: true },
);

defineExpose({
  next: async () => instance.value?.next(),
  prev: async () => instance.value?.prev(),
  goToPage: async (page: number, opts?: { animate?: boolean }) =>
    instance.value?.goToPage(page, opts),
  setZoom: (level: number, origin?: { x: number; y: number }) =>
    instance.value?.setZoom(level, origin),
  resetView: () => instance.value?.resetView(),
  setMode: (mode: BookViewMode) => instance.value?.setMode(mode),
  setSound: (opts: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>) =>
    instance.value?.setSound(opts),
  setTheme: (nextTheme: PaivaBookTheme) => instance.value?.setTheme(nextTheme),
  setBranding: (nextBranding: Partial<PaivaBookBranding>) =>
    instance.value?.setBranding(nextBranding),
  setLocale: (messages: Partial<PaivaBookLocale>) => instance.value?.setLocale(messages),
  getState: () => instance.value?.getState() ?? null,
  getInstance: () => instance.value,
});
</script>

<template>
  <div ref="containerRef" data-pb-vue-host="">
    <div style="display: none" aria-hidden="true">
      <slot name="emptyState" />
    </div>
  </div>
</template>
