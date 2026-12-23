export interface CurlParams {
  pageWidth: number;
  pageHeight: number;
  /** Spine hinge rotation rho in radians [0..PI] */
  spineRotation: number;
  /** Cone angle in radians. A flat sheet is PI/2, the bend reverses on landing. */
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

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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

  // Concentrate the arch near the binding, with horizontal tangents at both ends.
  const outer = 1 - uClamped;
  const sGutter = Math.sin(Math.PI * outer * outer * outer * outer);
  const yGutter = params.gutterHeight * sGutter ** 4;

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
  const uBlend = smoothstep(0, 0.55, uClamped);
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
  const apexZ = (bias >= 0 ? 1 : -1) * absApex;

  // Bend at the grabbed corner first. A smooth signed curvature across the
  // vertical avoids pulling the tip back across the spine during inflection.
  const phase = Math.sin(2 * Math.PI * p);
  // Keep the full range of flexibility, including a flat board at stiffness 1.
  const bend = phase * Math.sqrt(1 - stiff);
  const betaMax = Math.atan2(pageWidth, absApex - 0.5 * pageHeight);
  const curvature = bend * (1 + settlePulse);
  const coneAngle = Math.PI / 2 - Math.atan(1.5 * curvature / Math.max(betaMax, 1e-4));

  return {
    spineRotation: p * Math.PI - 0.46 * bend,
    coneAngle,
    apexZ,
    curlIntensity: clamp(Math.abs(curvature), 0, 1),
  };
}

export function stepSpringDamper(
  state: SpringState,
  target: number,
  dt: number,
  frequency = 11.5,
  damping = 0.84,
): { state: SpringState; settled: boolean } {
  // Integrate the same elapsed time on 30, 60 and 120 Hz displays. Short
  // substeps also keep a stiff spring stable after a slow frame.
  const elapsed = clamp(dt, 0, 0.05);
  const steps = Math.max(1, Math.ceil(elapsed * 120));
  const h = elapsed / steps;
  let { position, velocity } = state;
  for (let i = 0; i < steps; i++) {
    velocity += h * (frequency * frequency * (target - position) - 2 * damping * frequency * velocity);
    position += h * velocity;
  }
  const settled = Math.abs(target - position) < 2e-3 && Math.abs(velocity) < 2e-2;
  return { state: settled ? { position: target, velocity: 0 } : { position, velocity }, settled };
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
