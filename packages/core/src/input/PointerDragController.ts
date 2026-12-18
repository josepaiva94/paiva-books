import type { BookStateModel } from '../engine/BookState';
import type { BookRig } from '../renderer/BookRig';
import type { CameraRig } from '../renderer/CameraRig';
import type { CornerId, FlipDirection } from '../types/events';

export interface PointerDragOptions {
  canvas: HTMLCanvasElement;
  bookRig: BookRig;
  cameraRig: CameraRig;
  stateModel: BookStateModel;
  dragToFlip?: boolean;
  tapEdgesToFlip?: boolean;
  onTapNext?: () => void;
  onTapPrev?: () => void;
  onPanChange?: (panX: number, panY: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export class PointerDragController {
  private readonly canvas: HTMLCanvasElement;
  private readonly bookRig: BookRig;
  private readonly cameraRig: CameraRig;
  private readonly stateModel: BookStateModel;
  private dragToFlip: boolean;
  private tapEdgesToFlip: boolean;
  private readonly onTapNext?: () => void;
  private readonly onTapPrev?: () => void;
  private readonly onPanChange?: (panX: number, panY: number) => void;

  private activePointerId: number | null = null;
  private mode: 'none' | 'flip' | 'pan' = 'none';
  private dragDirection: FlipDirection = 'forward';
  private startClientX = 0;
  private startClientY = 0;
  private startTime = 0;
  private maxMoveDist = 0;

  private lastProgress = 0;
  private lastSampleTime = 0;
  private filteredVelocity = 0;

  private panStartX = 0;
  private panStartY = 0;

  private readonly handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.activePointerId !== null) return;
    const rect = this.canvas.getBoundingClientRect();
    const hit = this.cameraRig.screenToBookPlane(
      e.clientX,
      e.clientY,
      rect,
      this.bookRig.getActiveStackPlaneY(),
    );
    if (!hit) return;

    this.activePointerId = e.pointerId;
    this.startClientX = e.clientX;
    this.startClientY = e.clientY;
    this.startTime = performance.now();
    this.maxMoveDist = 0;
    this.lastSampleTime = this.startTime;
    this.filteredVelocity = 0;

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignored in synthetic test environments
    }

    const { width: pageW, height: pageH } = this.bookRig.getPageDimensions();
    const isRtl = this.stateModel.getDirection() === 'rtl';
    const spread = this.stateModel.getSpreadInfo();

    const edgeGrabZone = pageW * 0.36;
    const withinBookZ = Math.abs(hit.z) <= pageH * 0.62;
    const nearRightEdge = hit.x >= pageW - edgeGrabZone && hit.x <= pageW * 1.15;
    const nearLeftEdge = hit.x <= -pageW + edgeGrabZone && hit.x >= -pageW * 1.15;

    // When zoomed in and not grabbing an outer edge, allow dragging to pan
    if (this.cameraRig.getZoom() > 1.05 && (!nearRightEdge && !nearLeftEdge || !this.dragToFlip)) {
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
        const corner = this.classifyCorner(hit.x, hit.z, pageH, nearRightEdge);
        if (this.bookRig.beginDrag(direction, corner)) {
          this.mode = 'flip';
          this.dragDirection = direction;
          this.lastProgress = 0.02;
          return;
        }
      }
    }

    // Track tap-only outside inner region when zoom === 1
    this.mode = 'none';
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.activePointerId) return;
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

    const rect = this.canvas.getBoundingClientRect();
    const hit = this.cameraRig.screenToBookPlane(
      e.clientX,
      e.clientY,
      rect,
      this.bookRig.getActiveStackPlaneY(),
    );
    if (!hit) return;

    const { width: pageW, height: pageH } = this.bookRig.getPageDimensions();
    const isRtl = this.stateModel.getDirection() === 'rtl';
    const startsOnRight =
      (!isRtl && this.dragDirection === 'forward') ||
      (isRtl && this.dragDirection === 'backward');

    const rawProgress = startsOnRight
      ? (pageW - hit.x) / (2 * pageW)
      : (hit.x + pageW) / (2 * pageW);
    const progress = clamp(rawProgress, 0.01, 0.99);
    const verticalBias = clamp(hit.z / (pageH * 0.5), -1, 1);

    const now = performance.now();
    const dt = Math.max(0.004, (now - this.lastSampleTime) / 1000);
    const instVelocity = (progress - this.lastProgress) / dt;
    this.filteredVelocity = this.filteredVelocity * 0.55 + instVelocity * 0.45;
    this.lastProgress = progress;
    this.lastSampleTime = now;

    this.bookRig.updateDrag(progress, verticalBias, this.filteredVelocity);
  };

  private readonly handlePointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.activePointerId) return;
    const elapsed = performance.now() - this.startTime;
    const wasTap = this.maxMoveDist < 8 && elapsed < 260;

    if (this.mode === 'flip') {
      if (wasTap && this.tapEdgesToFlip) {
        this.bookRig.releaseDrag(2.5);
      } else {
        this.bookRig.releaseDrag(this.filteredVelocity);
      }
    } else if (wasTap && this.tapEdgesToFlip) {
      const rect = this.canvas.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      const isRtl = this.stateModel.getDirection() === 'rtl';
      if (relX > 0.65) {
        if (isRtl) this.onTapPrev?.();
        else this.onTapNext?.();
      } else if (relX < 0.35) {
        if (isRtl) this.onTapNext?.();
        else this.onTapPrev?.();
      }
    }

    this.cleanupPointer(e.pointerId);
  };

  private readonly handlePointerCancel = (e: PointerEvent) => {
    if (e.pointerId !== this.activePointerId) return;
    if (this.mode === 'flip') {
      this.bookRig.releaseDrag(0);
    }
    this.cleanupPointer(e.pointerId);
  };

  constructor(options: PointerDragOptions) {
    this.canvas = options.canvas;
    this.bookRig = options.bookRig;
    this.cameraRig = options.cameraRig;
    this.stateModel = options.stateModel;
    this.dragToFlip = options.dragToFlip ?? true;
    this.tapEdgesToFlip = options.tapEdgesToFlip ?? true;
    this.onTapNext = options.onTapNext;
    this.onTapPrev = options.onTapPrev;
    this.onPanChange = options.onPanChange;

    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
  }

  setConfig(dragToFlip: boolean, tapEdgesToFlip: boolean): void {
    this.dragToFlip = dragToFlip;
    this.tapEdgesToFlip = tapEdgesToFlip;
  }

  private classifyCorner(
    _x: number,
    z: number,
    pageHeight: number,
    isRightSide: boolean,
  ): CornerId {
    const threshold = pageHeight * 0.18;
    if (z < -threshold) return isRightSide ? 'top-right' : 'top-left';
    if (z > threshold) return isRightSide ? 'bottom-right' : 'bottom-left';
    return isRightSide ? 'right-edge' : 'left-edge';
  }

  private cleanupPointer(pointerId: number): void {
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignored
    }
    this.activePointerId = null;
    this.mode = 'none';
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
  }
}
