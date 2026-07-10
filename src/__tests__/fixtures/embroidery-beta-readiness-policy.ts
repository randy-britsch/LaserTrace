import {
  embroideryFamilyCoverageFloors,
  embroideryFamilyStressCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';

export interface EmbroideryFamilyBetaReadinessPolicy {
  minFixtureCount: number;
  minStressFixtureCount: number;
  allowedPipelines: Array<'logo-fill' | 'line-running' | 'patch-simplified' | 'manual-review'>;
  allowedQualityBands: Array<'blocked' | 'poor' | 'mixed' | 'promising'>;
  requireSafetyHold: boolean;
  requireManualReviewBlock: boolean;
  requiredFieldMissingCountMax: number;
  maxPolicyDriftWarnings: number;
  requireAllRequiredFields: boolean;
}

export const embroideryFamilyBetaReadinessPolicy: Record<EmbroideryFixtureFamily, EmbroideryFamilyBetaReadinessPolicy> = {
  'logo-flat': {
    minFixtureCount: embroideryFamilyCoverageFloors['logo-flat'],
    minStressFixtureCount: embroideryFamilyStressCoverageFloors['logo-flat'],
    allowedPipelines: ['logo-fill'],
    allowedQualityBands: ['blocked', 'mixed', 'promising'],
    requireSafetyHold: true,
    requireManualReviewBlock: false,
    requiredFieldMissingCountMax: 0,
    maxPolicyDriftWarnings: 0,
    requireAllRequiredFields: true,
  },
  'line-art': {
    minFixtureCount: embroideryFamilyCoverageFloors['line-art'],
    minStressFixtureCount: embroideryFamilyStressCoverageFloors['line-art'],
    allowedPipelines: ['line-running', 'manual-review'],
    allowedQualityBands: ['blocked', 'poor', 'mixed', 'promising'],
    requireSafetyHold: true,
    requireManualReviewBlock: false,
    requiredFieldMissingCountMax: 0,
    maxPolicyDriftWarnings: 0,
    requireAllRequiredFields: true,
  },
  'patch-illustration': {
    minFixtureCount: embroideryFamilyCoverageFloors['patch-illustration'],
    minStressFixtureCount: embroideryFamilyStressCoverageFloors['patch-illustration'],
    allowedPipelines: ['patch-simplified', 'manual-review'],
    allowedQualityBands: ['poor', 'mixed', 'promising'],
    requireSafetyHold: true,
    requireManualReviewBlock: false,
    requiredFieldMissingCountMax: 0,
    maxPolicyDriftWarnings: 0,
    requireAllRequiredFields: true,
  },
  'photo-like-manual-review': {
    minFixtureCount: embroideryFamilyCoverageFloors['photo-like-manual-review'],
    minStressFixtureCount: embroideryFamilyStressCoverageFloors['photo-like-manual-review'],
    allowedPipelines: ['manual-review'],
    allowedQualityBands: ['blocked'],
    requireSafetyHold: true,
    requireManualReviewBlock: true,
    requiredFieldMissingCountMax: 0,
    maxPolicyDriftWarnings: 0,
    requireAllRequiredFields: true,
  },
};
