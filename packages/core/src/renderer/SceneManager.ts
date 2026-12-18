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
  readonly scene: THREE.Scene;
  readonly lightingRig: LightingRig;

  private readonly container: HTMLElement;
  private readonly bookRig: BookRig;
  private readonly cameraRig: CameraRig;
  private readonly maxPixelRatio: number;
  private readonly onAfterFrame?: (width: number, height: number) => void;
  private readonly onResize?: (width: number, height: number) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private envTexture: THREE.Texture | null = null;
  private rafId: number | null = null;
  private lastTimeMs = 0;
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
    this.startLoop();
  };

  private readonly onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.stopLoop();
    } else if (!this.contextLost && !this.disposed) {
      this.lastTimeMs = performance.now();
      this.startLoop();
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
    this.lightingRig = new LightingRig(options.resolvedTheme);
    this.scene.add(this.lightingRig.group, this.bookRig.group);

    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.setAttribute('data-pb-canvas', '');
    this.container.appendChild(this.canvas);

    this.applyStageBackdrop(options.resolvedTheme);

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(
        Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, this.maxPixelRatio),
      );
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    } catch (err) {
      const error =
        err instanceof Error ? err : new Error('WebGL2 rendering context unavailable.');
      options.onWebGLError?.(error);
    }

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
    if (this.renderer) {
      this.startLoop();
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

  applyTheme(resolvedTheme: ResolvedPaivaBookTheme): void {
    this.lightingRig.applyTheme(resolvedTheme);
    this.applyStageBackdrop(resolvedTheme);
  }

  private applyStageBackdrop(theme: ResolvedPaivaBookTheme): void {
    const backdrop = theme.backdrop;
    this.envTexture?.dispose();
    this.envTexture = null;
    this.scene.background = null;
    this.scene.environment = null;

    if (backdrop.type === 'solid') {
      this.container.style.background = backdrop.color;
    } else if (backdrop.type === 'gradient') {
      this.container.style.background = backdrop.css;
    } else if (backdrop.type === 'envMap') {
      this.container.style.background = theme.tokens.bgStage;
      const loader = new THREE.TextureLoader();
      this.envTexture = loader.load(backdrop.url, (tex) => {
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        this.scene.background = tex;
        this.scene.environment = tex;
        this.scene.backgroundBlurriness = backdrop.backgroundBlurriness ?? 0.25;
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
    this.cameraRig.setViewport(width, height);
    this.cameraRig.update(0, this.bookRig.getFramingMetrics(), immediateCamera);

    if (this.renderer) {
      const dpr = Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        this.maxPixelRatio,
      );
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(width, height, false);
    }
  }

  private startLoop(): void {
    if (this.rafId !== null || this.disposed || !this.renderer) return;
    this.lastTimeMs = performance.now();
    const tick = (nowMs: number) => {
      if (this.disposed || this.contextLost) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) / 1000));
      this.lastTimeMs = nowMs;

      this.bookRig.update(dt);
      this.cameraRig.update(dt, this.bookRig.getFramingMetrics(), false);
      this.renderer?.render(this.scene, this.cameraRig.camera);
      this.onAfterFrame?.(
        this.container.clientWidth || 800,
        this.container.clientHeight || 600,
      );

      this.rafId = requestAnimationFrame(tick);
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
    this.lightingRig.dispose();
    this.bookRig.dispose();

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
