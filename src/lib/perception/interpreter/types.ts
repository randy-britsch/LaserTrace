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

export interface InterpretationResult {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: FeatureLabel[];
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
