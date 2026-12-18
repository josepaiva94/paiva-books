import { Vector3 } from 'three';
import type { BookStateModel } from '../engine/BookState';
import type { BookRig } from '../renderer/BookRig';
import type { CameraRig } from '../renderer/CameraRig';
import type { CornerId, FlipDirection } from '../types/events';

export interface GestureControllerOptions {
  canvas: HTMLCanvasElement;
  bookRig: BookRig;
  cameraRig: CameraRig;
  stateModel: BookStateModel;
  dragToFlip?: boolean;
  tapEdgesToFlip?: boolean;
  pinchZoom?: boolean;
  doubleTapZoom?: boolean;
  onNext?: () => void;
  onPrev?: () => void;
  onZoomChange?: (zoom: number, panX: number, panY: number) => void;
  onPanChange?: (panX: number, panY: number) => void;
  onToggleZoom?: (targetZoom: number, origin?: { x: number; y: number }) => void;
}

interface PointerSample {
  clientX: number;
  clientY: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export class GestureController {
  private readonly canvas: HTMLCanvasElement;
  private readonly bookRig: BookRig;
  private readonly cameraRig: CameraRig;
  private readonly stateModel: BookStateModel;

  private dragToFlip: boolean;
  private tapEdgesToFlip: boolean;
  private pinchZoom: boolean;
  private doubleTapZoom: boolean;

  private readonly onNext?: () => void;
  private readonly onPrev?: () => void;
  private readonly onZoomChange?: (zoom: number, panX: number, panY: number) => void;
  private readonly onPanChange?: (panX: number, panY: number) => void;
  private readonly onToggleZoom?: (targetZoom: number, origin?: { x: number; y: number }) => void;

  private readonly activePointers = new Map<number, PointerSample>();
  private mode: 'none' | 'flip' | 'pan' | 'swipe' | 'pinch' = 'none';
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

  private lastTapTime = 0;
  private lastTapX = 0;
  private lastTapY = 0;

  private readonly handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignored in synthetic DOM environments
    }

    if (this.activePointers.size === 2 && this.pinchZoom) {
      if (this.mode === 'flip') {
        this.bookRig.releaseDrag(0);
      }
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      this.mode = 'pinch';
      this.activeSinglePointerId = null;
      this.pinchStartDist = Math.max(1, Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY));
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

    const rect = this.canvas.getBoundingClientRect();
    const hit = this.cameraRig.screenToBookPlane(
      e.clientX,
      e.clientY,
      rect,
      this.bookRig.getActiveStackPlaneY(),
    );

    if (!hit) {
      this.mode = 'swipe';
      return;
    }

    const { width: pageW, height: pageH } = this.bookRig.getPageDimensions();
    const isRtl = this.stateModel.getDirection() === 'rtl';
    const spread = this.stateModel.getSpreadInfo();

    const edgeGrabZone = pageW * 0.36;
    const withinBookZ = Math.abs(hit.z) <= pageH * 0.62;
    const nearRightEdge = hit.x >= pageW - edgeGrabZone && hit.x <= pageW * 1.15;
    const nearLeftEdge = hit.x <= -pageW + edgeGrabZone && hit.x >= -pageW * 1.15;

    if (
      this.cameraRig.getZoom() > 1.05 &&
      ((!nearRightEdge && !nearLeftEdge) || !this.dragToFlip)
    ) {
      this.mode = 'pan';
      const pan = this.cameraRig.getPan();
      this.panStartX = pan.panX;
      this.panStartY = pan.panY;
      return;
    }

    if (this.dragToFlip && withinBookZ && (nearRightEdge || nearLeftEdge)) {
      const direction: FlipDirection = nearRightEdge
        ? isRtl
          ? 'backward'
          : 'forward'
        : isRtl
          ? 'forward'
          : 'backward';

      const canStep =
        direction === 'forward'
          ? spread.spreadIndex + 1 < spread.totalSpreads
          : spread.spreadIndex > 0;

      if (canStep) {
        const corner = this.classifyCorner(hit.z, pageH, nearRightEdge);
        if (this.bookRig.beginDrag(direction, corner)) {
          this.mode = 'flip';
          this.dragDirection = direction;
          this.lastProgress = 0.02;
          this.captureScreenDragMetrics(rect, pageW, pageH);
          return;
        }
      }
    }

    this.mode = 'swipe';
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    if (this.mode === 'pinch' && this.activePointers.size >= 2) {
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      const dist = Math.max(1, Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY));
      const midX = (p1.clientX + p2.clientX) * 0.5;
      const midY = (p1.clientY + p2.clientY) * 0.5;

