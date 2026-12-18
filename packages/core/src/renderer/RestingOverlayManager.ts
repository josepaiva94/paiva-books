import * as THREE from 'three';
import {
  computePerspectiveHomography,
  type ScreenPoint2D,
} from '../adapters/html/RestingOverlay';
import type { PageInteractiveOverlay, PageSource } from '../types/source';
import type { BookRig } from './BookRig';
import type { CameraRig } from './CameraRig';

interface MountedSideOverlay {
  pageIndex: number | null;
  logicalWidth: number;
  logicalHeight: number;
  cleanup?: () => void;
}

export class RestingOverlayManager {
  private readonly container: HTMLElement;
  private readonly layer: HTMLDivElement;
  private readonly leftHost: HTMLDivElement;
  private readonly rightHost: HTMLDivElement;
  private readonly onNavigatePage: (pageIndex: number) => void;

  private readonly projVec = new THREE.Vector3();
  private visible = true;
  private disposed = false;
  private syncToken = 0;

  private leftState: MountedSideOverlay = {
    pageIndex: null,
    logicalWidth: 800,
    logicalHeight: 1130,
  };
  private rightState: MountedSideOverlay = {
    pageIndex: null,
    logicalWidth: 800,
    logicalHeight: 1130,
  };

  constructor(container: HTMLElement, onNavigatePage: (pageIndex: number) => void) {
    this.container = container;
    this.onNavigatePage = onNavigatePage;

    if (!container.style.position) {
      container.style.position = 'relative';
    }

    this.layer = document.createElement('div');
    this.layer.setAttribute('data-pb-resting-overlay', '');
    this.layer.style.position = 'absolute';
    this.layer.style.inset = '0';
    this.layer.style.pointerEvents = 'none';
    this.layer.style.overflow = 'hidden';
    this.layer.style.zIndex = '2';

    this.leftHost = this.createSideHost('left');
    this.rightHost = this.createSideHost('right');
    this.layer.append(this.leftHost, this.rightHost);
    this.container.appendChild(this.layer);
  }

