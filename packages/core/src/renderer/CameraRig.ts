import * as THREE from 'three';
import type { BookFramingMetrics } from './BookRig';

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
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.15, 45);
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
    this.camera.updateProjectionMatrix();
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

    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const aspect = Math.max(0.3, this.viewportWidth / Math.max(1, this.viewportHeight));
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    const padding = 1.18;
    const distVertical = (this.framingHeight * padding) / (2 * Math.tan(vFovRad / 2));
    const distHorizontal = (this.framingWidth * padding) / (2 * Math.tan(hFovRad / 2));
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
    }

    this.applyCameraPose();
  }

  private applyCameraPose(): void {
    const effectiveDistance = this.currentDistance / Math.max(0.5, this.zoom);
    // Subtle studio tilt so book thickness, page-edge striations, and curls read in 3D
    const tiltRad = THREE.MathUtils.degToRad(16);
    const camY = Math.cos(tiltRad) * effectiveDistance;
    const camZ = Math.sin(tiltRad) * effectiveDistance;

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
}
