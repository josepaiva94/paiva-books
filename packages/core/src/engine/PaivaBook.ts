import * as THREE from 'three';
import { mergeLocale } from '../branding/localeDefaults';
import { resolveTheme } from '../branding/themeDefaults';
import { PointerDragController } from '../input/PointerDragController';
import { BookRig } from '../renderer/BookRig';
import { CameraRig } from '../renderer/CameraRig';
import { SceneManager } from '../renderer/SceneManager';
import type { PaivaBookBranding } from '../types/branding';
import type {
  BookViewMode,
  PaivaBookEventHandler,
  PaivaBookEvents,
} from '../types/events';
import type { PaivaBookLocale } from '../types/locale';
import type {
  PaivaBookInstance,
  PaivaBookOptions,
  PaivaBookState,
  SoundOptions,
} from '../types/options';
import type { PaivaBookPlugin } from '../types/plugin';
import type { PaivaBookTheme, ResolvedPaivaBookTheme } from '../types/theme';
import { BookStateModel, type SpreadInfo } from './BookState';
import { EventBus } from './EventBus';

interface LoadedPageTexture {
  texture: THREE.Texture;
  release?: () => void;
}

export class PaivaBook implements PaivaBookInstance {
  private readonly container: HTMLElement;
  private readonly options: PaivaBookOptions;
  private readonly bus = new EventBus<PaivaBookEvents>();
  private readonly stateModel: BookStateModel;
  private readonly cameraRig: CameraRig;
  private readonly bookRig: BookRig;
  private readonly sceneManager: SceneManager | null = null;
  private readonly dragController: PointerDragController | null = null;

  private readonly plugins = new Map<string, PaivaBookPlugin>();
  private readonly pageTextures = new Map<number, LoadedPageTexture>();
  private readonly inFlightPages = new Set<number>();

  private state: PaivaBookState;
  private requestedMode: BookViewMode;
  private resolvedTheme: ResolvedPaivaBookTheme;
  private branding: PaivaBookBranding;
  private locale: PaivaBookLocale;
  private destroyed = false;

  constructor(container: HTMLElement, options: PaivaBookOptions) {
    if (!container) {
      throw new Error('PaivaBook: container HTMLElement is required.');
    }
    if (!options?.source) {
      throw new Error('PaivaBook: options.source (PageSource) is required.');
    }

    this.container = container;
    this.options = options;
    this.resolvedTheme = resolveTheme(options.theme, this.detectPrefersDark());
    this.branding = { ...(options.branding ?? {}) };
    this.locale = mergeLocale(options.locale);

    this.requestedMode = options.interaction?.mode ?? 'auto';
    const resolvedMode = this.resolveMode(this.requestedMode);

    this.stateModel = new BookStateModel({
      pageCount: 0,
      showCover: options.showCover ?? true,
      mode: resolvedMode,
      direction: options.interaction?.direction ?? 'ltr',
      initialPage: options.initialPage ?? 0,
    });

    this.state = {
      ready: false,
      currentPage: Math.max(0, options.initialPage ?? 0),
      pageCount: 0,
      visiblePages: [],
      mode: resolvedMode,
      direction: options.interaction?.direction ?? 'ltr',
      zoom: 1,
      panX: 0,
      panY: 0,
      soundEnabled: options.sound?.enabled ?? true,
      volume: options.sound?.volume ?? 0.65,
      isFlipping: false,
    };

    this.applyContainerThemeAttributes();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;
    this.cameraRig = new CameraRig(width / Math.max(1, height));
    this.cameraRig.setZoomLimits(
      options.interaction?.minZoom ?? 1,
      options.interaction?.maxZoom ?? 3.5,
    );

    this.bookRig = new BookRig(
      this.stateModel,
      1 / 1.4,
      options.materials,
      options.physics,
      {
        onFlipStart: (payload) => {
          this.state = { ...this.state, isFlipping: true };
          this.bus.emit('flipStart', payload);
          for (const plugin of this.plugins.values()) {
            plugin.onFlipStart?.(payload);
          }
        },
        onFlipProgress: (payload) => {
          this.bus.emit('flipProgress', payload);
        },
        onFlipEnd: (payload) => {
          this.state = { ...this.state, isFlipping: false };
          this.bus.emit('flipEnd', payload);
          for (const plugin of this.plugins.values()) {
            plugin.onFlipEnd?.(payload);
          }
        },
        onSpreadSettled: (spread) => {
          this.handleSpreadSettled(spread);
        },
      },
    );

    if (typeof document !== 'undefined') {
      this.sceneManager = new SceneManager({
        container: this.container,
        bookRig: this.bookRig,
        cameraRig: this.cameraRig,
        resolvedTheme: this.resolvedTheme,
        maxPixelRatio: options.maxPixelRatio,
        onWebGLError: (error) => {
          this.bus.emit('sourceError', {
            error,
            recoverable: true,
            phase: 'init',
          });
        },
      });

      this.dragController = new PointerDragController({
        canvas: this.sceneManager.canvas,
        bookRig: this.bookRig,
        cameraRig: this.cameraRig,
        stateModel: this.stateModel,
        dragToFlip: options.interaction?.dragToFlip ?? true,
        tapEdgesToFlip: options.interaction?.tapEdgesToFlip ?? true,
        onTapNext: () => {
          void this.next();
        },
        onTapPrev: () => {
          void this.prev();
        },
        onPanChange: (panX, panY) => {
          this.state = { ...this.state, panX, panY };
        },
      });
    }

    if (options.plugins) {
      for (const plugin of options.plugins) {
        this.registerPlugin(plugin);
      }
    }

    if (options.ui && typeof document !== 'undefined') {
      options.ui.mount(this.container, this);
    }

    void this.initializeSource();
  }

