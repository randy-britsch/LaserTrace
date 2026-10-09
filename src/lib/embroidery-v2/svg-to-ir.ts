/**
 * SVG → DesignIR adapter (M1).
 *
 * Reads an SVG document (the same SVG produced by the laser pipeline or
 * by an external editor) and emits a DesignIR with topology-correct
 * polygons-with-holes and a basic adjacency graph.
 *
 * What it DOES in M1:
 *   - Parses path `d` attributes via the existing `flattenPath` flattener.
 *   - Maps SVG user units → millimetres using width/height + viewBox.
 *   - Classifies each subpath as closed (→ candidate region polygon) or
 *     open (→ running-stitch polyline).
 *   - Builds the containment tree (donuts, donut-in-donut, ...).
 *   - Builds an approximate adjacency graph between regions.
 *   - Deduplicates colors into a `ThreadAssignment[]` table (no catalog
 *     match yet — that lands in M5).
 *   - Assigns default fill / running params; satin auto-detection comes
 *     in M2.
 *
 * What it DOES NOT do yet:
 *   - Skeleton-based stroke → satin classification (M2).
 *   - Underlay generation, fill routing, path planning (M3+).
 *   - Reading `inkstitch:*` attributes (kept for a later milestone — the
 *     existing handoff path in `src/lib/embroidery.ts` still owns that).
 */

import {
  applySvgTransform,
  parseSvgGeometry,
  extractPathsWithColors,
  orderSatinPathSubpaths,
} from '../processing/stitch-pipeline/svg-parser';
import { flattenPath } from '../processing/svg-path';
import {
  bbox,
  dropClosingPoint,
  isRingClosed,
  signedArea,
  orientRing,
} from './geometry';
import {
  assemblePolygons,
  buildAdjacency,
  type RingInput,
} from './topology';
import {
  defaultFillParams,
  defaultRunningParams,
  emptyRegionGraph,
  defaultSatinParams,
  type DesignIR,
  type Region,
  type ThreadAssignment,
  type Vec2,
} from './ir';

export interface SvgToIrOptions {
  /**
   * Hoop dimensions to record on the IR. The adapter does not enforce that
   * the design fits — that responsibility stays with the planner.
   */
  hoopMm?: { widthMm: number; heightMm: number };
  /**
   * Override the design's physical size. When undefined, the SVG's
   * width/height attributes are used (interpreted as mm).
   */
  physicalSizeMm?: { widthMm: number; heightMm: number };
  /**
   * Tolerance for closing a ring (mm). Subpaths whose endpoints are within
   * this distance are treated as closed.
   */
  closeToleranceMm?: number;
  /**
   * Adjacency vertex-touch tolerance (mm).
   */
  adjacencyToleranceMm?: number;
  /**
   * Path flattening tolerance — passed through to `flattenPath`. Smaller
   * values produce more vertices.
   */
  flattenTolerance?: number;
  /**
   * Pipeline version string recorded on `DesignIR.meta`.
   */
  pipelineVersion?: string;
}

const DEFAULT_OPTS: Required<Omit<SvgToIrOptions, 'hoopMm' | 'physicalSizeMm' | 'pipelineVersion'>> = {
  closeToleranceMm: 0.05,
  adjacencyToleranceMm: 0.5,
  flattenTolerance: 0.25,
};

