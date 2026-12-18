import * as THREE from 'three';
import type { RibbonBookmarkOptions } from '../types/materials';
import { loadTextureInput } from './ProceduralMaps';

export class RibbonMesh {
  readonly group = new THREE.Group();

  private geometry: THREE.BufferGeometry | null = null;
  private readonly material: THREE.MeshPhysicalMaterial;
  private readonly mesh: THREE.Mesh;
  private customTexture: THREE.Texture | null = null;

  private pageWidth = 1;
  private pageHeight = 1.4;
  private configuredEnabled = false;
  private bookmarkOverrideVisible = false;
  private enabled = false;
  private ribbonWidth = 0.034;
  private ribbonLength = 1.08;

  private swayAngle = 0;
  private swayVelocity = 0;
  private readonly onTextureLoaded?: () => void;

  constructor(
    pageWidth: number,
    pageHeight: number,
    options?: RibbonBookmarkOptions,
    onTextureLoaded?: () => void,
  ) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.onTextureLoaded = onTextureLoaded;
    this.material = new THREE.MeshPhysicalMaterial({
      color: options?.color ?? '#b91c1c',
      roughness: 0.42,
      metalness: 0.08,
      sheen: 0.65,
      sheenRoughness: 0.4,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.geometry = this.buildGeometry();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.group.add(this.mesh);

    this.applyOptions(options);
  }

  private buildGeometry(): THREE.BufferGeometry {
    const w = this.ribbonWidth * this.pageWidth;
    const len = this.ribbonLength * this.pageHeight;
    const segZ = 24;
    const geom = new THREE.PlaneGeometry(w, len, 4, segZ);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    // Shift so local z = 0 is the top headband anchor and tail hangs down to z = +len
    const zOffset = len * 0.5;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i) + zOffset;
      const t = Math.max(0, Math.min(1, vz / len));
      // Swallowtail notch at the bottom tip (t > 0.92)
      let adjustedZ = vz;
      if (t > 0.92) {
        const edgeRatio = Math.abs(vx) / Math.max(w * 0.5, 1e-4);
        const notch = (1 - edgeRatio) * w * 0.55 * ((t - 0.92) / 0.08);
        adjustedZ -= notch;
      }
      // Subtle drape down past the bottom overhang of the book edge
      const overhang = Math.max(0, vz - (this.pageHeight + 0.008));
      const drapeY = -overhang * 0.35;
      pos.setXYZ(i, vx, drapeY, adjustedZ);
    }
    geom.computeVertexNormals();
    return geom;
  }

  applyOptions(options?: RibbonBookmarkOptions): void {
    this.configuredEnabled = options?.enabled ?? false;
    this.enabled = this.configuredEnabled || this.bookmarkOverrideVisible;
    this.ribbonWidth = options?.width ?? 0.034;
    this.ribbonLength = options?.length ?? 1.08;

    this.customTexture?.dispose();
    this.customTexture = null;

    if (options?.texture) {
      this.customTexture = loadTextureInput(options.texture, true, () => this.onTextureLoaded?.());
      this.material.map = this.customTexture;
      this.material.color.set('#ffffff');
    } else {
      this.material.map = null;
      this.material.color.set(options?.color ?? '#b91c1c');
    }
    this.material.needsUpdate = true;

    this.rebuildGeometry();
    this.group.visible = this.enabled;
  }

  setBookmarkState(bookmarkedPage: number | null, visiblePages: readonly number[]): void {
    const onSpread =
      bookmarkedPage !== null && visiblePages.includes(bookmarkedPage);
    this.bookmarkOverrideVisible = onSpread;
    this.enabled = this.configuredEnabled || this.bookmarkOverrideVisible;
    if (!this.enabled) {
      this.group.visible = false;
    }
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.rebuildGeometry();
  }

  private rebuildGeometry(): void {
    const next = this.buildGeometry();
    this.mesh.geometry = next;
    this.geometry?.dispose();
    this.geometry = next;
  }

  triggerImpulse(directionSign: number): void {
    if (!this.enabled) return;
    this.swayVelocity += directionSign * 0.9;
  }

  isAnimating(): boolean {
    if (!this.enabled || !this.group.visible) return false;
    return Math.abs(this.swayAngle) > 1e-4 || Math.abs(this.swayVelocity) > 1e-3;
  }

  update(dt: number, topY: number, openFactor: number): void {
    if (!this.enabled) {
      this.group.visible = false;
      return;
    }
    this.group.visible = openFactor > 0.25;
    if (!this.group.visible) return;

    const safeDt = Math.min(Math.max(dt, 0), 1 / 30);
    const accel = -22 * this.swayAngle - 4.2 * this.swayVelocity;
    this.swayVelocity += accel * safeDt;
    this.swayAngle += this.swayVelocity * safeDt;

    if (Math.abs(this.swayAngle) < 1e-4 && Math.abs(this.swayVelocity) < 1e-3) {
      this.swayAngle = 0;
      this.swayVelocity = 0;
    }

    this.group.position.set(0, topY + 0.003, -this.pageHeight * 0.5);
    this.group.rotation.set(0, this.swayAngle * 0.18, 0);
  }

  dispose(): void {
    this.geometry?.dispose();
    this.customTexture?.dispose();
    this.material.dispose();
  }
}
