/**
 * Logo / brand-mark validation rule.
 *
 * Required signals for a logo embroidery design:
 *   - At least one `logo-mark` feature (a brand-mark CC).
 *   - At least 2 `colorRegions` (logos are multi-color by design).
 *
 * Warning-only signals:
 *   - More than 12 colorRegions → likely cartoon-render or photo, not a
 *     logo. Warn but don't fail; the auto-classifier in M-perc-7 will
 *     route most of these to a different detector.
 */

import type { FeatureRecord, LogoMarkFeature } from '../../types/feature-record';
import type { ValidationIssue, ValidationResult, ValidationRule } from '../types';
import { orderIssues } from '../types';

const RULE_ID = 'logo.brand@v1';
const MAX_REASONABLE_COLORS = 12;

export const logoValidationRule: ValidationRule = {
  category: 'logo',
  id: RULE_ID,
  validate(record: FeatureRecord): ValidationResult {
    const issues: ValidationIssue[] = [];

    const marks = record.features.filter((f): f is LogoMarkFeature => f.kind === 'logo-mark');
    const colorRegions = record.colorRegions ?? [];

    if (marks.length === 0) {
      issues.push({
        code: 'logo.missing-mark',
        severity: 'error',
        message: 'No logo-mark detected. Logo designs require at least one connected brand-mark CC.',
        expected: ['logo-mark'],
      });
    }

    if (colorRegions.length < 2) {
      issues.push({
        code: 'logo.insufficient-colors',
        severity: 'error',
        message: `Logo designs need ≥2 distinct color regions; got ${colorRegions.length}.`,
        observed: [`colorRegions:${colorRegions.length}`],
      });
    } else if (colorRegions.length > MAX_REASONABLE_COLORS) {
      issues.push({
        code: 'logo.too-many-colors',
        severity: 'warning',
        message: `Detected ${colorRegions.length} color regions; logos rarely have more than ${MAX_REASONABLE_COLORS}. Consider re-classifying as cartoon-render.`,
        observed: [`colorRegions:${colorRegions.length}`],
      });
    }

    const ordered = orderIssues(issues);
    return {
      category: 'logo',
      ok: !ordered.some((i) => i.severity === 'error'),
      issues: ordered,
      ruleId: RULE_ID,
    };
  },
};
