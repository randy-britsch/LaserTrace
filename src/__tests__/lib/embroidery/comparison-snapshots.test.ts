import {
  buildEmbroideryComparisonSnapshot,
  runComparisonSnapshots,
} from '@/lib/embroidery/comparison-snapshot';
import { loadCoreEmbroideryFixtures } from '@/lib/embroidery/comparison-fixtures';
import type { EmbroideryPipelineResult } from '@/lib/embroidery/compare-pipelines';

function mockPipelineResult(
  pipeline: 'legacy' | 'modern',
  overrides: Partial<EmbroideryPipelineResult>,
): EmbroideryPipelineResult {
  return {
    pipeline,
    success: true,
    metrics: {
      warningCount: 0,
      ...overrides.metrics,
    },
    warnings: overrides.warnings ?? [],
    errors: overrides.errors ?? [],
    ...overrides,
  };
}

describe('embroidery comparison snapshots', () => {
  it('builds snapshot from comparison result and omits large/volatile payload fields', () => {
    const legacy = mockPipelineResult('legacy', {
      fileBase64: 'AAAAAA',
      previewSvg: '<svg />',
      metrics: {
        fileSizeBytes: 1000,
        commandCount: 100,
        stitchCount: 80,
        jumpCount: 5,
        trimCount: 4,
        colorChangeCount: 2,
        threadChanges: 2,
        warningCount: 1,
      },
      warnings: ['legacy warning'],
      errors: ['legacy error'],
    });

    const modern = mockPipelineResult('modern', {
      fileBase64: 'BBBBBB',
      previewSvg: '<svg />',
      metrics: {
        fileSizeBytes: 900,
        commandCount: 90,
        stitchCount: 70,
        jumpCount: 4,
        trimCount: 3,
        colorChangeCount: 2,
        threadChanges: 2,
        warningCount: 2,
      },
      warnings: ['modern warning'],
      errors: [],
    });

    const snapshot = buildEmbroideryComparisonSnapshot({
      fixtureName: 'demo',
      format: 'dst',
      legacy,
      modern,
      includeGeneratedAt: false,
    });

    expect(snapshot.generatedAt).toBeUndefined();

    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain('fileBase64');
    expect(serialized).not.toContain('previewSvg');

    expect(snapshot.legacy.errorCount).toBe(1);
    expect(snapshot.modern.errorCount).toBe(0);
    expect(snapshot.deltas.stitchCountDelta).toBe(-10);
  });

  it('runs fixed fixture set and matches committed snapshots for dst', async () => {
    const fixtures = loadCoreEmbroideryFixtures();

    const snapshots = await runComparisonSnapshots({
      fixtures,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
      },
    });

    expect(snapshots.length).toBe(fixtures.length);
    expect(snapshots).toMatchSnapshot();
  });

  it('reports meaningful metric changes in snapshot deltas', async () => {
    const fixtures = loadCoreEmbroideryFixtures();

    const snapshots = await runComparisonSnapshots({
      fixtures,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
      },
    });

    const hasAnyDelta = snapshots.some((snapshot) => {
      const { deltas } = snapshot;
      return [
        deltas.stitchCountDelta,
        deltas.commandCountDelta,
        deltas.trimCountDelta,
        deltas.colorChangeDelta,
        deltas.fileSizeDeltaBytes,
      ].some((value) => typeof value === 'number' && value !== 0);
    });

    expect(hasAnyDelta).toBe(true);
  });
});
