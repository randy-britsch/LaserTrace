/**
 * Botanical validation rule.
 *
 * Required signals for a flower / organic embroidery design:
 *   - At least 3 `petal` features. Two or fewer petals do not read as a
 *     flower at typical embroidery scales.
 *   - One `flower-center` feature. The center is the visual focal point
 *     and the natural starting region for the stitch planner.
 *
 * Warning-only signals:
 *   - No `leaf` features → warning. Common for tight-crop bloom designs.
 *   - No `stem` features → warning. Common for petal-only designs.
 *
 * Provenance: spec — "petals + center for a flower".
 */

import type { FeatureRecord, PetalFeature } from '../../types/feature-record';
import type { ValidationIssue, ValidationResult, ValidationRule } from '../types';
import { orderIssues } from '../types';

const RULE_ID = 'botanical.flower@v1';
const MIN_PETALS = 3;

export const botanicalValidationRule: ValidationRule = {
  category: 'botanical',
  id: RULE_ID,
  validate(record: FeatureRecord): ValidationResult {
    const issues: ValidationIssue[] = [];

    const petals = record.features.filter((f): f is PetalFeature => f.kind === 'petal');
    const centers = record.features.filter((f) => f.kind === 'flower-center');
    const leaves = record.features.filter((f) => f.kind === 'leaf');
    const stems = record.features.filter((f) => f.kind === 'stem');

    if (petals.length < MIN_PETALS) {
      issues.push({
        code: 'botanical.insufficient-petals',
        severity: 'error',
        message: `Expected at least ${MIN_PETALS} petals; found ${petals.length}.`,
        expected: ['petal'],
        observed: petals.map((p, i) => p.siblingGroup ?? `petal[${i}]`),
      });
    }

    if (centers.length === 0) {
      issues.push({
        code: 'botanical.missing-center',
        severity: 'error',
        message: 'No flower center detected. The center anchors the stitch plan.',
        expected: ['flower-center'],
      });
    } else if (centers.length > 1) {
      issues.push({
        code: 'botanical.multiple-centers',
        severity: 'warning',
        message: `Detected ${centers.length} centers. Multi-bloom designs are supported but verify intent.`,
      });
    }

    if (leaves.length === 0) {
      issues.push({
        code: 'botanical.no-leaves',
        severity: 'warning',
        message: 'No leaves detected. Acceptable for tight-crop blooms.',
        expected: ['leaf'],
      });
    }

    if (stems.length === 0) {
      issues.push({
        code: 'botanical.no-stems',
        severity: 'warning',
        message: 'No stems detected. Acceptable for petal-only designs.',
        expected: ['stem'],
      });
    }

    const ordered = orderIssues(issues);
    return {
      category: 'botanical',
      ok: !ordered.some((i) => i.severity === 'error'),
      issues: ordered,
      ruleId: RULE_ID,
    };
  },
};
