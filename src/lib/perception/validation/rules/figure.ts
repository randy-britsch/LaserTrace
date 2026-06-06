/**
 * Figure / statue validation rule.
 *
 * Required signals for a figure / statue embroidery design (e.g. the
 * Angel Moroni):
 *   - One `silhouette` feature. Without a clean silhouette the figure
 *     loses its readability against the fabric.
 *   - At least one named `sub-feature` (e.g. 'trumpet', 'raised-arm',
 *     'robe-fold'). A bare silhouette without sub-features is a blob.
 *
 * Warning-only signals:
 *   - No `skeleton` polylines → warning. Optional but useful for routing
 *     long thin elements (raised arm, trumpet stem) as satin columns.
 *
 * Provenance: spec — "silhouette + trumpet + raised arm for the Angel
 * Moroni". The trumpet/raised-arm specifics are validated as generic
 * sub-features so the rule applies to non-Moroni statues too; designers
 * can name sub-features whatever fits the source.
 */

import type { FeatureRecord, SubFeature } from '../../types/feature-record';
import type { ValidationIssue, ValidationResult, ValidationRule } from '../types';
import { orderIssues } from '../types';

const RULE_ID = 'figure.statue@v1';

export const figureValidationRule: ValidationRule = {
  category: 'figure',
  id: RULE_ID,
  validate(record: FeatureRecord): ValidationResult {
    const issues: ValidationIssue[] = [];

    const silhouettes = record.features.filter((f) => f.kind === 'silhouette');
    const subFeatures = record.features.filter((f): f is SubFeature => f.kind === 'sub-feature');
    const skeletons = record.features.filter((f) => f.kind === 'skeleton');

    if (silhouettes.length === 0) {
      issues.push({
        code: 'figure.missing-silhouette',
        severity: 'error',
        message: 'No silhouette detected. Figure designs require a clean foreground polygon.',
        expected: ['silhouette'],
      });
    } else if (silhouettes.length > 1) {
      issues.push({
        code: 'figure.multiple-silhouettes',
        severity: 'warning',
        message: `Detected ${silhouettes.length} silhouettes. Group designs may not stitch as expected.`,
      });
    }

    if (subFeatures.length === 0) {
      issues.push({
        code: 'figure.no-sub-features',
        severity: 'error',
        message: 'No named sub-features detected (e.g. trumpet, raised-arm, robe-fold).',
        expected: ['sub-feature'],
      });
    }

    if (skeletons.length === 0) {
      issues.push({
        code: 'figure.no-skeleton',
        severity: 'warning',
        message: 'No skeleton polylines detected. Long thin sub-features may not route as satin columns.',
        expected: ['skeleton'],
      });
    }

    const ordered = orderIssues(issues);
    return {
      category: 'figure',
      ok: !ordered.some((i) => i.severity === 'error'),
      issues: ordered,
      ruleId: RULE_ID,
    };
  },
};
