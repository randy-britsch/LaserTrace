import type { EmbroideryQualityScore } from './quality-score';

export interface ManualQaQualityResult {
  image: string;
  quality: EmbroideryQualityScore;
}

const REQUIRED_NUMBER_FIELDS: Array<keyof EmbroideryQualityScore> = [
  'coverageScore',
  'safetyScore',
  'confidenceScore',
  'reviewBurdenScore',
  'debugCompletenessScore',
];

const REQUIRED_BANDS = new Set(['blocked', 'poor', 'mixed', 'promising']);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function assertManualQaQualitySchema(results: ManualQaQualityResult[]): void {
  for (const result of results) {
    const prefix = `manual-qa result for ${result.image}`;
    const quality = result.quality;

    if (!quality || typeof quality !== 'object') {
      throw new Error(`${prefix}: missing quality object`);
    }

    if (!REQUIRED_BANDS.has(quality.overallQuality)) {
      throw new Error(`${prefix}: invalid overallQuality '${String(quality.overallQuality)}'`);
    }

    for (const field of REQUIRED_NUMBER_FIELDS) {
      if (!isFiniteNumber(quality[field])) {
        throw new Error(`${prefix}: missing numeric quality field '${String(field)}'`);
      }
    }

    if (!Array.isArray(quality.reasons) || quality.reasons.length === 0) {
      throw new Error(`${prefix}: reasons must be a non-empty array`);
    }

    for (const reason of quality.reasons) {
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        throw new Error(`${prefix}: reasons must contain non-empty strings`);
      }
    }
  }
}
