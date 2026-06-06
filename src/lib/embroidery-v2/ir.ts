/**
 * Embroidery v2 — Intermediate Representation (IR)
 *
 * The DesignIR is the structured contract between the SVG-ingestion stage
 * and the stitch-plan generators. It is the explicit replacement for the
 * old approach of treating raw SVG paths as both visual and fabrication
 * intermediates.
 *
 * Design principles:
 *   1. Embroidery-only. The laser pipeline never consumes this IR; it keeps
 *      reading SVG directly. SVG remains the canonical handoff between the
 *      shared front half (preprocess + vectorize) and the divergent back
 *      halves (laser vs embroidery).
 *   2. Topology-aware. Polygons-with-holes are first-class. Adjacency and
 *      containment are explicit so layering and push compensation can be
 *      computed.
 *   3. Semantic, not visual. Each region declares its fabrication role
 *      (fill, satin column, running stitch, text, suppress) — exactly the
 *      same axis Ink/Stitch's `inkstitch:stitch_type` attribute encodes.
 *   4. Units are millimetres throughout. No pixels in the IR.
 *
 * NOTE: This file contains types only. Generators and the SVG → IR adapter
 * land in later milestones. Importing this module has no runtime effect.
 */

// ─── Geometry primitives ───────────────────────────────────────────────────

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * A polyline / open path in millimetres, used for running stitches and
 * skeleton centerlines.
 */
export type Polyline = Vec2[];

/**
 * A closed ring of points (last point implicitly connects to the first).
 * No two consecutive points should be identical. Counter-clockwise winding
 * for outer rings, clockwise for hole rings (matches GeoJSON / shapely).
 */
export type Ring = Vec2[];

/**
 * A polygon possibly containing holes. The outer ring delimits the region;
 * each inner ring is a hole. Used for fill regions.
 */
export interface PolygonWithHoles {
  outer: Ring;
  holes: Ring[];
}

/**
 * Rails-and-rungs description of a satin column (matches Ink/Stitch's
 * SatinColumn data model).
 *
 *   - Two rails are the long parallel paths the satin walks between.
 *   - Rungs (cross-strokes) optionally divide the satin into sections,
 *     each of which gets equal stitch counts on both rails. Rungs are how
 *     the user (or auto-rung-inserter) controls stitch direction around
 *     curves and corners.
 */
export interface RailsAndRungs {
  rails: [Polyline, Polyline];
  rungs: Polyline[];
}

// ─── Stitch parameters ─────────────────────────────────────────────────────

export interface FillParams {
  /** Tatami row spacing (mm). Smaller = denser. Typical: 0.35 – 0.5 mm. */
  rowSpacing: number;
  /** Maximum needle-to-needle distance along a row (mm). Typical: 2.5 – 3.5. */
  maxStitchLength: number;
  /** Stagger cycle length for diagonal needle-penetration pattern. */
  staggers: number;
  /** Fill angle in radians, measured CCW from +X. */
  angle: number;
  /** Pull compensation per side (mm). */
  pullCompensationMm: [number, number];
  /** Whether to compute travel paths inside the shape so they get covered. */
  underpath: boolean;
  /** How many overlapping passes (e.g. 2 perpendicular passes for dense cartoon fills). */
  passes: number;
  /** Adaptive running-stitch tolerance for travel + outline traversal. */
  runningStitchToleranceMm: number;
  /** Underlay configuration for this fill (none / edge-walk / zigzag / both). */
  underlay: UnderlayPlan | null;
  /** Variant chooses the row-routing strategy. */
  variant: FillVariant;
}

export type FillVariant =
  | 'tatami' // straight rows (default)
  | 'contour' // spiral-inward parallel offsets
  | 'guided' // rows follow a user-provided guide path
  | 'circular' // concentric rings around a centroid
  | 'meander' // serpentine space-filling
  | 'gradient'; // linear-gradient density variation

export interface SatinParams {
  /** Peak-to-peak distance between zig-zags (mm). Typical: 0.3 – 0.5. */
  zigzagSpacing: number;
  /** Maximum stitch length before the rail is split into multiple needle penetrations. */
  maxStitchLengthMm: number | null;
  /** Asymmetric pull compensation (left, right) in mm. */
  pullCompensationMm: [number, number];
  /** Asymmetric pull compensation as a percentage of column width. */
  pullCompensationPct: [number, number];
  /** Inset for short stitches on tight inside curves (fraction 0..0.5). */
  shortStitchInset: number[];
  /** Distance below which short-stitch inset kicks in (mm). */
  shortStitchDistanceMm: number;
  /** How long stitches are split when they exceed maxStitchLengthMm. */
  splitMethod: 'default' | 'simple' | 'staggered';
  /** Underlay configuration. Center-walk + contour is "German underlay". */
  underlay: SatinUnderlayPlan | null;
}

export interface RunningParams {
  /** Adaptive stitch length along the path (mm). */
  stitchLengthMm: number;
  /** Tolerance: max distance between stitch chord and true path (mm). */
  toleranceMm: number;
  /** Bean repeats: 1 = single, 3 = triple stitch (forward-back-forward). */
  beanRepeats: number;
}

export interface UnderlayPlan {
  edgeWalk: { insetMm: number; stitchLengthMm: number } | null;
  zigzag: { spacingMm: number; insetMm: number } | null;
}

