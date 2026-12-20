import * as THREE from 'three';
import type { ResolvedPaivaBookTheme } from '../types/theme';
import type { BookRig } from './BookRig';
import { CameraRig } from './CameraRig';
import { LightingRig } from './LightingRig';

export interface SceneManagerOptions {
  container: HTMLElement;
  bookRig: BookRig;
  cameraRig: CameraRig;
  resolvedTheme: ResolvedPaivaBookTheme;
  maxPixelRatio?: number;
  onWebGLError?: (error: Error) => void;
  onAfterFrame?: (width: number, height: number) => void;
  onResize?: (width: number, height: number) => void;
}

export class SceneManager {
  readonly canvas: HTMLCanvasElement;
  readonly ready: Promise<void>;
  readonly scene: THREE.Scene;
  readonly lightingRig: LightingRig;

  private readonly container: HTMLElement;
  private readonly bookRig: BookRig;
  private readonly cameraRig: CameraRig;
  private readonly maxPixelRatio: number;
  private readonly onAfterFrame?: (width: number, height: number) => void;
  private readonly onResize?: (width: number, height: number) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private flatContext: CanvasRenderingContext2D | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private envTexture: THREE.Texture | null = null;
  private defaultEnvRT: THREE.WebGLRenderTarget | null = null;
  private rafId: number | null = null;
  private lastTimeMs = 0;
  private dirty = true;
  private setContainerPosition = false;
  private contextLost = false;
  private disposed = false;

  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    this.stopLoop();
  };

  private readonly onContextRestored = () => {
    this.contextLost = false;
    this.resize();
    this.requestRender();
  };

  private readonly onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopLoop();
    } else if (!this.contextLost && !this.disposed) {
      this.lastTimeMs = performance.now();
      this.requestRender();
    }
  };

  constructor(options: SceneManagerOptions) {
    this.container = options.container;
    this.bookRig = options.bookRig;
    this.cameraRig = options.cameraRig;
    this.maxPixelRatio = Math.min(2, Math.max(1, options.maxPixelRatio ?? 2));
    this.onAfterFrame = options.onAfterFrame;
    this.onResize = options.onResize;

    this.scene = new THREE.Scene();
    this.lightingRig = new LightingRig(options.resolvedTheme, () => this.requestRender());
    this.scene.add(this.lightingRig.group, this.bookRig.group);

    if (!this.container.style.position) {
      const computedPos =
        typeof window !== 'undefined' ? window.getComputedStyle?.(this.container)?.position : undefined;
      if (!computedPos || computedPos === 'static') {
        this.container.style.position = 'relative';
        this.setContainerPosition = true;
      }
    }

    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.setAttribute('data-pb-canvas', '');
    this.container.appendChild(this.canvas);

    this.ready = this.initializeRenderer(options.onWebGLError);
    this.applyStageBackdrop(options.resolvedTheme);

    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this.resize(true);
  }

  private async initializeRenderer(onError?: (error: Error) => void): Promise<void> {
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = this.canvas.getContext('webgl2', {
        alpha: true, antialias: true, powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('WebGL2 rendering context unavailable.');
      const { createRenderer, createStudioEnvironment } = await import('./webgl');
      if (this.disposed) return;
      this.renderer = createRenderer(this.canvas, gl);
      this.defaultEnvRT = createStudioEnvironment(this.renderer);
      // A custom environment may have loaded while the renderer was in flight.
      if (!this.scene.environment && this.defaultEnvRT) {
        this.scene.environment = this.defaultEnvRT.texture;
        this.scene.environmentIntensity = 0.42;
      }
      this.resize(true);
    } catch (error) {
      if (this.disposed) return;
      this.renderer?.dispose();
      this.renderer = null;
      if (gl) {
        // A canvas locked to WebGL cannot supply a 2D context. Keep it as the
        // input target and paint the fallback directly above it.
        this.fallbackCanvas = document.createElement('canvas');
        this.fallbackCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
        this.fallbackCanvas.setAttribute('aria-hidden', 'true');
        this.canvas.after(this.fallbackCanvas);
      }
      try {
        this.flatContext = (this.fallbackCanvas ?? this.canvas).getContext('2d');
      } catch {
        this.flatContext = null;
      }
      this.canvas.dataset.pbRenderer = this.flatContext ? '2d' : 'text';
      if (gl) this.resize(true);
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  }

  isWebGLAvailable(): boolean {
    return this.renderer !== null && !this.contextLost;
  }

  getMaxTextureSize(): number {
    if (!this.renderer) return 2048;
    return this.renderer.capabilities.maxTextureSize || 2048;
  }

  getMaxAnisotropy(): number {
    if (!this.renderer) return 1;
    return Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
  }

  requestRender(): void {
    if (this.disposed || this.contextLost) return;
    this.dirty = true;
    if ((this.renderer || this.flatContext) && this.rafId === null) {
      this.startLoop();
    }
  }

  applyTheme(resolvedTheme: ResolvedPaivaBookTheme): void {
    this.lightingRig.applyTheme(resolvedTheme);
    this.applyStageBackdrop(resolvedTheme);
    this.requestRender();
  }

  private applyStageBackdrop(theme: ResolvedPaivaBookTheme): void {
    const backdrop = theme.backdrop;
    this.envTexture?.dispose();
    this.envTexture = null;
    this.scene.background = null;
    this.scene.environment = this.defaultEnvRT?.texture ?? null;
    this.scene.environmentIntensity = this.defaultEnvRT ? 0.42 : 1.0;

    if (backdrop.type === 'solid') {
      this.container.style.background = backdrop.color;
    } else if (backdrop.type === 'gradient') {
      this.container.style.background = backdrop.css;
    } else if (backdrop.type === 'envMap') {
      this.container.style.background = theme.tokens.bgStage;
      const loader = new THREE.TextureLoader();
      this.envTexture = loader.load(backdrop.url, (tex) => {
        if (this.disposed || tex !== this.envTexture) {
          tex.dispose();
          return;
        }
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        this.scene.background = tex;
        this.scene.environment = tex;
        this.scene.environmentIntensity = 1.0;
        this.scene.backgroundBlurriness = backdrop.backgroundBlurriness ?? 0.25;
        this.requestRender();
      });
    } else {
      this.container.style.background =
        backdrop.type === 'transparent' ? 'transparent' : theme.tokens.bgStage;
    }
  }

  resize(immediateCamera = false): void {
    if (this.disposed) return;
    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 600;
    this.onResize?.(width, height);
    const dims = this.bookRig.getPageDimensions();
    this.lightingRig.fitShadowFrustum(dims.width, dims.height);
    this.cameraRig.setViewport(width, height);
    this.cameraRig.update(0, this.bookRig.getFramingMetrics(), immediateCamera);

    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      this.maxPixelRatio,
    );
    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
    } else if (this.flatContext) {
      const surface = this.fallbackCanvas ?? this.canvas;
      surface.width = Math.round(width * dpr);
      surface.height = Math.round(height * dpr);
    }
    this.requestRender();
  }

  private drawFlatSpread(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.fallbackCanvas ?? this.canvas;
    ctx.clearRect(0, 0, width, height);
    const point = new THREE.Vector3();
    for (const side of ['left', 'right'] as const) {
      const image = this.bookRig.getRestingPageImage(side);
      if (!image) continue;
      // Project the same paper bounds as the DOM overlays and pointer targets.
      const bounds = this.bookRig.getSideOverlayMetrics(side);
      point.set(bounds.minX, bounds.y, -bounds.halfH).project(this.cameraRig.camera);
      const x = (1 + point.x) * width / 2;
      const y = (1 - point.y) * height / 2;
      point.set(bounds.maxX, bounds.y, bounds.halfH).project(this.cameraRig.camera);
      const w = (1 + point.x) * width / 2 - x;
      const h = (1 - point.y) * height / 2 - y;
      ctx.save();
      if (this.lightingRig.castShadows) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
        ctx.shadowBlur = h * 0.035;
        ctx.shadowOffsetY = h * 0.012;
      }
      ctx.drawImage(image, x, y, w, h);
      ctx.restore();
    }
  }

  private startLoop(): void {
    if (this.rafId !== null || this.disposed || (!this.renderer && !this.flatContext)) return;
    this.lastTimeMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed || this.contextLost) {
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;
      this.dirty = false;

      this.bookRig.update(dt);
      const metrics = this.bookRig.getFramingMetrics();
      this.lightingRig.updateContactShadow(metrics);
      this.cameraRig.update(dt, metrics, false);
      this.renderer?.render(this.scene, this.cameraRig.camera);
      if (this.flatContext) this.drawFlatSpread(this.flatContext);
      this.onAfterFrame?.(
        this.container.clientWidth || 800,
        this.container.clientHeight || 600,
      );

      // Requests raised by flip callbacks during this tick share its next frame.
      if (this.rafId === null) return;
      this.rafId = null;
      if (this.dirty || this.bookRig.isAnimating() || !this.cameraRig.isSettled()) {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }

    this.envTexture?.dispose();
    this.envTexture = null;
    this.defaultEnvRT?.dispose();
    this.defaultEnvRT = null;
    this.lightingRig.dispose();
    this.bookRig.dispose();

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.flatContext = null;
    this.fallbackCanvas?.remove();
    this.fallbackCanvas = null;
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
    if (this.setContainerPosition) {
      this.container.style.position = '';
      this.setContainerPosition = false;
    }
  }
}