  private async initializeSource(): Promise<void> {
    try {
      await this.options.source.init?.();
      if (this.destroyed) return;

      const pageCount = Math.max(0, await this.options.source.getPageCount());
      if (this.destroyed) return;

      const aspectRatio =
        pageCount > 0 ? await this.options.source.getPageAspectRatio(0) : 1 / 1.4;
      if (this.destroyed) return;

      this.stateModel.setPageCount(pageCount);
      const initialSpread = this.stateModel.setCurrentPage(this.state.currentPage);

      this.bookRig.setAspectRatio(aspectRatio);
      this.bookRig.syncStateConfiguration();
      this.sceneManager?.resize(true);

      this.state = {
        ...this.state,
        ready: true,
        pageCount,
        currentPage: initialSpread.canonicalPage,
        visiblePages: initialSpread.visiblePages,
      };

      void this.preloadSpreadWindow(initialSpread.spreadIndex);

      this.bus.emit('ready', {
        pageCount,
        currentPage: initialSpread.canonicalPage,
        mode: this.state.mode,
        aspectRatio,
      });
    } catch (err) {
      if (this.destroyed) return;
      const error = err instanceof Error ? err : new Error(String(err));
      this.bus.emit('sourceError', {
        error,
        recoverable: false,
        phase: 'init',
      });
    }
  }

  private async preloadSpreadWindow(centerSpread: number): Promise<void> {
    if (this.destroyed || this.state.pageCount === 0) return;

    const totalSpreads = this.stateModel.getTotalSpreads();
    const pagesToLoad = new Set<number>();

    for (let offset = -2; offset <= 2; offset++) {
      const idx = centerSpread + offset;
      if (idx < 0 || idx >= totalSpreads) continue;
      const spread = this.stateModel.getSpreadByIndex(idx);
      for (const p of spread.visiblePages) {
        pagesToLoad.add(p);
      }
    }

    if (this.stateModel.getShowCover() && this.state.pageCount > 0) {
      pagesToLoad.add(0);
      if (this.state.pageCount >= 2 && this.state.pageCount % 2 === 0) {
        pagesToLoad.add(this.state.pageCount - 1);
      }
    }

    await Promise.all([...pagesToLoad].map((pageIdx) => this.loadPageTexture(pageIdx)));
  }

