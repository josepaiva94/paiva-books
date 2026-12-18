import {
  PaivaBook as CorePaivaBook,
  type BookMaterialOptions,
  type BookViewMode,
  type PaivaBookBranding,
  type PaivaBookInstance,
  type PaivaBookLocale,
  type PaivaBookOptions,
  type PaivaBookState,
  type PaivaBookTheme,
  type PaivaBookUIController,
  type PaivaBookUIOptions,
  type SoundOptions,
} from '@paiva-books/core';
import { createDefaultUI } from '@paiva-books/core/ui';
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';

export interface UsePaivaBookOptions extends Omit<PaivaBookOptions, 'ui'> {
  ui?: boolean | PaivaBookUIOptions | PaivaBookUIController;
}

function isUIController(value: unknown): value is PaivaBookUIController {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mount' in value &&
    typeof (value as PaivaBookUIController).mount === 'function'
  );
}

function resolveUIController(
  ui: boolean | PaivaBookUIOptions | PaivaBookUIController | undefined,
): false | PaivaBookUIController {
  if (ui === false) return false;
  if (isUIController(ui)) return ui;
  return createDefaultUI(typeof ui === 'object' && ui !== null ? ui : {});
}

export function usePaivaBook(options: UsePaivaBookOptions) {
  const containerRef = ref<HTMLElement | null>(null);
  const instance = shallowRef<PaivaBookInstance | null>(null);
  const state = ref<PaivaBookState>({
    ready: false,
    currentPage: options.initialPage ?? 0,
    pageCount: 0,
    visiblePages: [],
    mode: options.interaction?.mode === 'single' ? 'single' : 'double',
    direction: options.interaction?.direction ?? 'ltr',
    zoom: 1,
    panX: 0,
    panY: 0,
    soundEnabled: options.sound?.enabled ?? true,
    volume: options.sound?.volume ?? 0.65,
    isFlipping: false,
  });

  const unsubs: Array<() => void> = [];

  onMounted(() => {
    const el = containerRef.value;
    if (!el || typeof window === 'undefined') return;

    const book = new CorePaivaBook(el, {
      ...options,
      ui: resolveUIController(options.ui),
    });
    instance.value = book;
    state.value = book.getState();

    const sync = () => {
      state.value = book.getState();
    };
    unsubs.push(
      book.on('ready', sync),
      book.on('pageChange', sync),
      book.on('flipStart', sync),
      book.on('flipEnd', sync),
      book.on('zoomChange', sync),
      book.on('modeChange', sync),
    );
  });

  onBeforeUnmount(() => {
    for (const unsub of unsubs) unsub();
    unsubs.length = 0;
    instance.value?.destroy();
    instance.value = null;
  });

  return {
    containerRef,
    instance,
    state,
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
    setTheme: (theme: PaivaBookTheme) => instance.value?.setTheme(theme),
    setBranding: (branding: Partial<PaivaBookBranding>) =>
      instance.value?.setBranding(branding),
    setMaterials: (materials: BookMaterialOptions) =>
      instance.value?.setMaterials(materials),
    setLocale: (messages: Partial<PaivaBookLocale>) => instance.value?.setLocale(messages),
  };
}
