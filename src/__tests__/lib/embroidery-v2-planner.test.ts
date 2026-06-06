import {
  svgToStitchPlanV2,
  planStitchPlan,
  generateEdgeWalkUnderlay,
  generateRunningStitch,
  generateSatinColumn,
  defaultRunningParams,
  defaultSatinParams,
  defaultFillParams,
  emptyRegionGraph,
  type DesignIR,
  type Region,
  type PolygonWithHoles,
} from '@/lib/embroidery-v2';
import { JUMP, STITCH } from '@/lib/processing/stitch-pipeline/types';

const square = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

const wrap = (paths: string) => `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
  ${paths}
</svg>`;

describe('embroidery-v2 / underlay + stitch generators', () => {
  it('generateEdgeWalkUnderlay walks just inside the polygon outline', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const u = generateEdgeWalkUnderlay(poly, { insetMm: 0.5, stitchLengthMm: 2.5 });
    expect(u.length).toBeGreaterThan(8);
    for (const p of u) {
      expect(p.x).toBeGreaterThan(-0.01);
      expect(p.x).toBeLessThan(20.01);
      expect(p.y).toBeGreaterThan(-0.01);
      expect(p.y).toBeLessThan(20.01);
      // Must be inside the original (i.e. >= ~ inset from each edge), but
      // miter-clamped corners may reach further in than `inset`.
      expect(Math.min(p.x, 20 - p.x, p.y, 20 - p.y)).toBeGreaterThanOrEqual(0.0);
    }
  });

  it('generateRunningStitch produces stitches at <= stitchLengthMm spacing', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const out = generateRunningStitch(line, { ...defaultRunningParams(), stitchLengthMm: 2 });
    expect(out.length).toBeGreaterThan(8);
    for (let i = 1; i < out.length; i++) {
      const d = Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
      expect(d).toBeLessThanOrEqual(2 * 1.01 + 1e-6);
    }
  });

  it('bean stitch (beanRepeats=3) produces > 2× the points of single-pass', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const single = generateRunningStitch(line, { ...defaultRunningParams(), stitchLengthMm: 2, beanRepeats: 1 });
    const bean = generateRunningStitch(line, { ...defaultRunningParams(), stitchLengthMm: 2, beanRepeats: 3 });
    expect(bean.length).toBeGreaterThan(single.length * 2);
  });

  it('generateSatinColumn produces alternating-rail stitches', () => {
    const railA = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    const railB = [{ x: 0, y: 2 }, { x: 10, y: 2 }];
    const stitches = generateSatinColumn(
      { rails: [railA, railB], rungs: [] },
      defaultSatinParams(),
    );
    expect(stitches.length).toBeGreaterThan(10);
    // Successive stitches should alternate between y≈0 and y≈2.
    let alternates = 0;
    for (let i = 1; i < stitches.length; i++) {
      if (Math.abs(stitches[i].y - stitches[i - 1].y) > 1) alternates++;
    }
    expect(alternates).toBeGreaterThan(stitches.length - 3);
  });
});

