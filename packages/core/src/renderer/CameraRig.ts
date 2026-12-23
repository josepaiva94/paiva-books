import * as THREE from 'three';
import type { BookFramingMetrics } from './BookRig';

// A top-level call into Three keeps its math module live even for state-only readers.
const DEG_TO_RAD = Math.PI / 180;
const TILT = 3 * DEG_TO_RAD;

export interface StageInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private viewportWidth = 800;
  private viewportHeight = 600;
  private insetTop = 0;
  private insetBottom = 0;
  private insetLeft = 0;
  private insetRight = 0;

  private targetCenterX = 0;
  private currentCenterX = 0;
  private targetDistance = 3.2;
  private currentDistance = 3.2;

  private zoom = 1;
  private targetZoom = 1;
  private minZoom = 1;
  private maxZoom = 3.5;

  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;

  private framingWidth = 2.1;
  private framingHeight = 1.5;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly bookPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();

  constructor(aspect = 4 / 3) {
    this.camera = new THREE.PerspectiveCamera(10, aspect, 0.15, 100);
    this.applyCameraPose();
  }

  setZoomLimits(minZoom: number, maxZoom: number): void {
    this.minZoom = Math.max(0.5, minZoom);
    this.maxZoom = Math.max(this.minZoom, maxZoom);
    this.setZoom(this.targetZoom);
  }

  setViewport(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.camera.aspect = width / height;
    this.syncViewOffset();
  }

  setStageInset(inset: StageInset): void {
    const nextTop = Math.max(0, inset.top ?? 0);
    const nextBottom = Math.max(0, inset.bottom ?? 0);
    const nextLeft = Math.max(0, inset.left ?? 0);
    const nextRight = Math.max(0, inset.right ?? 0);
    if (
      nextTop === this.insetTop &&
      nextBottom === this.insetBottom &&
      nextLeft === this.insetLeft &&
      nextRight === this.insetRight
    ) {
      return;
    }
    this.insetTop = nextTop;
    this.insetBottom = nextBottom;
    this.insetLeft = nextLeft;
    this.insetRight = nextRight;
    this.syncViewOffset();
  }

  private syncViewOffset(): void {
    if (this.viewportWidth <= 0 || this.viewportHeight <= 0) return;
    const hasInset =
      this.insetTop > 0 ||
      this.insetBottom > 0 ||
      this.insetLeft > 0 ||
      this.insetRight > 0;
    if (hasInset) {
      const offsetX = (this.insetRight - this.insetLeft) * 0.5;
      const offsetY = (this.insetBottom - this.insetTop) * 0.5;
      this.camera.setViewOffset(
        this.viewportWidth,
        this.viewportHeight,
        offsetX,
        offsetY,
        this.viewportWidth,
        this.viewportHeight,
      );
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  getWorldUnitsPerPixel(): { x: number; y: number } {
    const effectiveDistance = this.currentDistance / Math.max(0.5, this.zoom);
    const vFovRad = this.camera.fov * DEG_TO_RAD;
    const worldH = 2 * effectiveDistance * Math.tan(vFovRad / 2);
    const worldPerPx = worldH / Math.max(1, this.viewportHeight);
    return { x: worldPerPx, y: worldPerPx };
  }

  setZoom(level: number): number {
    this.targetZoom = clamp(level, this.minZoom, this.maxZoom);
    if (this.targetZoom <= 1.01) {
      this.targetPanX = 0;
      this.targetPanY = 0;
    } else {
      const clamped = this.clampPan(this.targetPanX, this.targetPanY, this.targetZoom);
      this.targetPanX = clamped.x;
      this.targetPanY = clamped.y;
    }
    return this.targetZoom;
  }

  getZoom(): number {
    return this.targetZoom;
  }

  getZoomLimits(): { minZoom: number; maxZoom: number } {
    return { minZoom: this.minZoom, maxZoom: this.maxZoom };
  }

  setPan(panX: number, panY: number): { panX: number; panY: number } {
    const clamped = this.clampPan(panX, panY, this.targetZoom);
    this.targetPanX = clamped.x;
    this.targetPanY = clamped.y;
    return { panX: clamped.x, panY: clamped.y };
  }

  getPan(): { panX: number; panY: number } {
    return { panX: this.targetPanX, panY: this.targetPanY };
  }

  resetView(): void {
    this.targetZoom = 1;
    this.targetPanX = 0;
    this.targetPanY = 0;
  }

  isSettled(): boolean {
    return (
      Math.abs(this.currentCenterX - this.targetCenterX) < 1e-4 &&
      Math.abs(this.currentDistance - this.targetDistance) < 1e-4 &&
      Math.abs(this.zoom - this.targetZoom) < 1e-4 &&
      Math.abs(this.panX - this.targetPanX) < 1e-4 &&
      Math.abs(this.panY - this.targetPanY) < 1e-4
    );
  }

  private clampPan(x: number, y: number, zoomLevel: number): { x: number; y: number } {
    if (zoomLevel <= 1.01) return { x: 0, y: 0 };
    const excess = (zoomLevel - 1) / zoomLevel;
    const maxPanX = this.framingWidth * 0.55 * excess;
    const maxPanY = this.framingHeight * 0.55 * excess;
    return {
      x: clamp(x, -maxPanX, maxPanX),
      y: clamp(y, -maxPanY, maxPanY),
    };
  }

  update(dt: number, metrics: BookFramingMetrics, immediate = false): void {
    this.framingWidth = Math.max(0.8, metrics.totalWidth);
    this.framingHeight = Math.max(0.8, metrics.pageHeight + 0.08);

    const vFovRad = this.camera.fov * DEG_TO_RAD;
    const aspect = Math.max(0.3, this.viewportWidth / Math.max(1, this.viewportHeight));
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    const usableW = Math.max(120, this.viewportWidth - this.insetLeft - this.insetRight);
    const usableH = Math.max(120, this.viewportHeight - this.insetTop - this.insetBottom);
    const widthScale = this.viewportWidth / usableW;
    const heightScale = this.viewportHeight / usableH;

    // Fit a sheet standing at the spine as well as a flat book. Keeping the
    // same lens throughout the turn avoids zooming in and out on every drag.
    const lift = metrics.pageWidth + metrics.bookThickness;
    const halfHeight = Math.max(
      this.framingHeight * 0.56,
      metrics.pageHeight / 2 + lift * (Math.sin(TILT) + Math.tan(vFovRad / 2)) + 0.02,
    );
    const distVertical =
      (halfHeight * heightScale) / Math.tan(vFovRad / 2);
    const distHorizontal =
      (this.framingWidth * 1.12 * widthScale) / (2 * Math.tan(hFovRad / 2));
    this.targetDistance = Math.max(distVertical, distHorizontal, 1.4);
    this.targetCenterX = metrics.centerX;

    if (immediate) {
      this.currentCenterX = this.targetCenterX;
      this.currentDistance = this.targetDistance;
      this.zoom = this.targetZoom;
      this.panX = this.targetPanX;
      this.panY = this.targetPanY;
    } else {
      const safeDt = clamp(dt, 0, 1 / 20);
      const lambda = 9;
      this.currentCenterX = damp(this.currentCenterX, this.targetCenterX, lambda, safeDt);
      this.currentDistance = damp(this.currentDistance, this.targetDistance, lambda, safeDt);
      this.zoom = damp(this.zoom, this.targetZoom, 12, safeDt);
      this.panX = damp(this.panX, this.targetPanX, 12, safeDt);
      this.panY = damp(this.panY, this.targetPanY, 12, safeDt);
      if (this.isSettled()) {
        this.currentCenterX = this.targetCenterX;
        this.currentDistance = this.targetDistance;
        this.zoom = this.targetZoom;
        this.panX = this.targetPanX;
        this.panY = this.targetPanY;
      }
    }

    this.applyCameraPose();
  }

  private applyCameraPose(): void {
    const effectiveDistance = this.currentDistance / Math.max(0.5, this.zoom);
    const camY = Math.cos(TILT) * effectiveDistance;
    const camZ = Math.sin(TILT) * effectiveDistance;

    const lookX = this.currentCenterX + this.panX;
    const lookZ = this.panY;

    this.camera.position.set(lookX, camY, lookZ + camZ);
    this.camera.lookAt(lookX, 0.02, lookZ);
    this.camera.updateMatrixWorld();
  }

  screenToBookPlane(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    planeY = 0,
  ): THREE.Vector3 | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);

    this.raycaster.setFromCamera(this.ndc, this.camera);
    this.bookPlane.set(new THREE.Vector3(0, 1, 0), -planeY);
    const hit = this.raycaster.ray.intersectPlane(this.bookPlane, this.hitPoint);
    return hit ? hit.clone() : null;
  }

  getRaycasterFromScreen(clientX: number, clientY: number, rect: DOMRect): THREE.Raycaster | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -(((clientY - rect.top) / rect.height) * 2 - 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster;
  }
}
