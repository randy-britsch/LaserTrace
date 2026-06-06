/**
 * Validation gate types.
 *
 * A `ValidationRule` is the per-category contract that asserts "this
 * FeatureRecord contains the expected key features for its category."
 * Rules are pure functions over a FeatureRecord — no I/O, no mutation —
 * and emit a structured `ValidationResult` so the UI / CI gate can
 * surface missing features without re-running detection.
 *
 * The rule registry mirrors the detector registry: adding a new category
 * means writing one rule file + one `registerRule` call. The gate is
 * untouched.
 *
 * Status: M-perc-1 (types only; rule implementations land in
 * `validation/rules/<category>.ts`).
 */

import type { Category } from '../types/category';
import type { Feature, FeatureRecord } from '../types/feature-record';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  /** Stable code for tests and UI lookup, e.g. 'cartoon.missing-mouth'. */
  code: string;
  severity: ValidationSeverity;
  message: string;
  /**
   * Optional feature `kind`s the rule expected but did not find. Empty for
   * informational issues that don't map to a missing feature.
   */
  expected?: ReadonlyArray<Feature['kind']>;
  /** Optional ids/labels of the features actually present, for diagnostics. */
  observed?: ReadonlyArray<string>;
}

export interface ValidationResult {
  category: Category;
  ok: boolean;                // true iff zero 'error' issues
  issues: ValidationIssue[];  // ordered by severity (error → warning → info)
  /** Stable id of the rule that produced this result (matches `ValidationRule.id`). */
  ruleId: string;
}

/**
 * Per-category rule. Each rule owns its category id; the registry refuses
 * to bind two rules to the same category, matching the detector registry's
 * uniqueness guarantee.
 */
export interface ValidationRule {
  /** Stable category key this rule validates. */
  readonly category: Category;
  /** Stable id for logs / ValidationResult.ruleId, e.g. 'cartoon.face@v1'. */
  readonly id: string;
  /** Run the rule. MUST NOT mutate `record`. */
  validate(record: FeatureRecord): ValidationResult;
}

/** Sort helper kept here so every rule emits issues in a consistent order. */
export function orderIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const rank: Record<ValidationSeverity, number> = { error: 0, warning: 1, info: 2 };
  return [...issues].sort((a, b) => {
    const d = rank[a.severity] - rank[b.severity];
    return d !== 0 ? d : a.code.localeCompare(b.code);
  });
}
