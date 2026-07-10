import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';

describe('compare pipelines logo recovery', () => {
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
