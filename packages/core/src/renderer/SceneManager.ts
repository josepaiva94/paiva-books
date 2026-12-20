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
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.toneMappingExposure = 1.0;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.defaultEnvRT = this.createStudioEnvironment(this.renderer);
    } catch (err) {
      // Keep reading and navigating possible on devices without WebGL2.
      this.renderer?.dispose();
      this.renderer = null;
      try {
        this.flatContext = this.canvas.getContext('2d');
      } catch {
        this.flatContext = null;
      }
      this.canvas.dataset.pbRenderer = this.flatContext ? '2d' : 'text';
      const error =
        err instanceof Error ? err : new Error('WebGL2 rendering context unavailable.');
      options.onWebGLError?.(error);
    }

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
    if (this.renderer) {
      this.requestRender();
    }
  }

  private createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget | null {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color('#d8dde6');
      const panelGeo = new THREE.PlaneGeometry(6, 4);
      const topMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
      const topPanel = new THREE.Mesh(panelGeo, topMat);
      topPanel.position.set(0, 4, 0);
      topPanel.rotation.x = Math.PI / 2;

      const sideMat = new THREE.MeshBasicMaterial({ color: '#f8f4ec', side: THREE.DoubleSide });
      const leftPanel = new THREE.Mesh(panelGeo, sideMat);
      leftPanel.position.set(-4, 2, 1);
      leftPanel.rotation.y = Math.PI / 2;

      const rightPanel = new THREE.Mesh(panelGeo, sideMat);
      rightPanel.position.set(4, 2, 1);
      rightPanel.rotation.y = -Math.PI / 2;

      envScene.add(topPanel, leftPanel, rightPanel);
      const rt = pmrem.fromScene(envScene, 0.04);
      panelGeo.dispose();
      topMat.dispose();
      sideMat.dispose();
      pmrem.dispose();
      return rt;
    } catch {
      return null;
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
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    this.requestRender();
  }

  private drawFlatSpread(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this.canvas;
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
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
    if (this.setContainerPosition) {
      this.container.style.position = '';
      this.setContainerPosition = false;
    }
  }
}
