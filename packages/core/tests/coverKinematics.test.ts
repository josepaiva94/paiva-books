import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BookStateModel } from '../src/engine/BookState';
import { BookRig } from '../src/renderer/BookRig';
import { CoverMesh } from '../src/renderer/CoverMesh';
import { evaluatePageCurl } from '../src/renderer/curlMath';
import { PageStackMesh } from '../src/renderer/PageStackMesh';
import { RibbonMesh } from '../src/renderer/RibbonMesh';
import type { PageCurlUniforms } from '../src/renderer/shaders/pageCurl.glsl';
import type { TurningSheetPool } from '../src/renderer/TurningSheet';

function worldBox(root: THREE.Object3D, object: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
}

describe('CoverMesh & BookRig kinematics', () => {
  const pageWidth = 1;
  const pageHeight = 1.4;
  const blockThickness = 0.08;

  for (const binding of ['hardcover', 'softcover'] as const) {
    for (const direction of ['ltr', 'rtl'] as const) {
      it(`elevates closed front cover strictly above stack without spine overlap (${binding}, ${direction})`, () => {
        const cover = new CoverMesh(pageWidth, pageHeight, { binding });
        cover.setDirection(direction);
        const boardThickness = cover.getBoardThickness();

        const stack = new PageStackMesh(
          pageWidth,
          pageHeight,
          undefined,
          undefined,
          boardThickness,
        );
        const rightSide = direction === 'ltr';
        stack.updateStacks(
          rightSide ? 0 : blockThickness,
          rightSide ? blockThickness : 0,
          rightSide ? 0 : 20,
          rightSide ? 20 : 0,
          false,
          false,
        );

        cover.updateKinematics(0, 'front', blockThickness);

        const frontBoard = cover.group.getObjectByName('frontBoard')!;
        const spine = cover.group.getObjectByName('spine')!;
        const stackBlock = stack.group.getObjectByName(
          rightSide ? 'rightBlock' : 'leftBlock',
        )!;

        const frontBox = worldBox(cover.group, frontBoard);
        const stackBox = worldBox(stack.group, stackBlock);
        const spineBox = worldBox(cover.group, spine);

        expect(frontBox.min.y).toBeGreaterThanOrEqual(stackBox.max.y + 0.001);
        expect(spineBox.max.y).toBeLessThanOrEqual(frontBox.max.y + 0.001);

        if (direction === 'ltr') {
          expect(spineBox.max.x).toBeLessThanOrEqual(0.001);
        } else {
          expect(spineBox.min.x).toBeGreaterThanOrEqual(-0.001);
        }

        cover.dispose();
        stack.dispose();
      });

      it(`elevates closed back cover strictly above stack without spine overlap (${binding}, ${direction})`, () => {
        const cover = new CoverMesh(pageWidth, pageHeight, { binding });
        cover.setDirection(direction);
        const boardThickness = cover.getBoardThickness();

        const stack = new PageStackMesh(
          pageWidth,
          pageHeight,
          undefined,
          undefined,
          boardThickness,
        );
        const leftSide = direction === 'ltr';
        stack.updateStacks(
          leftSide ? blockThickness : 0,
          leftSide ? 0 : blockThickness,
          leftSide ? 20 : 0,
          leftSide ? 0 : 20,
          false,
          false,
        );

        cover.updateKinematics(0, 'back', blockThickness);

        const backBoard = cover.group.getObjectByName('backBoard')!;
        const spine = cover.group.getObjectByName('spine')!;
        const stackBlock = stack.group.getObjectByName(
          leftSide ? 'leftBlock' : 'rightBlock',
        )!;

        const backBox = worldBox(cover.group, backBoard);
        const stackBox = worldBox(stack.group, stackBlock);
        const spineBox = worldBox(cover.group, spine);

        expect(backBox.min.y).toBeGreaterThanOrEqual(stackBox.max.y + 0.001);
        expect(spineBox.max.y).toBeLessThanOrEqual(backBox.max.y + 0.001);

        if (direction === 'ltr') {
          expect(spineBox.min.x).toBeGreaterThanOrEqual(-0.001);
        } else {
          expect(spineBox.max.x).toBeLessThanOrEqual(0.001);
        }

        cover.dispose();
        stack.dispose();
      });

      it(`flattens covers and spine cleanly below board thickness when open (${binding}, ${direction})`, () => {
        const cover = new CoverMesh(pageWidth, pageHeight, { binding });
        cover.setDirection(direction);
        const boardThickness = cover.getBoardThickness();

        cover.updateKinematics(1, 'none', blockThickness);

        const frontBox = worldBox(cover.group, cover.group.getObjectByName('frontBoard')!);
        const backBox = worldBox(cover.group, cover.group.getObjectByName('backBoard')!);
        const spineBox = worldBox(cover.group, cover.group.getObjectByName('spine')!);

        expect(frontBox.max.y).toBeLessThanOrEqual(boardThickness + 1e-4);
        expect(backBox.max.y).toBeLessThanOrEqual(boardThickness + 1e-4);
        expect(spineBox.max.y).toBeLessThanOrEqual(boardThickness + 1e-4);

        cover.dispose();
      });
    }
  }

  it('preserves Page 0 cover artwork across updateMaterials preset switches', () => {
    const state = new BookStateModel({ pageCount: 6, showCover: true, mode: 'double' });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });

    const page0Tex = new THREE.DataTexture(new Uint8Array([220, 40, 40, 255]), 1, 1);
    rig.setPageTexture(0, page0Tex);

    rig.updateMaterials({
      binding: 'softcover',
      cover: { finish: 'glossy', color: '#9f1239' },
      spine: { color: '#881337', rounded: false },
    });

    const frontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
    const materials = frontBoard.material as THREE.Material[];
    const outerMat = materials[3] as THREE.MeshPhysicalMaterial;
    expect(outerMat.map).toBe(page0Tex);

    rig.dispose();
    page0Tex.dispose();
  });

  it('hides TurningSheet for hardcover cover flips, shows it for interior spreads, and curls softcover covers', () => {
    const state = new BookStateModel({ pageCount: 8, showCover: true, mode: 'double' });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });

    const getVisibleSheets = (): THREE.Mesh[] => {
      const meshes: THREE.Mesh[] = [];
      rig.group.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh &&
          obj.customDepthMaterial !== undefined &&
          obj.visible
        ) {
          meshes.push(obj);
        }
      });
      return meshes;
    };

    // Hardcover cover open (spread 0 -> 1): rigid cover rotates without duplicate TurningSheet
    rig.jumpToSpread(1, true);
    rig.update(0.05);
    expect(getVisibleSheets()).toHaveLength(0);

    // Finish cover open animation
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(1);

    // Interior turn (spread 1 -> 2): TurningSheet renders visible curl
    rig.jumpToSpread(2, true);
    rig.update(0.05);
    expect(getVisibleSheets()).toHaveLength(1);

    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(2);

    // Switch to softcover and test cover flip (spread 0 -> 1)
    rig.updateMaterials({ binding: 'softcover' });
    rig.jumpToSpread(0, false);

    const frontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
    expect(frontBoard.visible).toBe(true);

    rig.jumpToSpread(1, true);
    rig.update(0.05);
    expect(getVisibleSheets()).toHaveLength(1);
    expect(frontBoard.visible).toBe(false);

    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(1);
    expect(frontBoard.visible).toBe(true);

    rig.dispose();
  });

  it('prevents hardcover opening hinge from dipping into the page stack and flips leftTopPage winding', () => {
    for (const direction of ['ltr', 'rtl'] as const) {
      const cover = new CoverMesh(pageWidth, pageHeight, { binding: 'hardcover' });
      cover.setDirection(direction);
      const boardThickness = cover.getBoardThickness();

      const stack = new PageStackMesh(
        pageWidth,
        pageHeight,
        undefined,
        undefined,
        boardThickness,
      );
      const rightSide = direction === 'ltr';
      stack.updateStacks(
        rightSide ? 0 : blockThickness,
        rightSide ? blockThickness : 0,
        rightSide ? 0 : 20,
        rightSide ? 20 : 0,
        false,
        false,
      );
      const stackBlock = stack.group.getObjectByName(
        rightSide ? 'rightBlock' : 'leftBlock',
      )!;
      const stackBox = worldBox(stack.group, stackBlock);
      const frontBoard = cover.group.getObjectByName('frontBoard')!;

      for (const f of [0, 0.05, 0.15, 0.35, 0.5]) {
        cover.updateKinematics(f, 'front', blockThickness);
        const frontBox = worldBox(cover.group, frontBoard);
        if (f <= 0.35) {
          // Spine corner x stays clear of stack block interior when f > 0, and board min.y clears stack at rest
          const overlapsX = frontBox.min.x < stackBox.max.x && frontBox.max.x > stackBox.min.x;
          if (f === 0) {
            expect(frontBox.min.y).toBeGreaterThanOrEqual(stackBox.max.y + 0.001);
          } else if (overlapsX) {
            expect(frontBox.min.y).toBeGreaterThanOrEqual(stackBox.max.y - 0.001);
          }
        } else {
          // Once past 90 degrees (f >= 0.5), board stays strictly on outer destination side
          if (direction === 'ltr') {
            expect(frontBox.max.x).toBeLessThanOrEqual(stackBox.min.x + 1e-4);
          } else {
            expect(frontBox.min.x).toBeGreaterThanOrEqual(stackBox.max.x - 1e-4);
          }
        }
      }

      const leftTop = stack.group.getObjectByName('leftTopPage') as THREE.Mesh;
      const rightTop = stack.group.getObjectByName('rightTopPage') as THREE.Mesh;
      const leftIdx = leftTop.geometry.getIndex()!;
      const rightIdx = rightTop.geometry.getIndex()!;
      expect(leftIdx.getX(1)).toBe(rightIdx.getX(2));
      expect(leftIdx.getX(2)).toBe(rightIdx.getX(1));

      cover.dispose();
      stack.dispose();
    }
  });

  it('queues rapid multi-flips sequentially and supports smooth mid-turn reversal', () => {
    const state = new BookStateModel({ pageCount: 10, showCover: true, mode: 'double' });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });

    rig.jumpToSpread(1, false);
    expect(rig.getTargetSpreadIndex()).toBe(1);

    // Rapid forward double-click: 1 -> 2 then immediately 2 -> 3
    rig.jumpToSpread(2, true);
    rig.update(0.05);
    rig.jumpToSpread(3, true);
    expect(rig.getTargetSpreadIndex()).toBe(3);

    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(3);

    // Mid-flip reversal: start 3 -> 4, reverse back to 3 mid-flight without spawning duplicate sheets
    rig.jumpToSpread(4, true);
    rig.update(0.06);
    rig.jumpToSpread(3, true);
    expect(rig.getTargetSpreadIndex()).toBe(3);

    const getVisibleSheets = (): number => {
      let count = 0;
      rig.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.customDepthMaterial !== undefined && obj.visible) {
          count += 1;
        }
      });
      return count;
    };
    rig.update(0.016);
    expect(getVisibleSheets()).toBe(1);

    for (let i = 0; i < 180; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(3);

    rig.dispose();
  });

  it('clears foil metalness for dynamic cover art while preserving explicit cover textures', () => {
    const foilMask = document.createElement('canvas');
    const explicitTex = document.createElement('canvas');
    const dynTex = new THREE.DataTexture(new Uint8Array([240, 235, 225, 255]), 1, 1);

    const dynamicCover = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: { finish: 'leather', color: '#2c1810', foilMaskMap: foilMask },
    });
    const dynamicFront = dynamicCover.group.getObjectByName('frontBoard') as THREE.Mesh;
    const dynamicMat = (dynamicFront.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
    expect(dynamicMat.metalnessMap).not.toBeNull();
    expect(dynamicMat.metalness).toBeGreaterThanOrEqual(0.8);

    dynamicCover.setCoverArtworkTexture('front', dynTex);
    expect(dynamicMat.map).toBe(dynTex);
    expect(dynamicMat.metalnessMap).toBeNull();
    expect(dynamicMat.metalness).toBeLessThan(0.1);

    const explicitCover = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: { finish: 'leather', frontTexture: explicitTex, foilMaskMap: foilMask },
    });
    const explicitFront = explicitCover.group.getObjectByName('frontBoard') as THREE.Mesh;
    const explicitMat = (explicitFront.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
    explicitCover.setCoverArtworkTexture('front', dynTex);
    expect(explicitMat.map).not.toBe(dynTex);
    expect(explicitMat.metalnessMap).not.toBeNull();
    expect(explicitMat.metalness).toBeGreaterThanOrEqual(0.8);

    dynamicCover.dispose();
    explicitCover.dispose();
    dynTex.dispose();
  });

  it('syncs softcover cover-side shader PBR properties immediately without deadband overlap', () => {
    const state = new BookStateModel({ pageCount: 8, showCover: true, mode: 'double' });
    const rig = new BookRig(state, 1 / 1.4, {
      binding: 'softcover',
      cover: { finish: 'glossy', color: '#9f1239' },
      paper: { finish: 'matte', tint: '#fcfaf5' },
    });

    const frontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
    const sheetPool = (rig as unknown as { sheetPool: TurningSheetPool }).sheetPool;

    // Frame 0 of cover open (0 -> 1): frontBoard hides immediately and TurningSheet adopts glossy cover PBR
    rig.jumpToSpread(1, true);
    expect(frontBoard.visible).toBe(false);
    const openTurn = sheetPool.getActiveTurns()[0]!;
    const openMat = openTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial;
    expect(openTurn.sheet.mesh.visible).toBe(true);
    expect(openTurn.sheet.uniforms.uCoverFace.value).toBe(1);
    expect(openMat.roughness).toBeCloseTo(0.16, 4);
    expect(openMat.clearcoat).toBeCloseTo(0.85, 4);

    for (let i = 0; i < 150; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(1);
    expect(frontBoard.visible).toBe(true);

    // Closing turn (1 -> 0): cover is on back side (uCoverFace = -1)
    rig.jumpToSpread(0, true);
    expect(frontBoard.visible).toBe(false);
    const closeTurn = sheetPool.getActiveTurns()[0]!;
    expect(closeTurn.sheet.uniforms.uCoverFace.value).toBe(-1);
    expect((closeTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial).clearcoat).toBeCloseTo(0.85, 4);

    for (let i = 0; i < 150; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(0);
    expect(frontBoard.visible).toBe(true);

    // Interior turn restores paper finish (uCoverFace = 0, clearcoat = 0)
    rig.jumpToSpread(1, false);
    rig.jumpToSpread(2, true);
    const innerTurn = sheetPool.getActiveTurns()[0]!;
    const innerMat = innerTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial;
    expect(innerTurn.sheet.uniforms.uCoverFace.value).toBe(0);
    expect(innerMat.clearcoat).toBe(0);
    expect(innerMat.roughness).toBeCloseTo(0.82, 4);

    rig.dispose();
  });

  it('maintains seamless zero-gap handoff between frontInnerPage and leftTopPage during hardcover open and close', () => {
    const state = new BookStateModel({ pageCount: 8, showCover: true, mode: 'double' });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });
    const page1Tex = new THREE.DataTexture(new Uint8Array([250, 248, 242, 255]), 1, 1);
    rig.setPageTexture(1, page1Tex);

    const frontInnerPage = rig.group.getObjectByName('frontInnerPage') as THREE.Mesh;
    const leftTopPage = rig.group.getObjectByName('leftTopPage') as THREE.Mesh;
    expect(frontInnerPage.visible).toBe(false);
    expect(leftTopPage.visible).toBe(false);

    // Open front cover (0 -> 1): XOR visibility must hold on every frame with openFactor > 0.2
    rig.jumpToSpread(1, true);
    let sawInnerDuringOpen = false;
    for (let i = 0; i < 90; i++) {
      rig.update(1 / 60);
      const openFactor = (rig as unknown as { continuousSpread: number }).continuousSpread;
      if (frontInnerPage.visible) {
        sawInnerDuringOpen = true;
      }
      if (openFactor > 0.2) {
        expect(frontInnerPage.visible !== leftTopPage.visible).toBe(true);
      }
    }
    expect(sawInnerDuringOpen).toBe(true);
    expect(state.getSpreadInfo().spreadIndex).toBe(1);
    expect(frontInnerPage.visible).toBe(false);
    expect(leftTopPage.visible).toBe(true);

    // Close front cover (1 -> 0): XOR visibility must hold while openFactor > 0.2
    rig.jumpToSpread(0, true);
    let sawInnerDuringClose = false;
    for (let i = 0; i < 90; i++) {
      rig.update(1 / 60);
      const openFactor = (rig as unknown as { continuousSpread: number }).continuousSpread;
      if (frontInnerPage.visible) {
        sawInnerDuringClose = true;
      }
      if (openFactor > 0.2) {
        expect(frontInnerPage.visible !== leftTopPage.visible).toBe(true);
      }
    }
    expect(sawInnerDuringClose).toBe(true);
    expect(state.getSpreadInfo().spreadIndex).toBe(0);
    expect(frontInnerPage.visible).toBe(false);
    expect(leftTopPage.visible).toBe(false);

    rig.dispose();
    page1Tex.dispose();
  });

  it('prevents open board/spine coplanarity, uses neutral inner spine faces, and layers ribbon strictly between pages and turning sheets', () => {
    for (const spineRounded of [true, false]) {
      const cover = new CoverMesh(pageWidth, pageHeight, {
        binding: spineRounded ? 'hardcover' : 'softcover',
        spine: { rounded: spineRounded },
      });
      cover.updateKinematics(1, 'none', blockThickness);
      const boardThickness = cover.getBoardThickness();

      const frontBox = worldBox(cover.group, cover.group.getObjectByName('frontBoard')!);
      const backBox = worldBox(cover.group, cover.group.getObjectByName('backBoard')!);
      const spineBox = worldBox(cover.group, cover.group.getObjectByName('spine')!);

      // Non-coplanar boards across x = 0 and spine cleanly tucked inside Z and (0, boardThickness)
      expect(frontBox.max.x).toBeLessThan(backBox.min.x);
      expect(spineBox.min.y).toBeGreaterThan(0);
      expect(spineBox.max.y).toBeLessThan(boardThickness);
      expect(spineBox.max.z).toBeLessThan(frontBox.max.z);
      expect(spineBox.min.z).toBeGreaterThan(frontBox.min.z);

      cover.dispose();
    }

    const stack = new PageStackMesh(
      pageWidth,
      pageHeight,
      { tint: '#fcfaf5' },
      { style: 'gilded', color: '#d4af37' },
      0.014,
    );
    stack.updateStacks(0.02, 0.08, 5, 20, true, true);

    const leftBlock = stack.group.getObjectByName('leftBlock') as THREE.Mesh;
    const rightBlock = stack.group.getObjectByName('rightBlock') as THREE.Mesh;
    const leftMats = leftBlock.material as THREE.Material[];
    const rightMats = rightBlock.material as THREE.Material[];
    // +X is index 0 (leftBlock spine side); -X is index 1 (rightBlock spine side)
    expect(leftMats[0]).not.toBe(leftMats[1]);
    expect(rightMats[1]).not.toBe(rightMats[0]);
    expect(leftMats[0]).toBe(rightMats[1]);

    const leftTopUniforms = (stack as unknown as { leftTopUniforms: PageCurlUniforms }).leftTopUniforms;
    const rightTopUniforms = (stack as unknown as { rightTopUniforms: PageCurlUniforms }).rightTopUniforms;
    expect(leftTopUniforms.uStackLeftY.value).toBeCloseTo(rightTopUniforms.uStackLeftY.value, 6);
    expect(leftTopUniforms.uStackRightY.value).toBeCloseTo(rightTopUniforms.uStackRightY.value, 6);

    const topY = Math.max(stack.getLeftTopY(), stack.getRightTopY());
    const ribbon = new RibbonMesh(pageWidth, pageHeight, { enabled: true });
    ribbon.update(1 / 60, topY, 1);

    const centerSample = evaluatePageCurl(0.05, 0.5, {
      pageWidth,
      pageHeight,
      spineRotation: 0,
      coneAngle: Math.PI / 2,
      apexZ: -25 * pageHeight,
      gutterHeight: leftTopUniforms.uGutterHeight.value,
      gravitySag: 0,
      stiffness: 0.45,
      sideSign: 1,
      stackLeftY: leftTopUniforms.uStackLeftY.value,
      stackRightY: leftTopUniforms.uStackRightY.value,
    });
    expect(ribbon.group.position.y).toBeGreaterThan(centerSample.y);
    expect(ribbon.group.position.y).toBeLessThan(topY + 0.0048);

    stack.dispose();
    ribbon.dispose();
  });

  it('leaves zero stray block or resting page on the right while closing the back cover', () => {
    for (const pageCount of [6, 8]) {
      for (const binding of ['hardcover', 'softcover'] as const) {
        const state = new BookStateModel({ pageCount, showCover: true, mode: 'double' });
        const rig = new BookRig(state, 1 / 1.4, { binding });
        const rightBlock = rig.group.getObjectByName('rightBlock') as THREE.Mesh;
        const rightTopPage = rig.group.getObjectByName('rightTopPage') as THREE.Mesh;

        const lastSpread = state.getTotalSpreads() - 1;
        const lastOpenSpread = lastSpread - 1;

        rig.jumpToSpread(lastOpenSpread, false);
        expect(rightBlock.visible).toBe(false);
        expect(rightTopPage.visible).toBe(true);

        rig.jumpToSpread(lastSpread, true);
        for (let i = 0; i < 90; i++) {
          rig.update(1 / 60);
          expect(rightBlock.visible).toBe(false);
          expect(rightTopPage.visible).toBe(false);
        }

        expect(state.getSpreadInfo().spreadIndex).toBe(lastSpread);
        expect(rightBlock.visible).toBe(false);
        expect(rightTopPage.visible).toBe(false);

        rig.dispose();
      }
    }
  });
});
