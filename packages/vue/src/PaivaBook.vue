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
  type PaivaBookUISlots,
  type PhysicsOptions,
  type SoundOptions,
} from '@paiva-books/core';
import { createDefaultUI } from '@paiva-books/core/ui';
import {
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  shallowRef,
  useSlots,
  watch,
} from 'vue';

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
  bookmarkChange: [payload: PaivaBookEvents['bookmarkChange']];
  sourceError: [payload: PaivaBookEvents['sourceError']];
}>();

defineSlots<{
  toolbar?: (props: { book: PaivaBookInstance; state: PaivaBookState }) => unknown;
  loading?: (props: { progress: number }) => unknown;
  toc?: (props: { book: PaivaBookInstance; items: OutlineItem[] }) => unknown;
  thumbnails?: (props: { book: PaivaBookInstance; pageCount: number }) => unknown;
  emptyState?: (props: { book: PaivaBookInstance }) => unknown;
  errorState?: (props: { book: PaivaBookInstance; error: Error; retry: () => void }) => unknown;
  bookplate?: (props: { book: PaivaBookInstance; branding: PaivaBookBranding }) => unknown;
}>();

const slots = useSlots();
const containerRef = ref<HTMLElement | null>(null);
const instance = shallowRef<PaivaBookInstance | null>(null);
const liveState = ref<PaivaBookState | null>(null);
const isClient = typeof window !== 'undefined';

interface SlotTarget<T> {
  el: HTMLElement;
  ctx: T;
}

const toolbarSlot = shallowRef<SlotTarget<{ book: PaivaBookInstance; state: PaivaBookState }> | null>(null);
const loadingSlot = shallowRef<SlotTarget<{ progress: number }> | null>(null);
const tocSlot = shallowRef<SlotTarget<{ items: OutlineItem[] }> | null>(null);
const thumbnailsSlot = shallowRef<SlotTarget<{ pageCount: number }> | null>(null);
const emptyStateSlot = shallowRef<SlotTarget<{ book: PaivaBookInstance }> | null>(null);
const errorStateSlot = shallowRef<SlotTarget<{ error: Error; retry: () => void }> | null>(null);
const bookplateSlot = shallowRef<SlotTarget<{ branding: PaivaBookBranding }> | null>(null);

const unsubs: Array<() => void> = [];
let lastSlotMask = '';

const slotMap = slots as Record<string, unknown>;

function computeSlotMask(): string {
  return ['toolbar', 'loading', 'toc', 'thumbnails', 'emptyState', 'errorState', 'bookplate']
    .map((name) => (slotMap[name] ? '1' : '0'))
    .join('');
}

function isUIController(value: unknown): value is PaivaBookUIController {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mount' in value &&
    typeof (value as PaivaBookUIController).mount === 'function'
  );
}

function buildUIController(): false | PaivaBookUIController {
  lastSlotMask = computeSlotMask();
  if (props.ui === false) return false;
  if (isUIController(props.ui)) return props.ui;

  const uiOpts: PaivaBookUIOptions =
    typeof props.ui === 'object' && props.ui !== null ? { ...props.ui } : {};
  const mergedSlots: PaivaBookUISlots = { ...(uiOpts.slots ?? {}) };

  const bindSlot = <T>(
    name: string,
    targetRef: { value: SlotTarget<T> | null },
  ) => {
    if (!slotMap[name]) return undefined;
    return (hostEl: HTMLElement, ctx: T) => {
      targetRef.value = { el: hostEl, ctx };
      return () => {
        targetRef.value = null;
      };
    };
  };

  const tb = bindSlot<{ book: PaivaBookInstance; state: PaivaBookState }>('toolbar', toolbarSlot);
  if (tb) mergedSlots.toolbar = tb;
  const ld = bindSlot<{ progress: number }>('loading', loadingSlot);
  if (ld) mergedSlots.loading = ld;
  const tc = bindSlot<{ items: OutlineItem[] }>('toc', tocSlot);
  if (tc) mergedSlots.toc = tc;
  const th = bindSlot<{ pageCount: number }>('thumbnails', thumbnailsSlot);
  if (th) mergedSlots.thumbnails = th;
  const em = bindSlot<{ book: PaivaBookInstance }>('emptyState', emptyStateSlot);
  if (em) mergedSlots.emptyState = em;
  const er = bindSlot<{ error: Error; retry: () => void }>('errorState', errorStateSlot);
  if (er) mergedSlots.errorState = er;
  const bp = bindSlot<{ branding: PaivaBookBranding }>('bookplate', bookplateSlot);
  if (bp) mergedSlots.bookplate = bp;

  return createDefaultUI({ ...uiOpts, slots: mergedSlots });
}