      const nextZoom = this.cameraRig.setZoom(this.pinchStartZoom * (dist / this.pinchStartDist));
      const rect = this.canvas.getBoundingClientRect();
      const scale =
        (this.bookRig.getPageDimensions().width * 2) /
        Math.max(1, rect.width * Math.max(1, nextZoom));
      const pan = this.cameraRig.setPan(
        this.panStartX - (midX - this.pinchStartMidX) * scale,
        this.panStartY - (midY - this.pinchStartMidY) * scale,
      );
      this.onZoomChange?.(nextZoom, pan.panX, pan.panY);
      return;
    }

    if (e.pointerId !== this.activeSinglePointerId) return;

    const dx = e.clientX - this.startClientX;
    const dy = e.clientY - this.startClientY;
    this.maxMoveDist = Math.max(this.maxMoveDist, Math.hypot(dx, dy));

    if (this.mode === 'pan') {
      const rect = this.canvas.getBoundingClientRect();
      const zoom = Math.max(1, this.cameraRig.getZoom());
      const scale = (this.bookRig.getPageDimensions().width * 2) / Math.max(1, rect.width * zoom);
      const next = this.cameraRig.setPan(
        this.panStartX - dx * scale,
        this.panStartY - dy * scale,
      );
      this.onPanChange?.(next.panX, next.panY);
      return;
    }

    if (this.mode !== 'flip') return;

    const isRtl = this.stateModel.getDirection() === 'rtl';
    const startsOnRight =
      (!isRtl && this.dragDirection === 'forward') ||
      (isRtl && this.dragDirection === 'backward');

    const deltaX = e.clientX - this.startClientX;
    const progress = clamp(
      0.02 + (startsOnRight ? -deltaX : deltaX) / this.dragSpanPx,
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
        this.bookRig.releaseDrag(this.filteredVelocity);
      }
    } else if (this.mode === 'swipe') {
      const isQuickSwipe =
        Math.abs(dx) > 48 &&
        Math.abs(dx) > Math.abs(dy) * 1.35 &&
        elapsed < 380 &&
        this.cameraRig.getZoom() <= 1.05;

      const isRtl = this.stateModel.getDirection() === 'rtl';

      if (isQuickSwipe) {
        if (dx < 0) {
          if (isRtl) this.onPrev?.();
          else this.onNext?.();
        } else {
          if (isRtl) this.onNext?.();
          else this.onPrev?.();
        }
      } else if (wasTap) {
        const isDoubleTap =
          this.doubleTapZoom &&
          now - this.lastTapTime < 300 &&
          Math.hypot(e.clientX - this.lastTapX, e.clientY - this.lastTapY) < 28;

        if (isDoubleTap) {
          this.lastTapTime = 0;
          const targetZoom = this.cameraRig.getZoom() > 1.15 ? 1 : 2;
          const rect = this.canvas.getBoundingClientRect();
          const hit = this.cameraRig.screenToBookPlane(
            e.clientX,
            e.clientY,
            rect,
            this.bookRig.getActiveStackPlaneY(),
          );
          this.onToggleZoom?.(
            targetZoom,
            hit && targetZoom > 1 ? { x: hit.x * 0.45, y: hit.z * 0.45 } : undefined,
          );
        } else {
          this.lastTapTime = now;
          this.lastTapX = e.clientX;
          this.lastTapY = e.clientY;

          if (this.tapEdgesToFlip) {
            const rect = this.canvas.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
            if (relX > 0.72) {
              if (isRtl) this.onPrev?.();
              else this.onNext?.();
            } else if (relX < 0.28) {
              if (isRtl) this.onNext?.();
              else this.onPrev?.();
            }
          }
        }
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
        this.bookRig.releaseDrag(0);
      }
      this.activeSinglePointerId = null;
      this.mode = 'none';
    } else if (this.mode === 'pinch' && this.activePointers.size === 0) {
      this.mode = 'none';
    }
  };

  constructor(options: GestureControllerOptions) {
    this.canvas = options.canvas;
    this.bookRig = options.bookRig;
    this.cameraRig = options.cameraRig;
    this.stateModel = options.stateModel;
    this.dragToFlip = options.dragToFlip ?? true;
    this.tapEdgesToFlip = options.tapEdgesToFlip ?? true;
    this.pinchZoom = options.pinchZoom ?? true;
    this.doubleTapZoom = options.doubleTapZoom ?? true;
    this.onNext = options.onNext;
    this.onPrev = options.onPrev;
    this.onZoomChange = options.onZoomChange;
    this.onPanChange = options.onPanChange;
    this.onToggleZoom = options.onToggleZoom;

    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
  }

  setConfig(config: {
    dragToFlip?: boolean;
    tapEdgesToFlip?: boolean;
    pinchZoom?: boolean;
    doubleTapZoom?: boolean;
  }): void {
    if (config.dragToFlip !== undefined) this.dragToFlip = config.dragToFlip;
    if (config.tapEdgesToFlip !== undefined) this.tapEdgesToFlip = config.tapEdgesToFlip;
    if (config.pinchZoom !== undefined) this.pinchZoom = config.pinchZoom;
    if (config.doubleTapZoom !== undefined) this.doubleTapZoom = config.doubleTapZoom;
  }

  private captureScreenDragMetrics(
    rect: DOMRect,
    pageW: number,
    pageH: number,
  ): void {
    const planeY = this.bookRig.getActiveStackPlaneY();
    const cam = this.cameraRig.camera;
    const projectX = (wx: number) => {
      const p = new Vector3(wx, planeY, 0).project(cam);
      return rect.left + (p.x * 0.5 + 0.5) * rect.width;
    };
    const projectY = (wz: number) => {
      const p = new Vector3(0, planeY, wz).project(cam);
      return rect.top + (-p.y * 0.5 + 0.5) * rect.height;
    };

    const lx = projectX(-pageW);
    const rx = projectX(pageW);
    const ty = projectY(-pageH * 0.5);
    const by = projectY(pageH * 0.5);

    this.dragSpanPx =
      Number.isFinite(lx) && Number.isFinite(rx)
        ? Math.max(120, Math.abs(rx - lx))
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
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignored
    }
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.activePointers.clear();
  }
}
