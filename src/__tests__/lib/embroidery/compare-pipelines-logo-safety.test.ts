import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';

describe('compare pipelines logo safety', () => {
  it('keeps a wide gold outline as a stitched color in the machine preview', async () => {
    const response = await runModernPipelineSafely({
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60">
        <path d="M 0 0 H 60 V 60 H 0 Z M 8 8 H 52 V 52 H 8 Z" fill="#c6ac7d" fill-rule="evenodd"/>
        <path d="M 16 16 H 44 V 44 H 16 Z" fill="#323972"/>
      </svg>`,
      format: 'pes',
      options: {
        widthMm: 60,
        heightMm: 60,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
        includePreviewSvg: true,
      },
    });

    expect(response.success).toBe(true);
    expect(response.pipelineDebug?.reviewCount).toBe(0);
    expect(response.previewSvg).toContain('data-thread-color="#c6ac7d"');
    expect(response.previewSvg).toContain('data-thread-color="#323972"');
  });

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

  it('uses the requested dense row spacing for automatic logo fills', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M 20 20 H 80 V 80 H 20 Z" fill="#1f4b7a"/></svg>';
    const base = {
      svg,
      format: 'pes' as const,
      options: {
        widthMm: 100,
        heightMm: 100,
        classificationMode: 'logo-fill' as const,
        pathAwareFill: true,
      },
    };
    const loose = await runModernPipelineSafely({
      ...base,
      options: { ...base.options, rowSpacingMm: 0.7 },
    });
    const dense = await runModernPipelineSafely({
      ...base,
      options: { ...base.options, rowSpacingMm: 0.35 },
    });

    expect(loose.success).toBe(true);
    expect(dense.success).toBe(true);
    expect(dense.metrics.stitchCount).toBeGreaterThan(loose.metrics.stitchCount ?? 0);
  });

  it('keeps 160 mm logo fills dense when their traced paths occupy only part of their bounds', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 160">
      <path fill="#0d223f" d="M 5 5 h 14 v 22 h -14 Z M 80 8 h 14 v 22 h -14 Z M 8 126 h 14 v 22 h -14 Z M 78 125 h 16 v 24 h -16 Z"/>
      <path fill="#3b638d" d="M 28 34 h 9 v 30 h -9 Z M 60 36 h 9 v 30 h -9 Z M 29 91 h 10 v 30 h -10 Z M 61 90 h 9 v 29 h -9 Z"/>
      <path fill="#6eabe3" d="M 43 8 h 10 v 20 h -10 Z M 42 132 h 12 v 16 h -12 Z M 5 70 h 15 v 9 h -15 Z M 80 72 h 14 v 9 h -14 Z"/>
    </svg>`;
    const response = await runModernPipelineSafely({
      svg,
      format: 'pes',
      options: {
        widthMm: 160,
        heightMm: 260,
        designWidthMm: 160,
        fitArtworkToHoop: true,
        classificationMode: 'logo-fill',
        pathAwareFill: true,
        rowSpacingMm: 0.35,
      },
    });

    expect(response.success).toBe(true);
    const unifiedSpacingWarnings = response.warnings.flatMap((warning) => {
      const match = warning.match(/logo fill spacing unified to ([0-9.]+) mm/);
      return match ? [Number(match[1])] : [];
    });
    expect(unifiedSpacingWarnings.every((spacing) => spacing <= 0.4)).toBe(true);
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

  it('uses dense fill plus satin outline at the requested 160 mm design width', async () => {
    const response = await runModernPipelineSafely({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M 5 5 H 95 V 95 H 5 Z M 35 35 H 65 V 65 H 35 Z" fill="#000000" fill-rule="evenodd"/></svg>',
      format: 'pes',
      options: {
        widthMm: 160,
        heightMm: 260,
        designWidthMm: 160,
        classificationMode: 'logo-fill',
        stitchType: 'auto_fill_outline',
        rowSpacingMm: 0.4,
        fillStitchLengthMm: 3,
        includePreviewSvg: true,
      },
    });

    expect(response.success).toBe(true);
    expect(response.metrics.stitchCount).toBeGreaterThan(20000);
    expect(response.pipelineDebug).toMatchObject({
      fillCount: 1,
      satinCount: 1,
      warnings: [expect.stringContaining('Dense 0.2 mm fill with satin outlines')],
    });
    expect(response.previewSvg).toContain('stroke="#000000"');
  });
});
