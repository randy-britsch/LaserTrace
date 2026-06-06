/**
 * Topology builder: groups rings into polygons-with-holes and computes
 * adjacency between regions.
 *
 * Algorithm (containment):
 *   1. Sort candidate rings by bounding-box area, descending.
 *   2. For each ring, find the smallest enclosing ring among the already-
 *      processed (larger) ones whose bbox contains it AND whose interior
 *      contains a representative point of the candidate.
 *   3. Nesting depth = depth-of-parent + 1. Even depth → outer ring of a
 *      new polygon. Odd depth → hole on the nearest enclosing outer.
 *
 * This matches SVG even-odd fill semantics and handles arbitrary nesting
 * (donut-in-donut etc.). It does NOT split rings that self-intersect; we
 * assume the input has come from a vector tracer that produces clean
 * non-self-intersecting outlines.
 *
 * Adjacency is approximated with bbox-touch + minimum-vertex-distance
 * heuristic. A precise edge-graph builder would require a planar
 * arrangement (CGAL / martinez); for embroidery layering decisions, this
 * approximation has been good enough in practice.
 */

import type { PolygonWithHoles, Ring, Vec2 } from './ir';
import { bbox, bboxArea, bboxContains, pointInRing, representativePoint, type BBox } from './geometry';

export interface RingInput {
  /** Original index in the source SVG (for stable IDs). */
  sourceIndex: number;
  /** Source path color (hex). */
  color: string;
  /** Ring vertices in mm. Closing point already dropped. */
  ring: Ring;
  /** Optional source role hint from the SVG. */
  paintType?: 'fill' | 'stroke';
}

export interface PolygonAssembly {
  /** Stable id derived from source index + nesting. */
  id: string;
  color: string;
  polygon: PolygonWithHoles;
  /** Source indices of every ring (outer + holes) used to build this polygon. */
  sourceIndices: number[];
}

interface Node {
  input: RingInput;
  bb: BBox;
  bbA: number;
  rep: Vec2;
  depth: number;
  parent: number; // index into nodes, -1 for top-level
}

export function assemblePolygons(rings: RingInput[]): PolygonAssembly[] {
  const nodes: Node[] = rings.map((r) => {
    const bb = bbox(r.ring);
    return {
      input: r,
      bb,
      bbA: bboxArea(bb),
      rep: representativePoint(r.ring),
      depth: 0,
      parent: -1,
    };
  });

  // Process largest first so when we look for a parent for ring i, every
  // candidate parent is already classified.
  const order = nodes
    .map((_, i) => i)
    .sort((a, b) => nodes[b].bbA - nodes[a].bbA);

  for (const i of order) {
    const me = nodes[i];
    let bestParent = -1;
    let bestArea = Infinity;
    for (const j of order) {
      if (j === i) continue;
      const cand = nodes[j];
      if (cand.bbA <= me.bbA) continue; // cand must be larger
      if (!bboxContains(cand.bb, me.bb)) continue;
      if (!pointInRing(me.rep, cand.input.ring)) continue;
      if (cand.bbA < bestArea) {
        bestArea = cand.bbA;
        bestParent = j;
      }
    }
    me.parent = bestParent;
    me.depth = bestParent === -1 ? 0 : nodes[bestParent].depth + 1;
  }

  // Group: outer rings (even depth) own holes (their direct odd-depth children).
  const polygons: PolygonAssembly[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.depth % 2 !== 0) continue; // hole, not an outer
    const holes: Ring[] = [];
    const sourceIndices: number[] = [n.input.sourceIndex];
    for (let k = 0; k < nodes.length; k++) {
      if (nodes[k].parent === i) {
        holes.push(nodes[k].input.ring);
        sourceIndices.push(nodes[k].input.sourceIndex);
      }
    }
    polygons.push({
      id: `r${n.input.sourceIndex}`,
      color: n.input.color,
      polygon: { outer: n.input.ring, holes },
      sourceIndices,
    });
  }
  return polygons;
}

// ─── Adjacency ─────────────────────────────────────────────────────────────

/**
 * Two polygons are considered adjacent if their bboxes overlap (with a
 * small tolerance) and at least one outer-ring vertex of A lies within
 * `tolMm` of any outer-ring vertex of B. This is intentionally permissive:
 * for layering decisions, false positives are cheap; false negatives are
 * what cause visible gaps.
 */
export function buildAdjacency(
  polygons: PolygonAssembly[],
  tolMm: number = 0.5,
): Record<string, string[]> {
  const adj: Record<string, string[]> = {};
  for (const p of polygons) adj[p.id] = [];

  const bboxes = polygons.map((p) => bbox(p.polygon.outer));

  for (let i = 0; i < polygons.length; i++) {
    for (let j = i + 1; j < polygons.length; j++) {
      if (!bboxesOverlap(bboxes[i], bboxes[j], tolMm)) continue;
      if (ringsTouch(polygons[i].polygon.outer, polygons[j].polygon.outer, tolMm)) {
        adj[polygons[i].id].push(polygons[j].id);
        adj[polygons[j].id].push(polygons[i].id);
      }
    }
  }
  return adj;
}

function bboxesOverlap(a: BBox, b: BBox, tol: number): boolean {
  return !(
    a.maxX + tol < b.minX ||
    b.maxX + tol < a.minX ||
    a.maxY + tol < b.minY ||
    b.maxY + tol < a.minY
  );
}

function ringsTouch(a: Ring, b: Ring, tol: number): boolean {
  const tol2 = tol * tol;
  // Quadratic but bounded: typical region rings are < 200 vertices after
  // simplification. Speed up later with a grid index if needed.
  for (const pa of a) {
    for (const pb of b) {
      const dx = pa.x - pb.x;
      const dy = pa.y - pb.y;
      if (dx * dx + dy * dy <= tol2) return true;
    }
  }
  return false;
}
