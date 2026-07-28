import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';

describe('compare pipelines logo safety', () => {
  it('uses logo-fill prep assumptions and returns debug metadata for large logo fills', async () => {
    const response = await runModernPipelineSafely({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 0 0 L 100 0 L 100 100 L 0 100" fill="#ffffff"/><path d="M 40 20 L 60 20 L 60 80 L 40 80" fill="#1f4b7a"/></svg>',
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
    expect(response.metrics.stitchCount).toBeLessThanOrEqual(75000);
    expect(response.pipelineDebug).toMatchObject({
      fillCount: expect.any(Number),
      runningCount: expect.any(Number),
      coordinateStitchCount: expect.any(Number),
    });
  });

  it('preserves alternating paint order for layered logo fills', async () => {
    const response = await runModernPipelineSafely({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <path d="M 0 0 L 100 0 L 100 100 L 0 100 Z" fill="#0f2439"/>
        <path d="M 5 5 L 95 5 L 95 95 L 5 95 Z" fill="#fff"/>
        <path d="M 20 20 L 80 20 L 80 80 L 20 80 Z" fill="#0f2439"/>
        <path d="M 35 35 L 65 35 L 65 65 L 35 65 Z" fill="#fff"/>
      </svg>`,
      format: 'pes',
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
      },
    });

    expect(response.success).toBe(true);
    expect(response.metrics.colorChangeCount).toBeGreaterThanOrEqual(3);
  });
});
