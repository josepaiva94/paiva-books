import { mergeLocale } from '../branding/localeDefaults';
import { ContentGuard } from '../branding/ContentGuard';
import { ThemeManager } from '../branding/ThemeManager';
import {
  WatermarkCompositor,
  ensureWritableCanvas,
} from '../branding/WatermarkCompositor';
import { AudioController } from '../audio/AudioController';
import { GestureController } from '../input/GestureController';
import { KeyboardA11y } from '../input/KeyboardA11y';
import { BookRig } from '../renderer/BookRig';
import { CameraRig, type StageInset } from '../renderer/CameraRig';
import { RestingOverlayManager } from '../renderer/RestingOverlayManager';
import { SceneManager } from '../renderer/SceneManager';
import type { PaivaBookBranding } from '../types/branding';
import type {
  BookViewMode,
  PaivaBookEventHandler,
  PaivaBookEvents,
} from '../types/events';
import type { PaivaBookLocale } from '../types/locale';
import type { BookMaterialOptions } from '../types/materials';
import type {
  InteractionOptions,
  PaivaBookInstance,
  PaivaBookOptions,
  PaivaBookState,
  PhysicsOptions,
  SoundOptions,
} from '../types/options';
import type { PaivaBookPlugin } from '../types/plugin';
import type { PageRenderQuality, PageRenderResult, PageSource } from '../types/source';
import type { PaivaBookTheme, ResolvedPaivaBookTheme } from '../types/theme';
import type { PaivaBookUIController } from '../types/ui';
import { BookStateModel, type SpreadInfo } from './BookState';
import { EventBus } from './EventBus';
import { PluginManager } from './PluginManager';
import { TextureCache, isAbortError } from './TextureCache';

export class PaivaBook implements PaivaBookInstance {
  private readonly container: HTMLElement;
  private readonly options: PaivaBookOptions;
  private readonly bus = new EventBus<PaivaBookEvents>();
  private readonly stateModel: BookStateModel;
  private readonly pluginManager = new PluginManager();
  private readonly textureCache: TextureCache;
  private readonly watermarkCompositor: WatermarkCompositor;
  private readonly themeManager: ThemeManager;
  private readonly contentGuard: ContentGuard | null = null;
  private readonly audioController: AudioController | null = null;
  private readonly restingOverlayManager: RestingOverlayManager | null = null;
  private readonly cameraRig: CameraRig;
  private readonly bookRig: BookRig;
  private readonly sceneManager: SceneManager | null = null;
  private readonly gestureController: GestureController | null = null;
  private readonly keyboardA11y: KeyboardA11y | null = null;

  private state: PaivaBookState;
  private requestedMode: BookViewMode;
  private resolvedTheme: ResolvedPaivaBookTheme;
  private branding: PaivaBookBranding;
  private materials: BookMaterialOptions | undefined;
  private locale: PaivaBookLocale;
  private currentUI: false | PaivaBookUIController;
  private currentAspectRatio = 1 / 1.4;
  private lastPreloadedZoom = 1;
  private zoomPreloadTimer: ReturnType<typeof setTimeout> | null = null;
  private crossfadeTimer: ReturnType<typeof setTimeout> | null = null;
  private initToken = 0;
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
    this.branding = { ...(options.branding ?? {}) };
    this.materials = options.materials ? { ...options.materials } : undefined;
    this.locale = mergeLocale(options.locale);
    this.currentUI = options.ui ?? false;
    this.textureCache = new TextureCache(options.textureCacheSize ?? 8);
    this.watermarkCompositor = new WatermarkCompositor(this.branding.watermark);

