/**
 * Cartoon validation rule.
 *
 * Required signals for a "face" embroidery design:
 *   - Exactly one `face` feature (multi-face designs are warned, not
 *     errored — sometimes intentional, e.g. two characters).
 *   - Two `eye` features, one per side.
 *   - One `mouth` feature.
 *   - One `outline` feature for the silhouette layer.
 *
 * Optional / warning-only:
 *   - Missing eyebrows → warning (many cartoon styles omit them).
 *   - `mouth.expression !== 'smile'` → info (digitizer may want to confirm
 *     expression intent before stitching).
 *
 * Provenance: the four "required" features come straight from the
 * refactor spec's acceptance criteria for the face category
 * ("both eyes + a smile for a face").
 */

import type { EyeFeature, Feature, FeatureRecord, MouthFeature } from '../../types/feature-record';
import type { ValidationIssue, ValidationResult, ValidationRule } from '../types';
import { orderIssues } from '../types';

const RULE_ID = 'cartoon.face@v1';

export const cartoonValidationRule: ValidationRule = {
  category: 'cartoon',
  id: RULE_ID,
  validate(record: FeatureRecord): ValidationResult {
    const issues: ValidationIssue[] = [];

    const faces = record.features.filter((f): f is Extract<Feature, { kind: 'face' }> => f.kind === 'face');
    const eyes = record.features.filter((f): f is EyeFeature => f.kind === 'eye');
    const mouths = record.features.filter((f): f is MouthFeature => f.kind === 'mouth');
    const outlines = record.features.filter((f) => f.kind === 'outline');
    const eyebrows = record.features.filter((f) => f.kind === 'eyebrow');

    if (faces.length === 0) {
      issues.push({
        code: 'cartoon.missing-face',
        severity: 'error',
        message: 'No face feature detected. Cartoon designs require a face bounding box.',
        expected: ['face'],
      });
    } else if (faces.length > 1) {
      issues.push({
        code: 'cartoon.multiple-faces',
        severity: 'warning',
        message: `Detected ${faces.length} faces. Multi-character designs are supported but verify intent.`,
        observed: faces.map((_, i) => `face[${i}]`),
      });
    }

    const leftEyes = eyes.filter((e) => e.side === 'left');
    const rightEyes = eyes.filter((e) => e.side === 'right');
    if (eyes.length < 2 || leftEyes.length === 0 || rightEyes.length === 0) {
      issues.push({
        code: 'cartoon.missing-eyes',
        severity: 'error',
        message: `Expected one left + one right eye; found ${leftEyes.length} left, ${rightEyes.length} right.`,
        expected: ['eye'],
        observed: eyes.map((e) => `eye:${e.side}`),
      });
    }

    if (mouths.length === 0) {
      issues.push({
        code: 'cartoon.missing-mouth',
        severity: 'error',
        message: 'No mouth feature detected. Cartoon faces require a mouth.',
        expected: ['mouth'],
      });
    } else if (mouths.length > 1) {
      issues.push({
        code: 'cartoon.multiple-mouths',
        severity: 'warning',
        message: `Detected ${mouths.length} mouths on a single design.`,
        observed: mouths.map((_, i) => `mouth[${i}]`),
      });
    } else if (mouths[0].expression && mouths[0].expression !== 'smile') {
      issues.push({
        code: 'cartoon.non-smile-expression',
        severity: 'info',
        message: `Mouth expression is '${mouths[0].expression}'. Verify intent before stitching.`,
        observed: [`mouth.expression:${mouths[0].expression}`],
      });
    }

    if (outlines.length === 0) {
      issues.push({
        code: 'cartoon.missing-outline',
        severity: 'error',
        message: 'No silhouette outline detected. Outlines anchor the base stitch layer.',
        expected: ['outline'],
      });
    }

    if (eyebrows.length === 0) {
      issues.push({
        code: 'cartoon.missing-eyebrows',
        severity: 'warning',
        message: 'No eyebrows detected. This is acceptable for stylized characters but worth confirming.',
        expected: ['eyebrow'],
      });
    }

    const ordered = orderIssues(issues);
    return {
      category: 'cartoon',
      ok: !ordered.some((i) => i.severity === 'error'),
      issues: ordered,
      ruleId: RULE_ID,
    };
  },
};
