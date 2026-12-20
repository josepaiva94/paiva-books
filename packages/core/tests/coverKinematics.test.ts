import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LIGHTING_PRESETS, resolveTheme } from '../src/branding/themeDefaults';
import { BookStateModel } from '../src/engine/BookState';
import { BookRig } from '../src/renderer/BookRig';
import { CameraRig } from '../src/renderer/CameraRig';
import { CoverMesh } from '../src/renderer/CoverMesh';
import { evaluatePageCurl } from '../src/renderer/curlMath';
import { LightingRig } from '../src/renderer/LightingRig';
import { PageStackMesh } from '../src/renderer/PageStackMesh';
import { createCoverFinishTextures, createDeskSurfaceTexture } from '../src/renderer/ProceduralMaps';
import { RibbonMesh } from '../src/renderer/RibbonMesh';
import type { PageCurlUniforms } from '../src/renderer/shaders/pageCurl.glsl';
import type { TurningSheetPool } from '../src/renderer/TurningSheet';

function worldBox(root: THREE.Object3D, object: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(object);
}

function getPageFan(rig: BookRig, side: 'left' | 'right'): THREE.Vector2 {
  const block = rig.group.getObjectByName(`${side}Block`) as THREE.Mesh;
  const edge = (block.material as THREE.Material[])[side === 'right' ? 0 : 1]!;
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' } as Parameters<
    typeof edge.onBeforeCompile
  >[0];
  edge.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader.uniforms.uFan!.value as THREE.Vector2;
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
          expect(frontBox.min.x - spineBox.max.x).toBeGreaterThanOrEqual(0);
          expect(frontBox.min.x - spineBox.max.x).toBeLessThan(0.0002);
        } else {
          expect(spineBox.min.x).toBeGreaterThanOrEqual(-0.001);
          expect(spineBox.min.x - frontBox.max.x).toBeGreaterThanOrEqual(0);
          expect(spineBox.min.x - frontBox.max.x).toBeLessThan(0.0002);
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
          expect(spineBox.min.x - backBox.max.x).toBeGreaterThanOrEqual(0);
          expect(spineBox.min.x - backBox.max.x).toBeLessThan(0.0002);
        } else {
          expect(spineBox.max.x).toBeLessThanOrEqual(0.001);
          expect(backBox.min.x - spineBox.max.x).toBeGreaterThanOrEqual(0);
          expect(backBox.min.x - spineBox.max.x).toBeLessThan(0.0002);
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

  it('does not inherit cover.foilMaskMap onto the spine unless spine.foilMaskMap is explicitly provided', () => {
    const coverFoil = document.createElement('canvas');
    coverFoil.width = 4;
    coverFoil.height = 4;
    const spineFoil = document.createElement('canvas');
    spineFoil.width = 4;
    spineFoil.height = 4;

    const coverOnly = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: {
        finish: 'leather',
        color: '#2c1810',
        foilMaskMap: coverFoil,
        foilColor: '#d4af37',
      },
      spine: { color: '#2c1810', rounded: true, foilColor: '#d4af37' },
    });
    const spineOnlyMesh = coverOnly.group.getObjectByName('spine') as THREE.Mesh;
    const spineOnlyMat = spineOnlyMesh.material as THREE.MeshPhysicalMaterial;
    expect(spineOnlyMat.metalnessMap).toBeNull();
    expect(spineOnlyMat.map).toBeNull();
    expect(spineOnlyMat.metalness).toBeLessThan(0.5);

    const withExplicitSpineFoil = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: {
        finish: 'leather',
        color: '#2c1810',
        foilMaskMap: coverFoil,
        foilColor: '#d4af37',
      },
      spine: {
        color: '#2c1810',
        rounded: true,
        foilMaskMap: spineFoil,
        foilColor: '#d4af37',
      },
    });
    const explicitSpineMesh = withExplicitSpineFoil.group.getObjectByName('spine') as THREE.Mesh;
    const explicitSpineMat = explicitSpineMesh.material as THREE.MeshPhysicalMaterial;
    expect(explicitSpineMat.metalnessMap).not.toBeNull();
    expect(explicitSpineMat.metalness).toBeGreaterThanOrEqual(0.8);

    coverOnly.dispose();
    withExplicitSpineFoil.dispose();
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

  it.each(['ltr', 'rtl'] as const)('uses only the visible half of the single-page arc in %s', direction => {
    const state = new BookStateModel({ pageCount: 8, mode: 'single', direction });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });
    const pool = (rig as unknown as { sheetPool: TurningSheetPool }).sheetPool;
    const pull = (way: 'forward' | 'backward', p: number) => {
      expect(rig.beginDrag(way, 'bottom-right')).toBe(true);
      rig.updateDrag(p, 0.8, 0);
      rig.update(1 / 60);
      const turn = pool.getActiveTurns()[0]!;
      expect(turn.spring.position).toBe(p);
      return turn.sheet.uniforms;
    };
    const board = pull('forward', 0.7);
    expect(board.uConeAngle.value).toBeCloseTo(Math.PI / 2);
    expect(Math.cos(board.uSpineRotation.value)).toBeCloseTo(0.3);
    expect(board.uGutterHeight.value).toBe(0);
    rig.jumpToSpread(1, false);
    const sheet = pull('forward', 0.7);
    expect(sheet.uConeAngle.value).toBeLessThan(Math.PI / 2);
    expect(sheet.uSpineRotation.value).toBeLessThan(Math.PI / 2);
    const angle = sheet.uSpineRotation.value;
    rig.jumpToSpread(2, false);
    const returning = pull('backward', 0.3);
    expect(returning.uSpineRotation.value).toBeCloseTo(Math.PI - angle);
    rig.releaseDrag(0);
    for (let i = 0; i < 60; i++) rig.update(1 / 60);
    expect(state.getCurrentPage()).toBe(2);
    rig.updateMaterials({ binding: 'softcover', boardFlexibility: 0.55 });
    rig.jumpToSpread(0, false);
    const wrap = pull('forward', 0.5);
    expect(wrap.uStiffness.value).toBeCloseTo(0.45);
    expect(wrap.uConeAngle.value).toBeLessThan(Math.PI / 2);
    rig.dispose();
  });

  it('returns a cancelled drag to its original spread even beyond the midpoint', () => {
    const state = new BookStateModel({ pageCount: 8, initialPage: 1 });
    const rig = new BookRig(state);
    expect(rig.beginDrag('forward', 'bottom-right')).toBe(true);
    rig.updateDrag(0.8, 0.85, 2.5);
    rig.cancelDrag();
    expect(rig.getTargetSpreadIndex()).toBe(1);
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(state.getCurrentPage()).toBe(1);
    expect(rig.isDragging()).toBe(false);
    rig.dispose();
  });

  it('cancels stale turns when the layout changes and disposes without settling', () => {
    const state = new BookStateModel({ pageCount: 14, initialPage: 3 });
    const onFlipEnd = vi.fn();
    const onSpreadSettled = vi.fn();
    const rig = new BookRig(state, 0.75, {}, {}, { onFlipEnd, onSpreadSettled });
    rig.jumpToSpread(4, true);
    expect(rig.isFlipping()).toBe(true);
    state.setMode('single');
    rig.syncStateConfiguration();
    expect(rig.isFlipping()).toBe(false);
    expect(rig.getTargetSpreadIndex()).toBe(3);
    expect(onFlipEnd).toHaveBeenCalledTimes(2);
    expect(onFlipEnd).toHaveBeenCalledWith(expect.objectContaining({ completed: false, currentPage: 3 }));
    expect(rig.beginDrag('forward', 'bottom-right')).toBe(true);
    rig.dispose();
    expect(onFlipEnd).toHaveBeenCalledTimes(2);
    expect(onSpreadSettled).not.toHaveBeenCalled();
  });

  it('fits a fully raised sheet above the toolbar and keeps its fore-edge within the board', () => {
    const state = new BookStateModel({ pageCount: 20, initialPage: 3 });
    const rig = new BookRig(state, 1 / pageHeight, { boardOverhang: 0.022 });
    const camera = new CameraRig();
    const metrics = rig.getFramingMetrics();
    camera.setViewport(1360, 790);
    camera.setStageInset({ bottom: 76 });
    camera.update(0, metrics, true);
    for (const z of [-pageHeight / 2, pageHeight / 2]) {
      const tip = new THREE.Vector3(0, pageWidth + metrics.bookThickness, z).project(camera.camera);
      const screenY = (1 - tip.y) * 790 / 2;
      expect(screenY).toBeGreaterThan(0);
      expect(screenY).toBeLessThan(790 - 76);
    }
    const fan = getPageFan(rig, 'right');
    expect(fan.x).toBeGreaterThan(0);
    expect(fan.x * pageWidth).toBeLessThan(metrics.boardOverhang);
    expect(fan.y * pageHeight).toBeCloseTo(fan.x * pageWidth);
    rig.jumpToSpread(0, false);
    expect(fan.length()).toBe(0);
    rig.dispose();
  });

  it.each(['ltr', 'rtl'] as const)('tucks both ends of a single-page book under the covers in %s', direction => {
    const state = new BookStateModel({ pageCount: 6, showCover: true, mode: 'single', direction });
    const rig = new BookRig(state, 1 / pageHeight, { boardOverhang: 0.012 });
    const fan = getPageFan(rig, direction === 'ltr' ? 'right' : 'left');
    expect(fan.length()).toBe(0);
    rig.jumpToSpread(1, false);
    expect(fan.length()).toBeGreaterThan(0);
    rig.jumpToSpread(5, false);
    expect(fan.length()).toBe(0);
    rig.dispose();
  });

  it('grounds only the resting boards and releases both contact shadow resources', () => {
    const state = new BookStateModel({ pageCount: 8, showCover: true });
    const rig = new BookRig(state);
    const lights = new LightingRig(resolveTheme({ preset: 'light' }));
    const mesh = lights.group.getObjectByName('bookContactShadow') as THREE.Mesh<
      THREE.PlaneGeometry, THREE.ShaderMaterial
    >;
    const geometryDispose = vi.spyOn(mesh.geometry, 'dispose');
    const materialDispose = vi.spyOn(mesh.material, 'dispose');
    const weights = () => {
      lights.updateContactShadow(rig.getFramingMetrics());
      return mesh.material.uniforms.weight!.value.toArray();
    };
    expect(weights()).toEqual([0, 1]);
    rig.jumpToSpread(1, false);
    expect(weights()).toEqual([1, 1]);
    rig.jumpToSpread(4, false);
    expect(weights()).toEqual([1, 0]);
    state.setDirection('rtl');
    rig.syncStateConfiguration();
    expect(weights()).toEqual([0, 1]);
    lights.applyTheme(resolveTheme({ lighting: { castShadows: false } }));
    expect(mesh.visible).toBe(false);
    lights.dispose();
    expect(materialDispose).toHaveBeenCalledOnce();
    expect(geometryDispose).toHaveBeenCalledOnce();
    rig.dispose();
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
    const frontOuterMat = (frontBoard.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
    const sheetPool = (rig as unknown as { sheetPool: TurningSheetPool }).sheetPool;

    // Frame 0 of cover open (0 -> 1): frontBoard hides immediately and TurningSheet matches frontOuterMat PBR
    rig.jumpToSpread(1, true);
    expect(frontBoard.visible).toBe(false);
    const openTurn = sheetPool.getActiveTurns()[0]!;
    const openMat = openTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial;
    expect(openTurn.sheet.mesh.visible).toBe(true);
    expect(openTurn.sheet.uniforms.uCoverFace.value).toBe(1);
    expect(openTurn.sheet.uniforms.uPaperRoughness.value).toBeCloseTo(0.82, 4);
    expect(openMat.roughness).toBeCloseTo(frontOuterMat.roughness, 4);
    expect(openMat.clearcoat).toBeCloseTo(frontOuterMat.clearcoat, 4);
    expect(openMat.clearcoatRoughness).toBeCloseTo(frontOuterMat.clearcoatRoughness, 4);
    expect(openMat.specularIntensity).toBeCloseTo(frontOuterMat.specularIntensity, 4);
    expect(openMat.metalness).toBeCloseTo(frontOuterMat.metalness, 4);

    for (let i = 0; i < 150; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(1);
    expect(frontBoard.visible).toBe(true);

    // Closing turn (1 -> 0): cover is on back side (uCoverFace = -1)
    rig.jumpToSpread(0, true);
    expect(frontBoard.visible).toBe(false);
    const closeTurn = sheetPool.getActiveTurns()[0]!;
    const closeMat = closeTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial;
    expect(closeTurn.sheet.uniforms.uCoverFace.value).toBe(-1);
    expect(closeTurn.sheet.uniforms.uPaperRoughness.value).toBeCloseTo(0.82, 4);
    expect(closeMat.roughness).toBeCloseTo(frontOuterMat.roughness, 4);
    expect(closeMat.clearcoat).toBeCloseTo(frontOuterMat.clearcoat, 4);
    expect(closeMat.clearcoatRoughness).toBeCloseTo(frontOuterMat.clearcoatRoughness, 4);
    expect(closeMat.specularIntensity).toBeCloseTo(frontOuterMat.specularIntensity, 4);

    for (let i = 0; i < 150; i++) rig.update(1 / 60);
    expect(state.getSpreadInfo().spreadIndex).toBe(0);
    expect(frontBoard.visible).toBe(true);

    // Interior turn restores paper finish (uCoverFace = 0, clearcoat = 0, specularIntensity = 0.25)
    rig.jumpToSpread(1, false);
    rig.jumpToSpread(2, true);
    const innerTurn = sheetPool.getActiveTurns()[0]!;
    const innerMat = innerTurn.sheet.mesh.material as THREE.MeshPhysicalMaterial;
    expect(innerTurn.sheet.uniforms.uCoverFace.value).toBe(0);
    expect(innerMat.clearcoat).toBe(0);
    expect(innerMat.clearcoatRoughness).toBeCloseTo(0.5, 4);
    expect(innerMat.specularIntensity).toBeCloseTo(0.25, 4);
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

  it('bounds clearcoatRoughness and specularIntensity across every cover finish preset', () => {
    for (const preset of ['glossy', 'leather', 'linen', 'matte', 'custom'] as const) {
      const finish = createCoverFinishTextures(preset);
      expect(finish.clearcoatRoughness).toBeGreaterThanOrEqual(0.3);
      expect(finish.specularIntensity).toBeLessThanOrEqual(0.5);
      finish.dispose();
    }
  });

  it('keeps the slate grain subtle and preserves the desk tint and opacity', () => {
    const data = new Uint8ClampedArray(512 * 512 * 4);
    for (let i = 0; i < data.length; i += 4) data.set([80, 100, 120, 255], i);
    const ctx = {
      fillRect: vi.fn(),
      getImageData: () => ({ data }),
      putImageData: vi.fn(),
    };
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    try {
      const desk = createDeskSurfaceTexture('slate', '#506478')!;
      expect(ctx).toHaveProperty('fillStyle', '#506478');
      expect(ctx.putImageData).toHaveBeenCalledOnce();
      expect(desk.wrapS).toBe(THREE.RepeatWrapping);
      expect(desk.wrapT).toBe(THREE.RepeatWrapping);
      const tones = new Set<number>();
      for (let i = 0; i < data.length; i += 4) {
        tones.add(data[i + 1]!);
        if (data[i + 3] !== 255 || data[i]! >= data[i + 1]! || data[i + 1]! >= data[i + 2]!) {
          throw new Error('Stone grain must preserve the tint and alpha channel');
        }
      }
      expect(tones.size).toBeGreaterThan(10);
      expect(Math.min(...tones)).toBeGreaterThanOrEqual(89);
      expect(Math.max(...tones)).toBeLessThanOrEqual(111);
      desk.dispose();
    } finally {
      spy.mockRestore();
    }
  });

  it.each([0, 0.38])('retains a custom linen weave strength of %s under printed artwork', normalScale => {
    const cover = new CoverMesh(pageWidth, pageHeight, { cover: { finish: 'linen', normalScale } });
    const artwork = new THREE.Texture();
    const front = cover.group.getObjectByName('frontBoard') as THREE.Mesh;
    const mat = (front.material as THREE.MeshPhysicalMaterial[])[3]!;
    cover.setCoverArtworkTexture('front', artwork);
    expect(mat.normalScale.toArray()).toEqual([normalScale, normalScale]);
    cover.setCoverArtworkTexture('front', null);
    expect(mat.normalScale.toArray()).toEqual([normalScale, normalScale]);
    artwork.dispose();
    cover.dispose();
  });

  it('softens procedural cover maps for dynamic artwork while preserving user-explicit maps', () => {
    const dynTex = new THREE.DataTexture(new Uint8Array([240, 235, 225, 255]), 1, 1);

    const dynamicCover = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: { finish: 'leather', color: '#2c1810' },
    });
    const dynamicFront = dynamicCover.group.getObjectByName('frontBoard') as THREE.Mesh;
    const dynamicMat = (dynamicFront.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
    expect(dynamicMat.roughnessMap).not.toBeNull();
    expect(dynamicMat.normalScale.x).toBeCloseTo(0.65, 4);

    dynamicCover.setCoverArtworkTexture('front', dynTex);
    expect(dynamicMat.roughnessMap).toBeNull();
    expect(dynamicMat.normalScale.x).toBeCloseTo(0.16, 4);

    const explicitNormal = document.createElement('canvas');
    const explicitRoughness = document.createElement('canvas');
    const explicitCover = new CoverMesh(pageWidth, pageHeight, {
      binding: 'hardcover',
      cover: {
        finish: 'leather',
        normalMap: explicitNormal,
        roughnessMap: explicitRoughness,
        normalScale: 0.72,
      },
    });
    const explicitFront = explicitCover.group.getObjectByName('frontBoard') as THREE.Mesh;
    const explicitMat = (explicitFront.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
    explicitCover.setCoverArtworkTexture('front', dynTex);
    expect(explicitMat.roughnessMap).not.toBeNull();
    expect(explicitMat.normalScale.x).toBeCloseTo(0.72, 4);

    dynamicCover.dispose();
    explicitCover.dispose();
    dynTex.dispose();
  });

  it('keeps cover diffuse irradiance symmetric and non-collapsing across 0 to 88 degree tilt for all lighting presets', () => {
    for (const presetName of Object.keys(LIGHTING_PRESETS) as Array<keyof typeof LIGHTING_PRESETS>) {
      const resolved = resolveTheme({ lighting: presetName });
      const rig = new LightingRig(resolved);

      let ambientIrradiance = 0;
      const dirLights: Array<{ dir: THREE.Vector3; intensity: number; color: THREE.Color }> = [];
      rig.group.traverse((obj) => {
        if (obj instanceof THREE.AmbientLight) {
          ambientIrradiance += obj.intensity;
        } else if (obj instanceof THREE.DirectionalLight) {
          dirLights.push({
            dir: obj.position.clone().normalize(),
            intensity: obj.intensity,
            color: obj.color.clone(),
          });
        }
      });

      const computeIrradiance = (normalX: number, normalY: number): number => {
        const normal = new THREE.Vector3(normalX, normalY, 0).normalize();
        let total = ambientIrradiance;
        for (const light of dirLights) {
          total += Math.max(0, normal.dot(light.dir)) * light.intensity;
        }
        return total;
      };

      const flatIrradiance = computeIrradiance(0, 1);
      const tilt88Rad = (88 * Math.PI) / 180;
      const front88 = computeIrradiance(-Math.sin(tilt88Rad), Math.cos(tilt88Rad));
      const back88 = computeIrradiance(Math.sin(tilt88Rad), Math.cos(tilt88Rad));

      expect(front88).toBeGreaterThanOrEqual(flatIrradiance * 0.55);
      expect(back88).toBeGreaterThanOrEqual(flatIrradiance * 0.55);
      expect(Math.abs(front88 - back88) / flatIrradiance).toBeLessThan(0.15);

      // Verify chromatically consistent key vs fill light temperatures (no cool-blue vs warm-amber split)
      const keyColor = new THREE.Color(resolved.lighting.keyLightColor);
      const fillColor = new THREE.Color(resolved.lighting.fillLightColor);
      const keyChroma = keyColor.b - keyColor.r;
      const fillChroma = fillColor.b - fillColor.r;
      expect(Math.abs(keyChroma - fillChroma)).toBeLessThan(0.05);
      expect(Math.abs(keyColor.r - fillColor.r)).toBeLessThan(0.08);
      expect(Math.abs(keyColor.b - fillColor.b)).toBeLessThan(0.05);

      rig.dispose();
    }
  });

  it('hides inactive cover board and stack block in single-page mode for LTR and RTL and restores in double mode', () => {
    for (const direction of ['ltr', 'rtl'] as const) {
      const state = new BookStateModel({ pageCount: 6, showCover: true, mode: 'double', direction });
      const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });

      const frontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
      const leftBlock = rig.group.getObjectByName('leftBlock') as THREE.Mesh;
      const rightBlock = rig.group.getObjectByName('rightBlock') as THREE.Mesh;

      state.setMode('single');
      rig.syncStateConfiguration();

      expect(frontBoard.visible).toBe(false);
      if (direction === 'ltr') {
        expect(leftBlock.visible).toBe(false);
        expect(rightBlock.visible).toBe(true);
      } else {
        expect(leftBlock.visible).toBe(true);
        expect(rightBlock.visible).toBe(false);
      }

      state.setMode('double');
      rig.syncStateConfiguration();
      expect(frontBoard.visible).toBe(true);

      rig.dispose();
    }
  });

  it('anchors RibbonMesh at top headband (-pageHeight/2) and updates visibility via setBookmarkState', () => {
    const ribbon = new RibbonMesh(pageWidth, pageHeight, { enabled: false, color: '#b91c1c' });
    expect(ribbon.group.visible).toBe(false);

    ribbon.setBookmarkState(2, [1, 2]);
    ribbon.update(1 / 60, 0.05, 1);
    expect(ribbon.group.visible).toBe(true);
    expect(ribbon.group.position.z).toBeCloseTo(-pageHeight * 0.5, 5);
    expect(ribbon.group.position.y).toBeCloseTo(0.053, 4);

    ribbon.setBookmarkState(null, [1, 2]);
    expect(ribbon.group.visible).toBe(false);

    ribbon.dispose();
  });

  it('supports foilColor albedo compositing, inside-front bookplate endpapers, clearTextures, and getSideOverlayMetrics', () => {
    const canvasStub = {
      fillStyle: '',
      strokeStyle: '',
      globalAlpha: 1,
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4).fill(255),
      }),
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => canvasStub);

    try {
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = 4;
      maskCanvas.height = 4;

      const cover = new CoverMesh(pageWidth, pageHeight, {
        binding: 'hardcover',
        cover: {
          color: '#1e293b',
          foilColor: '#d4af37',
          foilMaskMap: maskCanvas,
        },
      });

      const frontBoard = cover.group.getObjectByName('frontBoard') as THREE.Mesh;
      const frontOuterMat = (frontBoard.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
      expect(frontOuterMat.map).not.toBeNull();
      expect(frontOuterMat.metalness).toBeGreaterThanOrEqual(0.82);

      cover.setBookplate({ enabled: true, placement: 'inside-front', title: 'Ex Libris' });
      const frontInnerMat = (frontBoard.material as THREE.Material[])[2] as THREE.MeshStandardMaterial;
      expect(frontInnerMat.map).not.toBeNull();
      cover.dispose();

      const state = new BookStateModel({ pageCount: 6, showCover: true, direction: 'ltr' });
      const rig = new BookRig(state, 1 / 1.4, { binding: 'hardcover' });
      const closedRight = rig.getSideOverlayMetrics('right');
      expect(closedRight.halfH).toBeGreaterThan(pageHeight * 0.5);
      expect(closedRight.maxX - closedRight.minX).toBeGreaterThan(pageWidth);

      const pageTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      rig.setPageTexture(0, pageTex);
      const rigFrontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
      const rigFrontMat = (rigFrontBoard.material as THREE.Material[])[3] as THREE.MeshPhysicalMaterial;
      expect(rigFrontMat.map).toBe(pageTex);

      rig.clearTextures();
      expect(rigFrontMat.map).toBeNull();

      rig.jumpToSpread(1, false);
      const openLeft = rig.getSideOverlayMetrics('left');
      expect(openLeft.halfH).toBeCloseTo(pageHeight * 0.5, 5);
      expect(openLeft.maxX).toBe(0);
      expect(openLeft.minX).toBe(-pageWidth);

      pageTex.dispose();
      rig.dispose();
    } finally {
      getCtxSpy.mockRestore();
    }
  });

  it('disables hover peel on closed softcover, settles interior hover peel cleanly, and clears on updateMaterials', () => {
    const state = new BookStateModel({ pageCount: 6, showCover: true, direction: 'ltr' });
    const rig = new BookRig(state, 1 / 1.4, { binding: 'softcover' });
    const tex0 = new THREE.DataTexture(new Uint8Array([255, 240, 220, 255]), 1, 1);
    const tex2 = new THREE.DataTexture(new Uint8Array([240, 245, 255, 255]), 1, 1);
    const tex3 = new THREE.DataTexture(new Uint8Array([230, 250, 235, 255]), 1, 1);
    rig.setPageTexture(0, tex0);
    rig.setPageTexture(2, tex2);
    rig.setPageTexture(3, tex3);

    // Closed softcover must not activate hover peel
    rig.setHoverPeel('forward', 'top-right');
    expect(rig.isAnimating()).toBe(false);
    rig.update(1 / 60);
    const frontBoard = rig.group.getObjectByName('frontBoard') as THREE.Mesh;
    expect(frontBoard.visible).toBe(true);
    const pool = (rig as unknown as { sheetPool: TurningSheetPool }).sheetPool;
    expect(pool.getVisibleHoverPeel()).toBeNull();

    // Interior open spread activates subtle hover peel (<= 0.02) and settles so isAnimating becomes false
    rig.jumpToSpread(1, false);
    rig.setHoverPeel('forward', 'top-right');
    expect(rig.isAnimating()).toBe(true);
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 60);
    }
    expect(rig.isAnimating()).toBe(false);
    expect(pool.getVisibleHoverPeel()).toEqual({ direction: 'forward', toSpread: 2 });
    const hoverProgress =
      (pool as unknown as { hoverState?: { progress: number } | null }).hoverState?.progress ?? 0;
    expect(hoverProgress).toBeGreaterThan(0.005);
    expect(hoverProgress).toBeLessThanOrEqual(0.02);

    // updateMaterials clears active hover peel immediately
    rig.updateMaterials({ binding: 'hardcover' });
    expect(pool.getVisibleHoverPeel()).toBeNull();
    expect(rig.isAnimating()).toBe(false);

    // Easing out after setHoverPeel(null) settles cleanly back to idle
    rig.setHoverPeel('forward', 'bottom-right');
    for (let i = 0; i < 30; i++) rig.update(1 / 60);
    expect(pool.getVisibleHoverPeel()).not.toBeNull();
    rig.setHoverPeel(null);
    for (let i = 0; i < 120; i++) rig.update(1 / 60);
    expect(pool.getVisibleHoverPeel()).toBeNull();
    expect(rig.isAnimating()).toBe(false);

    tex0.dispose();
    tex2.dispose();
    tex3.dispose();
    rig.dispose();
  });

  it('keeps RibbonMesh flat above pageHeight + 0.008 and hides interior ribbon and marbled endpapers on single-page closed covers', () => {
    const ribbon = new RibbonMesh(pageWidth, pageHeight, { enabled: true });
    const mesh = ribbon.group.children[0] as THREE.Mesh;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;

    let checkedFlat = 0;
    let checkedDraped = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z <= pageHeight + 0.008) {
        expect(y).toBeCloseTo(0, 5);
        checkedFlat++;
      } else if (z > pageHeight + 0.025) {
        expect(y).toBeLessThan(0);
        checkedDraped++;
      }
    }
    expect(checkedFlat).toBeGreaterThan(0);
    expect(checkedDraped).toBeGreaterThan(0);
    ribbon.dispose();

    const state = new BookStateModel({
      pageCount: 6,
      showCover: true,
      mode: 'single',
      direction: 'ltr',
    });
    const rig = new BookRig(state, 1 / 1.4, {
      binding: 'hardcover',
      ribbonBookmark: { enabled: true, color: '#991b1b' },
    });
    const backBoard = rig.group.getObjectByName('backBoard') as THREE.Mesh;
    const mats = backBoard.material as THREE.Material[];
    const rigRibbon = (rig as unknown as { ribbonMesh: RibbonMesh }).ribbonMesh;

    // With no bookmark set, ribbon is hidden everywhere (closed front cover & interior pages)
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('hidden');
    expect(rigRibbon.group.visible).toBe(false);
    expect(mats[2]).toBe(mats[0]);

    rig.jumpToSpread(2, false);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('hidden');
    expect(rigRibbon.group.visible).toBe(false);
    expect(mats[2]).not.toBe(mats[0]);

    // Bookmarking the active page (2) shows full ribbon ('placed') inside LTR inner margin
    rig.setBookmarkedPage(2);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('placed');
    expect(rigRibbon.group.visible).toBe(true);
    expect(rigRibbon.group.position.x - rigRibbon.getWorldWidth() * 0.5).toBeGreaterThan(0);

    // RTL single-page mirrors placed ribbon cleanly inside [-pageWidth, 0]
    state.setDirection('rtl');
    rig.syncStateConfiguration();
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('placed');
    expect(rigRibbon.group.visible).toBe(true);
    expect(rigRibbon.group.position.x + rigRibbon.getWorldWidth() * 0.5).toBeLessThan(0);

    // Double-page mode on spread containing page 2 centers full ribbon at x === 0
    state.setMode('double');
    state.setDirection('ltr');
    rig.syncStateConfiguration();
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('placed');
    expect(rigRibbon.group.position.x).toBe(0);

    // Flipping to another double-page spread (spread 2 = pages 3-4) switches ribbon to peeking tail on left stack
    rig.jumpToSpread(2, false);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('peeking');
    expect(rigRibbon.isPeeking()).toBe(true);
    expect(rigRibbon.group.position.z).toBeCloseTo(pageHeight * 0.5, 5);
    expect(rigRibbon.group.position.x).toBeLessThan(0);

    // Returning to closed cover while bookmarked shows only peeking tail on the closed stack
    rig.jumpToSpread(0, false);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('peeking');
    expect(rigRibbon.isPeeking()).toBe(true);

    // Single-page closed front/back covers while bookmarked keep outer cover border + peeking tail
    state.setMode('single');
    rig.syncStateConfiguration();
    rig.jumpToSpread(0, false);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('peeking');
    expect(mats[2]).toBe(mats[0]);

    rig.jumpToSpread(5, false);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('peeking');
    expect(mats[2]).toBe(mats[0]);

    // Clearing the bookmark hides the ribbon completely
    rig.setBookmarkedPage(null);
    rig.update(1 / 60);
    expect(rigRibbon.getDisplayMode()).toBe('hidden');
    expect(rigRibbon.group.visible).toBe(false);

    rig.dispose();
  });

  it('applies smooth closed-cavity occlusion to occluded interior endpapers across bindings and directions', () => {
    for (const binding of ['softcover', 'hardcover'] as const) {
      for (const direction of ['ltr', 'rtl'] as const) {
        const endpaperColor = binding === 'softcover' ? '#fff1f2' : '#f3ead8';
        const cover = new CoverMesh(pageWidth, pageHeight, {
          binding,
          endpapers: {
            front: { pattern: 'solid', color: endpaperColor },
            back: { pattern: 'solid', color: endpaperColor },
          },
        });
        cover.setDirection(direction);

        const frontBoard = cover.group.getObjectByName('frontBoard') as THREE.Mesh;
        const backBoard = cover.group.getObjectByName('backBoard') as THREE.Mesh;
        const frontEndpaperMat = (frontBoard.material as THREE.Material[])[2] as THREE.MeshStandardMaterial;
        const backEndpaperMat = (backBoard.material as THREE.Material[])[2] as THREE.MeshStandardMaterial;

        const expectedBase = new THREE.Color(endpaperColor);

        // Closed on front cover: backBoard +Y endpaper lip is shadowed, frontEndpaperMat stays unoccluded
        cover.updateKinematics(0, 'front', 0.012);
        expect(backEndpaperMat.color.r).toBeLessThan(0.05);
        expect(backEndpaperMat.color.g).toBeLessThan(0.05);
        expect(backEndpaperMat.color.b).toBeLessThan(0.05);
        expect(backEndpaperMat.envMapIntensity).toBeCloseTo(0.02, 5);
        expect(frontEndpaperMat.color.r).toBeCloseTo(expectedBase.r, 5);
        expect(frontEndpaperMat.envMapIntensity).toBe(1);

        // Switching materials while still closed preserves cavity occlusion immediately
        cover.applyMaterials({ binding });
        const defaultBase = new THREE.Color('#efe9dc');
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r * 0.02, 5);
        expect(backEndpaperMat.color.r).toBeLessThan(0.05);
        expect(backEndpaperMat.envMapIntensity).toBeCloseTo(0.02, 5);

        // Updating bookplate while closed preserves cavity occlusion as well
        cover.setBookplate({ enabled: true, placement: 'inside-back', title: 'Ex Libris' });
        expect(backEndpaperMat.color.r).toBeLessThan(0.05);
        expect(backEndpaperMat.envMapIntensity).toBeCloseTo(0.02, 5);

        // Opening smoothly transitions cavityAO (openFactor = 0.175 -> smoothstep(0, 0.35, 0.175) = 0.5 -> AO = 0.51)
        cover.updateKinematics(0.175, 'front', 0.012);
        expect(backEndpaperMat.envMapIntensity).toBeGreaterThan(0.3);
        expect(backEndpaperMat.envMapIntensity).toBeLessThan(0.7);
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r * backEndpaperMat.envMapIntensity, 5);

        // Fully past ramp (openFactor = 0.35) and flat open restore full endpaper brightness
        cover.updateKinematics(0.35, 'front', 0.012);
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r, 5);
        expect(backEndpaperMat.color.g).toBeCloseTo(defaultBase.g, 5);
        expect(backEndpaperMat.color.b).toBeCloseTo(defaultBase.b, 5);
        expect(backEndpaperMat.envMapIntensity).toBe(1);

        cover.updateKinematics(1, 'none', 0.012);
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r, 5);
        expect(backEndpaperMat.envMapIntensity).toBe(1);

        // Closed on back cover: symmetrically occludes frontEndpaperMat while keeping backEndpaperMat bright
        cover.updateKinematics(0, 'back', 0.012);
        expect(frontEndpaperMat.color.r).toBeLessThan(0.05);
        expect(frontEndpaperMat.color.g).toBeLessThan(0.05);
        expect(frontEndpaperMat.color.b).toBeLessThan(0.05);
        expect(frontEndpaperMat.envMapIntensity).toBeCloseTo(0.02, 5);
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r, 5);
        expect(backEndpaperMat.envMapIntensity).toBe(1);

        // Single-page mode immediately restores full endpaper brightness
        cover.setSinglePageMode(true);
        expect(frontEndpaperMat.color.r).toBeCloseTo(defaultBase.r, 5);
        expect(frontEndpaperMat.envMapIntensity).toBe(1);
        expect(backEndpaperMat.color.r).toBeCloseTo(defaultBase.r, 5);
        expect(backEndpaperMat.envMapIntensity).toBe(1);

        // Textured endpaper path (#ffffff base tint occluded cleanly when closed and restored when open)
        cover.setSinglePageMode(false);
        cover.setBookplate(undefined);
        const texCanvas = document.createElement('canvas');
        texCanvas.width = 4;
        texCanvas.height = 4;
        cover.applyMaterials({
          binding,
          endpapers: {
            front: { image: texCanvas },
            back: { image: texCanvas },
          },
        });
        cover.updateKinematics(0, 'front', 0.012);
        expect(backEndpaperMat.map).not.toBeNull();
        expect(backEndpaperMat.color.r).toBeCloseTo(0.02, 5);
        expect(backEndpaperMat.envMapIntensity).toBeCloseTo(0.02, 5);
        expect(frontEndpaperMat.color.r).toBeCloseTo(1, 5);

        cover.updateKinematics(1, 'none', 0.012);
        expect(backEndpaperMat.color.r).toBeCloseTo(1, 5);
        expect(backEndpaperMat.envMapIntensity).toBe(1);

        cover.dispose();
      }
    }
  });
});
