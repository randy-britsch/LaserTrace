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
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';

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

  it('keeps auto-satin center-walk underlay centered across the full rectangle', () => {
    const svg = wrap('<path d="M 20 48.5 L 80 48.5 L 80 51.5 L 20 51.5 Z" fill="#000000"/>');
    const stitches = svgToStitchPlanV2(svg).blocks[0].stitches;
    const underlay = stitches.filter((stitch) => stitch.cmd === STITCH && Math.abs(stitch.y - 50) < 1e-6);

    expect(underlay.length).toBeGreaterThan(20);
    expect(Math.min(...underlay.map((stitch) => stitch.x))).toBeCloseTo(20, 6);
    expect(Math.max(...underlay.map((stitch) => stitch.x))).toBeCloseTo(80, 6);
    for (const stitch of underlay) expect(stitch.y).toBeCloseTo(50, 6);
  });

  it('interpolates center-walk between unequal rail samples by arc length', () => {
    const region: Region = {
      id: 'satin-unequal-rails',
      role: 'satin',
      threadId: 't0',
      zOrder: 'mid',
      geometry: {
        kind: 'rails',
        rails: {
          rails: [
            [{ x: 20, y: 48.5 }, { x: 50, y: 46.5 }, { x: 80, y: 48.5 }],
            [{ x: 20, y: 51.5 }, { x: 80, y: 51.5 }],
          ],
          rungs: [],
        },
      },
      params: { kind: 'satin', satin: defaultSatinParams() },
    };
    const ir: DesignIR = {
      schemaVersion: 1,
      units: 'mm',
      hoop: { widthMm: 100, heightMm: 100 },
      threads: [{ id: 't0', designColorName: '#000000', rgb: [0, 0, 0] }],
      regions: [region],
      topology: emptyRegionGraph(),
      meta: { sourceKind: 'svg', pipelineVersion: 'test' },
    };
    const stitches = planStitchPlan(ir).blocks[0].stitches;
    const nextJump = stitches.findIndex((stitch, index) => index > 0 && stitch.cmd === JUMP);
    const underlay = stitches.slice(1, nextJump).filter((stitch) => stitch.cmd === STITCH);
    const centerSampleDistance = Math.min(...underlay.map((stitch) => Math.hypot(stitch.x - 50, stitch.y - 49)));

    expect(centerSampleDistance).toBeLessThan(0.15);
    expect(Math.min(...underlay.map((stitch) => stitch.x))).toBeCloseTo(20, 6);
    expect(Math.max(...underlay.map((stitch) => stitch.x))).toBeCloseTo(80, 1);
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
    // Every stitch crosses to the opposite rail while progressing down-column.
    for (let i = 1; i < stitches.length; i++) {
      expect(Math.abs(stitches[i].y - stitches[i - 1].y)).toBeGreaterThan(1);
      expect(stitches[i].x).toBeGreaterThanOrEqual(stitches[i - 1].x);
    }
  });

  it('normalizes satin rails drawn in opposite directions', () => {
    const stitches = generateSatinColumn(
      {
        rails: [
          [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          [{ x: 10, y: 2 }, { x: 0, y: 2 }],
        ],
        rungs: [],
      },
      defaultSatinParams(),
    );

    expect(stitches.every((stitch, index) => {
      const previous = stitches[index - 1];
      return !previous || Math.abs(stitch.x - previous.x) < 1;
    })).toBe(true);
  });

  it('pairs unequal curved rails locally without long cross-column chords', () => {
    const stitches = generateSatinColumn(
      {
        rails: [
          [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
          [{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 8 }, { x: 2, y: 8 }],
        ],
        rungs: [],
      },
      { ...defaultSatinParams(), zigzagSpacing: 1 },
    );

    for (let index = 1; index < stitches.length; index++) {
      expect(Math.hypot(
        stitches[index].x - stitches[index - 1].x,
        stitches[index].y - stitches[index - 1].y,
      )).toBeLessThan(4);
    }
  });

  it('uses rungs to synchronize unequal rail sections', () => {
    const stitches = generateSatinColumn(
      {
        rails: [
          [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          [{ x: 0, y: 2 }, { x: 20, y: 2 }],
        ],
        rungs: [[{ x: 5, y: 0 }, { x: 5, y: 2 }]],
      },
      { ...defaultSatinParams(), zigzagSpacing: 1 },
    );

    expect(stitches.some((stitch, index) => {
      const next = stitches[index + 1];
      return next
        && Math.abs(stitch.x - 5) < 1e-6
        && Math.abs(next.x - 5) < 1e-6
        && Math.abs(stitch.y - next.y) > 1;
    })).toBe(true);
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

  it('trims carried thread before jumps longer than 5 mm', () => {
    const ir: DesignIR = {
      ...makeFillIR(),
      regions: [
        {
          id: 'r-a',
          role: 'running',
          threadId: 't0',
          zOrder: 'detail',
          geometry: { kind: 'polyline', polyline: [{ x: 0, y: 0 }, { x: 2, y: 0 }] },
          params: { kind: 'running', running: defaultRunningParams() },
        },
        {
          id: 'r-b',
          role: 'running',
          threadId: 't0',
          zOrder: 'detail',
          geometry: { kind: 'polyline', polyline: [{ x: 10, y: 0 }, { x: 12, y: 0 }] },
          params: { kind: 'running', running: defaultRunningParams() },
        },
      ],
    };

    const stitches = planStitchPlan(ir).blocks[0].stitches;
    const trimIndex = stitches.findIndex(stitch => stitch.cmd === TRIM);

    expect(trimIndex).toBeGreaterThan(-1);
    expect(stitches[trimIndex + 1].cmd).toBe(JUMP);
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
