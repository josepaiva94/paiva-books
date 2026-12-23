import { describe, expect, it } from 'vitest';
import {
  computeCurlFromDrag,
  computeStackHeights,
  evaluatePageCurl,
  evaluatePageNormal,
  shouldCommitFlip,
  smoothstep,
  stepSpringDamper,
  type CurlParams,
} from '../src/renderer/curlMath';

const BASE_PARAMS: CurlParams = {
  pageWidth: 1,
  pageHeight: 1.4,
  spineRotation: 0.9,
  coneAngle: 0.85,
  apexZ: -1.4,
  gutterHeight: 0.025,
  gravitySag: 0.03,
  stiffness: 0.4,
  sideSign: 1,
  stackLeftY: 0.04,
  stackRightY: 0.06,
};

describe('curlMath', () => {
  it('uses the same clamped easing for the paper, boards and contact shadows', () => {
    for (const [low, high] of [[0, 0.55], [0.35, 1], [0.8, 1]] as const) {
      expect(smoothstep(low, high, low - 1)).toBe(0);
      expect(smoothstep(low, high, low + (high - low) / 4)).toBeCloseTo(0.15625);
      expect(smoothstep(low, high, (low + high) / 2)).toBeCloseTo(0.5);
      expect(smoothstep(low, high, high + 1)).toBe(1);
    }
  });

  it('lifts the grabbed corner first and moves it monotonically across the binding', () => {
    for (const sideSign of [1, -1] as const) {
      for (const bias of [-1, -0.5, 0, 0.5, 1]) {
        const grabbedV = bias < 0 ? 1 : 0;
        let lastX = Infinity;
        for (let frame = 0; frame <= 100; frame++) {
          const params = {
            ...BASE_PARAMS, sideSign,
            ...computeCurlFromDrag(frame / 100, bias, 0.45, BASE_PARAMS.pageHeight),
          };
          const tip = evaluatePageCurl(1, grabbedV, params);
          expect(tip.x * sideSign).toBeLessThan(lastX);
          lastX = tip.x * sideSign;
          if (frame === 10 && bias !== 0) {
            expect(tip.y).toBeGreaterThan(evaluatePageCurl(1, 1 - grabbedV, params).y);
          }
        }
      }
    }
  });

  it('raises the paper near the binding and keeps the outer reading area flat', () => {
    const params = {
      ...BASE_PARAMS, ...computeCurlFromDrag(0, 0, 0.45, 1.4),
      stackLeftY: 0, stackRightY: 0,
    };
    expect(evaluatePageCurl(0.16, 0.5, params).y).toBeCloseTo(params.gutterHeight, 4);
    expect(evaluatePageCurl(0.7, 0.5, params).y).toBeLessThan(0.0001);
    expect(evaluatePageCurl(1, 0.5, params).y).toBeCloseTo(0, 6);
  });

  it('anchors the spine edge (u = 0) at x = 0 for all cone angles and apex positions', () => {
    for (const apexZ of [-1.0, -35, 1.0, 35]) {
      for (const coneAngle of [0.35, 0.9, Math.PI / 2]) {
        for (const v of [0, 0.25, 0.5, 0.75, 1]) {
          const p = evaluatePageCurl(0, v, {
            ...BASE_PARAMS,
            apexZ,
            coneAngle,
          });
          expect(Math.abs(p.x)).toBeLessThan(1e-6);
          expect(p.z).toBeCloseTo((0.5 - v) * BASE_PARAMS.pageHeight, 5);
        }
      }
    }
  });

  it('produces flat pages aligned with right/left stacks at progress 0 and 1', () => {
    const startDrag = computeCurlFromDrag(0, 0.7, 0.45, BASE_PARAMS.pageHeight);
    expect(startDrag.coneAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(startDrag.spineRotation).toBe(0);

    const startTip = evaluatePageCurl(1, 0.5, {
      ...BASE_PARAMS,
      ...startDrag,
      gutterHeight: 0,
    });
    expect(startTip.x).toBeCloseTo(1, 4);
    expect(startTip.y).toBeCloseTo(BASE_PARAMS.stackRightY, 4);

    const endDrag = computeCurlFromDrag(1, -0.7, 0.45, BASE_PARAMS.pageHeight);
    expect(endDrag.coneAngle).toBeCloseTo(Math.PI / 2, 5);
    expect(endDrag.spineRotation).toBeCloseTo(Math.PI, 5);

    const endTip = evaluatePageCurl(1, 0.5, {
      ...BASE_PARAMS,
      ...endDrag,
      gutterHeight: 0,
    });
    expect(endTip.x).toBeCloseTo(-1, 4);
    expect(endTip.y).toBeCloseTo(BASE_PARAMS.stackLeftY, 4);
  });

  it('preserves isometric radial distance ||P_c - A|| = R on the cone', () => {
    const params: CurlParams = {
      ...BASE_PARAMS,
      spineRotation: 0,
      coneAngle: 0.7,
      apexZ: -1.3,
      gutterHeight: 0,
      gravitySag: 0,
      stackRightY: 0,
      stackLeftY: 0,
    };

    for (const u of [0.2, 0.6, 1.0]) {
      for (const v of [0.1, 0.5, 0.9]) {
        const p = evaluatePageCurl(u, v, params);
        const xFlat = u * params.pageWidth;
        const zFlat = (0.5 - v) * params.pageHeight;
        const expectedR = Math.hypot(xFlat, zFlat - params.apexZ);
        const actualR = Math.hypot(p.x, p.y, p.z - params.apexZ);
        expect(actualR).toBeCloseTo(expectedR, 5);
      }
    }
  });

  it('evaluates unit-length normals pointing +Y on flat resting pages for both sideSigns', () => {
    const drag = computeCurlFromDrag(0, 0, 0.5, BASE_PARAMS.pageHeight);
    for (const sideSign of [1, -1] as const) {
      const n = evaluatePageNormal(0.5, 0.5, {
        ...BASE_PARAMS,
        ...drag,
        sideSign,
        gutterHeight: 0,
        stackLeftY: 0.05,
        stackRightY: 0.05,
      });
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5);
      expect(n.y).toBeCloseTo(1, 4);
    }
  });

  it('inflects coneAngle across PI/2 and keeps all sheet points above source/target stacks', () => {
    const stackPairs: Array<[number, number]> = [
      [0.09, 0.01],
      [0.01, 0.09],
    ];
    for (const [stackLeftY, stackRightY] of stackPairs) {
      for (const sideSign of [1, -1] as const) {
        const startY = sideSign > 0 ? stackRightY : stackLeftY;
        const endY = sideSign > 0 ? stackLeftY : stackRightY;
        for (const bias of [-1, -0.5, 0, 0.5, 1]) {
          for (let step = 0; step <= 20; step++) {
            const p = step / 20;
            const drag = computeCurlFromDrag(p, bias, 0.45, BASE_PARAMS.pageHeight, 0, 1);
            if (p > 0.01 && p < 0.49) {
              expect(drag.coneAngle).toBeLessThan(Math.PI / 2);
            } else if (p > 0.51 && p < 0.99) {
              expect(drag.coneAngle).toBeGreaterThan(Math.PI / 2);
            }

            for (const u of [0, 0.25, 0.5, 0.75, 1]) {
              for (const v of [0, 0.25, 0.5, 0.75, 1]) {
                const pt = evaluatePageCurl(u, v, {
                  ...BASE_PARAMS,
                  ...drag,
                  sideSign,
                  stackLeftY,
                  stackRightY,
                });
                if (p <= 0.5) {
                  expect(pt.y).toBeGreaterThanOrEqual(startY - 1e-6);
                }
                if (p >= 0.5) {
                  expect(pt.y).toBeGreaterThanOrEqual(endY - 1e-6);
                }
              }
            }
          }
        }
      }
    }
  });

  it('keeps a board flat while letting thinner sheets bend at the same angle of travel', () => {
    const bend = (stiffness: number) => computeCurlFromDrag(0.25, 0.8, stiffness, 1.4);
    expect(bend(1).coneAngle).toBeCloseTo(Math.PI / 2);
    expect(bend(1).spineRotation).toBeCloseTo(Math.PI / 4);
    expect(bend(0.25).curlIntensity).toBeGreaterThan(bend(0.68).curlIntensity);
  });

  it('keeps release travel in sync across slow phones and high-refresh displays', () => {
    const travel = (fps: number) => {
      let spring = { position: 0.18, velocity: 1.6 };
      for (let i = 0; i < fps / 5; i++) spring = stepSpringDamper(spring, 1, 1 / fps, 16, 0.81).state;
      return spring.position;
    };
    for (const fps of [20, 30, 60]) expect(travel(fps)).toBeCloseTo(travel(120), 6);
  });

  it('converges spring-damper smoothly toward target and respects flick velocity', () => {
    let spring = { position: 0.35, velocity: 2.2 };
    for (let i = 0; i < 240; i++) {
      const step = stepSpringDamper(spring, 1, 1 / 60, 12, 0.85);
      spring = step.state;
      if (step.settled) break;
    }
    expect(spring.position).toBeCloseTo(1, 3);
    expect(spring.velocity).toBe(0);

    expect(shouldCommitFlip(0.25, 2.0, 1.4)).toBe(true);
    expect(shouldCommitFlip(0.75, -2.0, 1.4)).toBe(false);
    expect(shouldCommitFlip(0.52, 0, 1.4)).toBe(true);
    expect(shouldCommitFlip(0.48, 0, 1.4)).toBe(false);
  });

  it('clamps stack thickness within [minThickness, maxThickness] and conserves sum', () => {
    const zero = computeStackHeights(0, 0);
    expect(zero.blockThickness).toBe(0);

    const thin = computeStackHeights(2, 1, { minThickness: 0.015, maxThickness: 0.14 });
    expect(thin.blockThickness).toBeCloseTo(0.015, 6);
    expect(thin.leftHeight + thin.rightHeight).toBeCloseTo(thin.blockThickness, 6);

    const thick = computeStackHeights(300, 120, { minThickness: 0.015, maxThickness: 0.14 });
    expect(thick.blockThickness).toBeCloseTo(0.14, 6);
    expect(thick.leftHeight / thick.blockThickness).toBeCloseTo(0.4, 6);
    expect(thick.leftHeight + thick.rightHeight).toBeCloseTo(0.14, 6);
  });

  it('welds asymmetric resting stacks at a continuous C1 spine crease with smooth +Y normals', () => {
    const shared: CurlParams = {
      ...BASE_PARAMS,
      spineRotation: 0,
      coneAngle: Math.PI / 2,
      gutterHeight: 0.015,
      gravitySag: 0,
      stackLeftY: 0.015,
      stackRightY: 0.075,
    };

    const leftSeam = evaluatePageCurl(0, 0.5, { ...shared, sideSign: -1 });
    const rightSeam = evaluatePageCurl(0, 0.5, { ...shared, sideSign: 1 });
    expect(Math.abs(leftSeam.x)).toBeLessThan(1e-6);
    expect(Math.abs(rightSeam.x)).toBeLessThan(1e-6);
    expect(leftSeam.y).toBeCloseTo(0.075, 6);
    expect(rightSeam.y).toBeCloseTo(0.075, 6);

    const leftNormal = evaluatePageNormal(0, 0.5, { ...shared, sideSign: -1 });
    const rightNormal = evaluatePageNormal(0, 0.5, { ...shared, sideSign: 1 });
    expect(leftNormal.y).toBeGreaterThan(0.999);
    expect(rightNormal.y).toBeGreaterThan(0.999);
  });
});
