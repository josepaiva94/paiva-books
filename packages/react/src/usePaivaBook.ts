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
import { useCallback, useEffect, useRef, useState } from 'react';

export interface UsePaivaBookOptions
  extends Omit<PaivaBookOptions, 'initialPage' | 'ui'> {
  initialPage?: number;
  ui?: boolean | PaivaBookUIOptions | PaivaBookUIController;
}

const INITIAL_STATE: PaivaBookState = {
  ready: false,
  currentPage: 0,
  pageCount: 0,
  visiblePages: [],
  mode: 'double',
  direction: 'ltr',
  zoom: 1,
  panX: 0,
  panY: 0,
  soundEnabled: true,
  volume: 0.65,
  isFlipping: false,
};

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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<PaivaBookInstance | null>(null);
  const [state, setState] = useState<PaivaBookState>(() => ({
    ...INITIAL_STATE,
    currentPage: options.initialPage ?? 0,
    mode: options.interaction?.mode === 'single' ? 'single' : 'double',
    direction: options.interaction?.direction ?? 'ltr',
    soundEnabled: options.sound?.enabled ?? true,
    volume: options.sound?.volume ?? 0.65,
  }));

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;

    const book = new CorePaivaBook(el, {
      ...options,
      ui: resolveUIController(options.ui),
    });
    instanceRef.current = book;
    setState(book.getState());

    const sync = () => setState(book.getState());
    const unsubs = [
      book.on('ready', sync),
      book.on('pageChange', sync),
      book.on('flipStart', sync),
      book.on('flipEnd', sync),
      book.on('zoomChange', sync),
      book.on('modeChange', sync),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      book.destroy();
      instanceRef.current = null;
    };
  }, [options.source]);

  const next = useCallback(async () => {
    await instanceRef.current?.next();
  }, []);

  const prev = useCallback(async () => {
    await instanceRef.current?.prev();
  }, []);

  const goToPage = useCallback(async (page: number, goToOpts?: { animate?: boolean }) => {
    await instanceRef.current?.goToPage(page, goToOpts);
  }, []);

  const setZoom = useCallback((level: number, origin?: { x: number; y: number }) => {
    instanceRef.current?.setZoom(level, origin);
  }, []);

  const resetView = useCallback(() => {
    instanceRef.current?.resetView();
  }, []);

  const setMode = useCallback((mode: BookViewMode) => {
    instanceRef.current?.setMode(mode);
  }, []);

  const setSound = useCallback(
    (soundOpts: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>) => {
      instanceRef.current?.setSound(soundOpts);
    },
    [],
  );

  const setTheme = useCallback((theme: PaivaBookTheme) => {
    instanceRef.current?.setTheme(theme);
  }, []);

  const setBranding = useCallback((branding: Partial<PaivaBookBranding>) => {
    instanceRef.current?.setBranding(branding);
  }, []);

  const setMaterials = useCallback((materials: BookMaterialOptions) => {
    instanceRef.current?.setMaterials(materials);
  }, []);

  const setLocale = useCallback((messages: Partial<PaivaBookLocale>) => {
    instanceRef.current?.setLocale(messages);
  }, []);

  return {
    containerRef,
    instanceRef,
    state,
    next,
    prev,
    goToPage,
    setZoom,
    resetView,
    setMode,
    setSound,
    setTheme,
    setBranding,
    setMaterials,
    setLocale,
  };
}
