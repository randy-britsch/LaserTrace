import {
  detectAndApplyCartoonStyle,
  defaultFillParams,
  emptyRegionGraph,
  type DesignIR,
  type Region,
  type PolygonWithHoles,
} from '@/lib/embroidery-v2';

const square = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

// A jagged "cartoon-detail" star (high perimeter / area).
const star = (cx: number, cy: number, r: number, spikes = 12) => {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? r : r * 0.4;
    const a = (i / (spikes * 2)) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
  }
  return pts;
};

function makeIR(regions: Region[], threadCount: number): DesignIR {
  return {
    schemaVersion: 1,
    units: 'mm',
    hoop: { widthMm: 100, heightMm: 100 },
    threads: Array.from({ length: threadCount }, (_, i) => ({
      id: `t${i}`,
      designColorName: `c${i}`,
      rgb: [i * 30, 100, 100],
    })),
    regions,
    topology: emptyRegionGraph(),
    meta: { sourceKind: 'svg', pipelineVersion: 'test' },
  };
}

function fillRegion(id: string, threadId: string, polygon: PolygonWithHoles): Region {
  return {
    id,
    role: 'fill',
    threadId,
    zOrder: 'mid',
    geometry: { kind: 'polygon', polygon },
    params: { kind: 'fill', fill: defaultFillParams() },
  };
}

describe('embroidery-v2 / cartoon detector', () => {
  it('classifies a 3-color jagged design as cartoon and applies override', () => {
    const regions = [
      fillRegion('r0', 't0', { outer: star(30, 30, 15), holes: [] }),
      fillRegion('r1', 't1', { outer: star(70, 30, 15), holes: [] }),
      fillRegion('r2', 't2', { outer: star(50, 70, 15), holes: [] }),
    ];
    const ir = makeIR(regions, 3);
    const result = detectAndApplyCartoonStyle(ir);
    expect(result.isCartoon).toBe(true);
    expect(result.overrideApplied).toBe(true);
    // Override raised passes to 2 and tightened rowSpacing.
    for (const r of regions) {
      if (r.params.kind !== 'fill') throw new Error('unreachable');
      expect(r.params.fill.passes).toBe(2);
      expect(r.params.fill.rowSpacing).toBeLessThan(defaultFillParams().rowSpacing);
      expect(r.params.fill.staggers).toBeGreaterThanOrEqual(4);
    }
  });

  it('does NOT classify a single-rectangle design as cartoon (low edge density)', () => {
    const ir = makeIR(
      [fillRegion('r0', 't0', { outer: square(10, 10, 80), holes: [] })],
      1,
    );
    const result = detectAndApplyCartoonStyle(ir);
    expect(result.isCartoon).toBe(false);
    expect(result.overrideApplied).toBe(false);
    // IR untouched.
    const r = ir.regions[0];
    if (r.params.kind !== 'fill') throw new Error('unreachable');
    expect(r.params.fill.passes).toBe(1);
  });

  it('rejects high-color-count designs (photoreal traces)', () => {
    const regions = Array.from({ length: 12 }, (_, i) =>
      fillRegion(`r${i}`, `t${i}`, { outer: star(50, 50, 8), holes: [] }),
    );
    const ir = makeIR(regions, 12);
    const result = detectAndApplyCartoonStyle(ir);
    expect(result.isCartoon).toBe(false);
    expect(result.signals.threadCount).toBe(12);
  });

  it('rejects designs with too many regions per cm² (over-traced photos)', () => {
    // 100 small jagged regions in a 100mm × 100mm hoop = 1 region/cm² > 0.5 cap.
    const regions = Array.from({ length: 100 }, (_, i) =>
      fillRegion(`r${i}`, `t${i % 4}`, { outer: star(50, 50, 3), holes: [] }),
    );
    const ir = makeIR(regions, 4);
    const result = detectAndApplyCartoonStyle(ir);
    expect(result.signals.regionDensityPerCm2).toBeGreaterThan(0.5);
    expect(result.isCartoon).toBe(false);
  });

  it('applyOverride=false detects but does not mutate', () => {
    const regions = [
      fillRegion('r0', 't0', { outer: star(30, 30, 15), holes: [] }),
      fillRegion('r1', 't1', { outer: star(70, 30, 15), holes: [] }),
    ];
    const ir = makeIR(regions, 2);
    const before = regions[0].params.kind === 'fill' ? regions[0].params.fill.passes : 0;
    const result = detectAndApplyCartoonStyle(ir, { applyOverride: false });
    expect(result.isCartoon).toBe(true);
    expect(result.overrideApplied).toBe(false);
    expect(regions[0].params.kind === 'fill' && regions[0].params.fill.passes).toBe(before);
  });

  it('respects existing high-pass overrides set by the caller', () => {
    const regions = [
      fillRegion('r0', 't0', { outer: star(30, 30, 15), holes: [] }),
      fillRegion('r1', 't1', { outer: star(70, 30, 15), holes: [] }),
    ];
    if (regions[0].params.kind === 'fill') regions[0].params.fill.passes = 3;
    const ir = makeIR(regions, 2);
    detectAndApplyCartoonStyle(ir);
    if (regions[0].params.kind !== 'fill') throw new Error('unreachable');
    if (regions[1].params.kind !== 'fill') throw new Error('unreachable');
    // Caller's 3-pass override is left intact, only the default-1 region is upgraded.
    expect(regions[0].params.fill.passes).toBe(3);
    expect(regions[1].params.fill.passes).toBe(2);
  });

  it('empty IR produces a non-cartoon, non-override result', () => {
    const ir = makeIR([], 0);
    const result = detectAndApplyCartoonStyle(ir);
    expect(result.isCartoon).toBe(false);
    expect(result.overrideApplied).toBe(false);
    expect(result.signals.threadCount).toBe(0);
  });
});
