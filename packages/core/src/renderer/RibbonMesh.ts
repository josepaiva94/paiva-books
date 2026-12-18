import * as THREE from 'three';
import type { RibbonBookmarkOptions } from '../types/materials';
import { loadTextureInput } from './ProceduralMaps';

export type RibbonDisplayMode = 'hidden' | 'placed' | 'peeking';

export class RibbonMesh {
  readonly group = new THREE.Group();

  private fullGeometry: THREE.BufferGeometry | null = null;
  private peekGeometry: THREE.BufferGeometry | null = null;
  private readonly material: THREE.MeshPhysicalMaterial;
  private readonly fullMesh: THREE.Mesh;
  private readonly peekMesh: THREE.Mesh;
  private customTexture: THREE.Texture | null = null;

  private pageWidth = 1;
  private pageHeight = 1.4;
  private configuredEnabled = false;
  private bookmarkManaged = false;
  private displayMode: RibbonDisplayMode = 'hidden';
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

    this.fullGeometry = this.buildFullGeometry();
    this.fullMesh = new THREE.Mesh(this.fullGeometry, this.material);
    this.fullMesh.name = 'ribbonFull';
    this.fullMesh.castShadow = true;
    this.fullMesh.receiveShadow = false;

    this.peekGeometry = this.buildPeekGeometry();
    this.peekMesh = new THREE.Mesh(this.peekGeometry, this.material);
    this.peekMesh.name = 'ribbonPeekTail';
    this.peekMesh.castShadow = true;
    this.peekMesh.receiveShadow = false;
    this.peekMesh.visible = false;

    this.group.add(this.fullMesh, this.peekMesh);

