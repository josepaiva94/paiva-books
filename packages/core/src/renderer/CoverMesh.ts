import * as THREE from 'three';
import type { ReadingDirection } from '../types/events';
import type {
  BookMaterialOptions,
  EndpaperConfig,
  PaperMaterialOptions,
} from '../types/materials';
import {
  createCoverFinishTextures,
  createEndpaperTexture,
  loadTextureInput,
  type CoverFinishTextures,
} from './ProceduralMaps';
import { getFallbackPageTexture } from './shaders/pageCurl.glsl';

const CLOSED_BOARD_CLEARANCE = 0.0015;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createCoverBoardGeometry(): THREE.BoxGeometry {
  const geom = new THREE.BoxGeometry(1, 1, 1);
  const normal = geom.attributes.normal as THREE.BufferAttribute;
  const uv = geom.attributes.uv as THREE.BufferAttribute;
  // Flip UV on the -Y outer face so rotating +/-PI around Z presents cover art upright & unmirrored
  for (let i = 0; i < normal.count; i++) {
    if (normal.getY(i) < -0.5) {
      uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i));
    }
  }
  uv.needsUpdate = true;
  return geom;
}

export class CoverMesh {
  readonly group = new THREE.Group();

  private readonly frontPivot = new THREE.Group();
  private readonly backPivot = new THREE.Group();
  private readonly spineMesh: THREE.Mesh;
  private readonly frontBoard: THREE.Mesh;
  private readonly backBoard: THREE.Mesh;
  private readonly frontInnerPage: THREE.Mesh;
  private readonly backInnerPage: THREE.Mesh;

  private readonly boardGeometry = createCoverBoardGeometry();
  private readonly innerPageGeometry: THREE.PlaneGeometry;
  private readonly spineGeometry: THREE.CylinderGeometry;
  private readonly flatSpineGeometry = new THREE.BoxGeometry(1, 1, 1);

  private readonly outerCoverMat: THREE.MeshPhysicalMaterial;
  private readonly frontOuterMat: THREE.MeshPhysicalMaterial;
  private readonly backOuterMat: THREE.MeshPhysicalMaterial;
  private readonly spineMat: THREE.MeshPhysicalMaterial;
  private readonly frontEndpaperMat: THREE.MeshStandardMaterial;
  private readonly backEndpaperMat: THREE.MeshStandardMaterial;
  private readonly frontInnerPageMat: THREE.MeshPhysicalMaterial;
  private readonly backInnerPageMat: THREE.MeshPhysicalMaterial;

  private finishTextures: CoverFinishTextures | null = null;
  private customTextures: THREE.Texture[] = [];
  private hasExplicitFrontTexture = false;
  private hasExplicitBackTexture = false;
  private hasExplicitNormalMap = false;
  private hasExplicitRoughnessMap = false;
  private baseCoverRoughness = 0.78;
  private baseCoverMetalness = 0.04;
  private baseCoverClearcoat = 0;
  private baseCoverClearcoatRoughness = 0.5;
  private baseCoverSpecularIntensity = 0.35;

  private pageWidth: number;
  private pageHeight: number;
  private boardOverhang = 0.032;
  private boardThickness = 0.014;
  private spineWidthScale = 1.06;
  private spineRounded = true;
  private direction: ReadingDirection = 'ltr';

  constructor(pageWidth: number, pageHeight: number, materials?: BookMaterialOptions) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;

    this.innerPageGeometry = new THREE.PlaneGeometry(1, 1);
    this.innerPageGeometry.rotateX(-Math.PI / 2);

