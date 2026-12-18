import {
  PaivaBook as CorePaivaBook,
  type BookMaterialOptions,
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
  type PaivaBookUISlots,
  type SoundOptions,
} from '@paiva-books/core';
import { createDefaultUI } from '@paiva-books/core/ui';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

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
  setMaterials(materials: BookMaterialOptions): void;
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
  renderThumbnails?: (context: { pageCount: number }) => ReactNode;
  renderEmptyState?: (context: { book: PaivaBookInstance }) => ReactNode;
  renderErrorState?: (context: { error: Error; retry: () => void }) => ReactNode;
  renderBookplate?: (context: {
    book: PaivaBookInstance;
    branding: PaivaBookBranding;
  }) => ReactNode;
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

interface PortalTargetMap {
  toolbar?: { el: HTMLElement; ctx: { book: PaivaBookInstance; state: PaivaBookState } } | null;
  loading?: { el: HTMLElement; ctx: { book: PaivaBookInstance; progress: number } } | null;
  toc?: { el: HTMLElement; ctx: { book: PaivaBookInstance; items: OutlineItem[] } } | null;
  thumbnails?: { el: HTMLElement; ctx: { book: PaivaBookInstance; pageCount: number } } | null;
  emptyState?: { el: HTMLElement; ctx: { book: PaivaBookInstance } } | null;
  errorState?: {
    el: HTMLElement;
    ctx: { book: PaivaBookInstance; error: Error; retry: () => void };
  } | null;
  bookplate?: {
    el: HTMLElement;
    ctx: { book: PaivaBookInstance; branding: PaivaBookBranding };
  } | null;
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
    ui = true,
    sound,
    physics,
    interaction,
    locale,
    plugins,
    textureCacheSize,
    maxPixelRatio,
    className,
    style,
    renderToolbar,
    renderLoading,
    renderToc,
    renderThumbnails,
    renderEmptyState,
    renderErrorState,
    renderBookplate,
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
  const [portals, setPortals] = useState<PortalTargetMap>({});
  const [liveState, setLiveState] = useState<PaivaBookState | null>(null);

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

  const rendersRef = useRef({
    renderToolbar,
    renderLoading,
    renderToc,
    renderThumbnails,
    renderEmptyState,
    renderErrorState,
    renderBookplate,
  });
  rendersRef.current = {
    renderToolbar,
    renderLoading,
    renderToc,
    renderThumbnails,
    renderEmptyState,
    renderErrorState,
    renderBookplate,
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;

    let resolvedUI: false | PaivaBookUIController;
    if (ui === false) {
      resolvedUI = false;
    } else if (isUIController(ui)) {
      resolvedUI = ui;
    } else {
      const uiOpts: PaivaBookUIOptions = typeof ui === 'object' && ui !== null ? { ...ui } : {};
      const slots: PaivaBookUISlots = { ...(uiOpts.slots ?? {}) };

      const bindSlot = <K extends keyof PortalTargetMap>(
        key: K,
        hasRenderer: () => boolean,
      ) => {
        if (!hasRenderer()) return;
        (slots as Record<string, unknown>)[key] = (
          hostEl: HTMLElement,
          ctx: unknown,
        ) => {
          setPortals((prev) => ({ ...prev, [key]: { el: hostEl, ctx } }));
          return () => {
            setPortals((prev) => ({ ...prev, [key]: null }));
          };
        };
      };

      bindSlot('toolbar', () => Boolean(rendersRef.current.renderToolbar));
      bindSlot('loading', () => Boolean(rendersRef.current.renderLoading));
      bindSlot('toc', () => Boolean(rendersRef.current.renderToc));
      bindSlot('thumbnails', () => Boolean(rendersRef.current.renderThumbnails));
      bindSlot('emptyState', () => Boolean(rendersRef.current.renderEmptyState));
      bindSlot('errorState', () => Boolean(rendersRef.current.renderErrorState));
      bindSlot('bookplate', () => Boolean(rendersRef.current.renderBookplate));

      resolvedUI = createDefaultUI({ ...uiOpts, slots });
    }

    const book = new CorePaivaBook(el, {
      source,
      initialPage: page ?? defaultPage ?? 0,
      showCover,
      materials,
      theme,
      branding,
      ui: resolvedUI,
      sound,
      physics,
      interaction,
      locale,
      plugins,
      textureCacheSize,
      maxPixelRatio,
    });
    instanceRef.current = book;
    setLiveState(book.getState());

    const syncState = () => setLiveState(book.getState());
    const unsubs = [
      book.on('ready', (p) => {
        syncState();
        callbacksRef.current.onReady?.(p);
      }),
      book.on('pageChange', (p) => {
        syncState();
        callbacksRef.current.onPageChange?.(p);
      }),
      book.on('flipStart', (p) => {
        syncState();
        callbacksRef.current.onFlipStart?.(p);
      }),
      book.on('flipProgress', (p) => callbacksRef.current.onFlipProgress?.(p)),
      book.on('flipEnd', (p) => {
        syncState();
        callbacksRef.current.onFlipEnd?.(p);
      }),
      book.on('zoomChange', (p) => {
        syncState();
        callbacksRef.current.onZoomChange?.(p);
      }),
      book.on('themeChange', (p) => callbacksRef.current.onThemeChange?.(p)),
      book.on('modeChange', (p) => {
        syncState();
        callbacksRef.current.onModeChange?.(p);
      }),
      book.on('sourceError', (p) => callbacksRef.current.onSourceError?.(p)),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      setPortals({});
      book.destroy();
      instanceRef.current = null;
      setLiveState(null);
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
    if (materials && instanceRef.current) {
      instanceRef.current.setMaterials(materials);
    }
  }, [materials]);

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

