import { comparePipelineResults } from '@/lib/embroidery/compare-metrics';
import type { EmbroideryPipelineResult } from '@/lib/embroidery/compare-pipelines';

function makeResult(
  pipeline: 'legacy' | 'modern',
  metrics: Partial<EmbroideryPipelineResult['metrics']>,
  warnings: string[] = [],
): EmbroideryPipelineResult {
  return {
    pipeline,
    success: true,
    metrics: {
      warningCount: warnings.length,
      ...metrics,
    },
    warnings,
    errors: [],
  };
}

describe('comparePipelineResults', () => {
  it('computes deltas when both metrics exist', () => {
    const legacy = makeResult('legacy', {
      stitchCount: 200,
      commandCount: 260,
      trimCount: 12,
      colorChangeCount: 4,
      fileSizeBytes: 5000,
    });

    const modern = makeResult('modern', {
      stitchCount: 180,
      commandCount: 220,
      trimCount: 7,
      colorChangeCount: 4,
      fileSizeBytes: 4600,
    });

    const comparison = comparePipelineResults(legacy, modern);

    expect(comparison.stitchCountDelta).toBe(-20);
    expect(comparison.commandCountDelta).toBe(-40);
    expect(comparison.trimCountDelta).toBe(-5);
    expect(comparison.colorChangeDelta).toBe(0);
    expect(comparison.fileSizeDeltaBytes).toBe(-400);
  });

  it('returns warning-only differences', () => {
    const legacy = makeResult('legacy', {}, ['legacy-only', 'shared-warning']);
    const modern = makeResult('modern', {}, ['modern-only', 'shared-warning']);

    const comparison = comparePipelineResults(legacy, modern);

    expect(comparison.modernWarningsOnly).toEqual(['modern-only']);
    expect(comparison.legacyWarningsOnly).toEqual(['legacy-only']);
  });
});
