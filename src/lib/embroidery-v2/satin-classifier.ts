/**
 * Satin auto-classification (M2).
 *
 * Identifies fill regions that are actually long, thin strips and should be
 * stitched as satin columns (zig-zag between two rails) rather than tatami
 * fills. Replaces the manual "draw a rectangle, mark it satin" step that
 * Ink/Stitch users do explicitly with `inkstitch:stitch_type=satin_column`.
 *
 * Algorithm:
 *   1. Compute the polygon's oriented bounding box (PCA on the outer ring
 *      gives a robust principal axis — far more meaningful than the
 *      axis-aligned bbox for diagonal strokes).
 *   2. Reject candidates whose holes are non-empty — satin columns are
 *      simply-connected.
 *   3. Apply width / aspect-ratio gates:
 *        - short dimension in [minWidthMm, maxWidthMm]
 *        - aspect ratio = long / short ≥ minAspectRatio
 *        - shape "fills" its OBB reasonably (area / OBB-area ≥ minFillRatio)
 *          — rules out sharp triangles or comma shapes that happen to be
 *          long but are not actually rail-shaped.
 *   4. For accepted candidates, split the outer ring at the two OBB end
 *      caps. The two resulting subpaths are the satin rails.
 *
 * Returns an updated DesignIR with reclassified regions; rejected
 * candidates pass through unchanged.
 */

import type {
  DesignIR,
  PolygonWithHoles,
  Region,
  Vec2,
} from './ir';
import { defaultSatinParams } from './ir';
import { signedArea } from './geometry';

export interface SatinClassifierOptions {
  /** Minimum short-axis width to consider as a satin (mm). Below this the
   *  column is too narrow for a needle to handle reliably. */
  minWidthMm?: number;
  /** Maximum short-axis width (mm). Above this prefer fills. */
  maxWidthMm?: number;
  /** Required long/short ratio. */
  minAspectRatio?: number;
  /** Required area / OBB-area ratio. Filters out triangles + tapered shapes. */
  minFillRatio?: number;
}

const DEFAULTS: Required<SatinClassifierOptions> = {
  minWidthMm: 0.8,
  maxWidthMm: 8.0,
  minAspectRatio: 4.0,
  minFillRatio: 0.55,
};

export interface SatinClassificationStats {
  considered: number;
  reclassified: number;
  rejectedReasons: Record<string, number>;
}

export function classifySatins(
  ir: DesignIR,
  opts: SatinClassifierOptions = {},
): { ir: DesignIR; stats: SatinClassificationStats } {
  const cfg = { ...DEFAULTS, ...opts };
  const stats: SatinClassificationStats = {
    considered: 0,
    reclassified: 0,
    rejectedReasons: {},
  };
  const reject = (reason: string) => {
    stats.rejectedReasons[reason] = (stats.rejectedReasons[reason] ?? 0) + 1;
  };

  const regions: Region[] = ir.regions.map((r) => {
    if (r.role !== 'fill' || r.geometry.kind !== 'polygon') return r;
    stats.considered++;

    const poly = r.geometry.polygon;
    if (poly.holes.length > 0) {
      reject('has-holes');
      return r;
    }
    if (poly.outer.length < 4) {
      reject('too-few-vertices');
      return r;
    }

    const obb = orientedBoundingBox(poly.outer);
    if (!obb) {
      reject('obb-degenerate');
      return r;
    }

    if (obb.shortLen < cfg.minWidthMm) {
      reject('too-narrow');
      return r;
    }
    if (obb.shortLen > cfg.maxWidthMm) {
      reject('too-wide');
      return r;
    }
    const aspect = obb.longLen / Math.max(obb.shortLen, 1e-9);
    if (aspect < cfg.minAspectRatio) {
      reject('aspect-ratio');
      return r;
    }
    const polyArea = Math.abs(signedArea(poly.outer));
    const obbArea = obb.longLen * obb.shortLen;
    const fillRatio = polyArea / Math.max(obbArea, 1e-9);
    if (fillRatio < cfg.minFillRatio) {
      reject('fill-ratio');
      return r;
    }

    const rails = extractRailsFromOBB(poly.outer, obb);
    if (!rails) {
      reject('rail-split-failed');
      return r;
    }

    stats.reclassified++;
    return {
      ...r,
      role: 'satin',
      geometry: { kind: 'rails', rails: { rails, rungs: [] } },
      params: { kind: 'satin', satin: defaultSatinParams() },
      sourceTag: r.sourceTag ? `${r.sourceTag}+satin-auto` : 'satin-auto',
    } as Region;
  });

  return {
    ir: { ...ir, regions },
    stats,
  };
}

