/**
 * FeatureRecord — the explicit hand-off contract between deterministic CV
 * (the detection layer) and downstream consumers (semantic interpretation,
 * vectorization, validation gate).
 *
 * Design rules:
 *   1. Every Feature is a tagged union member with a stable `kind`.
 *   2. Geometry is in millimetres in the source image's physical frame
 *      when `imageMeta.physicalMm` is set; otherwise pixel coordinates
 *      with origin at the top-left.
 *   3. Provenance is captured on every record: which detector ran, which
 *      CV techniques it used, which thresholds were active. This makes
 *      regressions reproducible and makes the LLM interpretation step
 *      able to cite evidence ("eye located via Hough circles, r ≥ 8 px").
 *   4. Schema is versioned. Breaking changes bump `schemaVersion`.
 *
 * Status: M-perc-0 (types only). No runtime producers yet.
 */

import type { Category } from './category';

// ─── Geometry primitives (kept local; not the v2 IR's `Vec2`) ──────────────

export interface Vec2 {
  x: number;
  y: number;
}

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Circle {
  cx: number;
  cy: number;
  r: number;
}

export interface Ring extends Array<Vec2> {}

export interface PolygonWithHoles {
  outer: Ring;
  holes: Ring[];
}

export type GeomShape =
  | { kind: 'point'; point: Vec2 }
  | { kind: 'bbox'; bbox: BBox }
  | { kind: 'polyline'; polyline: Vec2[] }
  | { kind: 'polygon'; polygon: PolygonWithHoles }
  | { kind: 'circle'; circle: Circle };

export interface NamedPoint {
  name: string;          // e.g. 'left-eye-inner', 'spire-apex-1'
  point: Vec2;
  confidence?: number;
}

// ─── Tagged-union of features across all categories ────────────────────────

// Cartoon / face features
export interface FaceFeature {
  kind: 'face';
  bbox: BBox;
  landmarks: NamedPoint[];
  confidence: number;
}

export interface EyeFeature {
  kind: 'eye';
  side: 'left' | 'right';
  bbox: BBox;
  iris?: Circle;
  pupil?: Circle;
  sclera?: PolygonWithHoles;
}

export interface EyebrowFeature {
  kind: 'eyebrow';
  side: 'left' | 'right';
  polyline: Vec2[];
}

export interface MouthFeature {
  kind: 'mouth';
  polyline: Vec2[];
  expression?: 'smile' | 'neutral' | 'open' | 'frown';
}

export interface OutlineFeature {
  kind: 'outline';
  polygon: PolygonWithHoles;
}

// Architecture features
export interface SpireFeature {
  kind: 'spire';
  baseline: Vec2;
  apex: Vec2;
  widthMm?: number;
}

export interface ColumnFeature {
  kind: 'column';
  bbox: BBox;
  /** 0..1 — how vertical the column edges are. */
  verticality: number;
}

export interface RooflineFeature {
  kind: 'roofline';
  polyline: Vec2[];
}

export interface SymmetryAxisFeature {
  kind: 'symmetry-axis';
  line: { a: Vec2; b: Vec2 };
}

// Botanical features
export interface PetalFeature {
  kind: 'petal';
  polygon: PolygonWithHoles;
  /** Stable id used to group sibling petals from the same flower. */
  siblingGroup?: string;
}

export interface LeafFeature {
  kind: 'leaf';
  polygon: PolygonWithHoles;
}

export interface StemFeature {
  kind: 'stem';
  polyline: Vec2[];
  widthMm?: number;
}

export interface FlowerCenterFeature {
  kind: 'flower-center';
  circle: Circle;
  polygon?: PolygonWithHoles;
}

// Figure / statue features
export interface SilhouetteFeature {
  kind: 'silhouette';
  polygon: PolygonWithHoles;
}

export interface SkeletonFeature {
  kind: 'skeleton';
  polylines: Vec2[][];
}

/** Open-ended named sub-feature (e.g. 'trumpet', 'raised-arm', 'robe-fold'). */
export interface SubFeature {
  kind: 'sub-feature';
  name: string;
  geom: GeomShape;
}

// Logo / brand-mark features
export interface LogoMarkFeature {
  kind: 'logo-mark';
  /** Bbox of the mark in image coords. */
  bbox: BBox;
  /** Outline polygon (scanline-style; no holes). */
  polygon: PolygonWithHoles;
  /** Dominant quantized RGB of this mark. */
  rgb: [number, number, number];
  /** Foreground area in pixels. */
  areaPx: number;
}

export type Feature =
  | FaceFeature
  | EyeFeature
  | EyebrowFeature
  | MouthFeature
  | OutlineFeature
  | SpireFeature
  | ColumnFeature
  | RooflineFeature
  | SymmetryAxisFeature
  | PetalFeature
  | LeafFeature
  | StemFeature
  | FlowerCenterFeature
  | SilhouetteFeature
  | SkeletonFeature
  | SubFeature
  | LogoMarkFeature;

// ─── Color regions (optional; populated when detector also segments) ───────

export interface ColorRegion {
  /** Stable id (e.g. 'flower-petal-3', 'temple-spire-base'). */
  id: string;
  /** Linked Feature.kind; useful for downstream layering. */
  associatedFeatureKind?: Feature['kind'];
  rgb: [number, number, number];
  polygon: PolygonWithHoles;
  /**
   * Render hint. 'fill' (default) paints the polygon solid; 'stroke'
   * draws the polygon's outline only. Used for outline-mesh CCs
   * (line-art subjects' dark ink) so they render as thin lines
   * tracing the source instead of a solid blob fill.
   */
  renderAs?: 'fill' | 'stroke';
}

// ─── Provenance + diagnostics ──────────────────────────────────────────────

export interface DetectionProvenance {
  detectorId: string;
  cvTechniques: string[];
  /** Snapshot of the threshold profile in effect at detection time. */
  thresholds: Record<string, unknown>;
}

export interface DetectionDiagnostics {
  /** 0..1 overall confidence in the FeatureRecord. */
  confidence: number;
  warnings: string[];
}

// ─── Top-level record ──────────────────────────────────────────────────────

export interface FeatureRecord {
  schemaVersion: 1;
  category: Category;
  imageMeta: {
    widthPx: number;
    heightPx: number;
    physicalMm?: { w: number; h: number };
  };
  features: Feature[];
  colorRegions?: ColorRegion[];
  provenance: DetectionProvenance;
  diagnostics: DetectionDiagnostics;
}
