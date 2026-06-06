import { svgToDesignIR, classifySatins } from '@/lib/embroidery-v2';
import type { DesignIR } from '@/lib/embroidery-v2';

const wrap = (paths: string) => `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  ${paths}
</svg>`;

describe('embroidery-v2 / classifySatins', () => {
  it('reclassifies a long thin axis-aligned strip as a satin column', () => {
    // 60mm long, 2mm wide horizontal strip — clearly satin.
    const svg = wrap('<path d="M 20 49 L 80 49 L 80 51 L 20 51 Z" fill="#000"/>');
    const ir = svgToDesignIR(svg);
    expect(ir.regions[0].role).toBe('fill');

    const { ir: out, stats } = classifySatins(ir);
    expect(stats.considered).toBe(1);
    expect(stats.reclassified).toBe(1);
    expect(out.regions[0].role).toBe('satin');
    if (out.regions[0].geometry.kind !== 'rails') throw new Error('expected rails');
    const [railA, railB] = out.regions[0].geometry.rails.rails;
    expect(railA.length).toBeGreaterThanOrEqual(2);
    expect(railB.length).toBeGreaterThanOrEqual(2);
  });

  it('reclassifies a diagonal strip (PCA-driven OBB)', () => {
    // Long thin parallelogram-ish strip at ~45°. Width ≈ 2.8mm, length ≈ 56mm.
    const svg = wrap(
      '<path d="M 20 22 L 60 62 L 62 60 L 22 20 Z" fill="#222"/>',
    );
    const ir = svgToDesignIR(svg);
    const { ir: out, stats } = classifySatins(ir);
    expect(stats.reclassified).toBe(1);
    expect(out.regions[0].role).toBe('satin');
  });

  it('does NOT reclassify a near-square fill', () => {
    const svg = wrap('<path d="M 20 20 L 80 20 L 80 80 L 20 80 Z" fill="#000"/>');
    const ir = svgToDesignIR(svg);
    const { ir: out, stats } = classifySatins(ir);
    expect(stats.reclassified).toBe(0);
    expect(out.regions[0].role).toBe('fill');
    // Width gate fires first for a 60×60 square (short side = 60mm > maxWidthMm).
    expect(stats.rejectedReasons['too-wide']).toBe(1);
  });

  it('does NOT reclassify a strip wider than maxWidthMm', () => {
    // 60mm × 12mm — long enough for aspect ratio, too wide for satin.
    const svg = wrap('<path d="M 20 44 L 80 44 L 80 56 L 20 56 Z" fill="#000"/>');
    const ir = svgToDesignIR(svg);
    const { stats } = classifySatins(ir);
    expect(stats.reclassified).toBe(0);
    expect(stats.rejectedReasons['too-wide']).toBe(1);
  });

  it('does NOT reclassify a polygon with holes', () => {
    // 60mm × 4mm donut-like region.
    const svg = wrap(`
      <path d="M 20 48 L 80 48 L 80 52 L 20 52 Z" fill="#000"/>
      <path d="M 40 49 L 60 49 L 60 51 L 40 51 Z" fill="#000"/>
    `);
    const ir = svgToDesignIR(svg);
    expect(ir.regions).toHaveLength(1); // outer + hole grouped
    const { stats } = classifySatins(ir);
    expect(stats.reclassified).toBe(0);
    expect(stats.rejectedReasons['has-holes']).toBe(1);
  });

  it('passes non-fill regions through untouched', () => {
    const svg = wrap('<path d="M 5 50 L 95 50" stroke="#000" fill="none"/>');
    const ir: DesignIR = svgToDesignIR(svg);
    expect(ir.regions[0].role).toBe('running');
    const { ir: out, stats } = classifySatins(ir);
    expect(stats.considered).toBe(0);
    expect(out.regions[0].role).toBe('running');
  });

  it('respects custom thresholds', () => {
    // 30mm × 3mm strip; aspect = 10. With minAspectRatio=20, should reject.
    const svg = wrap('<path d="M 35 48.5 L 65 48.5 L 65 51.5 L 35 51.5 Z" fill="#000"/>');
    const ir = svgToDesignIR(svg);
    const { stats } = classifySatins(ir, { minAspectRatio: 20 });
    expect(stats.reclassified).toBe(0);
    expect(stats.rejectedReasons['aspect-ratio']).toBe(1);
  });
});
