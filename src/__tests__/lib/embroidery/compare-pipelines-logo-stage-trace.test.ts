import { runModernPipelineSafely } from '@/lib/embroidery/compare-pipelines';

// NiCE-style wordmark: white background block plus four small letter glyphs on a
// shared baseline. Used to exercise the logo-flat stage trace end to end.
const NICE_WORDMARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">'
  + '<path d="M 0 0 L 100 0 L 100 60 L 0 60 Z" fill="#ffffff"/>'
  + '<path d="M 10 20 L 18 20 L 18 40 L 10 40 Z" fill="#111111"/>'
  + '<path d="M 24 20 L 28 20 L 28 40 L 24 40 Z" fill="#111111"/>'
  + '<path d="M 34 20 L 46 20 L 46 40 L 34 40 Z" fill="#111111"/>'
  + '<path d="M 52 20 L 64 20 L 64 40 L 52 40 Z" fill="#111111"/>'
  + '</svg>';

// Same proportions as the NiCE-style wordmark above, but in a larger source
// viewBox. This reproduces the real vectorized-logo failure: object bounds are
// scaled to millimeters, while path-aware fill used to emit source-space
// coordinates that landed outside the preview viewBox.
const SCALED_NICE_WORDMARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600">'
  + '<path d="M 0 0 L 1000 0 L 1000 600 L 0 600 Z" fill="#ffffff"/>'
  + '<path d="M 100 200 L 180 200 L 180 400 L 100 400 Z" fill="#111111"/>'
  + '<path d="M 240 200 L 280 200 L 280 400 L 240 400 Z" fill="#111111"/>'
  + '<path d="M 340 200 L 460 200 L 460 400 L 340 400 Z" fill="#111111"/>'
  + '<path d="M 520 200 L 640 200 L 640 400 L 520 400 Z" fill="#111111"/>'
  + '</svg>';

function previewPathExtent(svg: string): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
} {
  const points: Array<{ x: number; y: number }> = [];
  for (const match of svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)) {
    const numbers = match[1].match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      points.push({ x: numbers[i], y: numbers[i + 1] });
    }
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

describe('compare pipelines logo-flat stage trace', () => {
  it('emits a logo-flat stage trace for a wordmark run', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'logo-fill',
        includePreviewSvg: true,
      },
    });

    expect(response.success).toBe(true);
    const trace = response.pipelineDebug?.logoStageTrace;
    expect(trace).toBeDefined();
    expect(trace?.family).toBe('logo-flat');
    expect(trace?.stages.prepare.inputObjectCount).toBeGreaterThan(0);
    expect(trace?.stages).toHaveProperty('stitchPlan');
    expect(trace?.stages).toHaveProperty('coordinates');
    expect(trace?.stages).toHaveProperty('preview');
    expect(trace?.stages.preview.hasPreviewSvg).toBe(true);
    expect(['prepare', 'stitch-plan', 'coordinates', 'preview', 'none']).toContain(
      trace?.fidelityLossStage,
    );
  });

  it('does not emit the logo-flat trace for line-art runs', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'line-running',
      },
    });

    expect(response.pipelineDebug?.logoStageTrace).toBeUndefined();
  });

  it('does not emit the logo-flat trace for patch-illustration runs', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'patch-simplified',
      },
    });

    expect(response.pipelineDebug?.logoStageTrace).toBeUndefined();
  });

  it('does not emit the logo-flat trace for photo-like/manual-review runs (no logo-fill mode)', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        // photo-like / manual-review never opts into the logo-fill path
      },
    });

    expect(response.pipelineDebug?.logoStageTrace).toBeUndefined();
  });
});

