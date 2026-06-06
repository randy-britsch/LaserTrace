/**
 * Embroidery v2 — barrel export.
 *
 * Status: foundation only. The IR is defined; generators land in
 * subsequent milestones. Importing this module has no runtime effect on
 * the laser pipeline.
 *
 * Roadmap (see top-level review for context):
 *   M0  ✅ Scaffold + IR types + feature flag.
 *   M1  ⏳ Topology-correct SVG → IR adapter (polygons-with-holes).
 *   M2  ⏳ Skeleton-based stroke detection → satin auto-classification.
 *   M3  ⏳ Auto-fill (Eulerian travel-graph routing).
 *   M4  ⏳ Fill underlay + global path planner.
 *   M5  ⏳ Perceptual thread matching (CIELAB / ΔE2000).
 *   M6  ⏳ Cartoon branch.
 *   M7  ⏳ Simulator parity.
 */

export type {
  Vec2,
  Polyline,
  Ring,
  PolygonWithHoles,
  RailsAndRungs,
  FillParams,
  FillVariant,
  SatinParams,
  RunningParams,
  UnderlayPlan,
  SatinUnderlayPlan,
  RegionRole,
  ZOrder,
  Region,
  RegionGraph,
  ThreadAssignment,
  Hoop,
  DesignIR,
} from './ir';

export {
  emptyRegionGraph,
  defaultFillParams,
  defaultSatinParams,
  defaultRunningParams,
} from './ir';

export type { EmbroideryEngine } from './feature-flag';
export { DEFAULT_ENGINE, resolveEngine } from './feature-flag';

export { svgToDesignIR } from './svg-to-ir';
export type { SvgToIrOptions } from './svg-to-ir';

export { classifySatins } from './satin-classifier';
export type {
  SatinClassifierOptions,
  SatinClassificationStats,
} from './satin-classifier';

export { generateTatamiFill } from './auto-fill';
export type { FillRun } from './auto-fill';

export { generateEdgeWalkUnderlay } from './underlay';
export type { EdgeWalkUnderlayOptions } from './underlay';

export { generateRunningStitch, generateSatinColumn } from './stitch-generators';

export { planStitchPlan } from './planner';
export type { PlannerOptions } from './planner';

export { svgToStitchPlanV2 } from './pipeline';
export type { EmbroideryV2Options } from './pipeline';

export { rgbToLab, ciede2000, deltaE2000Rgb } from './color';
export type { Rgb, Lab } from './color';

export { matchThreads } from './thread-match';
export type { ThreadMatchOptions, ThreadMatchStats } from './thread-match';

export { detectAndApplyCartoonStyle } from './dense-fill-classifier';
export type { CartoonDetectorOptions, CartoonDetectionResult } from './dense-fill-classifier';
