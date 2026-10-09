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
import { classifySatins, svgToDesignIR } from '@/lib/embroidery-v2';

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

  const SVG_AUTHORED_SATIN = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkstitch="http://inkstitch.org/namespace"
  width="30mm" height="10mm" viewBox="0 0 30 10">
  <path d="M 9 2 L 9 6 M 2 2 L 14 2 M 4 6 L 16 6" fill="none" stroke="#222222"
    inkstitch:satin_column="True" inkstitch:zigzag_spacing_mm="0.35"
    inkstitch:center_walk_underlay="True" inkstitch:center_walk_underlay_stitch_length_mm="0.8"/>
</svg>`;

  it('preserves authored satin rails, rungs, thread, and stitch parameters', () => {
    const ir = svgToDesignIR(SVG_AUTHORED_SATIN);
    expect(ir.regions).toHaveLength(1);
    const satin = ir.regions[0];
    expect(satin.role).toBe('satin');
    expect(satin.sourceTag).toBe('svg-satin#inkstitch-satin-0');
    expect(ir.threads.find((thread) => thread.id === satin.threadId)?.designColorName).toBe('#222222');
    if (satin.geometry.kind !== 'rails') throw new Error('expected satin rails');
    expect(satin.geometry.rails.rails).toEqual([
      [{ x: 2, y: 2 }, { x: 14, y: 2 }],
      [{ x: 4, y: 6 }, { x: 16, y: 6 }],
    ]);
    expect(satin.geometry.rails.rungs).toEqual([
      [{ x: 9, y: 2 }, { x: 9, y: 6 }],
    ]);
    if (satin.params.kind !== 'satin') throw new Error('expected satin parameters');
    expect(satin.params.satin.zigzagSpacing).toBe(0.35);
    expect(satin.params.satin.underlay?.centerWalk).toMatchObject({
      stitchLengthMm: 0.8,
      repeats: 2,
    });
    expect(satin.params.satin.underlay?.contour).toBeNull();
  });

  it('applies nested group and path transforms to authored satin coordinates', () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkstitch="http://inkstitch.org/namespace"
  width="30mm" height="10mm" viewBox="0 0 30 10">
  <g transform="translate(1 1)">
    <path transform="scale(2)" d="M 2 2 L 5 2 M 2 4 L 5 4 M 3.5 2 L 3.5 4" fill="none" stroke="#222222"
      inkstitch:satin_column="True" inkstitch:zigzag_spacing_mm="0.35"/>
  </g>
</svg>`;
    const ir = svgToDesignIR(svg);
    const satin = ir.regions[0];

    if (satin.geometry.kind !== 'rails') throw new Error('expected satin rails');
    expect(satin.geometry.rails.rails).toEqual([
      [{ x: 5, y: 5 }, { x: 11, y: 5 }],
      [{ x: 5, y: 9 }, { x: 11, y: 9 }],
    ]);
    expect(satin.geometry.rails.rungs).toEqual([
      [{ x: 8, y: 5 }, { x: 8, y: 9 }],
    ]);
  });

  it('does not interpret unmarked multi-subpath paths as authored satin', () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="30mm" height="10mm" viewBox="0 0 30 10">
  <path d="M 2 2 L 14 2 M 4 6 L 16 6 M 9 2 L 9 6" fill="none" stroke="#222222"/>
</svg>`;
    const ir = svgToDesignIR(svg);
    expect(ir.regions).toHaveLength(3);
    expect(ir.regions.every((region) => region.role === 'running')).toBe(true);
    expect(ir.regions.every((region) => region.geometry.kind === 'polyline')).toBe(true);
  });

  it('keeps authored satin distinct while classifying an eligible fill', () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkstitch="http://inkstitch.org/namespace"
  width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 2 2 L 14 2 M 4 6 L 16 6 M 9 2 L 9 6" fill="none" stroke="#222222"
    inkstitch:satin_column="True" inkstitch:zigzag_spacing_mm="0.35"/>
  <path d="M 20 49 L 80 49 L 80 51 L 20 51 Z" fill="#ff0000"/>
</svg>`;
    const ir = svgToDesignIR(svg);
    const authored = ir.regions.find((region) => region.sourceTag === 'svg-satin#inkstitch-satin-0');
    expect(authored?.role).toBe('satin');

    const { ir: classified, stats } = classifySatins(ir);
    expect(stats.reclassified).toBe(1);
    const retainedAuthored = classified.regions.find((region) => region.sourceTag === 'svg-satin#inkstitch-satin-0');
    expect(retainedAuthored?.role).toBe('satin');
    expect(retainedAuthored?.threadId).toBe(authored?.threadId);
    expect(retainedAuthored?.sourceTag).toBe(authored?.sourceTag);
    const convertedFill = classified.regions.find((region) => region.sourceTag?.endsWith('+satin-auto'));
    expect(convertedFill?.role).toBe('satin');
    expect(convertedFill?.threadId).not.toBe(retainedAuthored?.threadId);
  });

  it('extracts longitudinal rails from a thin rectangle without its end caps', () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  <path d="M 20 48.5 L 80 48.5 L 80 51.5 L 20 51.5 Z" fill="#000000"/>
</svg>`;
    const { ir } = classifySatins(svgToDesignIR(svg));
    const satin = ir.regions[0];

    expect(satin.role).toBe('satin');
    if (satin.geometry.kind !== 'rails') throw new Error('expected satin rails');
    expect(satin.geometry.rails.rails).toEqual([
      [{ x: 20, y: 48.5 }, { x: 80, y: 48.5 }],
      [{ x: 20, y: 51.5 }, { x: 80, y: 51.5 }],
    ]);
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