  useEffect(() => {
    if (interaction?.mode && instanceRef.current) {
      instanceRef.current.setMode(interaction.mode);
    }
  }, [interaction?.mode]);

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
      setMaterials: (nextMaterials) => instanceRef.current?.setMaterials(nextMaterials),
      setLocale: (nextLocale) => instanceRef.current?.setLocale(nextLocale),
      getState: () => instanceRef.current?.getState() ?? null,
      getInstance: () => instanceRef.current,
    }),
    [],
  );

  const canPortal = typeof document !== 'undefined';

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: 'relative', ...style }}
      data-pb-react-host=""
    >
      {canPortal && portals.toolbar?.el && renderToolbar && instanceRef.current
        ? createPortal(
            renderToolbar({
              book: instanceRef.current,
              state: liveState ?? portals.toolbar.ctx.state,
            }),
            portals.toolbar.el,
          )
        : null}
      {ui === false && renderToolbar && instanceRef.current && liveState
        ? renderToolbar({ book: instanceRef.current, state: liveState })
        : null}
      {canPortal && portals.loading?.el && renderLoading
        ? createPortal(renderLoading({ progress: portals.loading.ctx.progress }), portals.loading.el)
        : null}
      {canPortal && portals.toc?.el && renderToc
        ? createPortal(renderToc({ items: portals.toc.ctx.items }), portals.toc.el)
        : null}
      {canPortal && portals.thumbnails?.el && renderThumbnails
        ? createPortal(
            renderThumbnails({ pageCount: portals.thumbnails.ctx.pageCount }),
            portals.thumbnails.el,
          )
        : null}
      {canPortal && portals.emptyState?.el && renderEmptyState
        ? createPortal(
            renderEmptyState({ book: portals.emptyState.ctx.book }),
            portals.emptyState.el,
          )
        : null}
      {canPortal && portals.errorState?.el && renderErrorState
        ? createPortal(
            renderErrorState({
              error: portals.errorState.ctx.error,
              retry: portals.errorState.ctx.retry,
            }),
            portals.errorState.el,
          )
        : null}
      {canPortal && portals.bookplate?.el && renderBookplate
        ? createPortal(
            renderBookplate({
              book: portals.bookplate.ctx.book,
              branding: portals.bookplate.ctx.branding,
            }),
            portals.bookplate.el,
          )
        : null}
    </div>
  );
});