  private async loadPageTexture(pageIndex: number): Promise<void> {
    if (
      this.destroyed ||
      this.pageTextures.has(pageIndex) ||
      this.inFlightPages.has(pageIndex)
    ) {
      return;
    }

    this.inFlightPages.add(pageIndex);
    try {
      const result = await this.options.source.renderPage(pageIndex, {
        scale: 1,
        quality: 'full',
      });
      if (this.destroyed) {
        result.release?.();
        return;
      }

      const texture = new THREE.Texture(result.surface as TexImageSource);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = this.sceneManager?.getMaxAnisotropy() ?? 1;
      texture.needsUpdate = true;

      this.pageTextures.set(pageIndex, { texture, release: result.release });
      this.bookRig.setPageTexture(pageIndex, texture);
    } catch (err) {
      if (this.destroyed) return;
      const error = err instanceof Error ? err : new Error(String(err));
      this.bus.emit('sourceError', {
        error,
        pageIndex,
        recoverable: true,
        phase: 'render',
      });
    } finally {
      this.inFlightPages.delete(pageIndex);
    }
  }

  private handleSpreadSettled(spread: SpreadInfo): void {
    const previousPage = this.state.currentPage;
    this.state = {
      ...this.state,
      currentPage: spread.canonicalPage,
      visiblePages: spread.visiblePages,
      isFlipping: false,
    };

    void this.preloadSpreadWindow(spread.spreadIndex);

    if (spread.canonicalPage !== previousPage) {
      const payload: PaivaBookEvents['pageChange'] = {
        page: spread.canonicalPage,
        previousPage,
        visiblePages: spread.visiblePages,
        spreadIndex: spread.spreadIndex,
        totalPages: this.state.pageCount,
      };
      this.bus.emit('pageChange', payload);
      for (const plugin of this.plugins.values()) {
        plugin.onPageChange?.(payload);
      }
    }
  }

  private detectPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private resolveMode(mode: BookViewMode): 'single' | 'double' {
    if (mode === 'single') return 'single';
    if (mode === 'double') return 'double';
    const breakpoint = this.options.interaction?.singlePageBreakpoint ?? 768;
    const width = this.container.clientWidth;
    if (width > 0 && width < breakpoint) return 'single';
    return 'double';
  }

