/**
 * Architecture validation rule.
 *
 * Required signals for an architectural embroidery design (temple,
 * building, monument):
 *   - At least one `spire` feature. Spires are the visual anchor of an
 *     LDS temple and the most common failure mode is to lose them to
 *     over-aggressive simplification.
 *
 * Warning-only signals:
 *   - No `column` / `roofline` features → warning. Many simpler designs
 *     (chapels, gabled houses) lack distinct columns.
 *   - Missing `symmetry-axis` → info. Helpful for centering on the hoop
 *     but not required.
 *
 * Provenance: spec — "each detected spire for a temple".
 */

import type { Feature, FeatureRecord, SpireFeature } from '../../types/feature-record';
import type { ValidationIssue, ValidationResult, ValidationRule } from '../types';
import { orderIssues } from '../types';

const RULE_ID = 'architecture.temple@v1';

export const architectureValidationRule: ValidationRule = {
  category: 'architecture',
  id: RULE_ID,
  validate(record: FeatureRecord): ValidationResult {
    const issues: ValidationIssue[] = [];

    const spires = record.features.filter((f): f is SpireFeature => f.kind === 'spire');
    const columns = record.features.filter((f) => f.kind === 'column');
    const rooflines = record.features.filter((f) => f.kind === 'roofline');
    const symmetry = record.features.filter((f) => f.kind === 'symmetry-axis');

    if (spires.length === 0) {
      issues.push({
        code: 'architecture.missing-spires',
        severity: 'error',
        message: 'No spires detected. Architectural designs require at least one spire.',
        expected: ['spire'],
      });
    }

    if (columns.length === 0 && rooflines.length === 0) {
      issues.push({
        code: 'architecture.missing-structural-detail',
        severity: 'warning',
        message: 'No columns or rooflines detected. Verify structural detail is intentional.',
        expected: ['column', 'roofline'] as ReadonlyArray<Feature['kind']>,
      });
    }

    if (symmetry.length === 0 && spires.length > 0) {
      issues.push({
        code: 'architecture.no-symmetry-axis',
        severity: 'info',
        message: 'No symmetry axis detected. Hoop centering will fall back to bounding-box midpoint.',
        expected: ['symmetry-axis'],
      });
    }

    const ordered = orderIssues(issues);
    return {
      category: 'architecture',
      ok: !ordered.some((i) => i.severity === 'error'),
      issues: ordered,
      ruleId: RULE_ID,
    };
  },
};
