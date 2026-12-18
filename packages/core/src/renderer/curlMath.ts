export interface CurlParams {
  pageWidth: number;
  pageHeight: number;
  /** Spine hinge rotation rho in radians [0..PI] */
  spineRotation: number;
  /** Cone half-angle theta in radians (thetaMin..PI/2]; PI/2 = flat */
  coneAngle: number;
  /** Cone apex Z along the spine; |apexZ| > 0.5 * pageHeight */
  apexZ: number;
  /** Upward spine valley arch height in world units */
  gutterHeight: number;
  /** Gravity sag scale [0..0.2] */
  gravitySag: number;
  /** Paper stiffness [0..1] */
  stiffness: number;
  /** +1 for standard right-to-left flip, -1 for mirrored flip */
  sideSign: 1 | -1;
  stackLeftY: number;
  stackRightY: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface DragCurlState {
  spineRotation: number;
  coneAngle: number;
  apexZ: number;
  curlIntensity: number;
}

export interface SpringState {
  position: number;
  velocity: number;
}

export interface StackHeightResult {
  totalSheets: number;
  sheetThickness: number;
  blockThickness: number;
  leftHeight: number;
  rightHeight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function evaluatePageCurl(u: number, v: number, params: CurlParams): Vec3 {
  const uClamped = clamp(u, 0, 1);
  const vClamped = clamp(v, 0, 1);
  const xFlat = uClamped * params.pageWidth;
  const zFlat = (0.5 - vClamped) * params.pageHeight;

  const minApex = 0.65 * params.pageHeight;
  const maxApex = 25 * params.pageHeight;
  const apexSign = params.apexZ < 0 ? -1 : 1;
  const apexZ = apexSign * clamp(Math.abs(params.apexZ), minApex, maxApex);

  const s = apexZ < 0 ? 1 : -1;
  const dz = zFlat - apexZ;
  const R = Math.hypot(xFlat, dz);
  const beta = Math.atan2(xFlat, s * dz);

  const sinT = Math.max(Math.sin(params.coneAngle), 0.008);
  const cosT = Math.cos(params.coneAngle);
  const r = R * sinT;
  const alpha = beta / sinT;

  const xc = r * Math.sin(alpha);
  const yc = r * cosT * (1 - Math.cos(alpha));
  const zc = apexZ + s * R * (cosT * cosT + sinT * sinT * Math.cos(alpha));

  const sGutter = Math.sin(Math.PI * uClamped);
  const yGutter =
    params.gutterHeight * sGutter * sGutter * (1 - 0.55 * uClamped);

  const rho = clamp(params.spineRotation, 0, Math.PI);
  const cosR = Math.cos(rho);
  const sinR = Math.sin(rho);

  const xr = xc * cosR - yc * sinR;
  const yr = xc * sinR + yc * cosR + yGutter * Math.abs(cosR);

  const sag =
    (1 - clamp(params.stiffness, 0, 1)) *
    params.gravitySag *
    uClamped *
    uClamped *
    sinR;

  const startY = params.sideSign > 0 ? params.stackRightY : params.stackLeftY;
  const endY = params.sideSign > 0 ? params.stackLeftY : params.stackRightY;
  const spineY = Math.max(params.stackLeftY, params.stackRightY);
  const t = rho / Math.PI;
  const outerY = lerp(startY, endY, t) + 0.5 * Math.abs(startY - endY) * Math.sin(Math.PI * t);
  const uT = clamp(uClamped / 0.55, 0, 1);
  const uBlend = uT * uT * (3 - 2 * uT);
  const yBase = lerp(spineY, outerY, uBlend);
  const yLocal = Math.max(0, yr - sag);

  return {
    x: params.sideSign * xr,
    y: yBase + yLocal,
    z: zc,
  };
}

export function evaluatePageNormal(u: number, v: number, params: CurlParams): Vec3 {
  const eps = 1e-3;
  const u0 = clamp(u - eps, 0, 1);
  const u1 = clamp(u + eps, 0, 1);
  const v0 = clamp(v - eps, 0, 1);
  const v1 = clamp(v + eps, 0, 1);

  const pu0 = evaluatePageCurl(u0, v, params);
  const pu1 = evaluatePageCurl(u1, v, params);
  const pv0 = evaluatePageCurl(u, v0, params);
  const pv1 = evaluatePageCurl(u, v1, params);

  // Tangent along +u (x+) and +v (z-); T_u x T_v points +y on a flat right-hand page
  const tux = pu1.x - pu0.x;
  const tuy = pu1.y - pu0.y;
  const tuz = pu1.z - pu0.z;

  const tvx = pv1.x - pv0.x;
  const tvy = pv1.y - pv0.y;
  const tvz = pv1.z - pv0.z;

  let nx = tuy * tvz - tuz * tvy;
  let ny = tuz * tvx - tux * tvz;
  let nz = tux * tvy - tuy * tvx;

  if (params.sideSign < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8) {
    return { x: 0, y: 1, z: 0 };
  }
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * Maps normalized flip progress [0..1] and vertical grab bias [-1 (top) .. +1 (bottom)]
 * to isometric conical curl parameters.
 */
export function computeCurlFromDrag(
  progress: number,
  verticalBias: number,
  stiffness: number,
  pageHeight: number,
  settlePulse = 0,
  pageWidth = 1,
): DragCurlState {
  const p = clamp(progress, 0, 1);
  const bias = clamp(verticalBias, -1, 1);
  const stiff = clamp(stiffness, 0, 1);

  const invApexMin = 1 / (25 * pageHeight);
  const invApexMax = 1 / (0.95 * pageHeight);
  const absInv = lerp(invApexMin, invApexMax, Math.abs(bias));
  const absApex = 1 / absInv;
  const apexZ = (bias >= 0 ? -1 : 1) * absApex;

  const rawPhase = Math.sin(2 * Math.PI * p);
  const phaseSign = rawPhase >= 0 ? 1 : -1;
  const baseStrength = Math.pow(Math.abs(rawPhase), 0.75) * (1 - 0.5 * stiff);
  const curlIntensity = clamp(baseStrength + Math.abs(settlePulse), 0, 1);

  const minDz = Math.max(0.25 * pageHeight, absApex - 0.5 * pageHeight);
  const betaMax = Math.atan2(pageWidth, minDz);
  const targetMaxAlpha = Math.max(betaMax + 0.95, 1.45);
  const currentAlpha = lerp(betaMax, targetMaxAlpha, curlIntensity);
  const sinT =
    currentAlpha > 1e-4 ? clamp(betaMax / currentAlpha, 0.015, 1) : 1;
  const delta = Math.acos(sinT);
  const coneAngle = Math.PI / 2 - phaseSign * delta;

  return {
    spineRotation: p * Math.PI,
    coneAngle,
    apexZ,
    curlIntensity,
  };
}

export function stepSpringDamper(
  state: SpringState,
  target: number,
  dt: number,
  frequency = 11.5,
  damping = 0.84,
): { state: SpringState; settled: boolean } {
  const safeDt = clamp(dt, 0, 1 / 30);
  if (safeDt === 0) {
    const settled = Math.abs(target - state.position) < 2e-3 && Math.abs(state.velocity) < 2e-2;
    return { state: { ...state }, settled };
  }

  const accel =
    frequency * frequency * (target - state.position) - 2 * damping * frequency * state.velocity;
  const nextVelocity = state.velocity + accel * safeDt;
  const nextPosition = state.position + nextVelocity * safeDt;

  const settled =
    Math.abs(target - nextPosition) < 2e-3 && Math.abs(nextVelocity) < 2e-2;

  if (settled) {
    return {
      state: { position: target, velocity: 0 },
      settled: true,
    };
  }

  return {
    state: { position: nextPosition, velocity: nextVelocity },
    settled: false,
  };
}

export function shouldCommitFlip(
  progress: number,
  velocity: number,
  flickVelocityThreshold = 1.4,
): boolean {
  if (velocity >= flickVelocityThreshold) return true;
  if (velocity <= -flickVelocityThreshold) return false;
  return progress >= 0.5;
}

export function computeStackHeights(
  totalInteriorSheets: number,
  leftSheets: number,
  options?: {
    minThickness?: number;
    maxThickness?: number;
    sheetThickness?: number;
  },
): StackHeightResult {
  const totalSheets = Math.max(0, Math.floor(totalInteriorSheets));
  const minThickness = options?.minThickness ?? 0.012;
  const maxThickness = options?.maxThickness ?? 0.14;
  const nominalSheet = options?.sheetThickness ?? 0.0022;

  if (totalSheets === 0) {
    return {
      totalSheets: 0,
      sheetThickness: 0,
      blockThickness: 0,
      leftHeight: 0,
      rightHeight: 0,
    };
  }

  const blockThickness = clamp(totalSheets * nominalSheet, minThickness, maxThickness);
  const effectiveSheetThickness = blockThickness / totalSheets;
  const ratio = clamp(leftSheets / totalSheets, 0, 1);

  return {
    totalSheets,
    sheetThickness: effectiveSheetThickness,
    blockThickness,
    leftHeight: ratio * blockThickness,
    rightHeight: (1 - ratio) * blockThickness,
  };
}