    this.themeManager = new ThemeManager(container, options.theme, (resolved) => {
      this.resolvedTheme = resolved;
      this.sceneManager?.applyTheme(resolved);
      this.bus.emit('themeChange', { theme: resolved });
      if (this.currentUI) this.currentUI.update?.({});
    });
    this.resolvedTheme = this.themeManager.getResolvedTheme();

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
      soundEnabled: (options.sound?.enabled ?? true) && !(options.sound?.muted ?? false),
      volume: options.sound?.volume ?? 0.65,
      isFlipping: false,
      bookmarkedPage: null,
    };

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;
    this.cameraRig = new CameraRig(width / Math.max(1, height));
    this.cameraRig.setZoomLimits(
      options.interaction?.minZoom ?? 1,
      options.interaction?.maxZoom ?? 3.5,
    );

    this.bookRig = new BookRig(
      this.stateModel,
      this.currentAspectRatio,
      options.materials,
      options.physics,
      {
        onNeedsRender: () => {
          this.sceneManager?.requestRender();
        },
        onFlipStart: (payload) => {
          this.state = { ...this.state, isFlipping: true };
          if (payload.corner !== 'programmatic') {
            void this.preloadSpreadWindow(this.stateModel.getSpreadInfo(payload.toPage).spreadIndex);
          }
          this.restingOverlayManager?.setVisible(false);
          this.triggerFlipStartAudio(payload);
          this.sceneManager?.requestRender();
          this.bus.emit('flipStart', payload);
          this.pluginManager.emitFlipStart(payload);
        },
        onFlipProgress: (payload) => {
          if (this.bookRig.isDragging()) {
            this.audioController?.modulateDragRustle(payload.velocity);
          }
          this.bus.emit('flipProgress', payload);
        },
        onFlipEnd: (payload) => {
          this.state = { ...this.state, isFlipping: this.bookRig.isFlipping() };
          this.triggerFlipEndAudio(payload);
          if (!payload.completed && !this.state.isFlipping) {
            this.restingOverlayManager?.setVisible(true);
          }
          this.sceneManager?.requestRender();
          this.bus.emit('flipEnd', payload);
          this.pluginManager.emitFlipEnd(payload);
        },
        onSpreadSettled: (spread) => {
          this.handleSpreadSettled(spread);
        },
      },
    );
    if (this.branding.bookplate) {
      this.bookRig.setBookplate(this.branding.bookplate);
    }

    if (typeof document !== 'undefined') {
      this.contentGuard = new ContentGuard(this.container, this.branding.protection);
      this.audioController = new AudioController(options.sound);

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
        onResize: (w) => {
          if (this.requestedMode === 'auto') {
            this.syncAutoMode(w);
          }
        },
        onAfterFrame: (frameW, frameH) => {
          this.restingOverlayManager?.updateProjection(
            this.cameraRig,
            this.bookRig,
            frameW,
            frameH,
          );
        },
      });

      this.restingOverlayManager = new RestingOverlayManager(
        this.container,
        (targetPage) => {
          void this.goToPage(targetPage, { animate: true });
        },
        this.locale,
      );
      if (options.source.getPageText) this.restingOverlayManager.enableText(false);

      this.gestureController = new GestureController({
        canvas: this.sceneManager.canvas,
        eventTarget: this.container,
        bookRig: this.bookRig,
        cameraRig: this.cameraRig,
        stateModel: this.stateModel,
        dragToFlip: options.interaction?.dragToFlip ?? true,
        tapEdgesToFlip: options.interaction?.tapEdgesToFlip ?? true,
        pinchZoom: options.interaction?.pinchZoom ?? true,
        wheelZoom: options.interaction?.wheelZoom ?? false,
        doubleTapZoom: options.interaction?.doubleTapZoom ?? true,
        prefersReducedMotion: () =>
          !this.sceneManager?.isWebGLAvailable() || !!this.keyboardA11y?.prefersReducedMotion(),
        onNext: () => {
          void this.next();
        },
        onPrev: () => {
          void this.prev();
        },
        onHoverPeel: (direction, corner) => {
          this.bookRig.setHoverPeel(direction, corner);
          this.sceneManager?.requestRender();
        },
        onBookmarkTailClick: () => {
          if (this.state.bookmarkedPage !== null) {
            this.audioController?.playBookmark();
            void this.goToPage(this.state.bookmarkedPage, { animate: true });
          }
        },
        onZoomChange: (zoom, panX, panY) => {
          const prevZoom = this.state.zoom;
          this.state = { ...this.state, zoom, panX, panY };
          this.sceneManager?.requestRender();
          this.bus.emit('zoomChange', { zoom, previousZoom: prevZoom, panX, panY });
          if (this.state.ready && zoom > this.lastPreloadedZoom * 1.2) {
            this.scheduleZoomPreload();
          }
        },
        onPanChange: (panX, panY) => {
          this.state = { ...this.state, panX, panY };
          this.sceneManager?.requestRender();
        },
        onToggleZoom: (targetZoom, origin) => {
          if (targetZoom <= 1.05) {
            this.resetView();
          } else {
            this.setZoom(targetZoom, origin);
          }
        },
      });

      this.keyboardA11y = new KeyboardA11y({
        container: this.container,
        locale: this.locale,
        direction: this.state.direction,
        keyboardEnabled: options.interaction?.keyboard ?? true,
        reducedMotion: options.interaction?.reducedMotion ?? 'auto',
        onNext: () => {
          void this.next();
        },
        onPrev: () => {
          void this.prev();
        },
        onFirstPage: () => {
          void this.goToPage(0, { animate: true });
        },
        onLastPage: () => {
          const last = Math.max(0, this.state.pageCount - 1);
          void this.goToPage(last, { animate: true });
        },
        onZoomDelta: (delta) => {
          this.setZoom(this.state.zoom + delta);
        },
        onResetView: () => {
          this.resetView();
        },
        isZoomed: () => this.state.zoom > 1.05,
        onPanDelta: (dx, dy) => {
          const cur = this.cameraRig.getPan();
          const next = this.cameraRig.setPan(cur.panX + dx, cur.panY + dy);
          this.state = { ...this.state, panX: next.panX, panY: next.panY };
          this.sceneManager?.requestRender();
        },
        onEscape: () => (this.currentUI ? (this.currentUI.handleEscape?.() ?? false) : false),
      });
    }

    if (options.plugins) {
      for (const plugin of options.plugins) {
        this.registerPlugin(plugin);
      }
    }

    if (this.currentUI && typeof document !== 'undefined') {
      this.currentUI.mount(this.container, this);
    }

    void this.initializeSource();
  }

  private scheduleZoomPreload(): void {
    if (this.zoomPreloadTimer !== null) {
      clearTimeout(this.zoomPreloadTimer);
    }
    this.zoomPreloadTimer = setTimeout(() => {
      this.zoomPreloadTimer = null;
      if (this.destroyed || !this.state.ready) return;
      this.lastPreloadedZoom = this.state.zoom;
      void this.preloadSpreadWindow(this.stateModel.getSpreadInfo().spreadIndex);
    }, 120);
  }

  private triggerFlipStartAudio(payload: PaivaBookEvents['flipStart']): void {
    if (!this.audioController) return;
    const isHardcover = (this.materials?.binding ?? 'hardcover') === 'hardcover';
    if (isHardcover && this.stateModel.getShowCover()) {
      const total = this.stateModel.getPageCount();
      const isBack =
        total >= 2 &&
        total % 2 === 0 &&
        (payload.toPage === total - 1 || payload.fromPage === total - 1);
      if (payload.fromPage === 0 && payload.direction === 'forward') {
        this.audioController.playHardcoverOpen();
        return;
      }
      if ((payload.toPage === 0 && payload.direction === 'backward') || isBack) {
        this.audioController.playPageFlip(0.65);
        return;
      }
    }
    this.audioController.playPageFlip();
  }

  private triggerFlipEndAudio(payload: PaivaBookEvents['flipEnd']): void {
    if (!this.audioController) return;
    const isHardcover = (this.materials?.binding ?? 'hardcover') === 'hardcover';
    if (payload.completed && isHardcover && this.stateModel.getShowCover()) {
      const spread = this.stateModel.getSpreadInfo(payload.currentPage);
      if (spread.isClosedFront || spread.isClosedBack) {
        this.audioController.playHardcoverClose();
        return;
      }
    }
    this.audioController.playPageSettle(payload.completed ? 1 : 0.6);
  }

  private async initializeSource(): Promise<void> {
    const token = ++this.initToken;
    try {
      await Promise.all([this.options.source.init?.(), this.sceneManager?.ready]);
      if (this.destroyed || token !== this.initToken) return;

      // A failed renderer import can leave the canvas locked to WebGL without a 2D surface.
      const source = this.options.source;
      const canvas = this.sceneManager?.canvas;
      if (canvas?.dataset.pbRenderer === 'text' && (source.getPageText || !source.getInteractiveOverlay)) {
        canvas.setAttribute('aria-hidden', 'true');
        this.restingOverlayManager?.enableText(true);
        this.state.textView = true;
        if (this.currentUI) this.currentUI.update?.({});
      }

      const pageCount = Math.max(0, await this.options.source.getPageCount());
      if (this.destroyed || token !== this.initToken) return;

      const aspectRatio =
        pageCount > 0 ? await this.options.source.getPageAspectRatio(0) : 1 / 1.4;
      if (this.destroyed || token !== this.initToken) return;

      this.currentAspectRatio = aspectRatio;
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

      const preloadPromise = this.preloadSpreadWindow(
        initialSpread.spreadIndex,
        initialSpread.visiblePages,
      );
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      await Promise.race([
        preloadPromise,
        new Promise<void>((resolve) => {
          timeoutId = setTimeout(resolve, 1500);
        }),
      ]);
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      if (this.destroyed || token !== this.initToken) return;

      // Navigation or an auto-layout resize can complete during the first render.
      const currentSpread = this.stateModel.getSpreadInfo();
      void this.syncRestingOverlays(currentSpread);
      this.keyboardA11y?.announceSpread(currentSpread.visiblePages, pageCount);
      this.sceneManager?.requestRender();

      this.bus.emit('ready', {
        pageCount,
        currentPage: currentSpread.canonicalPage,
        mode: this.state.mode,
        aspectRatio: this.currentAspectRatio,
      });
    } catch (err) {
      if (this.destroyed || token !== this.initToken) return;
      const error = err instanceof Error ? err : new Error(String(err));
      this.bus.emit('sourceError', {
        error,
        recoverable: false,
        phase: 'init',
      });
    }
  }

  private async preloadSpreadWindow(
    centerSpread: number,
    awaitOnlyPages?: number[],
  ): Promise<void> {
    if (this.destroyed || this.state.pageCount === 0) return;
    if (this.state.textView && this.options.source.getPageText) return;

    const totalSpreads = this.stateModel.getTotalSpreads();
    const activeSpread = this.stateModel.getSpreadByIndex(centerSpread);
    // A turn still displays its origin while the destination is loading.
    const pinnedPages = new Set([...activeSpread.visiblePages, ...this.state.visiblePages]);

    if (this.stateModel.getShowCover() && this.state.pageCount > 0) {
      pinnedPages.add(0);
      if (this.state.pageCount >= 2 && this.state.pageCount % 2 === 0) {
        const backIdx = this.state.pageCount - 1;
        pinnedPages.add(backIdx);
      }
    }

    const windowPages = new Set(pinnedPages);
    for (const offset of [1, -1, 2, -2]) {
      const idx = centerSpread + offset;
      if (idx < 0 || idx >= totalSpreads) continue;
      const spread = this.stateModel.getSpreadByIndex(idx);
      for (const p of spread.visiblePages) {
        if (windowPages.size >= this.textureCache.getMaxSize()) break;
        windowPages.add(p);
      }
    }

    this.textureCache.setPinnedPages(pinnedPages, (idx) => this.bookRig.setPageTexture(idx, null));
    this.textureCache.abortOutsideWindow(windowPages);

    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, this.options.maxPixelRatio ?? 2)
        : 1;
    const fullScale = Math.min(2.5, Math.max(1, dpr * this.state.zoom));
    this.lastPreloadedZoom = this.state.zoom;

    const prioritySet = awaitOnlyPages ? new Set(awaitOnlyPages) : null;
    const awaitedTasks: Array<Promise<void>> = [];

    for (const pageIdx of windowPages) {
      const isPriority = pinnedPages.has(pageIdx);
      const quality: PageRenderQuality = isPriority ? 'full' : 'preview';
      const scale = isPriority ? fullScale : 0.65;
      const task = this.ensureCachedPage(pageIdx, scale, quality);
      if (!prioritySet || prioritySet.has(pageIdx)) {
        awaitedTasks.push(task);
      }
    }

    await Promise.all(awaitedTasks);
  }

  private async ensureCachedPage(
    pageIndex: number,
    scale: number,
    quality: PageRenderQuality,
  ): Promise<void> {
    if (this.destroyed) return;
    try {
      const tex = await this.textureCache.ensurePage(
        pageIndex,
        scale,
        quality,
        (signal) => this.renderPageThroughPipeline(pageIndex, scale, quality, signal),
        {
          anisotropy: this.sceneManager?.getMaxAnisotropy() ?? 1,
          onEvict: (evictedIdx) => {
            this.bookRig.setPageTexture(evictedIdx, null);
          },
        },
      );
      if (tex && !this.destroyed && this.textureCache.isCurrent(pageIndex, tex)) {
        this.bookRig.setPageTexture(pageIndex, tex);
        this.sceneManager?.requestRender();
      }
    } catch (err) {
      if (this.destroyed || isAbortError(err)) return;
      const error = err instanceof Error ? err : new Error(String(err));
      this.bus.emit('sourceError', {
        error,
        pageIndex,
        recoverable: true,
        phase: 'render',
      });
    }
  }

  private applyLetterboxIfNeeded(raw: PageRenderResult): PageRenderResult {
    if (raw.width <= 0 || raw.height <= 0 || typeof document === 'undefined') {
      return raw;
    }
    const pageRatio = raw.width / raw.height;
    const targetRatio = this.currentAspectRatio;
    if (Math.abs(pageRatio - targetRatio) / Math.max(0.01, targetRatio) <= 0.08) {
      return raw;
    }

    const targetW = pageRatio > targetRatio ? raw.width : Math.max(1, Math.round(raw.height * targetRatio));
    const targetH = pageRatio > targetRatio ? Math.max(1, Math.round(raw.width / targetRatio)) : raw.height;
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return raw;

    ctx.fillStyle = this.materials?.paper?.tint ?? '#fcfaf5';
    ctx.fillRect(0, 0, targetW, targetH);

    const fitScale = Math.min(targetW / raw.width, targetH / raw.height);
    const drawW = raw.width * fitScale;
    const drawH = raw.height * fitScale;
    const dx = (targetW - drawW) * 0.5;
    const dy = (targetH - drawH) * 0.5;
    ctx.drawImage(raw.surface as CanvasImageSource, dx, dy, drawW, drawH);
    raw.release?.();

    return {
      surface: canvas,
      width: targetW,
      height: targetH,
      scale: raw.scale,
      quality: raw.quality,
      release: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  private async renderPageThroughPipeline(
    pageIndex: number,
    scale: number,
    quality: PageRenderQuality,
    signal: AbortSignal,
  ): Promise<PageRenderResult | null> {
    const allowed = await this.pluginManager.runBeforePageRender({
      pageIndex,
      options: { scale, quality, signal },
      cancel: false,
    });
    if (!allowed || signal.aborted || this.destroyed) return null;

    let raw = await this.options.source.renderPage(pageIndex, {
      scale,
      quality,
      signal,
    });
    if (signal.aborted || this.destroyed) {
      raw.release?.();
      return null;
    }

    if (pageIndex === 0 && raw.width > 0 && raw.height > 0) {
      const actualRatio = raw.width / raw.height;
      if (Math.abs(actualRatio - this.currentAspectRatio) > 0.015) {
        this.currentAspectRatio = actualRatio;
        this.bookRig.setAspectRatio(actualRatio);
        this.sceneManager?.resize(true);
        if (this.currentUI) this.currentUI.update?.({});
      }
    } else if (pageIndex > 0) {
      raw = this.applyLetterboxIfNeeded(raw);
    }

    const needsWatermark = this.watermarkCompositor.isActiveForPage(
      pageIndex,
      this.state.pageCount,
    );
    const needsAfterHook = this.pluginManager.hasAfterRenderHooks();

    if (!needsWatermark && !needsAfterHook) {
      return raw;
    }

    const { canvas, ctx, copied } = ensureWritableCanvas(
      raw.surface,
      raw.width,
      raw.height,
    );

    if (needsWatermark) {
      await this.watermarkCompositor.apply(
        canvas,
        ctx,
        pageIndex,
        this.state.pageCount,
      );
    }

    if (needsAfterHook) {
      await this.pluginManager.runAfterPageRender({
        pageIndex,
        canvas,
        ctx,
        scale: raw.scale,
        quality: raw.quality,
      });
    }

    if (copied) {
      raw.release?.();
    }

    return {
      surface: canvas,
      width: canvas.width,
      height: canvas.height,
      scale: raw.scale,
      quality: raw.quality,
      release: copied
        ? () => {
            canvas.width = 0;
            canvas.height = 0;
          }
        : raw.release,
    };
  }

  private async syncRestingOverlays(spread: SpreadInfo): Promise<void> {
    if (!this.restingOverlayManager || this.destroyed) return;
    try {
      const canvas = this.sceneManager?.canvas;
      const source = this.options.source;
      if (canvas && source.getPageAlt) {
        const label = spread.visiblePages.map((i) => source.getPageAlt?.(i)?.trim()).filter(Boolean).join(' · ');
        if (label) {
          canvas.setAttribute('role', 'img');
          canvas.setAttribute('aria-label', label);
        } else {
          canvas.removeAttribute('role');
          canvas.removeAttribute('aria-label');
        }
      }
      await this.restingOverlayManager.syncSpread(
        spread.physicalLeftPage,
        spread.physicalRightPage,
        source,
      );
      if (this.destroyed || this.state.isFlipping) return;
      this.restingOverlayManager.setVisible(true);
      this.restingOverlayManager.updateProjection(
        this.cameraRig,
        this.bookRig,
        this.container.clientWidth || 800,
        this.container.clientHeight || 600,
      );
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.bus.emit('sourceError', {
        error,
        recoverable: true,
        phase: 'overlay',
      });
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
    void this.syncRestingOverlays(spread);
    this.sceneManager?.requestRender();

    if (spread.canonicalPage !== previousPage) {
      this.keyboardA11y?.announceSpread(spread.visiblePages, this.state.pageCount);
      const payload: PaivaBookEvents['pageChange'] = {
        page: spread.canonicalPage,
        previousPage,
        visiblePages: spread.visiblePages,
        spreadIndex: spread.spreadIndex,
        totalPages: this.state.pageCount,
      };
      this.bus.emit('pageChange', payload);
      this.pluginManager.emitPageChange(payload);
    }
  }

  private resolveMode(mode: BookViewMode, widthOverride?: number): 'single' | 'double' {
    if (mode === 'single') return 'single';
    if (mode === 'double') return 'double';
    const breakpoint = this.options.interaction?.singlePageBreakpoint ?? 768;
    const width = widthOverride ?? this.container.clientWidth;
    if (width > 0 && width < breakpoint) return 'single';
    return 'double';
  }

  private syncAutoMode(widthOverride?: number): boolean {
    const resolved = this.resolveMode('auto', widthOverride);
    if (resolved === this.state.mode) return false;

    this.stateModel.setMode(resolved);
    const spread = this.stateModel.getSpreadInfo();
    this.bookRig.syncStateConfiguration();

    this.state = {
      ...this.state,
      mode: resolved,
      currentPage: spread.canonicalPage,
      visiblePages: spread.visiblePages,
    };

    void this.preloadSpreadWindow(spread.spreadIndex);
    void this.syncRestingOverlays(spread);
    this.sceneManager?.requestRender();
    this.bus.emit('modeChange', { mode: resolved });
    return true;
  }

  private triggerReducedMotionCrossfade(): void {
    if (!this.sceneManager) return;
    const canvas = this.sceneManager.canvas;
    canvas.style.transition = 'opacity 140ms ease';
    canvas.style.opacity = '0.28';
    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
    }
    this.crossfadeTimer = setTimeout(() => {
      this.crossfadeTimer = null;
      if (!this.destroyed && this.sceneManager) {
        this.sceneManager.canvas.style.opacity = '1';
      }
    }, 70);
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('PaivaBook instance has been destroyed.');
    }
  }

  async next(): Promise<void> {
    this.assertNotDestroyed();
    const totalSpreads = this.stateModel.getTotalSpreads();
    if (totalSpreads === 0) return;
    const nextSpreadIdx = this.bookRig.getTargetSpreadIndex() + 1;
    if (nextSpreadIdx >= totalSpreads) return;
    const target = this.stateModel.getSpreadByIndex(nextSpreadIdx);
    await this.goToPage(target.canonicalPage, { animate: true });
  }

  async prev(): Promise<void> {
    this.assertNotDestroyed();
    const totalSpreads = this.stateModel.getTotalSpreads();
    if (totalSpreads === 0) return;
    const prevSpreadIdx = this.bookRig.getTargetSpreadIndex() - 1;
    if (prevSpreadIdx < 0) return;
    const target = this.stateModel.getSpreadByIndex(prevSpreadIdx);
    await this.goToPage(target.canonicalPage, { animate: true });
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

    const reducedMotion = this.keyboardA11y?.prefersReducedMotion() ?? false;
    const wantsAnimate = !this.state.textView && (options?.animate ?? true);
    const animate3D =
      wantsAnimate && !reducedMotion && Boolean(this.sceneManager?.isWebGLAvailable());
    if (animate3D) void this.preloadSpreadWindow(targetSpread.spreadIndex);

    if (wantsAnimate && reducedMotion && targetSpread.canonicalPage !== this.state.currentPage) {
      this.triggerReducedMotionCrossfade();
    }

    this.bookRig.jumpToSpread(targetSpread.spreadIndex, animate3D);
    this.sceneManager?.requestRender();

    if (!animate3D) {
      this.cameraRig.update(0, this.bookRig.getFramingMetrics(), true);
      const currentSpread = this.stateModel.getSpreadInfo();
      if (this.state.currentPage !== currentSpread.canonicalPage) {
        this.handleSpreadSettled(currentSpread);
      }
    }
  }

  async reload(): Promise<void> {
    this.assertNotDestroyed();
    this.textureCache.invalidateAll();
    this.bookRig.clearTextures();
    await this.initializeSource();
  }

  setTextView(enabled: boolean): void {
    this.assertNotDestroyed();
    const overlays = this.restingOverlayManager;
    if (!overlays?.text || overlays.text.required || overlays.text.visible === enabled) return;
    overlays.setTextView(enabled);
    this.state = { ...this.state, textView: enabled };
    if (!enabled) void this.preloadSpreadWindow(this.stateModel.getSpreadInfo().spreadIndex);
    if (this.currentUI) this.currentUI.update?.({});
    this.sceneManager?.requestRender();
  }

  setZoom(level: number, origin?: { x: number; y: number }): void {
    this.assertNotDestroyed();
    const previousZoom = this.state.zoom;
    const clampedZoom = this.cameraRig.setZoom(level);
    this.restingOverlayManager?.text?.layout(undefined, clampedZoom);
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

    if (this.state.ready && clampedZoom > this.lastPreloadedZoom * 1.2) {
      void this.preloadSpreadWindow(this.stateModel.getSpreadInfo().spreadIndex);
    }

    this.sceneManager?.requestRender();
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
    this.restingOverlayManager?.text?.layout(undefined, 1);
    this.state = {
      ...this.state,
      zoom: 1,
      panX: 0,
      panY: 0,
    };
    this.sceneManager?.requestRender();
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

    void this.preloadSpreadWindow(spread.spreadIndex);
    void this.syncRestingOverlays(spread);
    this.sceneManager?.requestRender();
    this.bus.emit('modeChange', { mode: resolved });
  }

  setSound(options: Partial<Pick<SoundOptions, 'enabled' | 'volume' | 'muted'>>): void {
    this.assertNotDestroyed();
    this.audioController?.setOptions(options);
    const soundEnabled =
      this.audioController !== null
        ? this.audioController.isEnabled()
        : options.muted !== undefined
          ? !options.muted
          : (options.enabled ?? this.state.soundEnabled);
    const volume =
      this.audioController !== null
        ? this.audioController.getVolume()
        : options.volume !== undefined
          ? Math.min(1, Math.max(0, options.volume))
          : this.state.volume;
    this.state = { ...this.state, soundEnabled, volume };
    if (this.currentUI) this.currentUI.update?.({});
  }

  setTheme(theme: PaivaBookTheme): void {
    this.assertNotDestroyed();
    this.resolvedTheme = this.themeManager.apply(theme);
    this.sceneManager?.applyTheme(this.resolvedTheme);
    this.bus.emit('themeChange', { theme: this.resolvedTheme });
    if (this.currentUI) this.currentUI.update?.({});
  }

  setBranding(branding: Partial<PaivaBookBranding>): void {
    this.assertNotDestroyed();
    this.branding = { ...this.branding, ...branding };

    if (branding.protection !== undefined) {
      this.contentGuard?.update(this.branding.protection);
    }
    if (branding.bookplate !== undefined) {
      this.bookRig.setBookplate(this.branding.bookplate);
      this.sceneManager?.requestRender();
    }
    if (branding.watermark !== undefined) {
      this.watermarkCompositor.update(this.branding.watermark);
      this.textureCache.invalidateAll();
      this.bookRig.clearTextures();
      this.sceneManager?.requestRender();
      if (this.state.ready) {
        void this.preloadSpreadWindow(this.stateModel.getSpreadInfo().spreadIndex);
      }
    }
    if (this.currentUI) {
      this.currentUI.update?.({});
    }
  }

  setMaterials(materials: BookMaterialOptions): void {
    this.assertNotDestroyed();
    this.materials = { ...materials };
    this.bookRig.updateMaterials(this.materials);
    this.sceneManager?.requestRender();
  }

  setPhysics(physics: PhysicsOptions): void {
    this.assertNotDestroyed();
    this.bookRig.updatePhysics(physics);
  }

  setInteraction(interaction: Partial<InteractionOptions>): void {
    this.assertNotDestroyed();
    this.gestureController?.setConfig({
      dragToFlip: interaction.dragToFlip,
      tapEdgesToFlip: interaction.tapEdgesToFlip,
      pinchZoom: interaction.pinchZoom,
      wheelZoom: interaction.wheelZoom,
      doubleTapZoom: interaction.doubleTapZoom,
    });
    if (interaction.keyboard !== undefined) {
      this.keyboardA11y?.setKeyboardEnabled(interaction.keyboard);
    }
    if (interaction.reducedMotion !== undefined) {
      this.keyboardA11y?.setReducedMotion(interaction.reducedMotion);
    }
    if (interaction.minZoom !== undefined || interaction.maxZoom !== undefined) {
      const limits = this.cameraRig.getZoomLimits();
      this.cameraRig.setZoomLimits(
        interaction.minZoom ?? limits.minZoom,
        interaction.maxZoom ?? limits.maxZoom,
      );
      this.sceneManager?.requestRender();
    }
    if (interaction.direction !== undefined && interaction.direction !== this.state.direction) {
      this.stateModel.setDirection(interaction.direction);
      this.keyboardA11y?.setDirection(interaction.direction);
      this.bookRig.syncStateConfiguration();
      const spread = this.stateModel.getSpreadInfo();
      this.state = {
        ...this.state,
        direction: interaction.direction,
        currentPage: spread.canonicalPage,
        visiblePages: spread.visiblePages,
      };
      void this.preloadSpreadWindow(spread.spreadIndex);
      void this.syncRestingOverlays(spread);
      this.sceneManager?.requestRender();
      if (this.currentUI) this.currentUI.update?.({});
    }
    if (interaction.mode !== undefined) {
      this.setMode(interaction.mode);
    }
  }

  setUI(ui: false | PaivaBookUIController): void {
    this.assertNotDestroyed();
    if (this.currentUI === ui) return;
    if (this.currentUI) {
      this.currentUI.destroy();
    }
    this.currentUI = ui;
    this.setStageInset({});
    if (ui && typeof document !== 'undefined') {
      ui.mount(this.container, this);
    }
  }

  setStageInset(inset: StageInset): void {
    this.assertNotDestroyed();
    this.cameraRig.setStageInset(inset);
    this.restingOverlayManager?.text?.layout(inset);
    this.sceneManager?.requestRender();
  }

  setBookmark(page: number | null): void {
    this.assertNotDestroyed();
    const clamped =
      page === null || this.state.pageCount === 0
        ? null
        : Math.max(0, Math.min(this.state.pageCount - 1, Math.floor(page)));
    if (this.state.bookmarkedPage === clamped) return;

    this.state = { ...this.state, bookmarkedPage: clamped };
    this.bookRig.setBookmarkedPage(clamped);
    this.sceneManager?.requestRender();
    this.bus.emit('bookmarkChange', { page: clamped });
    if (this.currentUI) this.currentUI.update?.({});
  }

  toggleBookmark(): void {
    this.assertNotDestroyed();
    const current = this.state.bookmarkedPage;
    if (current !== null && this.state.visiblePages.includes(current)) {
      this.setBookmark(null);
    } else {
      this.setBookmark(this.state.currentPage);
      this.audioController?.playBookmark();
    }
  }

  async search(query: string): Promise<Array<{ pageIndex: number; snippet: string }>> {
    this.assertNotDestroyed();
    if (!this.options.source.searchText) return [];
    return this.options.source.searchText(query);
  }

  async renderPagePreview(
    pageIndex: number,
    scale = 0.25,
    signal?: AbortSignal,
  ): Promise<PageRenderResult | null> {
    this.assertNotDestroyed();
    const controller = new AbortController();
    const activeSignal = signal ?? controller.signal;
    return this.renderPageThroughPipeline(pageIndex, scale, 'preview', activeSignal);
  }

  getZoomLimits(): { minZoom: number; maxZoom: number } {
    return this.cameraRig.getZoomLimits();
  }

  getAspectRatio(): number {
    return this.currentAspectRatio;
  }

  getSpreadCount(): number {
    return this.stateModel.getTotalSpreads();
  }

  getSpreadInfo(page = this.state.currentPage): SpreadInfo {
    return this.stateModel.getSpreadInfo(page);
  }

  getSpreadByIndex(spreadIndex: number): SpreadInfo {
    return this.stateModel.getSpreadByIndex(spreadIndex);
  }

  setLocale(messages: Partial<PaivaBookLocale>): void {
    this.assertNotDestroyed();
    this.locale = mergeLocale({ ...this.locale, ...messages });
    this.keyboardA11y?.setLocale(this.locale);
    this.restingOverlayManager?.setLocale(this.locale);
    if (this.currentUI) this.currentUI.update?.({});
  }

  registerPlugin(plugin: PaivaBookPlugin): void {
    this.assertNotDestroyed();
    this.pluginManager.register(plugin, this);
  }

  unregisterPlugin(name: string): void {
    this.pluginManager.unregister(name, this);
  }

  getState(): Readonly<PaivaBookState> {
    return { ...this.state };
  }

  getTheme(): Readonly<ResolvedPaivaBookTheme> {
    return this.resolvedTheme;
  }

  getBranding(): Readonly<PaivaBookBranding> {
    return { ...this.branding };
  }

  getLocale(): Readonly<PaivaBookLocale> {
    return this.locale;
  }

  getSource(): PageSource {
    return this.options.source;
  }

  resize(): void {
    this.assertNotDestroyed();
    if (this.sceneManager) {
      this.sceneManager.resize();
    } else if (this.requestedMode === 'auto') {
      this.syncAutoMode();
    }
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
    this.teardown(true);
  }

  /** @internal The connected custom element is transferring its source to a new reader. */
  detachForRemount(): void {
    this.teardown(false);
  }

  private teardown(disposeSource: boolean): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
    if (this.zoomPreloadTimer !== null) {
      clearTimeout(this.zoomPreloadTimer);
      this.zoomPreloadTimer = null;
    }

    this.pluginManager.clear(this);
    this.keyboardA11y?.dispose();
    this.gestureController?.dispose();
    this.restingOverlayManager?.dispose();
    this.contentGuard?.dispose();
    this.watermarkCompositor.dispose();
    this.themeManager.dispose();
    this.audioController?.dispose();
    this.textureCache.dispose();
    this.sceneManager?.dispose();

    if (this.currentUI) {
      this.currentUI.destroy();
      this.currentUI = false;
    }

    if (disposeSource) void this.options.source.dispose();
    this.bus.clear();
  }
}
