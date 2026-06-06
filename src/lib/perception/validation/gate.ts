/**
 * Validation gate.
 *
 * Entry point for stage 7 of the perception pipeline (see refactor spec).
 * Looks up the registered `ValidationRule` for the record's category and
 * runs it. When no rule exists, returns a single 'warning' issue rather
 * than crashing — the pipeline can still proceed, but the operator is
 * told the category is unvalidated.
 *
 * The gate is a pure function: no I/O, no mutation. Suitable for direct
 * use inside both the runtime pipeline and CI fixtures.
 */

import type { FeatureRecord } from '../types/feature-record';
import type { ValidationResult } from './types';
import { getRule, installBuiltInRules } from './rules/index';

/**
 * Run the validation gate for a FeatureRecord.
 *
 * Returns `ok: false` when:
 *   - the record's category has a registered rule and the rule emits at
 *     least one 'error' issue, OR
 *   - no rule is registered for the record's category (a 'warning' issue
 *     is included so the caller can surface the gap).
 *
 * Note the no-rule case is `ok: true` — unvalidated categories should not
 * block downstream stages, but the warning makes the missing rule visible
 * to tests and the UI.
 */
export function validate(record: FeatureRecord): ValidationResult {
  installBuiltInRules();
  const rule = getRule(record.category);
  if (!rule) {
    return {
      category: record.category,
      ok: true,
      ruleId: 'validation.unregistered',
      issues: [
        {
          code: 'validation.no-rule-registered',
          severity: 'warning',
          message: `No validation rule registered for category '${record.category}'.`,
        },
      ],
    };
  }
  return rule.validate(record);
}
