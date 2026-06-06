/**
 * Auto-classifier — pick the best `Category` for an image by running
 * every registered detector and scoring their output.
 *
 * Pure-JS, deterministic. Reuses the same Detectors that the pipeline
 * dispatches against (no separate model). Algorithm:
 *
 *   1. Run every registered detector against the (already-decoded)
 *      image with their default thresholds. Detectors are pure
 *      functions of (image, thresholds), so this is safe in parallel.
 *   2. Run the matching ValidationRule on each FeatureRecord.
 *   3. Score each candidate as `confidence` (already in [0, 1])
 *      gated by validation outcome:
 *        - validated PASS  → score = confidence
 *        - validated WARN  → score = confidence (warnings are
 *          informational; do not penalize)
 *        - validated FAIL  → score = confidence * 0.4
 *      Then add a category-specificity bonus to break ties on
 *      categories that often overlap (logos pass `figure` permissively;
 *      cartoons pass `figure`). Bonus order:
 *        architecture +0.10, logo +0.06, cartoon/botanical +0.02, figure 0.
 *   4. The winning detector's record is the result. The full ranking is
 *      attached as `classification.candidates` for diagnostics.
 *
 * Notes:
 *   - Forced override (`override.kind === 'force'`) bypasses the
 *     classifier entirely.
 *   - `override.kind === 'reject'` aborts the pipeline if the winning
 *     category is in the rejection list (lets CI guard category drift).
 *   - When ALL detectors fail-closed, the pipeline returns the
 *     `'unknown'` category with a sentinel FeatureRecord so consumers
 *     can show "we couldn't classify" without a thrown error. The
 *     pipeline still attaches the best-scoring candidate to
 *     `classification.candidates[0]` for context.
 */

import type { Category, CategoryOverride } from './types/category';
import type { Detector, NormalizedImage } from './types/detector';
import type { FeatureRecord } from './types/feature-record';
import { listDetectors } from './registry/registry';
import { mergeProfiles, loadEnvProfile, type ThresholdProfile } from './config/thresholds';
import { validate } from './validation/gate';
import type { ValidationResult } from './validation/types';

/**
 * Per-category specificity multiplier. Permissive detectors (figure,
 * which matches any dominant CC) are down-weighted so that more
 * specific matches win when they validate. 1.0 = full credit.
 */
const SPECIFICITY: Readonly<Record<string, number>> = Object.freeze({
  architecture: 1.0,
  botanical: 1.0,
  cartoon: 1.0,
  logo: 1.0,
  figure: 0.5,
});

/**
 * Tie-break bonus among same-tier categories. Smaller than the
 * specificity multiplier — only matters when two detectors land in the
 * same score range. Order encodes "most specific shape wins".
 */
const CATEGORY_BONUS: Readonly<Record<string, number>> = Object.freeze({
  architecture: 0.04,
  botanical: 0.03,
  cartoon: 0.02,
  logo: 0.01,
  figure: 0.00,
});

/** Failed-validation score multiplier. */
const VALIDATION_FAIL_PENALTY = 0.4;

export interface ClassificationCandidate {
  category: Category;
  detectorId: string;
  /** Raw confidence from the detector's diagnostics. */
  confidence: number;
  /** Final score = adjustedConfidence + categoryBonus. */
  score: number;
  /** Validation outcome for this candidate. */
  validation: ValidationResult;
  /** Feature count produced by this detector. */
  featureCount: number;
  /** The FeatureRecord produced by this detector. */
  record: FeatureRecord;
}

export interface ClassificationOutcome {
  category: Category;
  /** Sorted descending by score; element [0] is the winner (when non-empty). */
  candidates: ClassificationCandidate[];
  /**
   * The best-scoring FeatureRecord. When all detectors fail-closed, this
   * is still the highest-scoring candidate's record (for diagnostics);
   * `category` will be `'unknown'`.
   */
  featureRecord: FeatureRecord;
  /** Validation result for `featureRecord`. */
  validation: ValidationResult;
}

export interface ClassifyOptions {
  /** Per-call threshold override merged on top of detector defaults + env. */
  thresholds?: ThresholdProfile;
  /** Score floor below which we treat the image as `'unknown'`. Default 0.25. */
  unknownThreshold?: number;
}

/**
 * Run every registered detector against the image and pick the best
 * scorer. Forced overrides bypass the classifier entirely; rejection
 * overrides abort downstream by returning `'unknown'` (callers decide
 * how to surface the rejection — typically by inspecting `category`).
 */