    this.applyOptions(options);
  }

  private buildFullGeometry(): THREE.BufferGeometry {
    const w = this.ribbonWidth * this.pageWidth;
    const len = this.ribbonLength * this.pageHeight;
    const segZ = 48;
    const geom = new THREE.PlaneGeometry(w, len, 4, segZ);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    // Shift so local z = 0 is the top headband anchor and tail hangs down to z = +len
    const zOffset = len * 0.5;
    const drapeStart = this.pageHeight + 0.008;
    const boardBottom = this.pageHeight + 0.036;
    const splitT = 36 / segZ;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const rawZ = pos.getZ(i) + zOffset;
      const rawT = Math.max(0, Math.min(1, rawZ / Math.max(len, 1e-4)));
      // Place row 36 exactly on drapeStart so no triangle bridging the bottom page edge dips below page topY
      const vz =
        len > drapeStart
          ? rawT <= splitT
            ? (rawT / splitT) * drapeStart
            : drapeStart + ((rawT - splitT) / (1 - splitT)) * (len - drapeStart)
          : rawZ;
      const t = Math.max(0, Math.min(1, vz / Math.max(len, 1e-4)));
      // Swallowtail notch at the bottom tip (t > 0.92)
      let adjustedZ = vz;
      if (t > 0.92) {
        const edgeRatio = Math.abs(vx) / Math.max(w * 0.5, 1e-4);
        const notch = (1 - edgeRatio) * w * 0.55 * ((t - 0.92) / 0.08);
        adjustedZ -= notch;
      }
      // Two-stage drape strictly past the page bottom overhang
      const overPage = Math.max(0, vz - drapeStart);
      const overBoard = Math.max(0, vz - boardBottom);
      const drapeY = -(overPage * 0.08 + overBoard * 0.25);
      pos.setXYZ(i, vx, drapeY, adjustedZ);
    }
    geom.computeVertexNormals();
    return geom;
  }

  private buildPeekGeometry(): THREE.BufferGeometry {
    const w = this.ribbonWidth * this.pageWidth;
    const tailLen = Math.max(0.085, (this.ribbonLength - 1) * this.pageHeight);
    const frontTuck = 0.025;
    const totalSpan = frontTuck + tailLen;
    const segZ = 16;
    const geom = new THREE.PlaneGeometry(w, totalSpan, 4, segZ);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position as THREE.BufferAttribute;
    const zOffset = totalSpan * 0.5 - frontTuck;
    const drapeStart = 0.036;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i) + zOffset;
      const t = Math.max(0, Math.min(1, vz / Math.max(tailLen, 1e-4)));
      let adjustedZ = vz;
      if (t > 0.72) {
        const edgeRatio = Math.abs(vx) / Math.max(w * 0.5, 1e-4);
        const notch = (1 - edgeRatio) * w * 0.55 * ((t - 0.72) / 0.28);
        adjustedZ -= notch;
      }
      const overBoard = Math.max(0, vz - drapeStart);
      const drapeY = -overBoard * 0.25;
      pos.setXYZ(i, vx, drapeY, adjustedZ);
    }
    geom.computeVertexNormals();
    return geom;
  }

  applyOptions(options?: RibbonBookmarkOptions): void {
    this.configuredEnabled = options?.enabled ?? false;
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
    if (!this.bookmarkManaged) {
      this.displayMode = this.configuredEnabled ? 'placed' : 'hidden';
      this.group.visible = this.displayMode !== 'hidden';
    }
  }

  setBookmarkState(
    bookmarkedPage: number | null,
    visiblePages: readonly number[],
    isClosedCover = false,
  ): void {
    this.bookmarkManaged = true;
    if (bookmarkedPage === null) {
      this.displayMode = 'hidden';
      this.group.visible = false;
      this.fullMesh.visible = false;
      this.peekMesh.visible = false;
    } else if (!isClosedCover && visiblePages.includes(bookmarkedPage)) {
      this.displayMode = 'placed';
    } else {
      this.displayMode = 'peeking';
    }
  }

  getDisplayMode(): RibbonDisplayMode {
    return this.displayMode;
  }

  isPeeking(): boolean {
    return this.displayMode === 'peeking' && this.group.visible && this.peekMesh.visible;
  }

  getHitTargetMesh(): THREE.Mesh {
    return this.peekMesh;
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.rebuildGeometry();
  }

  getWorldWidth(): number {
    return this.ribbonWidth * this.pageWidth;
  }

  private rebuildGeometry(): void {
    const nextFull = this.buildFullGeometry();
    this.fullMesh.geometry = nextFull;
    this.fullGeometry?.dispose();
    this.fullGeometry = nextFull;

    const nextPeek = this.buildPeekGeometry();
    this.peekMesh.geometry = nextPeek;
    this.peekGeometry?.dispose();
    this.peekGeometry = nextPeek;
  }

  triggerImpulse(directionSign: number): void {
    if (this.displayMode === 'hidden') return;
    this.swayVelocity += directionSign * 0.9;
  }

  isAnimating(): boolean {
    if (this.displayMode === 'hidden' || !this.group.visible) return false;
    return Math.abs(this.swayAngle) > 1e-4 || Math.abs(this.swayVelocity) > 1e-3;
  }

  update(
    dt: number,
    topY: number,
    openFactor: number,
    offsetX = 0,
    peekPosition?: { x: number; y: number },
  ): void {
    if (this.displayMode === 'hidden') {
      this.group.visible = false;
      return;
    }

    const safeDt = Math.min(Math.max(dt, 0), 1 / 30);
    const accel = -22 * this.swayAngle - 4.2 * this.swayVelocity;
    this.swayVelocity += accel * safeDt;
    this.swayAngle += this.swayVelocity * safeDt;

    if (Math.abs(this.swayAngle) < 1e-4 && Math.abs(this.swayVelocity) < 1e-3) {
      this.swayAngle = 0;
      this.swayVelocity = 0;
    }

    if (this.displayMode === 'placed') {
      this.group.visible = openFactor > 0.25;
      if (!this.group.visible) return;
      this.fullMesh.visible = true;
      this.peekMesh.visible = false;
      this.group.position.set(offsetX, topY + 0.003, -this.pageHeight * 0.5);
      this.group.rotation.set(0, this.swayAngle * 0.18, 0);
      return;
    }

    // 'peeking' mode: swallowtail protrudes from bottom edge of the stack holding the bookmarked page
    this.group.visible = true;
    this.fullMesh.visible = false;
    this.peekMesh.visible = true;
    this.group.position.set(
      peekPosition?.x ?? offsetX,
      peekPosition?.y ?? topY,
      this.pageHeight * 0.5,
    );
    this.group.rotation.set(0, this.swayAngle * 0.12, 0);
  }

  dispose(): void {
    this.fullGeometry?.dispose();
    this.peekGeometry?.dispose();
    this.customTexture?.dispose();
    this.material.dispose();
  }
}
