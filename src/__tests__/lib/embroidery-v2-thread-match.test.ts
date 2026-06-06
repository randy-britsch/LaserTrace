import {
  rgbToLab,
  ciede2000,
  deltaE2000Rgb,
  matchThreads,
  svgToDesignIR,
  emptyRegionGraph,
  type DesignIR,
} from '@/lib/embroidery-v2';

describe('embroidery-v2 / color (sRGB → Lab + CIEDE2000)', () => {
  it('rgbToLab produces canonical values for white/black', () => {
    const white = rgbToLab([255, 255, 255]);
    expect(white.L).toBeCloseTo(100, 1);
    expect(white.a).toBeCloseTo(0, 1);
    expect(white.b).toBeCloseTo(0, 1);

    const black = rgbToLab([0, 0, 0]);
    expect(black.L).toBeCloseTo(0, 2);
  });

  it('CIEDE2000 of identical colors is 0', () => {
    expect(deltaE2000Rgb([200, 50, 50], [200, 50, 50])).toBeLessThan(1e-9);
  });

  it('CIEDE2000 reference pair (Sharma test #1) ≈ 2.0425', () => {
    // Sharma 2005 Table 1, row 1: Lab(50, 2.6772, -79.7751) vs (50, 0, -82.7485) → 2.0425.
    const a = { L: 50.0, a: 2.6772, b: -79.7751 };
    const b = { L: 50.0, a: 0.0, b: -82.7485 };
    expect(ciede2000(a, b)).toBeCloseTo(2.0425, 3);
  });

  it('orange vs red is perceptually closer than orange vs blue', () => {
    const orangeVsRed = deltaE2000Rgb([255, 140, 0], [255, 0, 0]);
    const orangeVsBlue = deltaE2000Rgb([255, 140, 0], [0, 0, 255]);
    expect(orangeVsRed).toBeLessThan(orangeVsBlue);
  });

  it('a near-perceptual-match (ΔE ≈ 1) is way under the 5.0 No-Match threshold', () => {
    const dE = deltaE2000Rgb([120, 60, 60], [122, 62, 60]);
    expect(dE).toBeLessThan(5.0);
  });
});

describe('embroidery-v2 / matchThreads', () => {
  function irWithColors(rgbs: Array<[number, number, number]>, names: string[] = []): DesignIR {
    return {
      schemaVersion: 1,
      units: 'mm',
      hoop: { widthMm: 100, heightMm: 100 },
      threads: rgbs.map((rgb, i) => ({
        id: `t${i}`,
        designColorName: names[i] ?? `color-${i}`,
        rgb,
      })),
      regions: [],
      topology: emptyRegionGraph(),
      meta: { sourceKind: 'svg', pipelineVersion: 'test' },
    };
  }

  it('matches a near-black design color to a catalog black with low ΔE', () => {
    const ir = irWithColors([[2, 2, 3]]);
    const stats = matchThreads(ir);
    expect(stats.matched).toBe(1);
    expect(stats.noMatch).toBe(0);
    const t = ir.threads[0];
    expect(t.matchedThread).toBeDefined();
    expect(t.matchConfidenceDeltaE!).toBeLessThan(5);
    // Catalog match must be near-black too.
    const [r, g, b] = t.matchedThread!.rgb;
    expect(r + g + b).toBeLessThan(60);
  });

  it('preserves designColorName when ΔE exceeds the No-Match threshold', () => {
    // Use a deliberately tight threshold so even a close palette match is rejected.
    const ir = irWithColors([[200, 0, 100]], ['Custom Magenta']);
    const stats = matchThreads(ir, { noMatchDeltaE: 0.001 });
    expect(stats.matched).toBe(0);
    expect(stats.noMatch).toBe(1);
    const t = ir.threads[0];
    expect(t.matchedThread).toBeUndefined();
    expect(t.designColorName).toBe('Custom Magenta');
    // ΔE should still be recorded even when not matched (for diagnostics).
    expect(t.matchConfidenceDeltaE).toBeGreaterThan(0.001);
  });

  it('palette restriction limits the search space', () => {
    const ir = irWithColors([[255, 100, 100]]);
    // High threshold so even a poor brother-only match is accepted; we only
    // care that the chosen catalog comes from the allowed set.
    matchThreads(ir, { paletteIds: ['brother-embroidery'], noMatchDeltaE: 100 });
    expect(ir.threads[0].matchedThread?.catalog).toBe('brother-embroidery');
  });

  it('overwrites previous match when called again', () => {
    const ir = irWithColors([[255, 100, 100]]);
    matchThreads(ir);
    const firstCatalog = ir.threads[0].matchedThread?.catalog;
    matchThreads(ir, { noMatchDeltaE: 0.001 });
    expect(ir.threads[0].matchedThread).toBeUndefined();
    // Previous matched info was cleared, not just stale.
    expect(firstCatalog).toBeDefined();
  });

  it('handles an IR with multiple threads in one pass', () => {
    const ir = irWithColors([[10, 10, 10], [240, 240, 240], [200, 30, 30]]);
    const stats = matchThreads(ir);
    expect(stats.matched + stats.noMatch).toBe(3);
    for (const t of ir.threads) {
      expect(t.matchConfidenceDeltaE).toBeGreaterThanOrEqual(0);
    }
  });

  it('integrates with svgToDesignIR end-to-end', () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 30 10 L 30 30 L 10 30 Z" fill="#ff0000"/>
  <path d="M 60 60 L 80 60 L 80 80 L 60 80 Z" fill="#000000"/>
</svg>`;
    const ir = svgToDesignIR(svg);
    expect(ir.threads).toHaveLength(2);
    matchThreads(ir);
    for (const t of ir.threads) {
      expect(t.matchedThread).toBeDefined();
      expect(t.matchConfidenceDeltaE!).toBeLessThan(5);
    }
  });
});
