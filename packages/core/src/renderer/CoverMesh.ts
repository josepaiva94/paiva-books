import * as THREE from 'three';
import type { BookplateOptions } from '../types/branding';
import type { ReadingDirection } from '../types/events';
import type {
  BookMaterialOptions,
  EndpaperConfig,
  PaperMaterialOptions,
} from '../types/materials';
import {
  createCoverFinishTextures,
  createEndpaperTexture,
  createFoilAlbedoTexture,
  loadTextureInput,
  type CoverFinishTextures,
} from './ProceduralMaps';
import {
  createPageCurlMaterial,
  createPageCurlUniforms,
  createSheetUnitGeometry,
  setPageMaps,
  type PageCurlUniforms,
} from './shaders/pageCurl.glsl';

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
  private readonly innerPageRightGeom: THREE.PlaneGeometry;
  private readonly innerPageLeftGeom: THREE.PlaneGeometry;
  private readonly spineGeometry: THREE.CylinderGeometry;
  private readonly flatSpineGeometry = new THREE.BoxGeometry(1, 1, 1);

  private readonly outerCoverMat: THREE.MeshPhysicalMaterial;
  private readonly frontOuterMat: THREE.MeshPhysicalMaterial;
  private readonly backOuterMat: THREE.MeshPhysicalMaterial;
  private readonly frontHinge = { value: 0 };
  private readonly backHinge = { value: 1 };
  private readonly caseBinding = { value: 1 };
  private readonly spineMat: THREE.MeshPhysicalMaterial;
  private readonly frontEndpaperMat: THREE.MeshStandardMaterial;
  private readonly backEndpaperMat: THREE.MeshStandardMaterial;
  private readonly frontEndpaperBaseColor = new THREE.Color('#ffffff');
  private readonly backEndpaperBaseColor = new THREE.Color('#ffffff');
  private readonly frontInnerUniforms: PageCurlUniforms;
  private readonly backInnerUniforms: PageCurlUniforms;
  private readonly frontInnerPageMat: THREE.MeshPhysicalMaterial;
  private readonly backInnerPageMat: THREE.MeshPhysicalMaterial;

  private finishTextures: CoverFinishTextures | null = null;
  private customTextures: THREE.Texture[] = [];
  private endpaperTextures: THREE.Texture[] = [];
  private hasExplicitFrontTexture = false;
  private hasExplicitBackTexture = false;
  private hasExplicitNormalMap = false;
  private hasExplicitRoughnessMap = false;
  private baseCoverColor = '#1e293b';
  private baseCoverRoughness = 0.78;
  private baseCoverMetalness = 0.04;
  private baseCoverClearcoat = 0;
  private baseCoverClearcoatRoughness = 0.5;
  private baseCoverSpecularIntensity = 0.35;
  private baseNormalScale = 0.65;
  private lastFrontMap: THREE.Texture | null = null;
  private lastFrontMetalnessMap: THREE.Texture | null = null;
  private lastFrontRoughnessMap: THREE.Texture | null = null;
  private lastFrontMetalness = 0.04;
  private lastBackMap: THREE.Texture | null = null;
  private lastBackMetalnessMap: THREE.Texture | null = null;
  private lastBackRoughnessMap: THREE.Texture | null = null;
  private lastBackMetalness = 0.04;

  private pageWidth: number;
  private pageHeight: number;
  private boardOverhang = 0.032;
  private boardThickness = 0.014;
  private spineWidthScale = 1.06;
  private spineRounded = true;
  private direction: ReadingDirection = 'ltr';
  private singlePageMode = false;
  private singlePageClosedCover = false;
  private showFrontBoard = true;
  private showBackBoard = true;
  private lastOpenFactor = 1;
  private lastClosedSide: 'front' | 'back' | 'none' = 'none';
  private lastMaterials: BookMaterialOptions | undefined;
  private bookplate: BookplateOptions | undefined;
  private readonly onTextureLoaded?: () => void;

  constructor(
    pageWidth: number,
    pageHeight: number,
    materials?: BookMaterialOptions,
    onTextureLoaded?: () => void,
  ) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.onTextureLoaded = onTextureLoaded;

    this.innerPageRightGeom = createSheetUnitGeometry(48, 8, false);
    this.innerPageLeftGeom = createSheetUnitGeometry(48, 8, true);

    this.spineGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1, false, -Math.PI / 2, Math.PI);
    this.spineGeometry.rotateX(Math.PI / 2);

    this.outerCoverMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.frontOuterMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.backOuterMat = new THREE.MeshPhysicalMaterial({ color: '#1e293b', roughness: 0.78 });
    this.addBoardDetail(this.frontOuterMat, this.frontHinge);
    this.addBoardDetail(this.backOuterMat, this.backHinge);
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

    this.frontInnerUniforms = createPageCurlUniforms(pageWidth, pageHeight);
    this.frontInnerUniforms.uSideSign.value = -1;
    this.frontInnerUniforms.uGutterHeight.value = 0.015;
    this.frontInnerPageMat = createPageCurlMaterial(this.frontInnerUniforms, { roughness: 0.82 });
    this.frontInnerPageMat.polygonOffset = true;
    this.frontInnerPageMat.polygonOffsetFactor = -1;
    this.frontInnerPageMat.polygonOffsetUnits = -1;

    this.backInnerUniforms = createPageCurlUniforms(pageWidth, pageHeight);
    this.backInnerUniforms.uSideSign.value = 1;
    this.backInnerUniforms.uGutterHeight.value = 0.015;
    this.backInnerPageMat = createPageCurlMaterial(this.backInnerUniforms, { roughness: 0.82 });
    this.backInnerPageMat.polygonOffset = true;
    this.backInnerPageMat.polygonOffsetFactor = -1;
    this.backInnerPageMat.polygonOffsetUnits = -1;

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
    this.frontBoard.receiveShadow = true;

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
    this.backBoard.receiveShadow = true;

    this.frontInnerPage = new THREE.Mesh(this.innerPageLeftGeom, this.frontInnerPageMat);
    this.frontInnerPage.name = 'frontInnerPage';
    this.frontInnerPage.castShadow = false;
    this.frontInnerPage.receiveShadow = true;
    this.frontInnerPage.visible = false;

    this.backInnerPage = new THREE.Mesh(this.innerPageRightGeom, this.backInnerPageMat);
    this.backInnerPage.name = 'backInnerPage';
    this.backInnerPage.castShadow = false;
    this.backInnerPage.receiveShadow = true;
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

  private addBoardDetail(material: THREE.MeshPhysicalMaterial, hinge: THREE.IUniform<number>): void {
    material.customProgramCacheKey = () => 'paiva-board-v1';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uHinge = hinge;
      shader.uniforms.uCaseBinding = this.caseBinding;
      shader.vertexShader = 'varying vec2 vBoardUv;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvBoardUv = uv;',
      );
      shader.fragmentShader = `
        varying vec2 vBoardUv;
        uniform float uHinge;
        uniform float uCaseBinding;
        float boardBand(float d) { return exp(-d * d); }
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
        // The pressed joint between the spine and board follows the binding,
        // independently of the orientation or origin of the cover artwork.
        float x = abs(vBoardUv.x - uHinge);
        float edge = min(min(x, 1.0 - x), min(vBoardUv.y, 1.0 - vBoardUv.y));
        float joint = boardBand((x - 0.041) / 0.008);
        float roll = boardBand((x - 0.019) / 0.013);
        float lip = boardBand((x - 0.053) / 0.004);
        outgoingLight *= 1.0 - uCaseBinding * (0.55 * joint + 0.45 * exp(-edge * 300.0));
        outgoingLight += uCaseBinding * vec3(0.032 * roll + 0.018 * lip + 0.016 * boardBand((edge - 0.003) / 0.0015));
        #include <opaque_fragment>
      `);
    };
  }

  setDimensions(pageWidth: number, pageHeight: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.frontInnerUniforms.uPageWidth.value = pageWidth;
    this.frontInnerUniforms.uPageHeight.value = pageHeight;
    this.backInnerUniforms.uPageWidth.value = pageWidth;
    this.backInnerUniforms.uPageHeight.value = pageHeight;
    this.syncGeometrySizing();
  }

  setDirection(direction: ReadingDirection): void {
    this.direction = direction;
    this.syncGeometrySizing();
  }

  setSinglePageMode(single: boolean): void {
    if (!single) {
      this.setSinglePageCoverMode(false);
    }
    if (this.singlePageMode === single) return;
    this.singlePageMode = single;
    this.applyBoardVisibility();
    this.syncEndpaperCavityAO();
  }

  setSinglePageCoverMode(onClosedCover: boolean): void {
    if (this.singlePageClosedCover === onClosedCover) return;
    this.singlePageClosedCover = onClosedCover;
    const mats = this.backBoard.material as THREE.Material[];
    mats[2] = onClosedCover ? this.outerCoverMat : this.backEndpaperMat;
  }

  setBookplate(bookplate?: BookplateOptions): void {
    this.bookplate = bookplate;
    this.disposeEndpaperTextures();
    this.applyEndpaper(
      this.frontEndpaperMat,
      this.lastMaterials?.endpapers?.front,
      this.bookplate?.enabled && this.bookplate.placement === 'inside-front'
        ? this.bookplate
        : undefined,
    );
    this.applyEndpaper(
      this.backEndpaperMat,
      this.lastMaterials?.endpapers?.back,
      this.bookplate?.enabled && this.bookplate.placement === 'inside-back'
        ? this.bookplate
        : undefined,
    );
    this.syncEndpaperCavityAO();
  }

  applyMaterials(materials?: BookMaterialOptions): void {
    this.lastMaterials = materials;
    this.disposeCustomTextures();
    this.disposeEndpaperTextures();
    this.finishTextures?.dispose();

    const binding = materials?.binding ?? 'hardcover';
    this.caseBinding.value = binding === 'hardcover' ? 1 : 0;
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

    this.baseCoverColor = baseColor;
    this.baseCoverRoughness = roughness;
    this.baseCoverMetalness = metalness;
    this.baseCoverClearcoat = clearcoat;
    this.baseCoverClearcoatRoughness = clearcoatRoughness;
    this.baseCoverSpecularIntensity = specularIntensity;
    this.baseNormalScale = coverOpts?.normalScale ?? 0.65;
    this.hasExplicitNormalMap = Boolean(coverOpts?.normalMap);
    this.hasExplicitRoughnessMap = Boolean(coverOpts?.roughnessMap);

    const customNormal = coverOpts?.normalMap
      ? loadTextureInput(coverOpts.normalMap, false, () => this.onTextureLoaded?.())
      : this.finishTextures.normalMap;
    const customRough = coverOpts?.roughnessMap
      ? loadTextureInput(coverOpts.roughnessMap, false, () => this.onTextureLoaded?.())
      : this.finishTextures.roughnessMap;
    const foilMaskInput = coverOpts?.foilMaskMap;
    const customMetal = coverOpts?.metalnessMap
      ? loadTextureInput(coverOpts.metalnessMap, false, () => this.onTextureLoaded?.())
      : foilMaskInput
        ? loadTextureInput(foilMaskInput, false, () => this.onTextureLoaded?.())
        : null;

    if (coverOpts?.normalMap && customNormal) this.customTextures.push(customNormal);
    if (coverOpts?.roughnessMap && customRough) this.customTextures.push(customRough);
    if (customMetal) this.customTextures.push(customMetal);

    const configureCoverMat = (
      mat: THREE.MeshPhysicalMaterial,
      texInput?: NonNullable<typeof coverOpts>['frontTexture'],
      colorOverride?: string,
      foilMask?: NonNullable<typeof coverOpts>['foilMaskMap'],
      foilColor?: string,
      metalMapOverride?: THREE.Texture | null,
    ) => {
      const targetColor = colorOverride ?? baseColor;
      const effectiveMetalMap = metalMapOverride !== undefined ? metalMapOverride : customMetal;
      mat.roughness = roughness;
      mat.metalness = effectiveMetalMap ? Math.max(metalness, 0.82) : metalness;
      mat.clearcoat = clearcoat;
      mat.clearcoatRoughness = clearcoatRoughness;
      mat.specularIntensity = specularIntensity;
      mat.normalMap = customNormal;
      mat.normalScale.setScalar(this.baseNormalScale);
      mat.roughnessMap = customRough;
      mat.metalnessMap = effectiveMetalMap;

      if (texInput) {
        const tex = loadTextureInput(texInput, true, () => this.onTextureLoaded?.());
        this.customTextures.push(tex);
        mat.map = tex;
        mat.color.set('#ffffff');
      } else if (foilColor && foilMask) {
        const foilTex = createFoilAlbedoTexture(targetColor, foilColor, foilMask, () =>
          this.onTextureLoaded?.(),
        );
        if (foilTex) {
          this.customTextures.push(foilTex);
          mat.map = foilTex;
          mat.color.set('#ffffff');
        } else {
          mat.map = null;
          mat.color.set(targetColor);
        }
      } else {
        mat.map = null;
        mat.color.set(targetColor);
      }
      mat.needsUpdate = true;
    };

    this.hasExplicitFrontTexture = Boolean(coverOpts?.frontTexture);
    this.hasExplicitBackTexture = Boolean(coverOpts?.backTexture);

    configureCoverMat(this.outerCoverMat, undefined, baseColor, undefined, undefined, null);
    configureCoverMat(
      this.frontOuterMat,
      coverOpts?.frontTexture,
      baseColor,
      foilMaskInput,
      coverOpts?.foilColor,
    );
    configureCoverMat(
      this.backOuterMat,
      coverOpts?.backTexture,
      baseColor,
      foilMaskInput,
      coverOpts?.foilColor,
    );

    this.lastFrontMap = this.frontOuterMat.map;
    this.lastFrontMetalnessMap = this.frontOuterMat.metalnessMap;
    this.lastFrontRoughnessMap = this.frontOuterMat.roughnessMap;
    this.lastFrontMetalness = this.frontOuterMat.metalness;

    this.lastBackMap = this.backOuterMat.map;
    this.lastBackMetalnessMap = this.backOuterMat.metalnessMap;
    this.lastBackRoughnessMap = this.backOuterMat.roughnessMap;
    this.lastBackMetalness = this.backOuterMat.metalness;

    const spineColor = materials?.spine?.color ?? baseColor;
    let spineMetalMap: THREE.Texture | null = null;
    if (materials?.spine?.foilMaskMap) {
      const spineFoil = loadTextureInput(materials.spine.foilMaskMap, false, () =>
        this.onTextureLoaded?.(),
      );
      this.customTextures.push(spineFoil);
      spineMetalMap = spineFoil;
    }
    configureCoverMat(
      this.spineMat,
      materials?.spine?.texture,
      spineColor,
      materials?.spine?.foilMaskMap,
      materials?.spine?.foilColor ?? coverOpts?.foilColor,
      spineMetalMap,
    );
    if (materials?.spine?.foilMaskMap) {
      this.spineMat.metalness = 0.88;
      this.spineMat.needsUpdate = true;
    }

    this.spineMesh.geometry = this.spineRounded ? this.spineGeometry : this.flatSpineGeometry;

    this.applyEndpaper(
      this.frontEndpaperMat,
      materials?.endpapers?.front,
      this.bookplate?.enabled && this.bookplate.placement === 'inside-front'
        ? this.bookplate
        : undefined,
    );
    this.applyEndpaper(
      this.backEndpaperMat,
      materials?.endpapers?.back,
      this.bookplate?.enabled && this.bookplate.placement === 'inside-back'
        ? this.bookplate
        : undefined,
    );
    this.syncEndpaperCavityAO();
    this.applyPaperOptions(materials?.paper);

    this.syncGeometrySizing();
  }

  private applyEndpaper(
    mat: THREE.MeshStandardMaterial,
    config?: EndpaperConfig,
    bookplate?: BookplateOptions,
  ): void {
    const baseColor =
      mat === this.frontEndpaperMat ? this.frontEndpaperBaseColor : this.backEndpaperBaseColor;
    if (config?.image && !bookplate) {
      const tex = loadTextureInput(config.image, true, () => this.onTextureLoaded?.());
      if (config.repeat) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(config.repeat[0], config.repeat[1]);
      }
      this.endpaperTextures.push(tex);
      mat.map = tex;
      baseColor.set('#ffffff');
      mat.color.copy(baseColor);
    } else {
      const tex = createEndpaperTexture(config, bookplate);
      if (tex) {
        this.endpaperTextures.push(tex);
        mat.map = tex;
        baseColor.set('#ffffff');
        mat.color.copy(baseColor);
      } else {
        mat.map = null;
        baseColor.set(config?.color ?? '#efe9dc');
        mat.color.copy(baseColor);
      }
    }
    mat.needsUpdate = true;
  }

  private syncEndpaperCavityAO(): void {
    if (this.singlePageMode || this.lastClosedSide === 'none') {
      this.frontEndpaperMat.color.copy(this.frontEndpaperBaseColor);
      this.frontEndpaperMat.envMapIntensity = 1;
      this.backEndpaperMat.color.copy(this.backEndpaperBaseColor);
      this.backEndpaperMat.envMapIntensity = 1;
      return;
    }

    // Occlude both diffuse albedo and IBL specular on the resting bottom endpaper buried inside
    // the closed cover cavity, ramping smoothly to full brightness by openFactor = 0.35.
    const cavityAO = 0.02 + 0.98 * smoothstep(0.0, 0.35, this.lastOpenFactor);

    if (this.lastClosedSide === 'front') {
      this.frontEndpaperMat.color.copy(this.frontEndpaperBaseColor);
      this.frontEndpaperMat.envMapIntensity = 1;
      this.backEndpaperMat.color.copy(this.backEndpaperBaseColor).multiplyScalar(cavityAO);
      this.backEndpaperMat.envMapIntensity = cavityAO;
    } else {
      this.backEndpaperMat.color.copy(this.backEndpaperBaseColor);
      this.backEndpaperMat.envMapIntensity = 1;
      this.frontEndpaperMat.color.copy(this.frontEndpaperBaseColor).multiplyScalar(cavityAO);
      this.frontEndpaperMat.envMapIntensity = cavityAO;
    }
  }

  getBoardThickness(): number {
    return this.boardThickness;
  }

  getBoardOverhang(): number {
    return this.boardOverhang;
  }

  setBoardVisibility(showFront: boolean, showBack: boolean): void {
    this.showFrontBoard = showFront;
    this.showBackBoard = showBack;
    this.applyBoardVisibility();
  }

  private applyBoardVisibility(): void {
    this.frontBoard.visible = this.showFrontBoard && !this.singlePageMode;
    this.backBoard.visible = this.showBackBoard;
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
    const grain = paper?.grainIntensity ?? 0.15;
    const gutterAO = paper?.gutterAOIntensity ?? 0.35;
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

    for (const [uniforms, mat] of [
      [this.frontInnerUniforms, this.frontInnerPageMat],
      [this.backInnerUniforms, this.backInnerPageMat],
    ] as const) {
      uniforms.uPaperTint.value.set(tint);
      uniforms.uGrainIntensity.value = grain;
      uniforms.uGutterAO.value = gutterAO;
      uniforms.uPaperRoughness.value = roughness;
      mat.roughness = roughness;
      mat.needsUpdate = true;
    }
  }

  setInnerPageTexture(side: 'front' | 'back', texture: THREE.Texture | null): void {
    const uniforms = side === 'front' ? this.frontInnerUniforms : this.backInnerUniforms;
    setPageMaps(uniforms, texture);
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
    const frontSign: 1 | -1 = isRtl ? 1 : -1;
    const backSign: 1 | -1 = isRtl ? -1 : 1;
    this.frontHinge.value = isRtl ? 1 : 0;
    this.backHinge.value = isRtl ? 0 : 1;

    this.frontBoard.position.set(frontSign * (boardW / 2 + 0.001), this.boardThickness / 2, 0);
    this.backBoard.position.set(backSign * (boardW / 2 + 0.001), this.boardThickness / 2, 0);

    this.frontInnerUniforms.uSideSign.value = frontSign;
    this.backInnerUniforms.uSideSign.value = backSign;
    this.frontInnerPage.geometry = frontSign < 0 ? this.innerPageLeftGeom : this.innerPageRightGeom;
    this.backInnerPage.geometry = backSign < 0 ? this.innerPageLeftGeom : this.innerPageRightGeom;

    this.frontInnerPage.scale.set(1, 1, 1);
    this.frontInnerPage.position.set(0, this.boardThickness + 0.0012, 0);
    this.backInnerPage.scale.set(1, 1, 1);
    this.backInnerPage.position.set(0, this.boardThickness + 0.0012, 0);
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

    const gutterH = 0.015 * Math.min(1, Math.max(0, f * 1.4));
    this.frontInnerUniforms.uGutterHeight.value = gutterH;
    this.backInnerUniforms.uGutterHeight.value = gutterH;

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
      const posX = -closedSign * 0.00095 * (1 - f);
      this.spineMesh.scale.set(scaleX, scaleY, spineH);
      this.spineMesh.position.set(posX, centerY, 0);
      this.spineMesh.rotation.set(0, 0, closedSign * (1 - f) * (Math.PI / 2));
    } else {
      const scaleX = this.boardThickness * (1 - f) + spineThickness * f;
      const openScaleY = this.boardThickness * 0.72;
      const openPosY = this.boardThickness * 0.36 + 0.0006;
      const scaleY =
        Math.max(openScaleY, closedTotalHeight - 0.0004) * (1 - f) + openScaleY * f;
      const posX = closedSign * (this.boardThickness * 0.5 - 0.00095) * (1 - f);
      const posY = closedTotalHeight * 0.5 * (1 - f) + openPosY * f;
      this.spineMesh.scale.set(scaleX, scaleY, spineH);
      this.spineMesh.position.set(posX, posY, 0);
      this.spineMesh.rotation.set(0, 0, 0);
    }

    this.lastOpenFactor = f;
    this.lastClosedSide = closedSide;
    this.syncEndpaperCavityAO();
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
        mat.normalScale.setScalar(this.lastMaterials?.cover?.normalScale ?? 0.16);
      }
    } else {
      mat.map = side === 'front' ? this.lastFrontMap : this.lastBackMap;
      mat.color.set(mat.map ? '#ffffff' : this.baseCoverColor);
      mat.metalnessMap = side === 'front' ? this.lastFrontMetalnessMap : this.lastBackMetalnessMap;
      mat.metalness = side === 'front' ? this.lastFrontMetalness : this.lastBackMetalness;
      mat.roughnessMap = side === 'front' ? this.lastFrontRoughnessMap : this.lastBackRoughnessMap;
      mat.normalScale.setScalar(this.baseNormalScale);
    }
    mat.needsUpdate = true;
  }

  private disposeCustomTextures(): void {
    for (const tex of this.customTextures) {
      tex.dispose();
    }
    this.customTextures = [];
  }

  private disposeEndpaperTextures(): void {
    for (const tex of this.endpaperTextures) {
      tex.dispose();
    }
    this.endpaperTextures = [];
  }

  dispose(): void {
    this.disposeCustomTextures();
    this.disposeEndpaperTextures();
    this.finishTextures?.dispose();
    this.boardGeometry.dispose();
    this.innerPageRightGeom.dispose();
    this.innerPageLeftGeom.dispose();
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
