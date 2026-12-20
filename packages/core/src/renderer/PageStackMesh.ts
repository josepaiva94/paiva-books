import * as THREE from 'three';
import type { PageEdgeOptions, PaperMaterialOptions } from '../types/materials';
import {
  createPageCurlMaterial,
  createPageCurlUniforms,
  createSheetUnitGeometry,
  setPageMaps,
  type PageCurlUniforms,
} from './shaders/pageCurl.glsl';
import { createPageEdgeMaterial, type PageEdgeMaterialHandle } from './shaders/pageEdge.glsl';

export class PageStackMesh {
  readonly group = new THREE.Group();

  private readonly blockGeometry: THREE.BoxGeometry;
  private readonly leftTopGeometry: THREE.PlaneGeometry;
  private readonly rightTopGeometry: THREE.PlaneGeometry;
  private readonly leftBlock: THREE.Mesh;
  private readonly rightBlock: THREE.Mesh;
  private readonly leftTopPage: THREE.Mesh;
  private readonly rightTopPage: THREE.Mesh;

  private readonly leftEdgeHandle: PageEdgeMaterialHandle;
  private readonly rightEdgeHandle: PageEdgeMaterialHandle;
  private readonly innerBlockMaterial: THREE.MeshStandardMaterial;

  private readonly leftTopUniforms: PageCurlUniforms;
  private readonly rightTopUniforms: PageCurlUniforms;
  private readonly leftTopMaterial: THREE.MeshStandardMaterial;
  private readonly rightTopMaterial: THREE.MeshStandardMaterial;

  private pageWidth: number;
  private pageHeight: number;
  private leftHeight = 0.04;
  private rightHeight = 0.04;
  private boardThickness = 0.014;

  constructor(
    pageWidth: number,
    pageHeight: number,
    paperOptions?: PaperMaterialOptions,
    edgeOptions?: PageEdgeOptions,
    boardThickness = 0.014,
  ) {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.boardThickness = boardThickness;

    this.blockGeometry = new THREE.BoxGeometry(1, 1, 1, 24, 1, 1);
    this.leftTopGeometry = createSheetUnitGeometry(48, 8, true);
    this.rightTopGeometry = createSheetUnitGeometry(48, 8, false);

    this.leftEdgeHandle = createPageEdgeMaterial(edgeOptions, 24, -1);
    this.rightEdgeHandle = createPageEdgeMaterial(edgeOptions, 24, 1);
    this.innerBlockMaterial = new THREE.MeshStandardMaterial({
      color: paperOptions?.tint ?? '#fcfaf5',
      roughness: 0.88,
      metalness: 0.02,
    });

    // BoxGeometry faces: +X (inner spine on left), -X (outer fore-edge on left), +Y, -Y, +Z, -Z
    const leftMaterials = [
      this.innerBlockMaterial,
      this.leftEdgeHandle.material,
      this.innerBlockMaterial,
      this.innerBlockMaterial,
      this.leftEdgeHandle.material,
      this.leftEdgeHandle.material,
    ];
    // BoxGeometry faces: +X (outer fore-edge on right), -X (inner spine on right), +Y, -Y, +Z, -Z
    const rightMaterials = [
      this.rightEdgeHandle.material,
      this.innerBlockMaterial,
      this.innerBlockMaterial,
      this.innerBlockMaterial,
      this.rightEdgeHandle.material,
      this.rightEdgeHandle.material,
    ];

    this.leftBlock = new THREE.Mesh(this.blockGeometry, leftMaterials);
    this.leftBlock.name = 'leftBlock';
    this.leftBlock.castShadow = false;
    this.leftBlock.receiveShadow = true;

    this.rightBlock = new THREE.Mesh(this.blockGeometry, rightMaterials);
    this.rightBlock.name = 'rightBlock';
    this.rightBlock.castShadow = false;
    this.rightBlock.receiveShadow = true;

    const paperRoughness = this.resolvePaperRoughness(paperOptions);
    this.leftTopUniforms = createPageCurlUniforms(pageWidth, pageHeight);
    this.leftTopUniforms.uSideSign.value = -1;
    this.leftTopUniforms.uGutterHeight.value = 0.015;
    this.leftTopMaterial = createPageCurlMaterial(this.leftTopUniforms, {
      roughness: paperRoughness,
    });
    this.leftTopMaterial.polygonOffset = true;
    this.leftTopMaterial.polygonOffsetFactor = -1;
    this.leftTopMaterial.polygonOffsetUnits = -1;

    this.rightTopUniforms = createPageCurlUniforms(pageWidth, pageHeight);
    this.rightTopUniforms.uSideSign.value = 1;
    this.rightTopUniforms.uGutterHeight.value = 0.015;
    this.rightTopMaterial = createPageCurlMaterial(this.rightTopUniforms, {
      roughness: paperRoughness,
    });
    this.rightTopMaterial.polygonOffset = true;
    this.rightTopMaterial.polygonOffsetFactor = -1;
    this.rightTopMaterial.polygonOffsetUnits = -1;

    this.leftTopPage = new THREE.Mesh(this.leftTopGeometry, this.leftTopMaterial);
    this.leftTopPage.name = 'leftTopPage';
    this.leftTopPage.receiveShadow = true;

    this.rightTopPage = new THREE.Mesh(this.rightTopGeometry, this.rightTopMaterial);
    this.rightTopPage.name = 'rightTopPage';
    this.rightTopPage.receiveShadow = true;

    this.applyPaperOptions(paperOptions);
    this.group.add(this.leftBlock, this.rightBlock, this.leftTopPage, this.rightTopPage);
    this.syncTransforms();
  }