// ─── Oriented bounding box via PCA ────────────────────────────────────────

interface OBB {
  /** Centre of the OBB. */
  center: Vec2;
  /** Unit vector along the long axis. */
  longAxis: Vec2;
  /** Unit vector along the short axis (perpendicular to longAxis). */
  shortAxis: Vec2;
  /** Length along the long axis. */
  longLen: number;
  /** Length along the short axis (= column width for a satin). */
  shortLen: number;
  /** Long-axis coordinate of the "min" end cap. */
  uMin: number;
  uMax: number;
  /** Short-axis coordinate range, kept for diagnostics. */
  vMin: number;
  vMax: number;
}

function orientedBoundingBox(ring: Vec2[]): OBB | null {
  const n = ring.length;
  if (n < 3) return null;

  let cx = 0, cy = 0;
  for (const p of ring) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;

  // Covariance matrix.
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of ring) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;

  // Eigenvalues of [[sxx, sxy], [sxy, syy]].
  const trace = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const disc = Math.max(0, (trace / 2) * (trace / 2) - det);
  const eig1 = trace / 2 + Math.sqrt(disc); // larger
  // The principal eigenvector of the larger eigenvalue:
  let lx: number, ly: number;
  if (Math.abs(sxy) > 1e-12) {
    lx = eig1 - syy;
    ly = sxy;
  } else if (sxx >= syy) {
    lx = 1;
    ly = 0;
  } else {
    lx = 0;
    ly = 1;
  }
  const llen = Math.hypot(lx, ly);
  if (llen < 1e-12) return null;
  lx /= llen;
  ly /= llen;
  const sx = -ly;
  const sy = lx;

  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (const p of ring) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = dx * lx + dy * ly;
    const v = dx * sx + dy * sy;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  const longLen = uMax - uMin;
  const shortLen = vMax - vMin;
  if (longLen < 1e-9 || shortLen < 1e-9) return null;
  // Make sure "long" really is longer than "short".
  if (longLen < shortLen) {
    return {
      center: { x: cx, y: cy },
      longAxis: { x: sx, y: sy },
      shortAxis: { x: lx, y: ly },
      longLen: shortLen,
      shortLen: longLen,
      uMin: vMin,
      uMax: vMax,
      vMin: uMin,
      vMax: uMax,
    };
  }
  return {
    center: { x: cx, y: cy },
    longAxis: { x: lx, y: ly },
    shortAxis: { x: sx, y: sy },
    longLen,
    shortLen,
    uMin,
    uMax,
    vMin,
    vMax,
  };
}

// ─── Rail extraction ──────────────────────────────────────────────────────

/**
 * Given the outer ring and its OBB, find the two vertices nearest the OBB
 * end caps (long-axis extrema) and split the ring into two arcs at those
 * indices. The arcs are the satin rails.
 */
function extractRailsFromOBB(
  ring: Vec2[],
  obb: OBB,
): [Vec2[], Vec2[]] | null {
  const n = ring.length;
  if (n < 4) return null;

  // Project each vertex onto the long axis.
  const u = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const dx = ring[i].x - obb.center.x;
    const dy = ring[i].y - obb.center.y;
    u[i] = dx * obb.longAxis.x + dy * obb.longAxis.y;
  }

  let minIdx = 0, maxIdx = 0;
  for (let i = 1; i < n; i++) {
    if (u[i] < u[minIdx]) minIdx = i;
    if (u[i] > u[maxIdx]) maxIdx = i;
  }
  if (minIdx === maxIdx) return null;

  const railA: Vec2[] = [];
  const railB: Vec2[] = [];
  // Walk from minIdx to maxIdx (inclusive of both end caps) via increasing
  // index → rail A. The remaining arc → rail B (also reversed so both
  // rails are oriented from the same end cap).
  let i = minIdx;
  while (true) {
    railA.push(ring[i]);
    if (i === maxIdx) break;
    i = (i + 1) % n;
  }
  i = minIdx;
  while (true) {
    railB.push(ring[i]);
    if (i === maxIdx) break;
    i = (i - 1 + n) % n;
  }

  // Both rails must contain at least 2 distinct points to be useful.
  if (railA.length < 2 || railB.length < 2) return null;
  return [railA, railB];
}
