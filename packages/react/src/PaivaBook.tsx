import {
  PaivaBook as CorePaivaBook,
  type BookMaterialOptions,
  type BookViewMode,
  type InteractionOptions,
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
  type PhysicsOptions,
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
import { useBookMount } from './useBookMount';

export interface PaivaBookRef {
  next(): Promise<void>;
  prev(): Promise<void>;
  goToPage(page: number, options?: { animate?: boolean }): Promise<void>;
  reload(): Promise<void>;
  setZoom(level: number, origin?: { x: number; y: number }): void;
  resetView(): void;
  setMode(mode: BookViewMode): void;
  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void;
  setTheme(theme: PaivaBookTheme): void;
  setBranding(branding: Partial<PaivaBookBranding>): void;
  setMaterials(materials: BookMaterialOptions): void;
  setPhysics(physics: PhysicsOptions): void;
  setInteraction(interaction: Partial<InteractionOptions>): void;
  setBookmark(page: number | null): void;
  toggleBookmark(): void;
  search(query: string): Promise<Array<{ pageIndex: number; snippet: string }>>;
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
  renderToc?: (context: { book: PaivaBookInstance; items: OutlineItem[] }) => ReactNode;
  renderThumbnails?: (context: { book: PaivaBookInstance; pageCount: number }) => ReactNode;
  renderEmptyState?: (context: { book: PaivaBookInstance }) => ReactNode;
  renderErrorState?: (context: {
    book: PaivaBookInstance;
    error: Error;
    retry: () => void;
  }) => ReactNode;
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
  onBookmarkChange?: (payload: PaivaBookEvents['bookmarkChange']) => void;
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
    onBookmarkChange,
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
    onBookmarkChange,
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
    onBookmarkChange,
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

  const slotMask = [
    Boolean(renderToolbar),
    Boolean(renderLoading),
    Boolean(renderToc),
    Boolean(renderThumbnails),
    Boolean(renderEmptyState),
    Boolean(renderErrorState),
    Boolean(renderBookplate),
  ]
    .map((v) => (v ? '1' : '0'))
    .join('');

  const prevUiConfigRef = useRef<{
    ui: PaivaBookProps['ui'];
    slotMask: string;
  } | null>(null);

  const buildResolvedUI = (): false | PaivaBookUIController => {
    if (ui === false) return false;
    if (isUIController(ui)) return ui;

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

    return createDefaultUI({ ...uiOpts, slots });
  };

  useBookMount(source, () => {
    const el = containerRef.current;
    if (!el || typeof window === 'undefined') return;

    const resolvedUI = buildResolvedUI();
    prevUiConfigRef.current = { ui, slotMask };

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
      book.on('bookmarkChange', (p) => {
        syncState();
        callbacksRef.current.onBookmarkChange?.(p);
      }),
      book.on('sourceError', (p) => callbacksRef.current.onSourceError?.(p)),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
      setPortals({});
      book.destroy();
      instanceRef.current = null;
      prevUiConfigRef.current = null;
      setLiveState(null);
    };
  });

  useEffect(() => {
    const book = instanceRef.current;
    if (!book) return;
    if (
      prevUiConfigRef.current &&
      prevUiConfigRef.current.ui === ui &&
      prevUiConfigRef.current.slotMask === slotMask
    ) {
      return;
    }
    prevUiConfigRef.current = { ui, slotMask };
    setPortals({});
    book.setUI(buildResolvedUI());
  }, [ui, slotMask]);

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
    if (physics && instanceRef.current) {
      instanceRef.current.setPhysics(physics);
    }
  }, [physics]);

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
    if (interaction && instanceRef.current) {
      instanceRef.current.setInteraction(interaction);
    }
  }, [interaction]);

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
      reload: async () => {
        await instanceRef.current?.reload();
      },
      setZoom: (level, origin) => instanceRef.current?.setZoom(level, origin),
      resetView: () => instanceRef.current?.resetView(),
      setMode: (mode) => instanceRef.current?.setMode(mode),
      setSound: (opts) => instanceRef.current?.setSound(opts),
      setTheme: (nextTheme) => instanceRef.current?.setTheme(nextTheme),
      setBranding: (nextBranding) => instanceRef.current?.setBranding(nextBranding),
      setMaterials: (nextMaterials) => instanceRef.current?.setMaterials(nextMaterials),
      setPhysics: (nextPhysics) => instanceRef.current?.setPhysics(nextPhysics),
      setInteraction: (nextInteraction) =>
        instanceRef.current?.setInteraction(nextInteraction),
      setBookmark: (targetPage) => instanceRef.current?.setBookmark(targetPage),
      toggleBookmark: () => instanceRef.current?.toggleBookmark(),
      search: (query) =>
        instanceRef.current ? instanceRef.current.search(query) : Promise.resolve([]),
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
      {ui === false && renderToolbar && instanceRef.current && liveState ? (
        <div
          style={{
            position: 'absolute',
            insetInline: 0,
            insetBlockEnd: 16,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 20,
          }}
        >
          <div style={{ pointerEvents: 'auto' }} data-pb-ui="">
            {renderToolbar({ book: instanceRef.current, state: liveState })}
          </div>
        </div>
      ) : null}
      {canPortal && portals.loading?.el && renderLoading
        ? createPortal(renderLoading({ progress: portals.loading.ctx.progress }), portals.loading.el)
        : null}
      {canPortal && portals.toc?.el && renderToc && instanceRef.current
        ? createPortal(
            renderToc({
              book: instanceRef.current,
              items: portals.toc.ctx.items,
            }),
            portals.toc.el,
          )
        : null}
      {canPortal && portals.thumbnails?.el && renderThumbnails && instanceRef.current
        ? createPortal(
            renderThumbnails({
              book: instanceRef.current,
              pageCount: portals.thumbnails.ctx.pageCount,
            }),
            portals.thumbnails.el,
          )
        : null}
      {canPortal && portals.emptyState?.el && renderEmptyState
        ? createPortal(
            renderEmptyState({ book: portals.emptyState.ctx.book }),
            portals.emptyState.el,
          )
        : null}
      {canPortal && portals.errorState?.el && renderErrorState && instanceRef.current
        ? createPortal(
            renderErrorState({
              book: instanceRef.current,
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