function refreshUI() {
  if (!instance.value) return;
  toolbarSlot.value = null;
  loadingSlot.value = null;
  tocSlot.value = null;
  thumbnailsSlot.value = null;
  emptyStateSlot.value = null;
  errorStateSlot.value = null;
  bookplateSlot.value = null;
  instance.value.setUI(buildUIController());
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
    ui: buildUIController(),
    sound: props.sound,
    physics: props.physics,
    interaction: props.interaction,
    locale: props.locale,
    plugins: props.plugins,
    textureCacheSize: props.textureCacheSize,
    maxPixelRatio: props.maxPixelRatio,
  });

  instance.value = book;
  liveState.value = book.getState();

  const sync = () => {
    liveState.value = book.getState();
  };

  unsubs.push(
    book.on('ready', (payload) => {
      sync();
      emit('ready', payload);
    }),
    book.on('pageChange', (payload) => {
      sync();
      emit('update:page', payload.page);
      emit('pageChange', payload);
    }),
    book.on('flipStart', (payload) => {
      sync();
      emit('flipStart', payload);
    }),
    book.on('flipProgress', (payload) => emit('flipProgress', payload)),
    book.on('flipEnd', (payload) => {
      sync();
      emit('flipEnd', payload);
    }),
    book.on('zoomChange', (payload) => {
      sync();
      emit('zoomChange', payload);
    }),
    book.on('themeChange', (payload) => emit('themeChange', payload)),
    book.on('modeChange', (payload) => {
      sync();
      emit('modeChange', payload);
    }),
    book.on('bookmarkChange', (payload) => {
      sync();
      emit('bookmarkChange', payload);
    }),
    book.on('sourceError', (payload) => emit('sourceError', payload)),
  );
}

function cleanupBook() {
  for (const unsub of unsubs) unsub();
  unsubs.length = 0;
  toolbarSlot.value = null;
  loadingSlot.value = null;
  tocSlot.value = null;
  thumbnailsSlot.value = null;
  emptyStateSlot.value = null;
  errorStateSlot.value = null;
  bookplateSlot.value = null;
  instance.value?.destroy();
  instance.value = null;
  liveState.value = null;
}

onMounted(mountBook);
onBeforeUnmount(cleanupBook);
onUpdated(() => {
  if (instance.value && computeSlotMask() !== lastSlotMask) {
    refreshUI();
  }
});

watch(
  () => props.source,
  () => mountBook(),
);

watch(
  () => props.ui,
  () => refreshUI(),
  { deep: true },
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
  () => props.materials,
  (nextMaterials) => {
    if (nextMaterials) instance.value?.setMaterials(nextMaterials);
  },
  { deep: true },
);

watch(
  () => props.physics,
  (nextPhysics) => {
    if (nextPhysics) instance.value?.setPhysics(nextPhysics);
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

watch(
  () => props.interaction,
  (nextInteraction) => {
    if (nextInteraction) instance.value?.setInteraction(nextInteraction);
  },
  { deep: true },
);

defineExpose({
  next: async () => instance.value?.next(),
  prev: async () => instance.value?.prev(),
  goToPage: async (page: number, opts?: { animate?: boolean }) =>
    instance.value?.goToPage(page, opts),
  reload: async () => instance.value?.reload(),
  setZoom: (level: number, origin?: { x: number; y: number }) =>
    instance.value?.setZoom(level, origin),
  resetView: () => instance.value?.resetView(),
  setMode: (mode: BookViewMode) => instance.value?.setMode(mode),
  setSound: (opts: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>) =>
    instance.value?.setSound(opts),
  setTheme: (nextTheme: PaivaBookTheme) => instance.value?.setTheme(nextTheme),
  setBranding: (nextBranding: Partial<PaivaBookBranding>) =>
    instance.value?.setBranding(nextBranding),
  setMaterials: (nextMaterials: BookMaterialOptions) =>
    instance.value?.setMaterials(nextMaterials),
  setPhysics: (nextPhysics: PhysicsOptions) => instance.value?.setPhysics(nextPhysics),
  setInteraction: (nextInteraction: Partial<InteractionOptions>) =>
    instance.value?.setInteraction(nextInteraction),
  setBookmark: (page: number | null) => instance.value?.setBookmark(page),
  toggleBookmark: () => instance.value?.toggleBookmark(),
  search: async (query: string) => (instance.value ? instance.value.search(query) : []),
  setLocale: (messages: Partial<PaivaBookLocale>) => instance.value?.setLocale(messages),
  getState: () => instance.value?.getState() ?? null,
  getInstance: () => instance.value,
});
</script>

<template>
  <div ref="containerRef" data-pb-vue-host="" style="position: relative">
    <Teleport v-if="isClient && toolbarSlot && instance" :to="toolbarSlot.el">
      <slot name="toolbar" :book="instance" :state="liveState ?? toolbarSlot.ctx.state" />
    </Teleport>
    <Teleport v-if="isClient && loadingSlot" :to="loadingSlot.el">
      <slot name="loading" :progress="loadingSlot.ctx.progress" />
    </Teleport>
    <Teleport v-if="isClient && tocSlot && instance" :to="tocSlot.el">
      <slot name="toc" :book="instance" :items="tocSlot.ctx.items" />
    </Teleport>
    <Teleport v-if="isClient && thumbnailsSlot && instance" :to="thumbnailsSlot.el">
      <slot name="thumbnails" :book="instance" :pageCount="thumbnailsSlot.ctx.pageCount" />
    </Teleport>
    <Teleport v-if="isClient && emptyStateSlot && instance" :to="emptyStateSlot.el">
      <slot name="emptyState" :book="instance" />
    </Teleport>
    <Teleport v-if="isClient && errorStateSlot && instance" :to="errorStateSlot.el">
      <slot
        name="errorState"
        :book="instance"
        :error="errorStateSlot.ctx.error"
        :retry="errorStateSlot.ctx.retry"
      />
    </Teleport>
    <Teleport v-if="isClient && bookplateSlot && instance" :to="bookplateSlot.el">
      <slot name="bookplate" :book="instance" :branding="bookplateSlot.ctx.branding" />
    </Teleport>
  </div>
</template>
