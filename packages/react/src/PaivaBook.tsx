import {
  PaivaBook as CorePaivaBook,
  type BookViewMode,
  type OutlineItem,
  type PaivaBookBranding,
  type PaivaBookEvents,
  type PaivaBookInstance,
  type PaivaBookLocale,
  type PaivaBookOptions,
  type PaivaBookState,
  type PaivaBookTheme,
  type PaivaBookUIController,
  type PaivaBookUIOptions,
  type SoundOptions,
} from '@paiva-books/core';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';

export interface PaivaBookRef {
  next(): Promise<void>;
  prev(): Promise<void>;
  goToPage(page: number, options?: { animate?: boolean }): Promise<void>;
  setZoom(level: number, origin?: { x: number; y: number }): void;
  resetView(): void;
  setMode(mode: BookViewMode): void;
  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void;
  setTheme(theme: PaivaBookTheme): void;
  setBranding(branding: Partial<PaivaBookBranding>): void;
  setLocale(messages: Partial<PaivaBookLocale>): void;
  getState(): Readonly<PaivaBookState> | null;
  getInstance(): PaivaBookInstance | null;
}

export interface PaivaBookProps
  extends Omit<PaivaBookOptions, 'initialPage' | 'ui'> {
  /** Controlled current page */
  page?: number;
  /** Uncontrolled initial page */
  defaultPage?: number;
  ui?: boolean | PaivaBookUIOptions | PaivaBookUIController;
  className?: string;
  style?: CSSProperties;
  renderToolbar?: (context: { book: PaivaBookInstance; state: PaivaBookState }) => ReactNode;
  renderLoading?: (context: { progress: number }) => ReactNode;
  renderToc?: (context: { items: OutlineItem[] }) => ReactNode;
  renderErrorState?: (context: { error: Error; retry: () => void }) => ReactNode;
  onReady?: (payload: PaivaBookEvents['ready']) => void;
  onPageChange?: (payload: PaivaBookEvents['pageChange']) => void;
  onFlipStart?: (payload: PaivaBookEvents['flipStart']) => void;
  onFlipProgress?: (payload: PaivaBookEvents['flipProgress']) => void;
  onFlipEnd?: (payload: PaivaBookEvents['flipEnd']) => void;
  onZoomChange?: (payload: PaivaBookEvents['zoomChange']) => void;
  onThemeChange?: (payload: PaivaBookEvents['themeChange']) => void;
  onModeChange?: (payload: PaivaBookEvents['modeChange']) => void;
  onSourceError?: (payload: PaivaBookEvents['sourceError']) => void;
}

function isUIController(value: unknown): value is PaivaBookUIController {
  return (
    typeof value === 'object' &&
    value !== null &&
    'mount' in value &&
    typeof (value as PaivaBookUIController).mount === 'function'
  );
}

export const PaivaBook = forwardRef<PaivaBookRef, PaivaBookProps>(function PaivaBook(
  props,
  ref,
) {
  const {
    source,
    page,
    defaultPage,
    showCover,
    materials,
    theme,
    branding,
    ui,
    sound,
    physics,
    interaction,
    locale,
    plugins,
    textureCacheSize,
    maxPixelRatio,
    className,
    style,
    onReady,
    onPageChange,
    onFlipStart,
    onFlipProgress,
    onFlipEnd,
    onZoomChange,
    onThemeChange,
    onModeChange,
    onSourceError,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<PaivaBookInstance | null>(null);
  const callbacksRef = useRef({
    onReady,
    onPageChange,
    onFlipStart,
    onFlipProgress,
    onFlipEnd,
    onZoomChange,
    onThemeChange,
    onModeChange,
    onSourceError,
  });
  callbacksRef.current = {
    onReady,
    onPageChange,
    onFlipStart,
    onFlipProgress,
    onFlipEnd,
    onZoomChange,
    onThemeChange,
    onModeChange,
    onSourceError,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;

    const book = new CorePaivaBook(el, {
      source,
      initialPage: page ?? defaultPage ?? 0,
      showCover,
      materials,
      theme,
      branding,
      ui: ui === false ? false : isUIController(ui) ? ui : undefined,
      sound,
      physics,
      interaction,
      locale,
      plugins,
      textureCacheSize,
      maxPixelRatio,
    });
    instanceRef.current = book;

    const unsubs = [
      book.on('ready', (p) => callbacksRef.current.onReady?.(p)),
      book.on('pageChange', (p) => callbacksRef.current.onPageChange?.(p)),
      book.on('flipStart', (p) => callbacksRef.current.onFlipStart?.(p)),
      book.on('flipProgress', (p) => callbacksRef.current.onFlipProgress?.(p)),
      book.on('flipEnd', (p) => callbacksRef.current.onFlipEnd?.(p)),
      book.on('zoomChange', (p) => callbacksRef.current.onZoomChange?.(p)),
      book.on('themeChange', (p) => callbacksRef.current.onThemeChange?.(p)),
      book.on('modeChange', (p) => callbacksRef.current.onModeChange?.(p)),
      book.on('sourceError', (p) => callbacksRef.current.onSourceError?.(p)),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      book.destroy();
      instanceRef.current = null;
    };
  }, [source]);

  useEffect(() => {
    if (page !== undefined && instanceRef.current) {
      const current = instanceRef.current.getState().currentPage;
      if (current !== page) {
        void instanceRef.current.goToPage(page, { animate: true });
      }
    }
  }, [page]);

  useEffect(() => {
    if (theme && instanceRef.current) {
      instanceRef.current.setTheme(theme);
    }
  }, [theme]);

  useEffect(() => {
    if (branding && instanceRef.current) {
      instanceRef.current.setBranding(branding);
    }
  }, [branding]);

  useEffect(() => {
    if (locale && instanceRef.current) {
      instanceRef.current.setLocale(locale);
    }
  }, [locale]);

  useEffect(() => {
    if (sound && instanceRef.current) {
      instanceRef.current.setSound(sound);
    }
  }, [sound]);

  useImperativeHandle(
    ref,
    () => ({
      next: async () => {
        await instanceRef.current?.next();
      },
      prev: async () => {
        await instanceRef.current?.prev();
      },
      goToPage: async (target, opts) => {
        await instanceRef.current?.goToPage(target, opts);
      },
      setZoom: (level, origin) => instanceRef.current?.setZoom(level, origin),
      resetView: () => instanceRef.current?.resetView(),
      setMode: (mode) => instanceRef.current?.setMode(mode),
      setSound: (opts) => instanceRef.current?.setSound(opts),
      setTheme: (nextTheme) => instanceRef.current?.setTheme(nextTheme),
      setBranding: (nextBranding) => instanceRef.current?.setBranding(nextBranding),
      setLocale: (nextLocale) => instanceRef.current?.setLocale(nextLocale),
      getState: () => instanceRef.current?.getState() ?? null,
      getInstance: () => instanceRef.current,
    }),
    [],
  );

  return <div ref={containerRef} className={className} style={style} data-pb-react-host="" />;
});