export async function classifyImage(
  image: NormalizedImage,
  override: CategoryOverride,
  options: ClassifyOptions = {},
): Promise<ClassificationOutcome> {
  const detectors = listDetectors();
  if (detectors.length === 0) {
    throw new Error(
      'classifyImage: registry has no detectors — call installBuiltInDetectors() before classifying.',
    );
  }

  // Forced override — short-circuit (still run the named detector for
  // its FeatureRecord, but skip every other detector + scoring).
  if (override.kind === 'force') {
    const det = detectors.find((d) => d.category === override.category);
    if (!det) {
      throw new Error(`classifyImage: forced category '${override.category}' has no registered detector.`);
    }
    const record = await runOne(det, image, options.thresholds);
    const result = validate(record);
    const cand: ClassificationCandidate = {
      category: det.category,
      detectorId: det.id,
      confidence: record.diagnostics.confidence,
      score: record.diagnostics.confidence,
      validation: result,
      featureCount: record.features.length,
      record,         // NEW
    };
    return { category: det.category, candidates: [cand], featureRecord: record, validation: result };
  }

  // Run every detector concurrently.
  const records = await Promise.all(
    detectors.map(async (d) => ({ detector: d, record: await runOne(d, image, options.thresholds) })),
  );

  // Score each.
  const candidates: ClassificationCandidate[] = records.map(({ detector, record }) => {
    const result = validate(record);
    const baseConfidence = record.diagnostics.confidence;
    const validationMultiplier = result.ok ? 1 : VALIDATION_FAIL_PENALTY;
    const specificity = SPECIFICITY[detector.category] ?? 1.0;
    const bonus = CATEGORY_BONUS[detector.category] ?? 0;
    return {
      category: detector.category,
      detectorId: detector.id,
      confidence: baseConfidence,
      score: baseConfidence * validationMultiplier * specificity + bonus,
      validation: result,
      featureCount: record.features.length,
      record,         // NEW
    };
  });

  // Tie-break: score desc, then featureCount desc, then alphabetical
  // category (deterministic for stable testing).
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.featureCount !== a.featureCount) return b.featureCount - a.featureCount;
    return a.category.localeCompare(b.category);
  });
  const winnerCandidate = candidates[0];
  const winnerEntry = records.find((r) => r.detector.id === winnerCandidate.detectorId)!;

  const unknownThreshold = options.unknownThreshold ?? 0.25;
  const anyValidated = candidates.some((c) => c.validation.ok);
  const isReject = override.kind === 'reject' && override.categories.includes(winnerCandidate.category);
  // 'unknown' fires when:
  //   - no detector validated ok (every category failed-closed), OR
  //   - the winning score is below the operator-tunable threshold, OR
  //   - the operator rejected the winning category via override.
  const useUnknown = !anyValidated || winnerCandidate.score < unknownThreshold || isReject;

  if (useUnknown) {
    // Synthesize a FeatureRecord whose `category` reflects the 'unknown'
    // verdict. Consumers read featureRecord.category as the source of
    // truth; without this rewrite, blank images would carry forward the
    // winning detector's category (e.g. 'architecture') and downstream
    // code would mis-route. The winning candidate's diagnostics remain
    // available via `candidates[0]` for the UI.
    const unknownRecord: FeatureRecord = {
      schemaVersion: 1,
      category: 'unknown',
      imageMeta: winnerEntry.record.imageMeta,
      features: [],
      provenance: {
        detectorId: 'classifier@unknown-v1',
        cvTechniques: ['classifier'],
        thresholds: {},
      },
      diagnostics: {
        confidence: winnerCandidate.score,
        warnings: [
          !anyValidated
            ? 'classifier: no detector validated ok; returning unknown'
            : isReject
              ? `classifier: winning category '${winnerCandidate.category}' rejected by override`
              : `classifier: winning score ${winnerCandidate.score.toFixed(3)} below threshold ${unknownThreshold}`,
        ],
      },
    };
    return {
      category: 'unknown',
      candidates,
      featureRecord: unknownRecord,
      validation: {
        category: 'unknown',
        ok: true,
        ruleId: 'validation.unregistered',
        issues: [],
      },
    };
  }

  return {
    category: winnerCandidate.category,
    candidates,
    featureRecord: winnerEntry.record,
    validation: winnerCandidate.validation,
  };
}

async function runOne(
  detector: Detector,
  image: NormalizedImage,
  callerThresholds: ThresholdProfile | undefined,
): Promise<FeatureRecord> {
  const effective = mergeProfiles(detector.defaultThresholds, loadEnvProfile(), callerThresholds);
  return detector.detect(image, effective);
}
