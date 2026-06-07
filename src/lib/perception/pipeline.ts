/**
 * Perception pipeline — top-level entry point.
 *
 * Stages:
 *   1. Ingestion       — decode + normalize image (M-perc-2).
 *   2. Classification  — run every registered detector and pick the
 *                        best scorer (M-perc-7); forced overrides skip.
 *   3. Validation      — per-category expected-feature gate (M-perc-1).
 *   4. (deferred) Annotation — feature overlay PNG (M-perc-8+).
 *
 * Status: M-perc-7 — auto-classifier wired. The pipeline now returns a
 * non-trivial category via `ClassificationOutcome`. The legacy
 * single-detector dispatch path remains available via `override.force`.
 */

import type { CategoryOverride } from './types/category';
import { DEFAULT_OVERRIDE } from './types/category';
import type { FeatureRecord } from './types/feature-record';
import type { ThresholdProfile } from './config/thresholds';
import { installBuiltInDetectors } from './registry/index';
import { ingestImage } from './ingestion';
import type { ValidationResult } from './validation/types';
import {
  classifyImage,
  type ClassificationCandidate,
  type ClassifyOptions,
} from './classifier';
import type { InterpretationResult } from './interpreter/types';
import { makeInterpreter } from './interpreter';
import { installBuiltInBuilders, getBuilder } from './builders';
import { mergeDetectedFeatures } from './interpreter/merge-detected-features';
import { interpretCandidates } from './interpreter/interpret-candidates';

export interface PerceptionInput {
  /** Raw image bytes (PNG/JPEG/WebP). Decoded by the ingestion stage. */
  imageBytes: Buffer;
  /** Optional physical size for the image; enables mm-frame geometry. */
  physicalMm?: { w: number; h: number };
  /** Category classification override; defaults to automatic. */
  override?: CategoryOverride;
  /** Per-call threshold override. Merged on top of env + detector defaults. */
  thresholds?: ThresholdProfile;
  /** Optional cap on the longer edge (px) applied during decode. */
  maxDimension?: number;
  /** Score floor below which the classifier returns `'unknown'`. Default 0.25. */
  unknownThreshold?: number;
}

export interface PerceptionResult {
  featureRecord: FeatureRecord;
  validation: ValidationResult;
  interpretation: InterpretationResult;   // NEW
  /** All classification candidates, sorted by score desc. Includes losers. */
  candidates: ClassificationCandidate[];
  /** Diagnostic PNG with detected features overlaid on the source. M-perc-8+. */
  annotatedImage?: Buffer;
}

export class PerceptionNotImplementedError extends Error {
  constructor(milestone: string, detail: string) {
    super(`Perception pipeline: ${detail} (lands in ${milestone})`);
    this.name = 'PerceptionNotImplementedError';
  }
}

export class PerceptionNoDetectorError extends Error {
  constructor(category: string) {
    super(
      `Perception pipeline: no detector registered for category '${category}'. ` +
        `Register one via registry/index.ts.`,
    );
    this.name = 'PerceptionNoDetectorError';
  }
}

/**
 * Run the full perception pipeline.
 *
 *   1. Ingestion        — decode bytes → NormalizedImage (sharp).
 *   2. Classification   — `override.kind === 'force'` runs only the
 *                         named detector. Otherwise every registered
 *                         detector runs and the best-scoring result
 *                         wins (see `classifier.ts`). `'reject'` causes
 *                         the pipeline to return `'unknown'` if the
 *                         classifier picks any of the listed categories.
 *   3. Validation       — already attached by the classifier; surfaced
 *                         on the result. The pipeline does NOT throw on
 *                         validation failure; consumers read
 *                         `result.validation.ok` and act accordingly so
 *                         partial detection still surfaces useful evidence.
 */
export async function runPerception(input: PerceptionInput): Promise<PerceptionResult> {
  installBuiltInDetectors();

  const override: CategoryOverride = input.override ?? DEFAULT_OVERRIDE;

  const image = await ingestImage(input.imageBytes, {
    physicalMm: input.physicalMm,
    maxDimension: input.maxDimension,
  });

  const classifyOpts: ClassifyOptions = {
    thresholds: input.thresholds,
    unknownThreshold: input.unknownThreshold,
  };
  const outcome = await classifyImage(image, override, classifyOpts);

  // 'unknown' verdicts skip the interpreter — there's no semantic claim to validate.
  if (outcome.category === 'unknown') {
    const skippedVerdict: InterpretationResult = {
      accepted: true,
      semanticCategory: 'unknown',
      featureLabels: [],
      confidence: 0,
      rationale: 'policy: unknown classification',
      interpreterId: 'policy-skipped@v1',
    };
    return {
      featureRecord: outcome.featureRecord,
      validation: outcome.validation,
      interpretation: skippedVerdict,
      candidates: outcome.candidates,
    };
  }

  const interpreter = makeInterpreter();
  installBuiltInBuilders();
  const hasBuilder = (c: string) => getBuilder(c) !== undefined;
  const { candidate, interpretation } = await interpretCandidates(
    outcome.candidates,
    input.imageBytes,
    interpreter,
    hasBuilder,
  );

  // Merge LLM-detected features into the record before returning. The
  // LLM is allowed to find features the CV layer missed (eyes, mouth,
  // spires, sub-features, etc.); this is where its findings join the
  // deterministic side. Coords are converted from normalized [0,1] to
  // pixel space using the record's imageMeta.
  const augmentedRecord = mergeDetectedFeatures(
    candidate.record,
    interpretation.detectedFeatures,
  );

  return {
    featureRecord: augmentedRecord,
    validation: candidate.validation,
    interpretation,
    candidates: outcome.candidates,
  };
}
