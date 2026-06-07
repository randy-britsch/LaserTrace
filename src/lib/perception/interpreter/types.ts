/**
 * Interpreter — semantic-validation contract.
 *
 * The Interpreter is a post-classifier stage that validates a detector's
 * proposed category against the actual image content. It either accepts,
 * rejects with an optional redirect target, or falls back to a fail-open
 * verdict. See docs/superpowers/specs/2026-06-06-embroidery-phase-2-3-design.md.
 *
 * `InterpretationResult` is intentionally distinct from `ValidationResult`
 * in `../validation/types.ts` — that one is the deterministic QA gate.
 */

import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';

/** Stable per-feature id derived from kind + array index, e.g. "eye-0". */
export type FeatureId = string;

export type InterpreterPolicy = 'always' | 'low_confidence_only' | 'off';

export interface FeatureLabel {
  featureId: FeatureId;
  label: string;
  confidence: number;
}

/**
 * Detected feature kinds the LLM can return. Covers all categories
 * whose builders consume per-feature inputs:
 *
 *   cartoon       : eye, eyebrow, mouth, pupil, face
 *   architecture  : spire, column, roofline
 *   botanical     : petal, leaf, stem, flower-center
 *   figure        : sub-feature (named, e.g. "trumpet", "raised-arm")
 *   logo          : logo-mark
 *
 * Pipeline merges these into FeatureRecord.features after coord-converting
 * from normalized [0,1] to pixel space. Per-builder integration lands
 * incrementally; the schema is general so the LLM contract is stable.
 */
export type DetectedFeatureKind =
  | 'eye'
  | 'eyebrow'
  | 'mouth'
  | 'pupil'
  | 'face'
  | 'spire'
  | 'column'
  | 'roofline'
  | 'petal'
  | 'leaf'
  | 'stem'
  | 'flower-center'
  | 'sub-feature'
  | 'logo-mark';

/** Normalized bbox in [0,1] image-relative coordinates. */
export interface NormalizedBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Normalized 2D point in [0,1] image-relative coordinates. */
export interface NormalizedPoint {
  x: number;
  y: number;
}

/**
 * A feature the LLM identified visually. Coordinates are normalized
 * to [0,1] image-relative so the LLM doesn't need to know the image's
 * pixel dimensions. The pipeline converts these to pixel coordinates
 * (using `FeatureRecord.imageMeta`) before merging into the record.
 *
 * One of `bbox`, `polyline`, or `polygon` should be populated — the
 * LLM chooses the shape representation appropriate to the kind:
 *
 *   - face, pupil, column, logo-mark, sub-feature: bbox is enough
 *   - eyebrow, mouth, stem, roofline: polyline along the curve
 *   - eye, petal, leaf, flower-center: polygon outlining the shape
 *
 * When multiple are present the synthesizer prefers polygon > polyline >
 * bbox; bbox is always synthesizable as a fallback even when omitted.
 */
export interface DetectedFeature {
  kind: DetectedFeatureKind;
  /** Required for kinds that have left/right symmetry (eye, eyebrow). */
  side?: 'left' | 'right';
  /**
   * Free-text label, used by `sub-feature` to carry the semantic name
   * ("trumpet", "raised-arm", "robe-fold", etc.). Ignored on other kinds.
   */
  name?: string;
  /** Always present — defines the feature's bounding region. */
  bbox: NormalizedBBox;
  /** Polyline along the feature (used for stroke features). */
  polyline?: NormalizedPoint[];
  /** Outline polygon (used for filled features). */
  polygon?: NormalizedPoint[];
  /** 0..1; LLM's confidence that this feature is correctly identified. */
  confidence: number;
}

export interface InterpretationResult {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: FeatureLabel[];
  /**
   * Features the LLM detected visually. Optional — many call sites
   * (fail-open, escalation, policy-skipped, stub tests) leave it
   * unset; callers should treat `undefined` as an empty array.
   * Pipeline merges these into `FeatureRecord.features` so builders see
   * a unified view.
   */
  detectedFeatures?: DetectedFeature[];
  confidence: number;
  rationale: string;
  suggestedRedirect?: Category;
  interpreterId: string;
}

export interface InterpreterInput {
  record: FeatureRecord;
  originalImagePng: Buffer;
  proposedCategory: Category;
  detectorConfidence: number;
}

export interface Interpreter {
  readonly id: string;
  shouldRun(category: Category, detectorConfidence: number): boolean;
  interpret(input: InterpreterInput): Promise<InterpretationResult>;
}