  private applyContainerThemeAttributes(): void {
    this.container.setAttribute('data-pb-root', '');
    this.container.setAttribute('data-pb-theme', this.resolvedTheme.preset);
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('PaivaBook instance has been destroyed.');
    }
  }

  async next(): Promise<void> {
    this.assertNotDestroyed();
    const nextPage = this.stateModel.getNextPage();
    if (nextPage === null) return;
    await this.goToPage(nextPage, { animate: true });
  }

  async prev(): Promise<void> {
    this.assertNotDestroyed();
    const prevPage = this.stateModel.getPrevPage();
    if (prevPage === null) return;
    await this.goToPage(prevPage, { animate: true });
  }

  async goToPage(page: number, options?: { animate?: boolean }): Promise<void> {
    this.assertNotDestroyed();
    if (!this.state.ready) {
      this.state = {
        ...this.state,
        currentPage: Math.max(0, Math.floor(page)),
      };
      return;
    }

    const targetSpread = this.stateModel.getSpreadInfo(page);
    void this.preloadSpreadWindow(targetSpread.spreadIndex);

    const animate =
      (options?.animate ?? true) && Boolean(this.sceneManager?.isWebGLAvailable());
    this.bookRig.jumpToSpread(targetSpread.spreadIndex, animate);

    if (!animate) {
      // Ensure state & pageChange already synced via onSpreadSettled
      const currentSpread = this.stateModel.getSpreadInfo();
      if (this.state.currentPage !== currentSpread.canonicalPage) {
        this.handleSpreadSettled(currentSpread);
      }
    }
  }

  setZoom(level: number, origin?: { x: number; y: number }): void {
    this.assertNotDestroyed();
    const previousZoom = this.state.zoom;
    const clampedZoom = this.cameraRig.setZoom(level);
    if (origin && clampedZoom > 1.01) {
      this.cameraRig.setPan(origin.x, origin.y);
    }
    const pan = this.cameraRig.getPan();
    this.state = {
      ...this.state,
      zoom: clampedZoom,
      panX: pan.panX,
      panY: pan.panY,
    };
    this.bus.emit('zoomChange', {
      zoom: clampedZoom,
      previousZoom,
      panX: pan.panX,
      panY: pan.panY,
    });
  }

  resetView(): void {
    this.assertNotDestroyed();
    const previousZoom = this.state.zoom;
    this.cameraRig.resetView();
    this.state = {
      ...this.state,
      zoom: 1,
      panX: 0,
      panY: 0,
    };
    this.bus.emit('zoomChange', {
      zoom: 1,
      previousZoom,
      panX: 0,
      panY: 0,
    });
  }

  setMode(mode: BookViewMode): void {
    this.assertNotDestroyed();
    this.requestedMode = mode;
    const resolved = this.resolveMode(mode);
    if (resolved === this.state.mode) return;

    this.stateModel.setMode(resolved);
    const spread = this.stateModel.getSpreadInfo();
    this.bookRig.syncStateConfiguration();
    this.sceneManager?.resize();

    this.state = {
      ...this.state,
      mode: resolved,
      currentPage: spread.canonicalPage,
      visiblePages: spread.visiblePages,
    };

    this.bus.emit('modeChange', { mode: resolved });
  }

  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void {
    this.assertNotDestroyed();
    const soundEnabled =
      options.muted !== undefined
        ? !options.muted
        : (options.enabled ?? this.state.soundEnabled);
    const volume =
      options.volume !== undefined
        ? Math.min(1, Math.max(0, options.volume))
        : this.state.volume;
    this.state = { ...this.state, soundEnabled, volume };
  }

  setTheme(theme: PaivaBookTheme): void {
    this.assertNotDestroyed();
    this.resolvedTheme = resolveTheme(theme, this.detectPrefersDark());
    this.applyContainerThemeAttributes();
    this.sceneManager?.applyTheme(this.resolvedTheme);
    this.bus.emit('themeChange', { theme: this.resolvedTheme });
  }

  setBranding(branding: Partial<PaivaBookBranding>): void {
    this.assertNotDestroyed();
    this.branding = { ...this.branding, ...branding };
  }

  setLocale(messages: Partial<PaivaBookLocale>): void {
    this.assertNotDestroyed();
    this.locale = mergeLocale({ ...this.locale, ...messages });
  }

  registerPlugin(plugin: PaivaBookPlugin): void {
    this.assertNotDestroyed();
    this.plugins.set(plugin.name, plugin);
    void plugin.onInit?.(this);
  }

  unregisterPlugin(name: string): void {
    const existing = this.plugins.get(name);
    if (existing) {
      this.plugins.delete(name);
      void existing.onDestroy?.(this);
    }
  }

  getState(): Readonly<PaivaBookState> {
    return { ...this.state };
  }

  resize(): void {
    this.assertNotDestroyed();
    if (this.requestedMode === 'auto') {
      const nextAuto = this.resolveMode('auto');
      if (nextAuto !== this.state.mode) {
        this.setMode('auto');
      }
    }
    this.sceneManager?.resize();
  }

  on<K extends keyof PaivaBookEvents>(
    event: K,
    handler: PaivaBookEventHandler<K>,
  ): () => void {
    return this.bus.on(event, handler);
  }

  off<K extends keyof PaivaBookEvents>(
    event: K,
    handler: PaivaBookEventHandler<K>,
  ): void {
    this.bus.off(event, handler);
  }

  once<K extends keyof PaivaBookEvents>(
    event: K,
    handler: PaivaBookEventHandler<K>,
  ): () => void {
    return this.bus.once(event, handler);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    for (const plugin of this.plugins.values()) {
      void plugin.onDestroy?.(this);
    }
    this.plugins.clear();

    this.dragController?.dispose();
    this.sceneManager?.dispose();

    for (const entry of this.pageTextures.values()) {
      entry.texture.dispose();
      entry.release?.();
    }
    this.pageTextures.clear();
    this.inFlightPages.clear();

    if (this.options.ui) {
      this.options.ui.destroy();
    }

    void this.options.source.dispose();
    this.bus.clear();
  }
}