export interface SatinUnderlayPlan {
  centerWalk: { stitchLengthMm: number; repeats: number } | null;
  contour: { insetMm: number; stitchLengthMm: number } | null;
  zigzag: { spacingMm: number; insetMm: number } | null;
}

// ─── Region (the unit of stitch generation) ────────────────────────────────

export type RegionRole =
  | 'fill' // closed area, generated via auto_fill
  | 'satin' // long thin region treated as a satin column
  | 'running' // open path, treated as running / bean stitch
  | 'text' // glyph outlines, lettering pipeline
  | 'underlay-only' // contributes underlay but no top stitching
  | 'suppress'; // explicitly skipped (too small for needle, etc.)

/**
 * Logical layer for stitch ordering. Base regions are stitched first so
 * their edges are covered by mid-tone fills, then dark detail outlines are
 * applied on top, and final highlights last. This mirrors the layering
 * pattern observed in commercial designs (Mormon Temple, Soda Shop Minnie).
 */
export type ZOrder = 'base' | 'mid' | 'detail' | 'highlight';

export interface Region {
  id: string;
  role: RegionRole;
  /** Stable thread id referencing DesignIR.threads. */
  threadId: string;
  zOrder: ZOrder;
  /** Geometry shape depends on role. */
  geometry:
    | { kind: 'polygon'; polygon: PolygonWithHoles }
    | { kind: 'rails'; rails: RailsAndRungs }
    | { kind: 'polyline'; polyline: Polyline };
  /** Stitch parameters (one of these is populated, matching role). */
  params:
    | { kind: 'fill'; fill: FillParams }
    | { kind: 'satin'; satin: SatinParams }
    | { kind: 'running'; running: RunningParams }
    | { kind: 'none' };
  /** Optional explicit start point for the path planner. */
  startCommand?: 'nearest' | 'fixed';
  startPointMm?: Vec2;
  /** Optional explicit end point for the path planner. */
  endCommand?: 'nearest' | 'fixed';
  endPointMm?: Vec2;
  /** Bookkeeping for debugging / UI. */
  sourceTag?: string;
}

// ─── Region topology ────────────────────────────────────────────────────────

export interface RegionGraph {
  /** Adjacency: regions that share a boundary. */
  adjacency: Record<string, string[]>;
  /** Containment: parent region (if any) that fully contains this one. */
  parent: Record<string, string | null>;
}

// ─── Threads ───────────────────────────────────────────────────────────────

export interface ThreadAssignment {
  /** Stable id used by Region.threadId. */
  id: string;
  /** Designer-facing name (e.g. "Lt Pink1" — may not match a catalog thread). */
  designColorName: string;
  /** Representative RGB the design intends. */
  rgb: [number, number, number];
  /**
   * Catalog match for this color, if any. When undefined, the slot exports
   * as "No Match" (preserving the digitizer's intent — like the TULIPS sample).
   */
  matchedThread?: {
    catalog: string; // e.g. "Madeira-Rayon"
    code: string; // e.g. "1003"
    name: string; // e.g. "Creme White"
    rgb: [number, number, number];
  };
  /** CIEDE2000 ΔE between intended and matched. */
  matchConfidenceDeltaE?: number;
}

// ─── Hoop ──────────────────────────────────────────────────────────────────

export interface Hoop {
  widthMm: number;
  heightMm: number;
}

// ─── Top-level IR ──────────────────────────────────────────────────────────

export interface DesignIR {
  /** Schema version for IR persistence and migrations. */
  schemaVersion: 1;
  units: 'mm';
  hoop: Hoop;
  threads: ThreadAssignment[];
  /**
   * Regions in **stitch sequence order** after planning. Before planning,
   * order is arbitrary (typically document order from the SVG). The planner
   * stage rewrites this to the layered + TSP-optimized order.
   */
  regions: Region[];
  topology: RegionGraph;
  /** Diagnostic / provenance info attached at ingestion. */
  meta: {
    sourceKind: 'raster' | 'svg';
    sourceWidthPx?: number;
    sourceHeightPx?: number;
    pipelineVersion: string;
    notes?: string[];
  };
}

// ─── Helpers (small, dependency-free) ──────────────────────────────────────

export function emptyRegionGraph(): RegionGraph {
  return { adjacency: {}, parent: {} };
}

export function defaultFillParams(angleRad: number = 0): FillParams {
  return {
    rowSpacing: 0.4,
    maxStitchLength: 3.0,
    staggers: 4,
    angle: angleRad,
    pullCompensationMm: [0, 0],
    underpath: true,
    passes: 1,
    runningStitchToleranceMm: 0.2,
    underlay: { edgeWalk: { insetMm: 0.4, stitchLengthMm: 2.5 }, zigzag: null },
    variant: 'tatami',
  };
}

export function defaultSatinParams(): SatinParams {
  return {
    zigzagSpacing: 0.4,
    maxStitchLengthMm: null,
    pullCompensationMm: [0.1, 0.1],
    pullCompensationPct: [0, 0],
    shortStitchInset: [0.15],
    shortStitchDistanceMm: 0.25,
    splitMethod: 'default',
    underlay: {
      centerWalk: { stitchLengthMm: 2.5, repeats: 2 },
      contour: null,
      zigzag: null,
    },
  };
}

export function defaultRunningParams(): RunningParams {
  return {
    stitchLengthMm: 2.5,
    toleranceMm: 0.2,
    beanRepeats: 1,
  };
}
