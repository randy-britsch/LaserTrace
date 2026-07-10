import { assertManualQaQualitySchema } from '@/lib/embroidery/manual-qa-quality-schema';

describe('manual QA quality schema gate', () => {
  it('accepts results with all required quality fields', () => {
    expect(() => {
      assertManualQaQualitySchema([
        {
          image: 'Westlake logo',
          quality: {
            overallQuality: 'promising',
            coverageScore: 1,
            safetyScore: 0.95,
            confidenceScore: 0.9,
            reviewBurdenScore: 0.8,
            debugCompletenessScore: 0.85,
            reasons: ['modern coordinate output was produced'],
          },
        },
      ]);
    }).not.toThrow();
  });

  it('rejects results missing required quality fields', () => {
    expect(() => {
      assertManualQaQualitySchema([
        {
          image: 'Westlake mascot photo-like',
          quality: {
            overallQuality: 'blocked',
            coverageScore: 0.1,
            safetyScore: 1,
            confidenceScore: 0.9,
            reviewBurdenScore: 1,
            debugCompletenessScore: Number.NaN,
            reasons: [],
          },
        },
      ]);
    }).toThrow(/missing numeric quality field 'debugCompletenessScore'|reasons must be a non-empty array/);
  });
});