  private resolvePaperRoughness(paperOptions?: PaperMaterialOptions): number {
    if (paperOptions?.roughness !== undefined) return paperOptions.roughness;
    switch (paperOptions?.finish) {
      case 'glossy':
        return 0.28;
      case 'satin':
        return 0.52;
      case 'uncoated':
        return 0.92;
      default:
        return 0.82;
    }
  }

  setDimensions(pageWidth: number, pageHeight: number, boardThickness: number): void {
    this.pageWidth = pageWidth;
    this.pageHeight = pageHeight;
    this.boardThickness = boardThickness;
    this.leftTopUniforms.uPageWidth.value = pageWidth;
    this.leftTopUniforms.uPageHeight.value = pageHeight;
    this.rightTopUniforms.uPageWidth.value = pageWidth;
    this.rightTopUniforms.uPageHeight.value = pageHeight;
    this.syncTransforms();
  }

  updateStacks(
    leftHeight: number,
    rightHeight: number,
    leftSheets: number,
    rightSheets: number,
    showLeftTop: boolean,
    showRightTop: boolean,
  ): void {
    this.leftHeight = Math.max(0, leftHeight);
    this.rightHeight = Math.max(0, rightHeight);

    this.leftEdgeHandle.update(undefined, Math.max(1, leftSheets));
    this.rightEdgeHandle.update(undefined, Math.max(1, rightSheets));

    this.leftTopPage.visible = showLeftTop;
    this.rightTopPage.visible = showRightTop;

    this.syncTransforms();
  }

  setTopPageTextures(leftTex: THREE.Texture | null, rightTex: THREE.Texture | null): void {
    setPageMaps(this.leftTopUniforms, leftTex);
    setPageMaps(this.rightTopUniforms, rightTex);
  }

  setOpenFactor(openFactor: number, singlePageMode = false, overhang = 0): void {
    const h = singlePageMode
      ? 0.006
      : 0.015 * Math.min(1, Math.max(0, openFactor * 1.4));
    this.leftTopUniforms.uGutterHeight.value = h;
    this.rightTopUniforms.uGutterHeight.value = h;
    this.leftEdgeHandle.uniforms.uGutterHeight.value = h;
    this.rightEdgeHandle.uniforms.uGutterHeight.value = h;
    // Let the lower leaves fan out within the boards, anchored at the binding.
    const limit = Math.max(0, Math.min(0.016, overhang * 0.8)) * openFactor;
    const left = Math.min(limit, this.leftHeight * 0.55);
    const right = Math.min(limit, this.rightHeight * 0.55);
    this.leftEdgeHandle.uniforms.uFan.value.set(left / this.pageWidth, left / this.pageHeight);
    this.rightEdgeHandle.uniforms.uFan.value.set(right / this.pageWidth, right / this.pageHeight);
  }

  applyPaperOptions(paperOptions?: PaperMaterialOptions): void {
    const tint = paperOptions?.tint ?? '#fcfaf5';
    const grain = paperOptions?.grainIntensity ?? 0.15;
    const gutterAO = paperOptions?.gutterAOIntensity ?? 0.35;
    const roughness = this.resolvePaperRoughness(paperOptions);

    this.innerBlockMaterial.color.set(tint);
    for (const [uniforms, mat] of [
      [this.leftTopUniforms, this.leftTopMaterial],
      [this.rightTopUniforms, this.rightTopMaterial],
    ] as const) {
      uniforms.uPaperTint.value.set(tint);
      uniforms.uGrainIntensity.value = grain;
      uniforms.uGutterAO.value = gutterAO;
      mat.roughness = roughness;
    }
  }

  applyEdgeOptions(edgeOptions?: PageEdgeOptions): void {
    this.leftEdgeHandle.update(edgeOptions);
    this.rightEdgeHandle.update(edgeOptions);
  }

  getLeftTopY(): number {
    return this.boardThickness + this.leftHeight;
  }

  getRightTopY(): number {
    return this.boardThickness + this.rightHeight;
  }

  private syncTransforms(): void {
    const blockW = Math.max(0.05, this.pageWidth - 0.004);
    const blockH = Math.max(0.05, this.pageHeight - 0.004);

    if (this.leftHeight > 0.0008) {
      this.leftBlock.visible = true;
      this.leftBlock.scale.set(blockW, this.leftHeight, blockH);
      this.leftBlock.position.set(
        -this.pageWidth / 2,
        this.boardThickness + this.leftHeight / 2,
        0,
      );
    } else {
      this.leftBlock.visible = false;
    }

    if (this.rightHeight > 0.0008) {
      this.rightBlock.visible = true;
      this.rightBlock.scale.set(blockW, this.rightHeight, blockH);
      this.rightBlock.position.set(
        this.pageWidth / 2,
        this.boardThickness + this.rightHeight / 2,
        0,
      );
    } else {
      this.rightBlock.visible = false;
    }

    const leftY = this.getLeftTopY() + 0.0012;
    const rightY = this.getRightTopY() + 0.0012;

    this.leftEdgeHandle.uniforms.uBlockHeight.value = Math.max(0.001, this.leftHeight);
    this.rightEdgeHandle.uniforms.uBlockHeight.value = Math.max(0.001, this.rightHeight);

    this.leftTopUniforms.uStackLeftY.value = leftY;
    this.leftTopUniforms.uStackRightY.value = rightY;
    this.rightTopUniforms.uStackLeftY.value = leftY;
    this.rightTopUniforms.uStackRightY.value = rightY;
  }

  dispose(): void {
    this.blockGeometry.dispose();
    this.leftTopGeometry.dispose();
    this.rightTopGeometry.dispose();
    this.leftEdgeHandle.material.dispose();
    this.rightEdgeHandle.material.dispose();
    this.innerBlockMaterial.dispose();
    this.leftTopMaterial.dispose();
    this.rightTopMaterial.dispose();
  }
}
