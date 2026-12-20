import { Vector3 } from 'three';
import type { BookStateModel } from '../engine/BookState';
import type { BookRig } from '../renderer/BookRig';
import type { CameraRig } from '../renderer/CameraRig';
import type { CornerId, FlipDirection } from '../types/events';

export interface GestureControllerOptions {
  canvas: HTMLCanvasElement;
  eventTarget?: HTMLElement;
  bookRig: BookRig;
  cameraRig: CameraRig;
  stateModel: BookStateModel;
  dragToFlip?: boolean;
  tapEdgesToFlip?: boolean;
  pinchZoom?: boolean;
  wheelZoom?: boolean;
  doubleTapZoom?: boolean;
  prefersReducedMotion?: () => boolean;
  onNext?: () => void;
  onPrev?: () => void;
  onZoomChange?: (zoom: number, panX: number, panY: number) => void;
  onPanChange?: (panX: number, panY: number) => void;
  onToggleZoom?: (targetZoom: number, origin?: { x: number; y: number }) => void;
  onHoverPeel?: (direction: FlipDirection | null, corner?: CornerId) => void;
  onBookmarkTailClick?: () => void;
}

interface PointerSample {
  clientX: number;
  clientY: number;
}

interface PendingFlip {
  direction: FlipDirection;
  corner: CornerId;
  initialProgress: number;
  minX: number;
  maxX: number;
  pageH: number;
}

const INTERACTIVE_OVERLAY_SELECTOR =
  'a, button, input, textarea, select, option, label, [contenteditable="true"], [role="button"], [data-pb-interactive]';

