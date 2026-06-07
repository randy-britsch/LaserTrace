/**
 * Perception layer — barrel export.
 *
 * The perception layer holds all deterministic CV detection. It is a
 * sibling of `src/lib/embroidery-v2/` and `src/lib/processing/`; nothing
 * in the laser pipeline depends on this module.
 *
 * Status: M-perc-0 — contracts only. Importing has no runtime effect.
 *
 * Roadmap:
 *   M-perc-0 ✅ Skeleton + types + registry + 'perception' engine flag.
 *   M-perc-1 ✅ Validation gate + per-category rule files.
 *   M-perc-2 ✅ Cartoon detector end-to-end (pure-JS Otsu + CC).
 *   M-perc-3 ⏭ Skipped — primitives added inside consuming milestones.
 *   M-perc-4 ✅ Botanical detector (HSV + hue-range mask + CC).
 *   M-perc-5 ✅ Architecture detector (Otsu + CC shape classify + Hough).
 *   M-perc-6 ✅ Figure / statue detector (silhouette + spine + extrema).
 *   M-perc-6.5 ✅ Logo detector (k-means palette + per-color CC + sharpness).
 *   M-perc-7 ⏳ Migrate color-trace route to consume FeatureRecord.
 */

export type { Category, BuiltInCategory, CategoryOverride } from './types/category';
export { DEFAULT_OVERRIDE } from './types/category';

export type {
  Vec2,
  BBox,
  Circle,
  Ring,
  PolygonWithHoles,
  GeomShape,
  NamedPoint,
  Feature,
  FaceFeature,
  EyeFeature,
  EyebrowFeature,
  MouthFeature,
  OutlineFeature,
  SpireFeature,
  ColumnFeature,
  RooflineFeature,
  SymmetryAxisFeature,
  PetalFeature,
  LeafFeature,
  StemFeature,
  FlowerCenterFeature,
  SilhouetteFeature,
  SkeletonFeature,
  SubFeature,
  LogoMarkFeature,
  ColorRegion,
  DetectionProvenance,
  DetectionDiagnostics,
  FeatureRecord,
} from './types/feature-record';

export type { Detector, NormalizedImage } from './types/detector';

export type { ThresholdProfile, ThresholdValue } from './config/thresholds';
export { EMPTY_PROFILE, mergeProfiles, loadEnvProfile } from './config/thresholds';

export {
  registerDetector,
  getDetector,
  listDetectors,
  listCategories,
  clearRegistry,
} from './registry/registry';
export { installBuiltInDetectors, _resetBuiltInDetectorsForTests } from './registry/index';

export type { PerceptionInput, PerceptionResult } from './pipeline';
export {
  runPerception,
  PerceptionNotImplementedError,
  PerceptionNoDetectorError,
} from './pipeline';

// ─── Auto-classifier (M-perc-7) ─────────────────────────────────────────────
export type {
  ClassificationCandidate,
  ClassificationOutcome,
  ClassifyOptions,
} from './classifier';
export { classifyImage } from './classifier';

// ─── Validation gate (M-perc-1) ─────────────────────────────────────────────
export type {
  ValidationSeverity,
  ValidationIssue,
  ValidationResult,
  ValidationRule,
} from './validation/types';
export { orderIssues } from './validation/types';
export { validate } from './validation/gate';
export {
  registerRule,
  getRule,
  listRules,
  clearRules,
  installBuiltInRules,
} from './validation/rules/index';
export {
  cartoonFixture,
  architectureFixture,
  botanicalFixture,
  figureFixture,
} from './validation/fixtures';

// ─── CV primitives + ingestion + built-in detectors (M-perc-2, 4, 5) ────────
export type { GrayImage, BinaryImage, ComponentStats, ConnectedComponentsResult } from './cv/index';
export {
  rgbaToGray,
  thresholdBinary,
  otsuThreshold,
  connectedComponents,
} from './cv/index';
export type { HsvImage, HueRange, HsvPredicate } from './cv/index';
export { rgbaToHsv, inHueRange, hsvMask, saturatedMask, hueRangeMask } from './cv/index';
export type { SobelOptions, HoughLine, HoughOptions } from './cv/index';
export { sobelEdges, houghLines } from './cv/index';
export type { QuantizedPalette, QuantizeOptions } from './cv/index';
export { quantizePalette, edgeSharpnessScore } from './cv/index';
export type { IngestOptions } from './ingestion';
export { ingestImage } from './ingestion';
export { CartoonDetector } from './detectors/cartoon/index';
export { BotanicalDetector } from './detectors/botanical/index';
export { ArchitectureDetector } from './detectors/architecture/index';
export { FigureDetector } from './detectors/figure/index';
export { LogoDetector } from './detectors/logo/index';

// ─── Interpreter (M-perc-8) ─────────────────────────────────────────────────
export type {
  FeatureId,
  FeatureLabel,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
  InterpretationResult,
} from './interpreter';
export {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
  deriveFeatureIds,
  computeCacheKey,
  makeVerdictCache,
  recordVerdict,
  emitLog,
  buildResponseSchema,
  buildPromptText,
  SYSTEM_INSTRUCTION,
  FAIL_OPEN_VERDICT,
  FAIL_OPEN_ID,
  FailOpenInterpreter,
  makeInterpreter,
} from './interpreter';

// ─── Builders (M-perc-9) ────────────────────────────────────────────────────
export type {
  LayerMetadata,
  LayeredSVG,
  SemanticSVGBuilder,
  SemanticSVGBuilderInput,
} from './builders';
export {
  registerBuilder,
  getBuilder,
  listBuilders,
  listBuilderCategories,
  clearBuilders,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
} from './builders';

// ─── Bridge (M-perc-9) ──────────────────────────────────────────────────────
export { buildLayeredSvg, runPerceptionToStitchPlan } from './bridge';
export type { PerceptionStitchOutput } from './bridge';
