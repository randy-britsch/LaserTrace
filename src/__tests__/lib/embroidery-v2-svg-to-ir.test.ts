import {
  bbox,
  bboxArea,
  bboxContains,
  signedArea,
  pointInRing,
  representativePoint,
  isRingClosed,
  dropClosingPoint,
} from '@/lib/embroidery-v2/geometry';
import { assemblePolygons, buildAdjacency } from '@/lib/embroidery-v2/topology';
import { svgToDesignIR } from '@/lib/embroidery-v2';

const square = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

describe('embroidery-v2 / geometry', () => {
  it('bbox + area work for a unit square', () => {
    const r = square(1, 2, 4);
    const b = bbox(r);
    expect(b).toEqual({ minX: 1, minY: 2, maxX: 5, maxY: 6 });
    expect(bboxArea(b)).toBe(16);
    expect(bboxContains(b, { minX: 2, minY: 3, maxX: 4, maxY: 5 })).toBe(true);
    expect(bboxContains(b, { minX: 0, minY: 3, maxX: 4, maxY: 5 })).toBe(false);
  });

  it('signedArea sign reflects winding direction (positive = CW in y-up / CCW in SVG y-down)', () => {
    const yUpCcw = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const yUpCw = yUpCcw.slice().reverse();
    // See `signedArea` doc-comment for the sign convention.
    expect(signedArea(yUpCcw)).toBeLessThan(0);
    expect(signedArea(yUpCw)).toBeGreaterThan(0);
  });

  it('pointInRing correctly classifies inside/outside', () => {
    const r = square(0, 0, 10);
    expect(pointInRing({ x: 5, y: 5 }, r)).toBe(true);
    expect(pointInRing({ x: 11, y: 5 }, r)).toBe(false);
    expect(pointInRing({ x: -1, y: 5 }, r)).toBe(false);
  });

  it('representativePoint returns an interior point', () => {
    const r = square(0, 0, 10);
    const p = representativePoint(r);
    expect(pointInRing(p, r)).toBe(true);
  });

  it('isRingClosed + dropClosingPoint round-trip', () => {
    const closed = [...square(0, 0, 1), { x: 0, y: 0 }];
    expect(isRingClosed(closed)).toBe(true);
    const trimmed = dropClosingPoint(closed);
    expect(trimmed).toHaveLength(4);

    const open = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
    expect(isRingClosed(open)).toBe(false);
  });
});

describe('embroidery-v2 / topology', () => {
  it('groups a donut: outer + inner-hole same color', () => {
    const outer = square(0, 0, 10);
    const hole = square(3, 3, 4);
    const polys = assemblePolygons([
      { sourceIndex: 0, color: '#ff0000', ring: outer },
      { sourceIndex: 1, color: '#ff0000', ring: hole },
    ]);
    expect(polys).toHaveLength(1);
    expect(polys[0].polygon.outer).toBe(outer);
    expect(polys[0].polygon.holes).toHaveLength(1);
    expect(polys[0].polygon.holes[0]).toBe(hole);
  });

  it('handles donut-in-donut: produces TWO outers (outer ring + inner island)', () => {
    const outer = square(0, 0, 100);
    const hole = square(20, 20, 60);
    const island = square(40, 40, 20);
    const polys = assemblePolygons([
      { sourceIndex: 0, color: '#000', ring: outer },
      { sourceIndex: 1, color: '#000', ring: hole },
      { sourceIndex: 2, color: '#000', ring: island },
    ]);
    expect(polys).toHaveLength(2);
    const ids = polys.map((p) => p.id).sort();
    expect(ids).toEqual(['r0', 'r2']);
    const outerPoly = polys.find((p) => p.id === 'r0')!;
    expect(outerPoly.polygon.holes).toHaveLength(1);
    const islandPoly = polys.find((p) => p.id === 'r2')!;
    expect(islandPoly.polygon.holes).toHaveLength(0);
  });

  it('adjacency: touching squares are adjacent, separated squares are not', () => {
    const a = square(0, 0, 10);
    const b = square(10, 0, 10); // shares edge x=10
    const c = square(50, 50, 10);
    const polys = assemblePolygons([
      { sourceIndex: 0, color: '#000', ring: a },
      { sourceIndex: 1, color: '#000', ring: b },
      { sourceIndex: 2, color: '#000', ring: c },
    ]);
    const adj = buildAdjacency(polys, 0.5);
    expect(adj['r0']).toContain('r1');
    expect(adj['r1']).toContain('r0');
    expect(adj['r0']).not.toContain('r2');
  });
});

describe('embroidery-v2 / svgToDesignIR', () => {
  const SVG_TWO_SQUARES = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 30 10 L 30 30 L 10 30 Z" fill="#ff0000"/>
  <path d="M 60 60 L 80 60 L 80 80 L 60 80 Z" fill="#0000ff"/>
</svg>`;

  it('produces one fill region per closed path with correct thread mapping', () => {
    const ir = svgToDesignIR(SVG_TWO_SQUARES);
    expect(ir.schemaVersion).toBe(1);
    expect(ir.units).toBe('mm');
    expect(ir.regions).toHaveLength(2);
    expect(ir.regions.every((r) => r.role === 'fill')).toBe(true);
    expect(ir.threads).toHaveLength(2);

    const colors = ir.threads.map((t) => t.designColorName).sort();
    expect(colors).toEqual(['#0000ff', '#ff0000']);

    // Both regions should reference distinct thread ids.
    const tids = new Set(ir.regions.map((r) => r.threadId));
    expect(tids.size).toBe(2);
  });

  const SVG_DONUT = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 10 10 L 90 10 L 90 90 L 10 90 Z" fill="#222"/>
  <path d="M 30 30 L 70 30 L 70 70 L 30 70 Z" fill="#222"/>
</svg>`;

  it('builds a polygon-with-hole when an inner ring is contained in an outer of the same color', () => {
    const ir = svgToDesignIR(SVG_DONUT);
    expect(ir.regions).toHaveLength(1);
    const r = ir.regions[0];
    expect(r.role).toBe('fill');
    if (r.geometry.kind !== 'polygon') throw new Error('expected polygon');
    expect(r.geometry.polygon.holes).toHaveLength(1);
  });

  const SVG_OPEN_PATH = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="50mm" viewBox="0 0 50 50">
  <path d="M 5 25 L 45 25" stroke="#00ff00" fill="none"/>
</svg>`;

  it('classifies open paths as running stitches', () => {
    const ir = svgToDesignIR(SVG_OPEN_PATH);
    expect(ir.regions).toHaveLength(1);
    expect(ir.regions[0].role).toBe('running');
    if (ir.regions[0].geometry.kind !== 'polyline') throw new Error('expected polyline');
    expect(ir.regions[0].geometry.polyline.length).toBeGreaterThanOrEqual(2);
  });

  it('honours physicalSizeMm override and scales coordinates', () => {
    // viewBox is 0 0 100 100 but we want a 200mm output → coords double.
    const ir = svgToDesignIR(SVG_TWO_SQUARES, {
      physicalSizeMm: { widthMm: 200, heightMm: 200 },
    });
    if (ir.regions[0].geometry.kind !== 'polygon') throw new Error('expected polygon');
    const outer = ir.regions[0].geometry.polygon.outer;
    const b = bbox(outer);
    // First square in SVG units is 10..30; doubled → 20..60.
    expect(b.maxX - b.minX).toBeCloseTo(40, 5);
  });
});