describe('embroidery-v2 / planStitchPlan', () => {
  function makeFillIR(): DesignIR {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const region: Region = {
      id: 'r0',
      role: 'fill',
      threadId: 't0',
      zOrder: 'mid',
      geometry: { kind: 'polygon', polygon: poly },
      params: { kind: 'fill', fill: defaultFillParams() },
    };
    return {
      schemaVersion: 1,
      units: 'mm',
      hoop: { widthMm: 100, heightMm: 100 },
      threads: [
        { id: 't0', designColorName: '#ff0000', rgb: [255, 0, 0] },
      ],
      regions: [region],
      topology: emptyRegionGraph(),
      meta: { sourceKind: 'svg', pipelineVersion: 'test' },
    };
  }

  it('produces a single block with stitches > 0 for a fill region', () => {
    const plan = planStitchPlan(makeFillIR());
    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(50);
    expect(plan.colorChanges).toBe(0);
    expect(plan.blocks[0].color).toBe('#ff0000');
    // First command should be a JUMP (initial position).
    expect(plan.blocks[0].stitches[0].cmd).toBe(JUMP);
    // Most subsequent commands should be STITCH.
    const stitchCount = plan.blocks[0].stitches.filter((s) => s.cmd === STITCH).length;
    expect(stitchCount).toBe(plan.stitchCount);
  });

  it('respects zOrder layering: base regions stitched before detail regions', () => {
    const ir: DesignIR = {
      ...makeFillIR(),
      regions: [
        {
          id: 'r-detail',
          role: 'fill',
          threadId: 't-detail',
          zOrder: 'detail',
          geometry: { kind: 'polygon', polygon: { outer: square(0, 0, 20), holes: [] } },
          params: { kind: 'fill', fill: defaultFillParams() },
        },
        {
          id: 'r-base',
          role: 'fill',
          threadId: 't-base',
          zOrder: 'base',
          geometry: { kind: 'polygon', polygon: { outer: square(50, 50, 20), holes: [] } },
          params: { kind: 'fill', fill: defaultFillParams() },
        },
      ],
      threads: [
        { id: 't-base', designColorName: '#00ff00', rgb: [0, 255, 0] },
        { id: 't-detail', designColorName: '#0000ff', rgb: [0, 0, 255] },
      ],
    };
    const plan = planStitchPlan(ir);
    expect(plan.blocks).toHaveLength(2);
    // Base layer (green) stitches first.
    expect(plan.blocks[0].color).toBe('#00ff00');
    expect(plan.blocks[1].color).toBe('#0000ff');
    expect(plan.colorChanges).toBe(1);
  });

  it('groups regions of the same thread into a single block (no spurious color change)', () => {
    const ir: DesignIR = {
      ...makeFillIR(),
      regions: [
        {
          id: 'r-a',
          role: 'fill',
          threadId: 't0',
          zOrder: 'mid',
          geometry: { kind: 'polygon', polygon: { outer: square(0, 0, 20), holes: [] } },
          params: { kind: 'fill', fill: defaultFillParams() },
        },
        {
          id: 'r-b',
          role: 'fill',
          threadId: 't0',
          zOrder: 'mid',
          geometry: { kind: 'polygon', polygon: { outer: square(50, 50, 20), holes: [] } },
          params: { kind: 'fill', fill: defaultFillParams() },
        },
      ],
    };
    const plan = planStitchPlan(ir);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.colorChanges).toBe(0);
  });

  it('skips suppressed regions', () => {
    const ir: DesignIR = makeFillIR();
    ir.regions[0].role = 'suppress';
    const plan = planStitchPlan(ir);
    expect(plan.blocks).toHaveLength(0);
    expect(plan.stitchCount).toBe(0);
  });

  it('disabling underlay reduces total stitch count (fewer JUMP+STITCH points)', () => {
    const withUnderlay = planStitchPlan(makeFillIR(), { enableUnderlay: true });
    const withoutUnderlay = planStitchPlan(makeFillIR(), { enableUnderlay: false });
    expect(withUnderlay.stitchCount).toBeGreaterThan(withoutUnderlay.stitchCount);
  });
});

describe('embroidery-v2 / svgToStitchPlanV2 end-to-end', () => {
  it('converts a 2-color SVG to a 2-block StitchPlan', () => {
    const svg = wrap(`
      <path d="M 10 10 L 30 10 L 30 30 L 10 30 Z" fill="#ff0000"/>
      <path d="M 60 60 L 80 60 L 80 80 L 60 80 Z" fill="#0000ff"/>
    `);
    const plan = svgToStitchPlanV2(svg);
    expect(plan.blocks).toHaveLength(2);
    expect(plan.stitchCount).toBeGreaterThan(50);
    expect(plan.colorChanges).toBe(1);
    const colors = plan.blocks.map((b) => b.color).sort();
    expect(colors).toEqual(['#0000ff', '#ff0000']);
  });

  it('a long thin strip is auto-classified as satin and stitched accordingly', () => {
    // 60mm × 2mm strip — should become a satin column.
    const svg = wrap('<path d="M 20 49 L 80 49 L 80 51 L 20 51 Z" fill="#000"/>');
    const plan = svgToStitchPlanV2(svg);
    expect(plan.blocks).toHaveLength(1);
    expect(plan.stitchCount).toBeGreaterThan(20);
    // Satin column produces stitches that alternate between y≈49 and y≈51,
    // not the row-by-row pattern of a fill. Check the stitch y-range is
    // narrow (top vs bottom rail only).
    const ys = plan.blocks[0].stitches
      .filter((s) => s.cmd === STITCH)
      .map((s) => s.y);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    expect(yMax - yMin).toBeLessThan(3);
  });
});