    this.spineGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, false, -Math.PI / 2, Math.PI);
    this.spineGeometry.rotateX(Math.PI / 2);

    this.outerCoverMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.frontOuterMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.backOuterMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.spineMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });

    this.frontEndpaperMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
    });
    this.backEndpaperMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.88,
      metalness: 0.02,
    });
    this.frontInnerPageMat = new THREE.MeshPhysicalMaterial({
      color: '#fcfaf5',
      map: getFallbackPageTexture(),
      roughness: 0.82,
      metalness: 0.02,
      clearcoat: 0,
      clearcoatRoughness: 0.5,
      specularIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.backInnerPageMat = new THREE.MeshPhysicalMaterial({
      color: '#fcfaf5',
      map: getFallbackPageTexture(),
      roughness: 0.82,
      metalness: 0.02,
      clearcoat: 0,
      clearcoatRoughness: 0.5,
      specularIntensity: 0.25,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // BoxGeometry faces: +X, -X, +Y (inner endpaper when open), -Y (outer cover when open), +Z, -Z
    this.frontBoard = new THREE.Mesh(this.boardGeometry, [
      this.outerCoverMat,
      this.outerCoverMat,
      this.frontEndpaperMat,
      this.frontOuterMat,
      this.outerCoverMat,
      this.outerCoverMat,
    ]);
    this.frontBoard.name = 'frontBoard';
    this.frontBoard.castShadow = true;
    this.frontBoard.receiveShadow = false;

    this.backBoard = new THREE.Mesh(this.boardGeometry, [
      this.outerCoverMat,
      this.outerCoverMat,
      this.backEndpaperMat,
      this.backOuterMat,
      this.outerCoverMat,
      this.outerCoverMat,
    ]);
    this.backBoard.name = 'backBoard';
    this.backBoard.castShadow = true;
    this.backBoard.receiveShadow = false;

    this.frontInnerPage = new THREE.Mesh(this.innerPageGeometry, this.frontInnerPageMat);
    this.frontInnerPage.name = 'frontInnerPage';
    this.frontInnerPage.castShadow = false;
    this.frontInnerPage.receiveShadow = false;
    this.frontInnerPage.visible = false;

    this.backInnerPage = new THREE.Mesh(this.innerPageGeometry, this.backInnerPageMat);
    this.backInnerPage.name = 'backInnerPage';
    this.backInnerPage.castShadow = false;
    this.backInnerPage.receiveShadow = false;
    this.backInnerPage.visible = false;

    this.spineMesh = new THREE.Mesh(this.spineGeometry, this.spineMat);
    this.spineMesh.name = 'spine';
    this.spineMesh.castShadow = true;
    this.spineMesh.receiveShadow = true;

    this.frontPivot.add(this.frontBoard, this.frontInnerPage);
    this.backPivot.add(this.backBoard, this.backInnerPage);
    this.group.add(this.frontPivot, this.backPivot, this.spineMesh);

    this.applyMaterials(materials);
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.syncGeometrySizing();
  }

  setDirection(direction: ReadingDirection): void {
    this.direction = direction;
    this.syncGeometrySizing();
  }

  applyMaterials(materials?: BookMaterialOptions): void {
    this.disposeCustomTextures();
    this.finishTextures?.dispose();

    const binding = materials?.binding ?? 'hardcover';
    this.boardOverhang = materials?.boardOverhang ?? (binding === 'hardcover' ? 0.032 : 0.002);
    this.boardThickness = materials?.boardThickness ?? (binding === 'hardcover' ? 0.014 : 0.004);
    this.spineRounded = materials?.spine?.rounded ?? binding === 'hardcover';
    this.spineWidthScale = materials?.spine?.widthScale ?? 1.06;

    const coverOpts = materials?.cover;
    const finish = coverOpts?.finish ?? (binding === 'hardcover' ? 'linen' : 'glossy');
    this.finishTextures = createCoverFinishTextures(finish);

    const baseColor = coverOpts?.color ?? '#1e293b';
    const roughness = coverOpts?.roughness ?? this.finishTextures.roughness;
    const metalness = coverOpts?.metalness ?? this.finishTextures.metalness;
    const clearcoat = this.finishTextures.clearcoat ?? 0;
    const clearcoatRoughness = this.finishTextures.clearcoatRoughness;
    const specularIntensity = this.finishTextures.specularIntensity;

    this.baseCoverRoughness = roughness;
    this.baseCoverMetalness = metalness;
    this.baseCoverClearcoat = clearcoat;
    this.baseCoverClearcoatRoughness = clearcoatRoughness;
    this.baseCoverSpecularIntensity = specularIntensity;
    this.hasExplicitNormalMap = Boolean(coverOpts?.normalMap);
    this.hasExplicitRoughnessMap = Boolean(coverOpts?.roughnessMap);

    const customNormal = coverOpts?.normalMap
      ? loadTextureInput(coverOpts.normalMap, false)
      : this.finishTextures.normalMap;
    const customRough = coverOpts?.roughnessMap
      ? loadTextureInput(coverOpts.roughnessMap, false)
      : this.finishTextures.roughnessMap;
    const customMetal = coverOpts?.metalnessMap
      ? loadTextureInput(coverOpts.metalnessMap, false)
      : coverOpts?.foilMaskMap
        ? loadTextureInput(coverOpts.foilMaskMap, false)
        : null;

    if (coverOpts?.normalMap && customNormal) this.customTextures.push(customNormal);
    if (coverOpts?.roughnessMap && customRough) this.customTextures.push(customRough);
    if (customMetal) this.customTextures.push(customMetal);

    const configureCoverMat = (mat: THREE.MeshPhysicalMaterial, texInput?: typeof coverOpts extends undefined ? never : NonNullable<typeof coverOpts>['frontTexture'], colorOverride?: string) => {
      mat.color.set(texInput ? '#ffffff' : (colorOverride ?? baseColor));
      mat.roughness = roughness;
      mat.metalness = customMetal ? Math.max(metalness, 0.82) : metalness;
      mat.clearcoat = clearcoat;
      mat.clearcoatRoughness = clearcoatRoughness;
      mat.specularIntensity = specularIntensity;
      mat.normalMap = customNormal;
      mat.normalScale.setScalar(coverOpts?.normalScale ?? 0.65);
      mat.roughnessMap = customRough;
      mat.metalnessMap = customMetal;
      if (texInput) {
        const tex = loadTextureInput(texInput, true);
        this.customTextures.push(tex);
        mat.map = tex;
      } else {
        mat.map = null;
      }
      mat.needsUpdate = true;
    };

    this.hasExplicitFrontTexture = Boolean(coverOpts?.frontTexture);
    this.hasExplicitBackTexture = Boolean(coverOpts?.backTexture);
    configureCoverMat(this.outerCoverMat);
    configureCoverMat(this.frontOuterMat, coverOpts?.frontTexture);
    configureCoverMat(this.backOuterMat, coverOpts?.backTexture);

    const spineColor = materials?.spine?.color ?? baseColor;
    configureCoverMat(this.spineMat, materials?.spine?.texture, spineColor);
    if (materials?.spine?.foilMaskMap) {
      const spineFoil = loadTextureInput(materials.spine.foilMaskMap, false);
      this.customTextures.push(spineFoil);
      this.spineMat.metalnessMap = spineFoil;
      this.spineMat.metalness = 0.88;
      this.spineMat.needsUpdate = true;
    }

    this.spineMesh.geometry = this.spineRounded ? this.spineGeometry : this.flatSpineGeometry;

    this.applyEndpaper(this.frontEndpaperMat, materials?.endpapers?.front);
    this.applyEndpaper(this.backEndpaperMat, materials?.endpapers?.back);
    this.applyPaperOptions(materials?.paper);

    this.syncGeometrySizing();
  }

  private applyEndpaper(mat: THREE.MeshStandardMaterial, config?: EndpaperConfig): void {
    if (config?.image) {
      const tex = loadTextureInput(config.image, true);
      if (config.repeat) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(config.repeat[0], config.repeat[1]);
      }
      this.customTextures.push(tex);
      mat.map = tex;
      mat.color.set('#ffffff');
    } else {
      const tex = createEndpaperTexture(config);
      if (tex) {
        this.customTextures.push(tex);
        mat.map = tex;
        mat.color.set('#ffffff');
      } else {
        mat.map = null;
        mat.color.set(config?.color ?? '#efe9dc');
      }
    }
    mat.needsUpdate = true;
  }

  getBoardThickness(): number {
    return this.boardThickness;
  }

  getBoardOverhang(): number {
    return this.boardOverhang;
  }

  setBoardVisibility(showFront: boolean, showBack: boolean): void {
    this.frontBoard.visible = showFront;
    this.backBoard.visible = showBack;
  }

  getOuterCoverSurface(): {
    roughness: number;
    clearcoat: number;
    clearcoatRoughness: number;
    metalness: number;
    specularIntensity: number;
  } {
    return {
      roughness: this.baseCoverRoughness,
      clearcoat: this.baseCoverClearcoat,
      clearcoatRoughness: this.baseCoverClearcoatRoughness,
      metalness: this.baseCoverMetalness,
      specularIntensity: this.baseCoverSpecularIntensity,
    };
  }

  getClosedSurfaceY(totalBlockThickness: number): number {
    return this.boardThickness * 2 + totalBlockThickness + CLOSED_BOARD_CLEARANCE;
  }

  applyPaperOptions(paper?: PaperMaterialOptions): void {
    const tint = paper?.tint ?? '#fcfaf5';
    const roughness =
      paper?.roughness !== undefined
        ? paper.roughness
        : paper?.finish === 'glossy'
          ? 0.28
          : paper?.finish === 'satin'
            ? 0.52
            : paper?.finish === 'uncoated'
              ? 0.92
              : 0.82;
    for (const mat of [this.frontInnerPageMat, this.backInnerPageMat]) {
      mat.color.set(tint);
      mat.roughness = roughness;
      mat.needsUpdate = true;
    }
  }

  setInnerPageTexture(side: 'front' | 'back', texture: THREE.Texture | null): void {
    const mat = side === 'front' ? this.frontInnerPageMat : this.backInnerPageMat;
    mat.map = texture ?? getFallbackPageTexture();
    mat.needsUpdate = true;
  }

  setInnerPageVisibility(showFront: boolean, showBack: boolean): void {
    this.frontInnerPage.visible = showFront;
    this.backInnerPage.visible = showBack;
  }

  private syncGeometrySizing(): void {
    const boardW = this.pageWidth + this.boardOverhang;
    const boardH = this.pageHeight + this.boardOverhang * 2;
    const isRtl = this.direction === 'rtl';

    this.frontBoard.scale.set(boardW, this.boardThickness, boardH);
    this.backBoard.scale.set(boardW, this.boardThickness, boardH);

    // When open (pivot angle = 0), LTR front is on -X and back is on +X.
    // RTL mirrors front to +X and back to -X.
    const frontSign = isRtl ? 1 : -1;
    const backSign = isRtl ? -1 : 1;

    this.frontBoard.position.set(frontSign * (boardW / 2 + 0.001), this.boardThickness / 2, 0);
    this.backBoard.position.set(backSign * (boardW / 2 + 0.001), this.boardThickness / 2, 0);

    this.frontInnerPage.scale.set(this.pageWidth, 1, this.pageHeight);
    this.frontInnerPage.position.set(
      frontSign * (this.pageWidth / 2),
      this.boardThickness + 0.0012,
      0,
    );
    this.backInnerPage.scale.set(this.pageWidth, 1, this.pageHeight);
    this.backInnerPage.position.set(
      backSign * (this.pageWidth / 2),
      this.boardThickness + 0.0012,
      0,
    );
  }

  /**
   * Updates front/back board hinge kinematics and spine profile.
   * @param openFactor 0 = closed, 1 = open flat spread
   * @param closedSide 'front' | 'back' | 'none'
   * @param totalBlockThickness Current interior paper stack thickness
   */
  updateKinematics(
    openFactor: number,
    closedSide: 'front' | 'back' | 'none',
    totalBlockThickness: number,
  ): void {
    const f = Math.min(1, Math.max(0, openFactor));
    const isRtl = this.direction === 'rtl';
    const boardH = this.pageHeight + this.boardOverhang * 2;
    const spineThickness = Math.max(
      this.boardThickness * 1.4,
      (totalBlockThickness + this.boardThickness * 0.4) * this.spineWidthScale,
    );
    // Rotating local y in [0, boardThickness] by +/-PI flips it to [-boardThickness, 0],
    // so hingeY needs 2 * boardThickness + totalBlockThickness + clearance to clear the paper stack.
    const closedTotalHeight =
      this.boardThickness * 2 + totalBlockThickness + CLOSED_BOARD_CLEARANCE;
    const closedSign =
      closedSide === 'front'
        ? isRtl
          ? 1
          : -1
        : closedSide === 'back'
          ? isRtl
            ? -1
            : 1
          : 0;
    const dropT = smoothstep(0.35, 1.0, f);
    const hingeY = (1 - dropT) * closedTotalHeight;
    const hingeX = closedSign * this.boardThickness * Math.sin(f * Math.PI);

    if (closedSide === 'front') {
      // Front board closes over stack onto the back board's side
      const angle = (1 - f) * (isRtl ? Math.PI : -Math.PI);
      this.frontPivot.position.set(hingeX, hingeY, 0);
      this.frontPivot.rotation.set(0, 0, angle);
      this.backPivot.position.set(0, 0, 0);
      this.backPivot.rotation.set(0, 0, 0);
    } else if (closedSide === 'back') {
      // Back board closes over stack onto the front board's side
      const angle = (1 - f) * (isRtl ? -Math.PI : Math.PI);
      this.backPivot.position.set(hingeX, hingeY, 0);
      this.backPivot.rotation.set(0, 0, angle);
      this.frontPivot.position.set(0, 0, 0);
      this.frontPivot.rotation.set(0, 0, 0);
    } else {
      this.frontPivot.position.set(0, 0, 0);
      this.frontPivot.rotation.set(0, 0, 0);
      this.backPivot.position.set(0, 0, 0);
      this.backPivot.rotation.set(0, 0, 0);
    }

    const spineH = boardH - 0.002 * f;

    if (this.spineRounded) {
      const closedSpineDepth = Math.max(this.boardThickness * 1.6, closedTotalHeight * 0.42);
      const openSpineDepth = this.boardThickness * 1.4;
      const scaleX = closedTotalHeight * (1 - f) + spineThickness * f;
      const scaleY = closedSpineDepth * (1 - f) + openSpineDepth * f;
      const centerY = closedTotalHeight * 0.5 * (1 - f) + this.boardThickness * 0.78 * f;
      const posX = closedSign * 0.0004 * (1 - f);
      this.spineMesh.scale.set(scaleX, scaleY, spineH);
      this.spineMesh.position.set(posX, centerY, 0);
      this.spineMesh.rotation.set(0, 0, closedSign * (1 - f) * (Math.PI / 2));
    } else {
      const scaleX = this.boardThickness * (1 - f) + spineThickness * f;
      const openScaleY = this.boardThickness * 0.72;
      const openPosY = this.boardThickness * 0.36 + 0.0006;
      const scaleY =
        Math.max(openScaleY, closedTotalHeight - 0.0004) * (1 - f) + openScaleY * f;
      const posX = closedSign * (this.boardThickness * 0.5 + 0.0002) * (1 - f);
      const posY = closedTotalHeight * 0.5 * (1 - f) + openPosY * f;
      this.spineMesh.scale.set(scaleX, scaleY, spineH);
      this.spineMesh.position.set(posX, posY, 0);
      this.spineMesh.rotation.set(0, 0, 0);
    }
  }

  /** Direct texture assignment for dynamic front/back cover faces (e.g. from PageSource page 0 / last) */
  setCoverArtworkTexture(side: 'front' | 'back', texture: THREE.Texture | null): void {
    if (side === 'front' && this.hasExplicitFrontTexture) return;
    if (side === 'back' && this.hasExplicitBackTexture) return;
    const mat = side === 'front' ? this.frontOuterMat : this.backOuterMat;
    if (texture) {
      mat.map = texture;
      mat.color.set('#ffffff');
      mat.metalnessMap = null;
      mat.metalness = this.baseCoverMetalness;
      if (!this.hasExplicitRoughnessMap) {
        mat.roughnessMap = null;
      }
      if (!this.hasExplicitNormalMap) {
        mat.normalScale.setScalar(0.16);
      }
    }
    mat.needsUpdate = true;
  }

  private disposeCustomTextures(): void {
    for (const tex of this.customTextures) {
      tex.dispose();
    }
    this.customTextures = [];
  }

  dispose(): void {
    this.disposeCustomTextures();
    this.finishTextures?.dispose();
    this.boardGeometry.dispose();
    this.innerPageGeometry.dispose();
    this.spineGeometry.dispose();
    this.flatSpineGeometry.dispose();
    this.outerCoverMat.dispose();
    this.frontOuterMat.dispose();
    this.backOuterMat.dispose();
    this.spineMat.dispose();
    this.frontEndpaperMat.dispose();
    this.backEndpaperMat.dispose();
    this.frontInnerPageMat.dispose();
    this.backInnerPageMat.dispose();
  }
}