export function svgToDesignIR(svgContent: string, opts: SvgToIrOptions = {}): DesignIR {
  const cfg = { ...DEFAULT_OPTS, ...opts };
  const geometry = parseSvgGeometry(svgContent);
  const paths = extractPathsWithColors(svgContent);

  // Coordinate mapping: SVG user units → mm.
  const physW = opts.physicalSizeMm?.widthMm ?? geometry.physicalWidth;
  const physH = opts.physicalSizeMm?.heightMm ?? geometry.physicalHeight;
  const sx = physW / Math.max(geometry.viewBoxWidth, 1e-9);
  const sy = physH / Math.max(geometry.viewBoxHeight, 1e-9);
  const offX = geometry.offsetX;
  const offY = geometry.offsetY;

  const toMm = (p: { x: number; y: number }): Vec2 => ({
    x: (p.x - offX) * sx,
    y: (p.y - offY) * sy,
  });

  // ─── 1. Flatten every path into subpaths, in mm. ─────────────────────
  interface Subpath {
    sourceIndex: number;
    sourcePathIndex: number;
    color: string;
    points: Vec2[];
    closed: boolean;
    paintType?: 'fill' | 'stroke';
    authoredSatin: boolean;
    embroideryTextGroup?: string;
    satinSpacing?: number;
    centerWalkUnderlayStitchLength?: number;
  }

  const subpaths: Subpath[] = [];
  let nextIndex = 0;
  for (const [sourcePathIndex, p] of paths.entries()) {
    const flattened = flattenPath(p.d, cfg.flattenTolerance);
    const transformedPolylines = flattened.map((polyline) => polyline.map((point) => (
      p.transform ? applySvgTransform(point, p.transform) : point
    )));
    const polylines = p.embroideryTextElement === 'satin'
      ? orderSatinPathSubpaths(transformedPolylines)
      : transformedPolylines;
    for (const pl of polylines) {
      if (pl.length < 2) continue;
      const points = pl.map(toMm);
      const closed = isRingClosed(points, cfg.closeToleranceMm);
      const cleaned = closed ? dropClosingPoint(points, cfg.closeToleranceMm) : points;
      subpaths.push({
        sourceIndex: nextIndex++,
        sourcePathIndex,
        color: normalizeHex(p.color),
        points: cleaned,
        closed: closed && cleaned.length >= 3,
        paintType: p.paintType === 'fill' || p.paintType === 'stroke' ? p.paintType : undefined,
        authoredSatin: p.embroideryTextElement === 'satin',
        embroideryTextGroup: p.embroideryTextGroup,
        satinSpacing: p.embroiderySatinSpacing,
        centerWalkUnderlayStitchLength: p.embroideryCenterWalkUnderlayStitchLength,
      });
    }
  }

  // ─── 2. Group thread colors. ─────────────────────────────────────────
  const threadIdByColor = new Map<string, string>();
  const threads: ThreadAssignment[] = [];
  function threadIdFor(color: string): string {
    const key = color.toLowerCase();
    const existing = threadIdByColor.get(key);
    if (existing) return existing;
    const id = `t${threads.length}`;
    threadIdByColor.set(key, id);
    threads.push({
      id,
      designColorName: color,
      rgb: hexToRgb(color),
    });
    return id;
  }

  const regions: Region[] = [];

  // ─── 3. Preserve explicitly authored satin rails and rungs. ─────────
  const satinSubsByPath = new Map<number, Subpath[]>();
  for (const s of subpaths) {
    if (!s.authoredSatin) continue;
    const group = satinSubsByPath.get(s.sourcePathIndex) ?? [];
    group.push(s);
    satinSubsByPath.set(s.sourcePathIndex, group);
  }

  const authoredSatinSourceIndices = new Set<number>();
  for (const pathSubs of satinSubsByPath.values()) {
    if (pathSubs.length < 2) continue;
    const [railA, railB] = pathSubs;
    const satin = defaultSatinParams();
    const spacing = pathSubs.find((s) => s.satinSpacing !== undefined)?.satinSpacing;
    if (spacing !== undefined) satin.zigzagSpacing = spacing;
    const centerWalkStitchLength = pathSubs.find(
      (s) => s.centerWalkUnderlayStitchLength !== undefined,
    )?.centerWalkUnderlayStitchLength;
    const underlay = satin.underlay;
    if (centerWalkStitchLength !== undefined && underlay?.centerWalk) {
      satin.underlay = {
        ...underlay,
        centerWalk: { ...underlay.centerWalk, stitchLengthMm: centerWalkStitchLength },
      };
    }

    for (const s of pathSubs) authoredSatinSourceIndices.add(s.sourceIndex);
    regions.push({
      id: `r${railA.sourceIndex}`,
      role: 'satin',
      threadId: threadIdFor(railA.color),
      zOrder: 'mid',
      geometry: {
        kind: 'rails',
        rails: {
          rails: [railA.points, railB.points],
          rungs: pathSubs.slice(2).map((s) => s.points),
        },
      },
      params: { kind: 'satin', satin },
      sourceTag: `svg-satin#${railA.embroideryTextGroup ?? railA.sourcePathIndex}`,
    });
  }

  // ─── 4. Build polygon-with-holes regions from closed subpaths. ───────
  const closedSubs = subpaths.filter(
    (s) => s.closed && !authoredSatinSourceIndices.has(s.sourceIndex),
  );
  // Group closed subpaths by color so containment is computed within each
  // color class. This matches the per-color tracer's intent and avoids
  // false "hole" relationships across different threads.
  const polygonAssemblies: Array<{
    color: string;
    out: ReturnType<typeof assemblePolygons>;
  }> = [];
  const byColor = new Map<string, Subpath[]>();
  for (const s of closedSubs) {
    const arr = byColor.get(s.color) ?? [];
    arr.push(s);
    byColor.set(s.color, arr);
  }
  for (const [color, group] of byColor) {
    const ringInputs: RingInput[] = group.map((g) => {
      // Outer rings → CCW (positive signed area in y-up). Note SVG is y-down,
      // so we keep raw winding here; consumers that care about orientation
      // should normalise via signedArea explicitly.
      const ring = g.points.slice();
      // Force a consistent orientation so signedArea sign is meaningful.
      orientRing(ring, signedArea(ring) >= 0);
      return {
        sourceIndex: g.sourceIndex,
        color: g.color,
        ring,
        paintType: g.paintType,
      };
    });
    polygonAssemblies.push({ color, out: assemblePolygons(ringInputs) });
  }

  const allAssemblies = polygonAssemblies.flatMap((a) => a.out);
  const adjacency = buildAdjacency(allAssemblies, cfg.adjacencyToleranceMm);

  for (const asm of allAssemblies) {
    regions.push({
      id: asm.id,
      role: 'fill',
      threadId: threadIdFor(asm.color),
      zOrder: 'mid',
      geometry: { kind: 'polygon', polygon: asm.polygon },
      params: { kind: 'fill', fill: defaultFillParams(0) },
      sourceTag: `svg-closed#${asm.sourceIndices.join(',')}`,
    });
  }

  // ─── 5. Open subpaths → running-stitch regions. ──────────────────────
  for (const s of subpaths) {
    if (s.closed || authoredSatinSourceIndices.has(s.sourceIndex)) continue;
    regions.push({
      id: `r${s.sourceIndex}`,
      role: 'running',
      threadId: threadIdFor(s.color),
      zOrder: 'detail',
      geometry: { kind: 'polyline', polyline: s.points },
      params: { kind: 'running', running: defaultRunningParams() },
      sourceTag: `svg-open#${s.sourceIndex}`,
    });
  }

  // ─── 6. Topology graph (parent containment). ─────────────────────────
  const topology = emptyRegionGraph();
  topology.adjacency = adjacency;
  for (const r of regions) topology.parent[r.id] = null; // M1: no cross-color containment

  // ─── 7. Hoop and meta. ───────────────────────────────────────────────
  const hoopWidthMm = opts.hoopMm?.widthMm ?? Math.max(physW, 1);
  const hoopHeightMm = opts.hoopMm?.heightMm ?? Math.max(physH, 1);

  // Light bbox sanity check fed back into meta notes (helps debugging
  // coordinate-system mistakes during development).
  const notes: string[] = [];
  if (regions.length > 0) {
    let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
    for (const r of regions) {
      const ring = r.geometry.kind === 'polygon'
        ? r.geometry.polygon.outer
        : r.geometry.kind === 'rails'
          ? r.geometry.rails.rails[0]
          : r.geometry.polyline;
      const b = bbox(ring);
      if (b.minX < gMinX) gMinX = b.minX;
      if (b.minY < gMinY) gMinY = b.minY;
      if (b.maxX > gMaxX) gMaxX = b.maxX;
      if (b.maxY > gMaxY) gMaxY = b.maxY;
    }
    notes.push(`bboxMm=[${gMinX.toFixed(2)},${gMinY.toFixed(2)},${gMaxX.toFixed(2)},${gMaxY.toFixed(2)}]`);
  }

  return {
    schemaVersion: 1,
    units: 'mm',
    hoop: { widthMm: hoopWidthMm, heightMm: hoopHeightMm },
    threads,
    regions,
    topology,
    meta: {
      sourceKind: 'svg',
      pipelineVersion: opts.pipelineVersion ?? 'v2-m1',
      notes,
    },
  };
}

// ─── color helpers ────────────────────────────────────────────────────────

function normalizeHex(color: string): string {
  if (!color) return '#000000';
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1], g = trimmed[2], b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  // rgb(r,g,b) — handle the obvious case; anything else falls back to black.
  const rgb = trimmed.match(/^rgb\s*\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)\s*\)$/i);
  if (rgb) {
    const r = clamp255(parseInt(rgb[1], 10));
    const g = clamp255(parseInt(rgb[2], 10));
    const b = clamp255(parseInt(rgb[3], 10));
    return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  }
  return '#000000';
}

function clamp255(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hex2(n: number): string {
  return n.toString(16).padStart(2, '0');
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex).slice(1);
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}