describe('logo-flat wordmark fill fidelity', () => {
  it('fills wordmark letterforms instead of collapsing to a bounds approximation', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'logo-fill',
        includePreviewSvg: true,
      },
    });

    expect(response.success).toBe(true);
    // Four filled letterforms should produce hundreds of stitches, not the ~33 the
    // NaN-spacing collapse left behind.
    expect(response.metrics?.stitchCount ?? 0).toBeGreaterThan(200);

    const warnings = response.pipelineDebug?.warnings ?? [];
    expect(
      warnings.some((warning) => warning.includes('Path-aware fill produced no segments')),
    ).toBe(false);
    expect(
      warnings.some((warning) => warning.includes('fill generated from bounds approximation')),
    ).toBe(false);

    // With the fill restored there is no fidelity loss to report.
    expect(response.pipelineDebug?.logoStageTrace?.fidelityLossStage).toBe('none');
  });

  it('keeps scaled NiCE-style wordmark fill extents inside the modern preview viewBox', async () => {
    const response = await runModernPipelineSafely({
      svg: SCALED_NICE_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'logo-fill',
        includePreviewSvg: true,
        defaultFillAngleDeg: 0,
      },
    });

    expect(response.success).toBe(true);
    expect(response.metrics?.stitchCount ?? 0).toBeGreaterThan(200);
    expect(response.metrics?.stitchCount ?? Number.POSITIVE_INFINITY).toBeLessThan(75000);

    const trace = response.pipelineDebug?.logoStageTrace;
    expect(trace?.wordmarkDetected).toBe(true);
    expect(trace?.stages.stitchPlan.fillOps).toBeGreaterThanOrEqual(4);
    expect(trace?.stages.coordinates.stitchCount).toBeGreaterThan(200);
    expect(trace?.fidelityLossStage).toBe('none');

    const warnings = response.pipelineDebug?.warnings ?? [];
    expect(
      warnings.some((warning) => warning.includes('Path-aware fill produced no segments')),
    ).toBe(false);
    expect(
      warnings.some((warning) => warning.includes('fill generated from bounds approximation')),
    ).toBe(false);

    const extent = previewPathExtent(response.previewSvg ?? '');
    expect(extent.minX).toBeGreaterThanOrEqual(9.5);
    expect(extent.maxX).toBeLessThanOrEqual(64.5);
    expect(extent.minY).toBeGreaterThanOrEqual(19.5);
    expect(extent.maxY).toBeLessThanOrEqual(40.5);
    expect(extent.width).toBeGreaterThan(50);
    expect(extent.height).toBeGreaterThan(18);
  });
});

// NiCE-style compound wordmark with real letter counters (holes). Each "O" glyph
// is a single compound <path>: an outer ring plus an inner counter subpath. This
// exercises the even-odd compound fill rule that logo-flat opts into so counters
// are carved out instead of being flooded solid as independent rings.
const NICE_COUNTER_WORDMARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">'
  + '<path d="M 0 0 L 100 0 L 100 60 L 0 60 Z" fill="#ffffff"/>'
  + '<path d="M 10 15 L 34 15 L 34 45 L 10 45 Z M 17 22 L 27 22 L 27 38 L 17 38 Z" fill="#111111"/>'
  + '<path d="M 44 15 L 68 15 L 68 45 L 44 45 Z M 51 22 L 61 22 L 61 38 L 51 38 Z" fill="#111111"/>'
  + '</svg>';

describe('logo-flat compound wordmark counter fidelity', () => {
  it('carves letter counters with even-odd fill instead of approximating independent rings', async () => {
    const response = await runModernPipelineSafely({
      svg: NICE_COUNTER_WORDMARK_SVG,
      format: 'dst',
      options: {
        widthMm: 100,
        heightMm: 60,
        classificationMode: 'logo-fill',
        includePreviewSvg: true,
      },
    });

    expect(response.success).toBe(true);
    // Two ring-shaped letters still produce a substantial bounded fill.
    expect(response.metrics?.stitchCount ?? 0).toBeGreaterThan(200);

    const warnings = response.pipelineDebug?.warnings ?? [];
    // Logo-flat opts into even-odd, so the compound approximation warning is gone.
    expect(
      warnings.some((warning) =>
        warning.includes('Compound paths are approximated as independent filled rings'),
      ),
    ).toBe(false);
    // The fill is real path-aware geometry, never the bounds fallback.
    expect(
      warnings.some((warning) => warning.includes('Path-aware fill produced no segments')),
    ).toBe(false);
    expect(
      warnings.some((warning) => warning.includes('fill generated from bounds approximation')),
    ).toBe(false);

    expect(response.pipelineDebug?.logoStageTrace?.fidelityLossStage).toBe('none');
  });
});
