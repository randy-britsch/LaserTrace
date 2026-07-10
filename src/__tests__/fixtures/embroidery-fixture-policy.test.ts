import {
  embroideryFamilyFixtures,
  embroideryFamilyCoverageFloors,
  embroideryFamilyStressCoverageFloors,
  type EmbroideryFamilyFixture,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';

describe('embroidery fixture policy governance (12M)', () => {
  it('requires policy metadata on every fixture entry', () => {
    for (const fixture of embroideryFamilyFixtures) {
      expect(fixture.policy).toBeDefined();
      expect(fixture.policy.expectedPipeline).toMatch(/^(logo-fill|line-running|patch-simplified|manual-review)$/);
      expect(typeof fixture.policy.expectedManualReviewBlock).toBe('boolean');
      expect(Array.isArray(fixture.policy.allowedQualityBands)).toBe(true);
      expect(fixture.policy.allowedQualityBands.length).toBeGreaterThan(0);
      expect(fixture.evidenceTier).toMatch(/^(baseline|stress-edge)$/);
      for (const band of fixture.policy.allowedQualityBands) {
        expect(band).toMatch(/^(blocked|poor|mixed|promising)$/);
      }
    }
  });

  it('enforces family-level policy/expectation consistency', () => {
    for (const fixture of embroideryFamilyFixtures) {
      if (fixture.family === 'photo-like-manual-review') {
        expect(fixture.policy.expectedPipeline).toBe('manual-review');
        expect(fixture.policy.expectedManualReviewBlock).toBe(true);
        expect(fixture.policy.allowedQualityBands).toEqual(['blocked']);
      }
      if (fixture.family === 'logo-flat') {
        expect(fixture.policy.expectedPipeline).toBe('logo-fill');
      }
      if (fixture.family === 'line-art') {
        expect(['line-running', 'manual-review']).toContain(fixture.policy.expectedPipeline);
      }
      if (fixture.family === 'patch-illustration') {
        expect(['manual-review', 'patch-simplified']).toContain(fixture.policy.expectedPipeline);
      }
    }
  });

  it('enforces minimum fixture coverage floors by family', () => {
    const counts: Record<EmbroideryFixtureFamily, number> = {
      'logo-flat': 0,
      'line-art': 0,
      'patch-illustration': 0,
      'photo-like-manual-review': 0,
    };
    const stressCounts: Record<EmbroideryFixtureFamily, number> = {
      'logo-flat': 0,
      'line-art': 0,
      'patch-illustration': 0,
      'photo-like-manual-review': 0,
    };

    for (const fixture of embroideryFamilyFixtures) {
      counts[fixture.family] += 1;
      if (fixture.evidenceTier === 'stress-edge') {
        stressCounts[fixture.family] += 1;
      }
    }

    for (const [family, floor] of Object.entries(embroideryFamilyCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      expect(counts[family]).toBeGreaterThanOrEqual(floor);
    }
    for (const [family, floor] of Object.entries(embroideryFamilyStressCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      expect(stressCounts[family]).toBeGreaterThanOrEqual(floor);
    }
  });

  it('requires stable fixture ids and no duplicates', () => {
    const seen = new Set<string>();
    for (const fixture of embroideryFamilyFixtures) {
      expect(fixture.id).toMatch(/^[a-z0-9-]+$/);
      expect(seen.has(fixture.id)).toBe(false);
      seen.add(fixture.id);
    }
  });
});
