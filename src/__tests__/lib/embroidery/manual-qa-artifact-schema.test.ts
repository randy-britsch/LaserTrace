import { assertManualQaArtifactSchema } from '@/lib/embroidery/manual-qa-artifact-schema';

function makeArtifact() {
  return {
    startedAt: '2026-06-19T00:00:00.000Z',
    finishedAt: '2026-06-19T00:10:00.000Z',
    baseUrl: 'http://localhost:3000',
    targetFormat: 'dst',
    note: 'thin-pass artifact',
    results: [
      {
        image: 'Westlake logo',
        family: 'logo',
        fixtureFamily: 'logo-flat',
        detectedPipeline: 'logo-fill',
        modernEligible: true,
        objectCountsByRole: {
          fill: 2,
          satin: 1,
          running: 0,
          ignored: 3,
          review: 1,
          total: 7,
        },
        warnings: {
          analysis: ['ok'],
          prepare: ['ok'],
          coordinate: ['ok'],
          legacy: [],
          modern: [],
          export: [],
        },
        stitchCount: { coordinate: 123 },
        trimCount: { coordinate: 3 },
        colorChanges: { coordinate: 2 },
        fileSize: { modernExportBytes: 900 },
        previewQuality: 'mixed',
        exportTrustworthy: 'mixed',
        quality: {
          overallQuality: 'promising',
          coverageScore: 0.9,
          safetyScore: 1,
          confidenceScore: 0.9,
          reviewBurdenScore: 0.8,
          debugCompletenessScore: 0.9,
          reasons: ['modern coordinate output was produced'],
        },
        majorIssue: 'none',
        nextInvestment: 'none',
      },
    ],
  };
}

describe('manual QA artifact schema gate', () => {
  it('accepts artifact payload with required top-level and result fields', () => {
    expect(() => assertManualQaArtifactSchema(makeArtifact())).not.toThrow();
  });

  it('rejects artifact payload missing required result keys', () => {
    const artifact = makeArtifact();
    delete (artifact.results[0] as { majorIssue?: string }).majorIssue;

    expect(() => assertManualQaArtifactSchema(artifact)).toThrow(/majorIssue/);
  });
});