const DOUBLE_TAP_MS = 280;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export class GestureController {
  private readonly canvas: HTMLCanvasElement;
  private readonly eventTarget: HTMLElement;
  private readonly bookRig: BookRig;
  private readonly cameraRig: CameraRig;
  private readonly stateModel: BookStateModel;

  private dragToFlip: boolean;
  private tapEdgesToFlip: boolean;
  private pinchZoom: boolean;
  private wheelZoom: boolean;
  private doubleTapZoom: boolean;
  private readonly prefersReducedMotion?: () => boolean;

  private readonly onNext?: () => void;
  private readonly onPrev?: () => void;
  private readonly onZoomChange?: (zoom: number, panX: number, panY: number) => void;
  private readonly onPanChange?: (panX: number, panY: number) => void;
  private readonly onToggleZoom?: (targetZoom: number, origin?: { x: number; y: number }) => void;
  private readonly onHoverPeel?: (direction: FlipDirection | null, corner?: CornerId) => void;
  private readonly onBookmarkTailClick?: () => void;

  private readonly activePointers = new Map<number, PointerSample>();
  private mode: 'none' | 'pending-flip' | 'flip' | 'pan' | 'swipe' | 'pinch' = 'none';
  private pendingFlip: PendingFlip | null = null;
  private tapDirection: FlipDirection | null = null;
  private activeSinglePointerId: number | null = null;
  private dragDirection: FlipDirection = 'forward';

  private startClientX = 0;
  private startClientY = 0;
  private startTime = 0;
  private maxMoveDist = 0;
  private dragSpanPx = 320;
  private dragTopPx = 0;
  private dragBottomPx = 600;

  private lastProgress = 0;
  private lastSampleTime = 0;
  private filteredVelocity = 0;

  private panStartX = 0;
  private panStartY = 0;

  private pinchStartDist = 1;
  private pinchStartZoom = 1;
  private pinchStartMidX = 0;
  private pinchStartMidY = 0;

  private lastTapTime = -Infinity;
  private lastTapX = 0;
  private lastTapY = 0;
  private pendingTapTimer: ReturnType<typeof setTimeout> | null = null;
  private lastHoverPeelKey = '';

  private getActiveBookBounds(pageW: number): { minX: number; maxX: number } {
    const isSingle = this.stateModel.getMode() === 'single';
    if (!isSingle) {
      return { minX: -pageW, maxX: pageW };
    }
    const isRtl = this.stateModel.getDirection() === 'rtl';
    return isRtl ? { minX: -pageW, maxX: 0 } : { minX: 0, maxX: pageW };
  }

  private canStepDirection(direction: FlipDirection): boolean {
    const spread = this.stateModel.getSpreadInfo();
    return direction === 'forward'
      ? spread.spreadIndex + 1 < spread.totalSpreads
      : spread.spreadIndex > 0;
  }

  /** Use the projected paper, including a small allowance for the board overhang. */
  private edgeAt(hit: Vector3 | null, width: number, height: number): FlipDirection | null {
    if (!hit || Math.abs(hit.z) > height * 0.56) return null;
    const { minX, maxX } = this.getActiveBookBounds(width);
    const right = hit.x >= maxX - width * 0.34 && hit.x <= maxX + width * 0.1;
    const left = hit.x <= minX + width * 0.34 && hit.x >= minX - width * 0.1;
    if (!left && !right) return null;
    const direction = right === (this.stateModel.getDirection() === 'ltr') ? 'forward' : 'backward';
    return this.canStepDirection(direction) ? direction : null;
  }

  private startsOnRight(direction: FlipDirection): boolean {
    return (direction === 'forward') === (this.stateModel.getDirection() === 'ltr');
  }

  private initialProgress(direction: FlipDirection): number {
    // In single view the previous leaf enters at the spine, in either reading direction.
    return this.stateModel.getMode() === 'single' && direction === 'backward' ? 0.48 : 0.02;
  }

  private readonly handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      this.clearHoverPeel();
      return;
    }

    const target = e.target as Element | null;
    if (target && typeof target.closest === 'function') {
      if (target.closest('[data-pb-ui], [data-pb-text]')) return;
      if (
        target.closest('[data-pb-resting-overlay]') &&
        target.closest(INTERACTIVE_OVERLAY_SELECTOR)
      ) {
        return;
      }
    }

    const rect = this.canvas.getBoundingClientRect();
    const hit = this.cameraRig.screenToBookPlane(
      e.clientX,
      e.clientY,
      rect,
      this.bookRig.getActiveStackPlaneY(),
    );

    const { width: pageW, height: pageH } = this.bookRig.getPageDimensions();
    const edge = this.edgeAt(hit, pageW, pageH);

    // Let desktop users select text inside HTML overlays when not grabbing a page corner/edge or panning
    if (
      this.activePointers.size === 0 &&
      e.pointerType === 'mouse' &&
      target?.closest?.('[data-pb-resting-overlay]') &&
      !edge &&
      this.cameraRig.getZoom() <= 1.05
    ) {
      return;
    }

    this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    try {
      this.eventTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignored in synthetic DOM environments
    }

    if (this.activePointers.size === 2 && this.pinchZoom) {
      this.clearPendingTap();
      if (this.mode === 'flip') {
        this.bookRig.cancelDrag();
      }
      this.pendingFlip = null;
      this.clearHoverPeel();
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      this.mode = 'pinch';
      this.activeSinglePointerId = null;
      this.pinchStartDist = Math.max(
        1,
        Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY),
      );
      this.pinchStartZoom = this.cameraRig.getZoom();
      this.pinchStartMidX = (p1.clientX + p2.clientX) * 0.5;
      this.pinchStartMidY = (p1.clientY + p2.clientY) * 0.5;
      const pan = this.cameraRig.getPan();
      this.panStartX = pan.panX;
      this.panStartY = pan.panY;
      return;
    }

    if (this.activePointers.size > 1) return;

    this.activeSinglePointerId = e.pointerId;
    this.startClientX = e.clientX;
    this.startClientY = e.clientY;
    this.startTime = performance.now();
    this.maxMoveDist = 0;
    this.lastSampleTime = this.startTime;
    this.filteredVelocity = 0;
    this.pendingFlip = null;
    this.tapDirection = edge;

    if (!hit) {
      this.mode = this.cameraRig.getZoom() > 1.05 ? 'pan' : 'swipe';
      if (this.mode === 'pan') {
        const pan = this.cameraRig.getPan();
        this.panStartX = pan.panX;
        this.panStartY = pan.panY;
        this.setCursor('grabbing');
      }
      return;
    }

    if (
      this.cameraRig.getZoom() > 1.05 &&
      (!edge || !this.dragToFlip || this.prefersReducedMotion?.())
    ) {
      this.mode = 'pan';
      const pan = this.cameraRig.getPan();
      this.panStartX = pan.panX;
      this.panStartY = pan.panY;
      this.setCursor('grabbing');
      return;
    }

    if (this.dragToFlip && edge && !this.prefersReducedMotion?.()) {
      this.mode = 'pending-flip';
      this.dragDirection = edge;
      this.lastProgress = this.initialProgress(edge);
      this.pendingFlip = {
        direction: edge,
        corner: this.classifyCorner(hit.z, pageH, this.startsOnRight(edge)),
        initialProgress: this.lastProgress,
        ...this.getActiveBookBounds(pageW),
        pageH,
      };
      return;
    }

    this.mode = 'swipe';
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) {
      if (this.activePointers.size === 0 && e.pointerType === 'mouse') {
        this.updateHoverState(e);
      }
      return;
    }

    this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    if (this.mode === 'pinch' && this.activePointers.size >= 2) {
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      const dist = Math.max(1, Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY));
      const midX = (p1.clientX + p2.clientX) * 0.5;
      const midY = (p1.clientY + p2.clientY) * 0.5;

      const nextZoom = this.cameraRig.setZoom(this.pinchStartZoom * (dist / this.pinchStartDist));
      const worldPerPx = this.getWorldPerPixel();
      const pan = this.cameraRig.setPan(
        this.panStartX - (midX - this.pinchStartMidX) * worldPerPx.x,
        this.panStartY - (midY - this.pinchStartMidY) * worldPerPx.y,
      );
      this.onZoomChange?.(nextZoom, pan.panX, pan.panY);
      return;
    }

    if (e.pointerId !== this.activeSinglePointerId) return;

    const dx = e.clientX - this.startClientX;
    const dy = e.clientY - this.startClientY;
    this.maxMoveDist = Math.max(this.maxMoveDist, Math.hypot(dx, dy));

    if (this.mode === 'pan') {
      const worldPerPx = this.getWorldPerPixel();
      const next = this.cameraRig.setPan(
        this.panStartX - dx * worldPerPx.x,
        this.panStartY - dy * worldPerPx.y,
      );
      this.onPanChange?.(next.panX, next.panY);
      return;
    }

    if (this.mode === 'pending-flip' && this.pendingFlip) {
      if (this.maxMoveDist < 6) return;
      const pending = this.pendingFlip;
      this.pendingFlip = null;
      this.clearPendingTap();
      this.clearHoverPeel();
      const rect = this.canvas.getBoundingClientRect();
      this.captureScreenDragMetrics(rect, pending.minX, pending.maxX, pending.pageH);
      if (
        this.bookRig.beginDrag(
          pending.direction,
          pending.corner,
          pending.initialProgress,
        )
      ) {
        this.mode = 'flip';
        this.setCursor('grabbing');
      } else {
        this.mode = 'swipe';
        return;
      }
    }

    if (this.mode !== 'flip') return;

    const baseProgress = this.initialProgress(this.dragDirection);
    const progress = clamp(
      baseProgress + (this.startsOnRight(this.dragDirection) ? -dx : dx) / this.dragSpanPx,
      0.01,
      0.99,
    );
    const midY = (this.dragTopPx + this.dragBottomPx) * 0.5;
    const halfH = Math.max(40, (this.dragBottomPx - this.dragTopPx) * 0.5);
    const verticalBias = clamp((e.clientY - midY) / halfH, -1, 1);

    const now = performance.now();
    const dt = Math.max(0.004, (now - this.lastSampleTime) / 1000);
    const instVelocity = (progress - this.lastProgress) / dt;
    this.filteredVelocity = this.filteredVelocity * 0.55 + instVelocity * 0.45;
    this.lastProgress = progress;
    this.lastSampleTime = now;

    this.bookRig.updateDrag(progress, verticalBias, this.filteredVelocity);
  };

  private readonly handlePointerUp = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    this.releaseCapture(e.pointerId);

    if (this.mode === 'pinch') {
      if (this.activePointers.size === 0) {
        this.mode = 'none';
      }
      return;
    }

    if (e.pointerId !== this.activeSinglePointerId) return;

    const now = performance.now();
    const elapsed = now - this.startTime;
    const dx = e.clientX - this.startClientX;
    const dy = e.clientY - this.startClientY;
    const wasTap = this.maxMoveDist < 10 && elapsed < 260;

    if (this.mode === 'flip') {
      if (wasTap && this.tapEdgesToFlip) {
        this.bookRig.releaseDrag(2.5);
      } else {
        // A held page has lost the momentum of the last pointer sample.
        this.bookRig.releaseDrag(now - this.lastSampleTime > 90 ? 0 : this.filteredVelocity);
      }
      this.setCursor('');
    } else if (this.mode === 'pan' && !wasTap) {
      this.setCursor(this.cameraRig.getZoom() > 1.05 ? 'grab' : '');
    } else if (this.mode === 'pan' || this.mode === 'pending-flip' || this.mode === 'swipe') {
      this.pendingFlip = null;
      const allowSwipe = this.mode !== 'pan';
      const isQuickSwipe =
        allowSwipe &&
        Math.abs(dx) > 48 &&
        Math.abs(dx) > Math.abs(dy) * 1.35 &&
        elapsed < 380 &&
        this.cameraRig.getZoom() <= 1.05;

      const isRtl = this.stateModel.getDirection() === 'rtl';

      if (isQuickSwipe) {
        this.clearPendingTap();
        if (dx < 0) {
          if (isRtl) this.onPrev?.();
          else this.onNext?.();
        } else {
          if (isRtl) this.onNext?.();
          else this.onPrev?.();
        }
      } else if (wasTap) {
        const rect = this.canvas.getBoundingClientRect();
        if (this.isOverPeekingRibbon(e.clientX, e.clientY, rect)) {
          this.clearPendingTap();
          this.onBookmarkTailClick?.();
          this.activeSinglePointerId = null;
          this.mode = 'none';
          return;
        }

        const isDoubleTap =
          this.doubleTapZoom &&
          now - this.lastTapTime < DOUBLE_TAP_MS &&
          Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 28;

        if (isDoubleTap) {
          this.clearPendingTap();
          this.lastTapTime = -Infinity;
          const targetZoom = this.cameraRig.getZoom() > 1.15 ? 1 : 2;
          const rect = this.canvas.getBoundingClientRect();
          const hit = this.cameraRig.screenToBookPlane(
            e.clientX,
            e.clientY,
            rect,
            this.bookRig.getActiveStackPlaneY(),
          );
          const centerX =
            typeof this.bookRig.getFramingMetrics === 'function'
              ? this.bookRig.getFramingMetrics().centerX
              : 0;
          this.onToggleZoom?.(
            targetZoom,
            hit && targetZoom > 1
              ? { x: (hit.x - centerX) * 0.45, y: hit.z * 0.45 }
              : undefined,
          );
        } else {
          this.lastTapTime = now;
          this.lastTapX = e.clientX;
          this.lastTapY = e.clientY;

          if (this.tapEdgesToFlip && this.tapDirection && this.cameraRig.getZoom() <= 1.05) {
            const triggerEdge = this.tapDirection === 'forward' ? this.onNext : this.onPrev;

            if (triggerEdge) {
              this.clearPendingTap();
              if (this.doubleTapZoom) {
                this.pendingTapTimer = setTimeout(() => {
                  this.pendingTapTimer = null;
                  triggerEdge();
                }, DOUBLE_TAP_MS);
              } else {
                triggerEdge();
              }
            }
          }
        }
      }
      if (this.mode === 'pan') {
        this.setCursor(this.cameraRig.getZoom() > 1.05 ? 'grab' : '');
      }
    }

    this.activeSinglePointerId = null;
    this.mode = 'none';
  };

  private readonly handlePointerCancel = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    this.releaseCapture(e.pointerId);

    if (e.pointerId === this.activeSinglePointerId) {
      if (this.mode === 'flip') {
        this.bookRig.cancelDrag();
      }
      this.pendingFlip = null;
      this.activeSinglePointerId = null;
      this.mode = 'none';
      this.setCursor('');
    } else if (this.mode === 'pinch' && this.activePointers.size === 0) {
      this.mode = 'none';
    }
  };

  private readonly handlePointerLeave = () => {
    if (this.activePointers.size === 0) {
      this.clearHoverPeel();
      this.setCursor('');
    }
  };

  private readonly handleContextMenu = () => {
    this.clearHoverPeel();
  };

  private readonly handleWheel = (e: WheelEvent) => {
    const target = e.target as Element | null;
    if (target?.closest?.('.pb-drawer, [data-pb-ui], [data-pb-text]')) return;

    const shouldZoom =
      (this.pinchZoom && (e.ctrlKey || e.metaKey)) || this.wheelZoom;
    if (!shouldZoom) return;

    e.preventDefault();
    const prevZoom = this.cameraRig.getZoom();
    const factor = Math.exp(-e.deltaY * 0.0025);
    const nextZoom = this.cameraRig.setZoom(prevZoom * factor);
    if (Math.abs(nextZoom - prevZoom) < 1e-4) return;

    if (nextZoom > prevZoom && nextZoom > 1.05) {
      const rect = this.canvas.getBoundingClientRect();
      const hit = this.cameraRig.screenToBookPlane(
        e.clientX,
        e.clientY,
        rect,
        this.bookRig.getActiveStackPlaneY(),
      );
      if (hit) {
        const centerX = this.bookRig.getFramingMetrics().centerX;
        const curPan = this.cameraRig.getPan();
        const blend = 0.25;
        this.cameraRig.setPan(
          curPan.panX + (hit.x - centerX - curPan.panX) * blend,
          curPan.panY + (hit.z - curPan.panY) * blend,
        );
      }
    }

    const pan = this.cameraRig.getPan();
    this.onZoomChange?.(nextZoom, pan.panX, pan.panY);
  };

  constructor(options: GestureControllerOptions) {
    this.canvas = options.canvas;
    this.eventTarget = options.eventTarget ?? options.canvas;
    this.bookRig = options.bookRig;
    this.cameraRig = options.cameraRig;
    this.stateModel = options.stateModel;
    this.dragToFlip = options.dragToFlip ?? true;
    this.tapEdgesToFlip = options.tapEdgesToFlip ?? true;
    this.pinchZoom = options.pinchZoom ?? true;
    this.wheelZoom = options.wheelZoom ?? false;
    this.doubleTapZoom = options.doubleTapZoom ?? true;
    this.prefersReducedMotion = options.prefersReducedMotion;
    this.onNext = options.onNext;
    this.onPrev = options.onPrev;
    this.onZoomChange = options.onZoomChange;
    this.onPanChange = options.onPanChange;
    this.onToggleZoom = options.onToggleZoom;
    this.onHoverPeel = options.onHoverPeel;
    this.onBookmarkTailClick = options.onBookmarkTailClick;

    this.canvas.style.touchAction = 'none';
    this.eventTarget.addEventListener('pointerdown', this.handlePointerDown);
    this.eventTarget.addEventListener('pointermove', this.handlePointerMove);
    this.eventTarget.addEventListener('pointerup', this.handlePointerUp);
    this.eventTarget.addEventListener('pointercancel', this.handlePointerCancel);
    this.eventTarget.addEventListener('pointerleave', this.handlePointerLeave);
    this.eventTarget.addEventListener('contextmenu', this.handleContextMenu);
    this.eventTarget.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  setConfig(config: {
    dragToFlip?: boolean;
    tapEdgesToFlip?: boolean;
    pinchZoom?: boolean;
    wheelZoom?: boolean;
    doubleTapZoom?: boolean;
  }): void {
    if (config.dragToFlip !== undefined) this.dragToFlip = config.dragToFlip;
    if (config.tapEdgesToFlip !== undefined) this.tapEdgesToFlip = config.tapEdgesToFlip;
    if (config.pinchZoom !== undefined) this.pinchZoom = config.pinchZoom;
    if (config.wheelZoom !== undefined) this.wheelZoom = config.wheelZoom;
    if (config.doubleTapZoom !== undefined) this.doubleTapZoom = config.doubleTapZoom;
  }

  private getWorldPerPixel(): { x: number; y: number } {
    if (typeof this.cameraRig.getWorldUnitsPerPixel === 'function') {
      return this.cameraRig.getWorldUnitsPerPixel();
    }
    const rect = this.canvas.getBoundingClientRect();
    const zoom = Math.max(1, this.cameraRig.getZoom());
    const scale = (this.bookRig.getPageDimensions().width * 2) / Math.max(1, rect.width * zoom);
    return { x: scale, y: scale };
  }

  private updateHoverState(e: PointerEvent): void {
    const target = e.target as Element | null;
    if (target?.closest?.('[data-pb-ui], [data-pb-text]')) {
      this.clearHoverPeel();
      this.setCursor('');
      return;
    }
    if (target?.closest?.(INTERACTIVE_OVERLAY_SELECTOR)) {
      this.clearHoverPeel();
      this.setCursor('');
      return;
    }

    const rect = this.canvas.getBoundingClientRect();
    if (this.isOverPeekingRibbon(e.clientX, e.clientY, rect)) {
      this.clearHoverPeel();
      this.setCursor('pointer');
      return;
    }

    if (this.cameraRig.getZoom() > 1.05) {
      this.clearHoverPeel();
      this.setCursor('grab');
      return;
    }

    const hit = this.cameraRig.screenToBookPlane(
      e.clientX,
      e.clientY,
      rect,
      this.bookRig.getActiveStackPlaneY(),
    );

    const { width: pageW, height: pageH } = this.bookRig.getPageDimensions();
    const direction = this.edgeAt(hit, pageW, pageH);
    if (!hit || !direction) {
      this.clearHoverPeel();
      this.setCursor('');
      return;
    }
    if (!this.dragToFlip || this.prefersReducedMotion?.()) {
      this.clearHoverPeel();
      this.setCursor(this.tapEdgesToFlip ? 'pointer' : '');
      return;
    }

    const corner = this.classifyCorner(hit.z, pageH, this.startsOnRight(direction));
    this.setCursor('grab');
    const key = `${direction}:${corner}`;
    if (key !== this.lastHoverPeelKey) {
      this.lastHoverPeelKey = key;
      this.onHoverPeel?.(direction, corner);
    }
  }

  private isOverPeekingRibbon(clientX: number, clientY: number, rect: DOMRect): boolean {
    if (
      typeof this.cameraRig.getRaycasterFromScreen !== 'function' ||
      typeof this.bookRig.hitTestPeekingRibbon !== 'function'
    ) {
      return false;
    }
    const raycaster = this.cameraRig.getRaycasterFromScreen(clientX, clientY, rect);
    return raycaster ? this.bookRig.hitTestPeekingRibbon(raycaster) : false;
  }

  private clearHoverPeel(): void {
    if (this.lastHoverPeelKey) {
      this.lastHoverPeelKey = '';
      this.onHoverPeel?.(null);
    }
  }

  private clearPendingTap(): void {
    if (this.pendingTapTimer !== null) {
      clearTimeout(this.pendingTapTimer);
      this.pendingTapTimer = null;
    }
  }

  private setCursor(cursor: string): void {
    if (this.eventTarget.style.cursor !== cursor) {
      this.eventTarget.style.cursor = cursor;
    }
  }

  private captureScreenDragMetrics(
    rect: DOMRect,
    minX: number,
    maxX: number,
    pageH: number,
  ): void {
    const planeY = this.bookRig.getActiveStackPlaneY();
    const cam = this.cameraRig.camera;
    const projectX = (wx: number) => {
      const p = new Vector3(wx, planeY, 0).project(cam);
      return rect.left + (p.x * 0.5 + 0.5) * rect.width;
    };
    const projectY = (wz: number) => {
      const p = new Vector3((minX + maxX) * 0.5, planeY, wz).project(cam);
      return rect.top + (-p.y * 0.5 + 0.5) * rect.height;
    };

    const lx = projectX(minX);
    const rx = projectX(maxX);
    const ty = projectY(-pageH * 0.5);
    const by = projectY(pageH * 0.5);

    this.dragSpanPx =
      Number.isFinite(lx) && Number.isFinite(rx)
        ? Math.max(100, Math.abs(rx - lx))
        : Math.max(120, rect.width * 0.72);
    this.dragTopPx = Number.isFinite(ty) ? ty : rect.top + rect.height * 0.12;
    this.dragBottomPx = Number.isFinite(by) ? by : rect.bottom - rect.height * 0.12;
  }

  private classifyCorner(z: number, pageHeight: number, isRightSide: boolean): CornerId {
    const threshold = pageHeight * 0.18;
    if (z < -threshold) return isRightSide ? 'top-right' : 'top-left';
    if (z > threshold) return isRightSide ? 'bottom-right' : 'bottom-left';
    return isRightSide ? 'right-edge' : 'left-edge';
  }

  private releaseCapture(pointerId: number): void {
    try {
      if (this.eventTarget.hasPointerCapture?.(pointerId)) {
        this.eventTarget.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignored
    }
  }

  dispose(): void {
    this.clearPendingTap();
    this.clearHoverPeel();
    this.setCursor('');
    this.eventTarget.removeEventListener('pointerdown', this.handlePointerDown);
    this.eventTarget.removeEventListener('pointermove', this.handlePointerMove);
    this.eventTarget.removeEventListener('pointerup', this.handlePointerUp);
    this.eventTarget.removeEventListener('pointercancel', this.handlePointerCancel);
    this.eventTarget.removeEventListener('pointerleave', this.handlePointerLeave);
    this.eventTarget.removeEventListener('contextmenu', this.handleContextMenu);
    this.eventTarget.removeEventListener('wheel', this.handleWheel);
    this.activePointers.clear();
  }
}
