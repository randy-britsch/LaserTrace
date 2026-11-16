import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';
import { readPes } from '@/lib/processing/embroidery-reader';
import { analyzePesStitches } from '@/lib/embroidery/pes-stitch-diagnostics';

describe('compare pipelines logo recovery', () => {
  it('uses the selected fill method in a 50 mm heart PES export', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 50 88 C 32 70 10 55 10 32 C 10 8 39 9 50 28 C 61 9 90 8 90 32 C 90 55 68 70 50 88 Z" fill="#e00000"/></svg>';
    const options = {
      widthMm: 100,
      heightMm: 100,
      designWidthMm: 50,
      fitArtworkToHoop: true,
      classificationMode: 'logo-fill' as const,
      pathAwareFill: true,
      defaultFillAngleDeg: 45,
    };
    const tatami = await runModernPipelineSafely({ svg, format: 'pes', options: { ...options, fillMethod: 'tatami' } });
    const underlay = await runModernPipelineSafely({ svg, format: 'pes', options: { ...options, fillMethod: 'tatami_underlay' } });

    expect(tatami.success).toBe(true);
    expect(underlay.success).toBe(true);
    expect(underlay.metrics.stitchCount ?? 0).toBeGreaterThan(tatami.metrics.stitchCount ?? 0);
    expect(underlay.warnings?.some((warning) => warning.includes('underlay skipped'))).toBe(false);
    const decoded = analyzePesStitches(readPes(Buffer.from(underlay.fileBase64 ?? '', 'base64')));
    expect(decoded.commandCounts.stitches).toBeGreaterThan(2400);
    expect(decoded.commandCounts.stitches).toBeLessThan(3000);
    expect(decoded.sewnBounds?.maxX).toBe(75);
    expect(decoded.sewnBounds?.minX).toBe(25);
    expect(decoded.sewingRuns.count).toBe(1);
    expect(decoded.commandCounts.trims).toBe(0);
    expect(decoded.stitchLengths.zero).toBe(0);
    expect(decoded.stitchLengths.maxConsecutiveUnderHalfMm).toBeLessThanOrEqual(10);
  });

  it('recovers additional logo regions while remaining under safety budget', async () => {
    const response = await runModernPipelineSafely({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 0 0 L 100 0 L 100 100 L 0 100 Z" fill="#ffffff"/><path d="M 14 18 L 48 18 L 48 58 L 14 58 Z" fill="#1f4b7a"/><path d="M 58 16 L 92 16 L 92 24 L 58 24 Z" fill="#1f4b7a"/></svg>',
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
        defaultFillAngleDeg: 45,
      },
    });

    expect(response.success).toBe(true);
    expect(response.pipelineDebug).toBeDefined();
    expect((response.pipelineDebug?.fillCount ?? 0) + (response.pipelineDebug?.satinCount ?? 0)).toBeGreaterThanOrEqual(2);
    expect(response.pipelineDebug?.reviewCount ?? 99).toBeLessThan(5);
    expect(response.metrics.stitchCount ?? 100000).toBeLessThan(75000);
  });
});
