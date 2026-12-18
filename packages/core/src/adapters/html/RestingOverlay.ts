export interface ScreenPoint2D {
  x: number;
  y: number;
}

/**
 * Solves an 8x8 linear system (Gaussian elimination with partial pivoting) for the
 * 2D projective homography mapping logical rectangle (0,0)-(W,H) to 4 screen corners:
 * [topLeft, topRight, bottomRight, bottomLeft], returning a CSS matrix3d(...) string.
 */
export function computePerspectiveHomography(
  logicalWidth: number,
  logicalHeight: number,
  corners: [ScreenPoint2D, ScreenPoint2D, ScreenPoint2D, ScreenPoint2D],
): string {
  const W = Math.max(1, logicalWidth);
  const H = Math.max(1, logicalHeight);

  const src: Array<[number, number]> = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];

  // Build 8x9 augmented matrix for unknowns [h11, h12, h13, h21, h22, h23, h31, h32]
  const M: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [sx, sy] = src[i]!;
    const { x: dx, y: dy } = corners[i]!;
    M.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
    M.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col]![col]!);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row]![col]!);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }

    if (maxAbs < 1e-10) {
      // Degenerate quad fallback to simple bounding-box translation
      return `translate3d(${corners[0].x.toFixed(2)}px, ${corners[0].y.toFixed(2)}px, 0)`;
    }

    if (pivotRow !== col) {
      const tmp = M[col]!;
      M[col] = M[pivotRow]!;
      M[pivotRow] = tmp;
    }

    const pivot = M[col]![col]!;
    for (let j = col; j <= n; j++) {
      M[col]![j] = M[col]![j]! / pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row]![col]!;
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[row]![j] = M[row]![j]! - factor * M[col]![j]!;
      }
    }
  }

  const h11 = M[0]![8]!;
  const h12 = M[1]![8]!;
  const h13 = M[2]![8]!;
  const h21 = M[3]![8]!;
  const h22 = M[4]![8]!;
  const h23 = M[5]![8]!;
  const h31 = M[6]![8]!;
  const h32 = M[7]![8]!;

  // CSS matrix3d is column-major
  const vals = [
    h11,
    h21,
    0,
    h31,
    h12,
    h22,
    0,
    h32,
    0,
    0,
    1,
    0,
    h13,
    h23,
    0,
    1,
  ].map((v) => (Number.isFinite(v) ? Number(v.toFixed(6)) : 0));

  return `matrix3d(${vals.join(', ')})`;
}
