import {
  embroideryFamilyCoverageFloors,
  embroideryFamilyFixtures,
  embroideryFamilyStressCoverageFloors,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import { embroideryFamilyBetaReadinessPolicy } from '@/__tests__/fixtures/embroidery-beta-readiness-policy';

describe('embroidery beta readiness policy governance (12P)', () => {
  it('defines readiness policy for every family', () => {
    const families = new Set<EmbroideryFixtureFamily>([
      'logo-flat',
      'line-art',
      'patch-illustration',
      'photo-like-manual-review',
    ]);

    for (const family of families) {
      expect(embroideryFamilyBetaReadinessPolicy[family]).toBeDefined();
    }
  });

  it('requires policy floors at least as strict as coverage floors', () => {
    for (const [family, floor] of Object.entries(embroideryFamilyCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      const policy = embroideryFamilyBetaReadinessPolicy[family];
      expect(policy.minFixtureCount).toBeGreaterThanOrEqual(floor);
      expect(policy.minStressFixtureCount).toBeGreaterThanOrEqual(embroideryFamilyStressCoverageFloors[family]);
      expect(policy.allowedPipelines.length).toBeGreaterThan(0);
      expect(policy.allowedQualityBands.length).toBeGreaterThan(0);
      expect(typeof policy.requireSafetyHold).toBe('boolean');
      expect(typeof policy.requireManualReviewBlock).toBe('boolean');
      expect(policy.requiredFieldMissingCountMax).toBeGreaterThanOrEqual(0);
      expect(policy.maxPolicyDriftWarnings).toBeGreaterThanOrEqual(0);
      expect(typeof policy.requireAllRequiredFields).toBe('boolean');
    }
  });

  it('keeps fixture policy and beta policy aligned by family', () => {
    for (const fixture of embroideryFamilyFixtures) {
      const policy = embroideryFamilyBetaReadinessPolicy[fixture.family];
      expect(policy.allowedPipelines).toContain(fixture.policy.expectedPipeline);
      for (const band of fixture.policy.allowedQualityBands) {
        expect(policy.allowedQualityBands).toContain(band);
      }

      if (fixture.policy.expectedManualReviewBlock) {
        expect(policy.requireManualReviewBlock).toBe(true);
      }
      if (fixture.expectations.safetyMustHold) {
        expect(policy.requireSafetyHold).toBe(true);
      }
      if (fixture.evidenceTier === 'stress-edge') {
        expect(policy.minStressFixtureCount).toBeGreaterThan(0);
      }

      expect(policy.requiredFieldMissingCountMax).toBe(0);
      expect(policy.maxPolicyDriftWarnings).toBe(0);
      expect(policy.requireAllRequiredFields).toBe(true);
    }
  });

  it('keeps photo-like/manual-review thresholds strict and safely blocked', () => {
    const policy = embroideryFamilyBetaReadinessPolicy['photo-like-manual-review'];

    expect(policy.allowedPipelines).toEqual(['manual-review']);
    expect(policy.allowedQualityBands).toEqual(['blocked']);
    expect(policy.requireManualReviewBlock).toBe(true);
    expect(policy.requiredFieldMissingCountMax).toBe(0);
    expect(policy.maxPolicyDriftWarnings).toBe(0);
    expect(policy.requireAllRequiredFields).toBe(true);
  });
});