  private createSideHost(side: 'left' | 'right'): HTMLDivElement {
    const el = document.createElement('div');
    el.setAttribute('data-pb-overlay-side', side);
    el.style.position = 'absolute';
    el.style.top = '0';
    el.style.left = '0';
    el.style.transformOrigin = '0 0';
    el.style.pointerEvents = 'none';
    el.style.display = 'none';
    return el;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.layer.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) {
      this.leftHost.style.pointerEvents = 'none';
      this.rightHost.style.pointerEvents = 'none';
    } else {
      if (this.leftState.pageIndex !== null) {
        this.leftHost.style.pointerEvents = 'auto';
      }
      if (this.rightState.pageIndex !== null) {
        this.rightHost.style.pointerEvents = 'auto';
      }
    }
  }

  async syncSpread(
    leftPage: number | null,
    rightPage: number | null,
    source: PageSource,
  ): Promise<void> {
    if (this.disposed) return;
    const token = ++this.syncToken;

    if (!source.getInteractiveOverlay) {
      this.clearSide('left');
      this.clearSide('right');
      return;
    }

    const [leftOverlay, rightOverlay] = await Promise.all([
      leftPage !== null ? source.getInteractiveOverlay(leftPage).catch(() => null) : Promise.resolve(null),
      rightPage !== null ? source.getInteractiveOverlay(rightPage).catch(() => null) : Promise.resolve(null),
    ]);

    if (this.disposed || token !== this.syncToken) return;

    this.mountSide('left', leftPage, leftOverlay);
    this.mountSide('right', rightPage, rightOverlay);
  }

  private clearSide(side: 'left' | 'right'): void {
    const host = side === 'left' ? this.leftHost : this.rightHost;
    const state = side === 'left' ? this.leftState : this.rightState;
    state.cleanup?.();
    state.cleanup = undefined;
    state.pageIndex = null;
    host.replaceChildren();
    host.style.display = 'none';
    host.style.pointerEvents = 'none';
  }

  private mountSide(
    side: 'left' | 'right',
    pageIndex: number | null,
    overlay: PageInteractiveOverlay | null,
  ): void {
    this.clearSide(side);
    if (pageIndex === null || !overlay) return;

    const host = side === 'left' ? this.leftHost : this.rightHost;
    const state = side === 'left' ? this.leftState : this.rightState;
    const logicalW = Math.max(1, overlay.logicalWidth);
    const logicalH = Math.max(1, overlay.logicalHeight);

    state.pageIndex = pageIndex;
    state.logicalWidth = logicalW;
    state.logicalHeight = logicalH;

    host.style.width = `${logicalW}px`;
    host.style.height = `${logicalH}px`;
    host.style.display = 'block';
    host.style.pointerEvents = this.visible ? 'auto' : 'none';

    const cleanups: Array<() => void> = [];

    if (overlay.mount) {
      const unmount = overlay.mount(host);
      if (typeof unmount === 'function') {
        cleanups.push(unmount);
      }
    }

    if (overlay.links && overlay.links.length > 0) {
      for (const link of overlay.links) {
        const [rx, ry, rw, rh] = link.rect;
        const leftPct = `${(rx * 100).toFixed(3)}%`;
        const topPct = `${(ry * 100).toFixed(3)}%`;
        const widthPct = `${(rw * 100).toFixed(3)}%`;
        const heightPct = `${(rh * 100).toFixed(3)}%`;

        if (link.href) {
          const anchor = document.createElement('a');
          anchor.href = link.href;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          anchor.title = link.title ?? link.href;
          anchor.style.position = 'absolute';
          anchor.style.left = leftPct;
          anchor.style.top = topPct;
          anchor.style.width = widthPct;
          anchor.style.height = heightPct;
          anchor.style.cursor = 'pointer';
          anchor.style.background = 'transparent';
          host.appendChild(anchor);
        } else if (link.targetPage !== undefined) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-label', link.title ?? `Go to page ${link.targetPage + 1}`);
          btn.style.position = 'absolute';
          btn.style.left = leftPct;
          btn.style.top = topPct;
          btn.style.width = widthPct;
          btn.style.height = heightPct;
          btn.style.padding = '0';
          btn.style.border = '0';
          btn.style.background = 'transparent';
          btn.style.cursor = 'pointer';
          const target = link.targetPage;
          const handler = (e: Event) => {
            e.stopPropagation();
            this.onNavigatePage(target);
          };
          btn.addEventListener('click', handler);
          cleanups.push(() => btn.removeEventListener('click', handler));
          host.appendChild(btn);
        }
      }
    }

    state.cleanup = () => {
      for (const fn of cleanups) fn();
    };
  }

  updateProjection(
    cameraRig: CameraRig,
    bookRig: BookRig,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.disposed || !this.visible || viewportWidth <= 0 || viewportHeight <= 0) {
      return;
    }

    const { width: pageW, height: pageH } = bookRig.getPageDimensions();
    const y = bookRig.getActiveStackPlaneY();
    const halfH = pageH * 0.5;

    if (this.leftState.pageIndex !== null) {
      const corners = this.projectQuad(
        cameraRig.camera,
        viewportWidth,
        viewportHeight,
        [
          [-pageW, y, -halfH],
          [0, y, -halfH],
          [0, y, halfH],
          [-pageW, y, halfH],
        ],
      );
      this.leftHost.style.transform = computePerspectiveHomography(
        this.leftState.logicalWidth,
        this.leftState.logicalHeight,
        corners,
      );
    }

    if (this.rightState.pageIndex !== null) {
      const corners = this.projectQuad(
        cameraRig.camera,
        viewportWidth,
        viewportHeight,
        [
          [0, y, -halfH],
          [pageW, y, -halfH],
          [pageW, y, halfH],
          [0, y, halfH],
        ],
      );
      this.rightHost.style.transform = computePerspectiveHomography(
        this.rightState.logicalWidth,
        this.rightState.logicalHeight,
        corners,
      );
    }
  }

  private projectQuad(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
    worldPoints: [
      [number, number, number],
      [number, number, number],
      [number, number, number],
      [number, number, number],
    ],
  ): [ScreenPoint2D, ScreenPoint2D, ScreenPoint2D, ScreenPoint2D] {
    const out = worldPoints.map(([x, y, z]) => {
      this.projVec.set(x, y, z).project(camera);
      return {
        x: (this.projVec.x * 0.5 + 0.5) * viewportWidth,
        y: (-this.projVec.y * 0.5 + 0.5) * viewportHeight,
      };
    });
    return out as [ScreenPoint2D, ScreenPoint2D, ScreenPoint2D, ScreenPoint2D];
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.syncToken += 1;
    this.clearSide('left');
    this.clearSide('right');
    this.layer.remove();
  }
}
