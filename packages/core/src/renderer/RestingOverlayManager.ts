import * as THREE from 'three';
import {
  computePerspectiveHomography,
  type ScreenPoint2D,
} from '../adapters/html/RestingOverlay';
import { DEFAULT_LOCALE } from '../branding/localeDefaults';
import type { PaivaBookLocale } from '../types/locale';
import type { PageInteractiveOverlay, PageSource } from '../types/source';
import { PageTextLayer } from './PageTextLayer';
import type { BookRig } from './BookRig';
import type { CameraRig } from './CameraRig';

interface MountedSideOverlay {
  pageIndex: number | null;
  logicalWidth: number;
  logicalHeight: number;
  lastTransform: string;
  cleanup?: () => void;
}

const OVERLAY_INTERACTION_CSS = `
[data-pb-html-overlay-page] {
  pointer-events: none;
  user-select: text;
  -webkit-user-select: text;
}
[data-pb-html-overlay-page] :is(a, button, input, textarea, select, option, label, [contenteditable="true"], [role="button"], [data-pb-interactive], p, h1, h2, h3, h4, h5, h6, li, span, blockquote, pre, code) {
  pointer-events: auto;
}
`.trim();

export class RestingOverlayManager {
  text: PageTextLayer | null = null;
  private readonly container: HTMLElement;
  private readonly layer: HTMLDivElement;
  private readonly leftHost: HTMLDivElement;
  private readonly rightHost: HTMLDivElement;
  private readonly onNavigatePage: (pageIndex: number) => void;
  private locale: PaivaBookLocale;

  private readonly projVec = new THREE.Vector3();
  private visible = true;
  private disposed = false;
  private syncToken = 0;

  private leftState: MountedSideOverlay = {
    pageIndex: null,
    logicalWidth: 800,
    logicalHeight: 1130,
    lastTransform: '',
  };
  private rightState: MountedSideOverlay = {
    pageIndex: null,
    logicalWidth: 800,
    logicalHeight: 1130,
    lastTransform: '',
  };

  constructor(
    container: HTMLElement,
    onNavigatePage: (pageIndex: number) => void,
    locale: PaivaBookLocale = DEFAULT_LOCALE,
  ) {
    this.container = container;
    this.onNavigatePage = onNavigatePage;
    this.locale = locale;

    this.layer = document.createElement('div');
    this.layer.setAttribute('data-pb-resting-overlay', '');
    this.layer.style.position = 'absolute';
    this.layer.style.inset = '0';
    this.layer.style.pointerEvents = 'none';
    this.layer.style.touchAction = 'none';
    this.layer.style.overflow = 'hidden';
    this.layer.style.zIndex = '2';
    this.layer.style.transition = 'opacity 120ms ease';

    this.leftHost = this.createSideHost('left');
    this.rightHost = this.createSideHost('right');
    this.layer.append(this.leftHost, this.rightHost);
    this.container.appendChild(this.layer);
  }

  enableText(required: boolean): void {
    if (this.text?.required === required) return;
    this.text?.dispose();
    this.text = new PageTextLayer(this.container, this.locale, this.onNavigatePage, required);
    this.layer.hidden = required;
  }

  setTextView(enabled: boolean): void {
    if (!this.text) return;
    this.text.setVisible(enabled);
    this.layer.hidden = this.text.visible;
    if (this.text.visible) this.text.root.focus({ preventScroll: true });
  }

  setLocale(locale: PaivaBookLocale): void {
    this.text?.setLocale(locale);
    this.locale = locale;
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
    this.layer.style.opacity = visible ? '1' : '0';
    // Hosts remain pointer-events: none so only interactive link/control descendants capture clicks
    this.leftHost.style.pointerEvents = 'none';
    this.rightHost.style.pointerEvents = 'none';
  }

  async syncSpread(
    leftPage: number | null,
    rightPage: number | null,
    source: PageSource,
  ): Promise<void> {
    if (this.disposed) return;
    const token = ++this.syncToken;
    const indices = [leftPage, rightPage].filter((i): i is number => i !== null).sort((a, b) => a - b);
    this.text?.sync(indices, source);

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
    state.lastTransform = '';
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
    host.style.pointerEvents = 'none';

    const cleanups: Array<() => void> = [];

    if (overlay.mount) {
      const styleEl = document.createElement('style');
      styleEl.textContent = OVERLAY_INTERACTION_CSS;
      host.appendChild(styleEl);

      const unmount = overlay.mount(host);
      // Draw over opaque HTML backgrounds without covering live hit targets.
      const gutter = document.createElement('div');
      gutter.setAttribute('aria-hidden', 'true');
      gutter.style.position = 'absolute';
      gutter.style.inset = '0';
      gutter.style.pointerEvents = 'none';
      const direction = side === 'left' ? 'left' : 'right';
      gutter.style.background = `linear-gradient(to ${direction}, #25180555, #25180513 4%, transparent 14%)`;
      host.appendChild(gutter);
      if (typeof unmount === 'function') {
        cleanups.push(unmount);
      }
    }

    if (overlay.links && overlay.links.length > 0) {
      this.text?.addLinks(pageIndex, overlay.links);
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
          anchor.setAttribute('aria-label', anchor.title);
          anchor.style.position = 'absolute';
          anchor.style.left = leftPct;
          anchor.style.top = topPct;
          anchor.style.width = widthPct;
          anchor.style.height = heightPct;
          anchor.style.pointerEvents = 'auto';
          anchor.style.cursor = 'pointer';
          anchor.style.background = 'transparent';
          host.appendChild(anchor);
        } else if (link.targetPage !== undefined) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('aria-label', link.title ?? this.locale.goToPageLabel(link.targetPage + 1));
          btn.style.position = 'absolute';
          btn.style.left = leftPct;
          btn.style.top = topPct;
          btn.style.width = widthPct;
          btn.style.height = heightPct;
          btn.style.padding = '0';
          btn.style.border = '0';
          btn.style.pointerEvents = 'auto';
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

    if (this.leftState.pageIndex !== null) {
      const m = bookRig.getSideOverlayMetrics('left');
      const corners = this.projectQuad(
        cameraRig.camera,
        viewportWidth,
        viewportHeight,
        [
          [m.minX, m.y, -m.halfH],
          [m.maxX, m.y, -m.halfH],
          [m.maxX, m.y, m.halfH],
          [m.minX, m.y, m.halfH],
        ],
      );
      const transform = computePerspectiveHomography(
        this.leftState.logicalWidth,
        this.leftState.logicalHeight,
        corners,
      );
      if (transform !== this.leftState.lastTransform) {
        this.leftState.lastTransform = transform;
        this.leftHost.style.transform = transform;
      }
    }

    if (this.rightState.pageIndex !== null) {
      const m = bookRig.getSideOverlayMetrics('right');
      const corners = this.projectQuad(
        cameraRig.camera,
        viewportWidth,
        viewportHeight,
        [
          [m.minX, m.y, -m.halfH],
          [m.maxX, m.y, -m.halfH],
          [m.maxX, m.y, m.halfH],
          [m.minX, m.y, m.halfH],
        ],
      );
      const transform = computePerspectiveHomography(
        this.rightState.logicalWidth,
        this.rightState.logicalHeight,
        corners,
      );
      if (transform !== this.rightState.lastTransform) {
        this.rightState.lastTransform = transform;
        this.rightHost.style.transform = transform;
      }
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
    this.text?.dispose();
    this.layer.remove();
  }
}
