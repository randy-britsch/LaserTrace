import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';
import { segmentWithinFill } from '@/lib/processing/stitch-pipeline/route-geometry';
import kitchenOrangeUnderlayAngle from './fixtures/kitchen-orange-underlay-angle.json';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  underlayType: undefined,
  fillMethod: 'tatami' as const,
  runningStitchLength: 2.5,
  fillStitchLength: 3.0,
  rowSpacing: 0.45,
  pullCompensation: 0.2,
};

// Clockwise square (outer contour in Y-down coords)
const cwSquare: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

describe('FillStitchElement', () => {
  it.each(['center_run', 'edge_run', 'contour', 'zigzag_parallel', 'perpendicular'] as const)(
    'generates %s underlay for broad fills', underlayType => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 35, y: 0 }, { x: 35, y: 25 }, { x: 0, y: 25 },
    ];
    const element = new FillStitchElement([rectangle], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = {
      ...settings, letteringGraphicsTransparentSource: true,
      rowSpacing: 0.42, pullCompensation: 0,
    };
    const topOnly = element.digitize({ ...fillSettings, underlayType: 'none' });
    const withUnderlay = element.digitize({ ...fillSettings, underlayType });

    expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(topOnly.filter(stitch => stitch.cmd === STITCH).length);
    },
  );

  it('uses fill-specific edge, contour, parallel, and perpendicular underlay paths', () => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 35, y: 0 }, { x: 35, y: 25 }, { x: 0, y: 25 },
    ];
    const element = new FillStitchElement([rectangle], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = { ...settings, letteringGraphicsTransparentSource: true, rowSpacing: 0.42, pullCompensation: 0 };
    const generate = (underlayType: 'center_run' | 'edge_run' | 'contour' | 'zigzag_parallel' | 'perpendicular') =>
      element.digitize({ ...fillSettings, underlayType });
    const centerRun = generate('center_run');
    const edgeRun = generate('edge_run');
    const contour = generate('contour');
    const parallel = generate('zigzag_parallel');
    const perpendicular = generate('perpendicular');

    // The option descriptions intentionally map Center run to Edge run for fill areas.
    expect(centerRun).toEqual(edgeRun);
    expect(contour.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(edgeRun.filter(stitch => stitch.cmd === STITCH).length);
    expect(parallel).not.toEqual(perpendicular);
  });

  it('uses safe satin zigzags for a narrow solid stroke when automatic conversion is enabled', () => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 20 }, { x: 0, y: 20 },
    ];
    const element = new FillStitchElement([rectangle], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = {
      ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0,
      fillMethod: 'tatami' as const,
    };
    const tatami = element.digitize({ ...fillSettings, automaticSatinConversion: false });
    const satin = element.digitize({ ...fillSettings, automaticSatinConversion: true });
    const shortSteps = (stitches: typeof satin) => stitches.slice(1).filter((stitch, index) =>
      stitch.cmd === STITCH && stitches[index].cmd === STITCH
      && Math.hypot(stitch.x - stitches[index].x, stitch.y - stitches[index].y) < 0.5).length;

    expect(satin.length).toBeLessThan(tatami.length);
    expect(shortSteps(satin)).toBe(0);
    expect(shortSteps(tatami)).toBeGreaterThan(50);
    expect(satin.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toHaveLength(0);
    for (let index = 1; index < satin.length; index++) {
      expect(segmentWithinFill(satin[index - 1], satin[index], [rectangle])).toBe(true);
    }
  });

  it('does not sew a satin shortcut across a lettering counter', () => {
    const outer: Point[] = [
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 },
    ];
    const counter: Point[] = [
      { x: 3, y: 4 }, { x: 7, y: 4 }, { x: 7, y: 16 }, { x: 3, y: 16 },
    ];
    const element = new FillStitchElement([outer, counter], '#000', {
      solidFill: true, respectHoles: true,
    });
    const stitches = element.digitize({ ...settings, letteringGraphics: true,
      rowSpacing: 0.25, pullCompensation: 0, automaticSatinConversion: true });
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index - 1].cmd !== STITCH || stitches[index].cmd !== STITCH) continue;
      const a = stitches[index - 1];
      const b = stitches[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1));
      for (let step = 1; step < steps; step++) {
        const x = a.x + (b.x - a.x) * step / steps;
        const y = a.y + (b.y - a.y) * step / steps;
        expect(x > 3 && x < 7 && y > 4 && y < 16).toBe(false);
      }
    }
  });

  it('rotates a simple horizontal stroke into a safe satin column', () => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 3 }, { x: 0, y: 3 },
    ];
    const element = new FillStitchElement([rectangle], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = { ...settings, letteringGraphics: true, rowSpacing: 0.25,
      pullCompensation: 0, automaticSatinConversion: true };
    const stitches = element.digitize(fillSettings);
    expect(stitches.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toHaveLength(0);
    expect(stitches.some(stitch => stitch.cmd === STITCH && stitch.y > 2.8)).toBe(true);
    for (let index = 1; index < stitches.length; index++) {
      expect(segmentWithinFill(stitches[index - 1], stitches[index], [rectangle])).toBe(true);
      expect(Math.hypot(stitches[index].x - stitches[index - 1].x,
        stitches[index].y - stitches[index - 1].y)).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('joins a terminal satin stroke to a broader fill without crossing its counter or adding trims', () => {
    const outer: Point[] = [
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 12 },
      { x: 10, y: 12 }, { x: 10, y: 20 }, { x: 0, y: 20 },
    ];
    const counter: Point[] = [
      { x: 4, y: 14 }, { x: 7, y: 14 }, { x: 7, y: 18 }, { x: 4, y: 18 },
    ];
    const element = new FillStitchElement([outer, counter], '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = { ...settings, letteringGraphics: true, rowSpacing: 0.25,
      pullCompensation: 0, fillMethod: 'tatami' as const };
    const ordinary = element.digitize({ ...fillSettings, automaticSatinConversion: false });
    const optIn = element.digitize({ ...fillSettings, automaticSatinConversion: true });
    const shortCount = (stitches: typeof optIn) => stitches.slice(1).filter((stitch, index) =>
      stitch.cmd === STITCH && stitches[index].cmd === STITCH
      && Math.hypot(stitch.x - stitches[index].x, stitch.y - stitches[index].y) < 0.5).length;

    expect(shortCount(optIn)).toBeLessThan(shortCount(ordinary));
    expect(optIn.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM))
      .toHaveLength(0);
    for (let index = 1; index < optIn.length; index++) {
      if (optIn[index - 1].cmd !== STITCH || optIn[index].cmd !== STITCH) continue;
      const a = optIn[index - 1];
      const b = optIn[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1));
      for (let step = 1; step < steps; step++) {
        const x = a.x + (b.x - a.x) * step / steps;
        const y = a.y + (b.y - a.y) * step / steps;
        expect(x > 4 && x < 7 && y > 14 && y < 18).toBe(false);
      }
    }
  });

  it('can enter a narrow terminal stroke after the broad fill without a new jump', () => {
    const outer: Point[] = [
      { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 },
      { x: 3, y: 8 }, { x: 3, y: 20 }, { x: 0, y: 20 },
    ];
    const element = new FillStitchElement([outer], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = { ...settings, letteringGraphics: true, rowSpacing: 0.25,
      pullCompensation: 0 };
    const ordinary = element.digitize({ ...fillSettings, automaticSatinConversion: false });
    const optIn = element.digitize({ ...fillSettings, automaticSatinConversion: true });
    expect(optIn.length).toBeLessThan(ordinary.length);
    expect(optIn.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM))
      .toHaveLength(0);
    for (let index = 1; index < optIn.length; index++) {
      const a = optIn[index - 1];
      const b = optIn[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1));
      for (let step = 1; step < steps; step++) {
        const x = a.x + (b.x - a.x) * step / steps;
        const y = a.y + (b.y - a.y) * step / steps;
        expect(x > 3 && y > 8).toBe(false);
      }
    }
  });

  it('keeps broad fill unchanged when narrow-stroke satin is enabled', () => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 16 }, { x: 0, y: 16 },
    ];
    const element = new FillStitchElement([rectangle], '#000', { solidFill: true, respectHoles: true });
    const fillSettings = { ...settings, letteringGraphics: true, pullCompensation: 0 };
    expect(element.digitize({ ...fillSettings, automaticSatinConversion: true }))
      .toEqual(element.digitize({ ...fillSettings, automaticSatinConversion: false }));
  });

  it('square polygon produces stitches that fill the area', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);

    // Verify there are actual STITCH commands inside the polygon area
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(10);
  });

  it('stitch count is reasonable (not 0, not millions)', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    // 100x100 area, row spacing 0.45 => ~222 rows, fill length 3.0 => ~33 stitches per row
    // Rough estimate: 222 * 33 ~ 7300, plus JUMPs. Should be between 1000 and 50000
    expect(stitches.length).toBeGreaterThan(1000);
    expect(stitches.length).toBeLessThan(100000);
  });

  it('can append very large fill groups without overflowing the call stack', () => {
    const denseSettings = {
      ...settings,
      rowSpacing: 0.1,
      fillStitchLength: 0.5,
      pullCompensation: 0,
    };
    const el = new FillStitchElement([cwSquare], '#000');

    expect(() => el.digitize(denseSettings)).not.toThrow();
  });

  it('boustrophedon: consecutive rows alternate direction', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    // Group stitches by rows (same y value within tolerance)
    const rows: { y: number; stitches: typeof stitches }[] = [];
    let currentRowY = -Infinity;

    for (const s of stitches) {
      if (s.cmd !== STITCH) continue;
      if (Math.abs(s.y - currentRowY) > 0.01) {
        rows.push({ y: s.y, stitches: [] });
        currentRowY = s.y;
      }
      rows[rows.length - 1].stitches.push(s);
    }

    // Check at least some consecutive rows go in opposite x-directions
    let directionChanges = 0;
    for (let i = 1; i < Math.min(rows.length, 20); i++) {
      const prevRow = rows[i - 1].stitches;
      const currRow = rows[i].stitches;
      if (prevRow.length < 2 || currRow.length < 2) continue;

      const prevDir = prevRow[prevRow.length - 1].x - prevRow[0].x;
      const currDir = currRow[currRow.length - 1].x - currRow[0].x;

      if (prevDir * currDir < 0) directionChanges++;
    }

    expect(directionChanges).toBeGreaterThan(0);
  });

  it('connects adjacent serpentine fill rows without unnecessary jumps', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);
    const jumps = stitches.filter(s => s.cmd === JUMP);

    expect(jumps.length).toBeLessThan(20);
  });

  it('adds perpendicular lettering underlay within the same sewing run', () => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 16 }, { x: 0, y: 16 },
    ];
    const element = new FillStitchElement([rectangle], '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = {
      ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0,
    };
    const topOnly = element.digitize({ ...fillSettings, fillMethod: 'tatami' });
    const withUnderlay = element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' });

    expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(topOnly.filter(stitch => stitch.cmd === STITCH).length);
    expect(withUnderlay.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toHaveLength(0);
    expect(withUnderlay[0]).toEqual(topOnly[0]);
    expect(withUnderlay.at(-1)).toEqual(topOnly.at(-1));
  });

  it.each([false, true])('underlays separate broad islands without sewing across their open gap (even-odd: %s)', evenOddFill => {
    const left: Point[] = [
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 16 }, { x: 0, y: 16 },
    ];
    const right: Point[] = left.map(point => ({ x: point.x + 50, y: point.y }));
    const element = new FillStitchElement([left, right], '#000', {
      solidFill: true, respectHoles: true, evenOddFill, trimBetweenGroups: true, trimJumpDistance: 3,
    });
    const fillSettings = {
      ...settings, letteringGraphics: true, letteringGraphicsTransparentSource: true,
      rowSpacing: 0.25, pullCompensation: 0,
    };
    const topOnly = element.digitize({ ...fillSettings, fillMethod: 'tatami' });
    const withUnderlay = element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' });

    expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(topOnly.filter(stitch => stitch.cmd === STITCH).length + 100);
    expect(withUnderlay.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM).length)
      .toBeLessThanOrEqual(topOnly.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM).length + 2);
    for (let index = 1; index < withUnderlay.length; index++) {
      if (withUnderlay[index - 1].cmd !== STITCH || withUnderlay[index].cmd !== STITCH) continue;
      const middleX = (withUnderlay[index - 1].x + withUnderlay[index].x) / 2;
      expect(middleX > 20.1 && middleX < 49.9).toBe(false);
    }
  });

  it.each([1, 4])('keeps narrow lettering top-fill-only in dense mode at scale %s', scale => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: 12 * scale, y: 0 },
      { x: 12 * scale, y: 8 * scale }, { x: 0, y: 8 * scale },
    ];
    const element = new FillStitchElement([rectangle], '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = {
      ...settings, letteringGraphics: true, rowSpacing: 0.25 * scale,
      fillStitchLength: 3 * scale, pullCompensation: 0,
      stitchScaleCompensation: scale,
    };
    expect(element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' }))
      .toEqual(element.digitize({ ...fillSettings, fillMethod: 'tatami' }));
  });

  it('keeps wide-object underlay covered without adding a trim or jump', () => {
    const wideFill: Point[] = [
      { x: 0, y: 0 }, { x: 55, y: 0 }, { x: 55, y: 20 }, { x: 0, y: 20 },
    ];
    const element = new FillStitchElement([wideFill], '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = {
      ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0,
    };
    const topOnly = element.digitize({ ...fillSettings, fillMethod: 'tatami' });
    const withUnderlay = element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' });

    expect(withUnderlay.length).toBeGreaterThan(topOnly.length + 400);
    expect(withUnderlay.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toHaveLength(0);
    expect(withUnderlay[0]).toEqual(topOnly[0]);
    expect(withUnderlay.at(-1)).toEqual(topOnly.at(-1));
  });

  it('tilts underlay within a complex script contour when perpendicular rows break', () => {
    // Simplified and translated from the four-contour orange script in the
    // Kitchen logo; its 90-degree underlay has a break, while 80 degrees is continuous.
    const contours: Point[][] = kitchenOrangeUnderlayAngle.map(contour =>
      contour.map(([x, y]) => ({ x, y })));
    const element = new FillStitchElement(contours, '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = { ...settings, letteringGraphics: true, rowSpacing: 0.25 };
    const topOnly = element.digitize({ ...fillSettings, fillMethod: 'tatami' });
    const withUnderlay = element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' });

    expect(withUnderlay.length).toBeGreaterThan(topOnly.length + 300);
    expect(withUnderlay.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM)).toHaveLength(
      topOnly.filter(stitch => stitch.cmd === JUMP || stitch.cmd === TRIM).length,
    );
    expect(withUnderlay[0]).toEqual(topOnly[0]);
    expect(withUnderlay.at(-1)).toEqual(topOnly.at(-1));
  });

  it('keeps narrow concave lettering top-fill-only without crossing its open gap', () => {
    const concave: Point[] = [
      { x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 3 },
      { x: 3, y: 3 }, { x: 3, y: 5 }, { x: 12, y: 5 },
      { x: 12, y: 8 }, { x: 0, y: 8 },
    ];
    const element = new FillStitchElement([concave], '#000', {
      solidFill: true, respectHoles: true,
    });
    const fillSettings = {
      ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0,
    };
    const topOnly = element.digitize({ ...fillSettings, fillMethod: 'tatami' });
    const stitches = element.digitize({ ...fillSettings, fillMethod: 'tatami_underlay' });

    expect(stitches).toEqual(topOnly);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index - 1].cmd !== STITCH || stitches[index].cmd !== STITCH) continue;
      const middle = {
        x: (stitches[index - 1].x + stitches[index].x) / 2,
        y: (stitches[index - 1].y + stitches[index].y) / 2,
      };
      expect(middle.x > 3.1 && middle.y > 3.1 && middle.y < 4.9).toBe(false);
    }
  });

  it.each([[1, 12], [4, 12], [1, 11.9]])('staggers lettering fill at scale %s and width %s', (scale, width) => {
    const rectangle: Point[] = [
      { x: 0, y: 0 }, { x: width * scale, y: 0 },
      { x: width * scale, y: 4 * scale }, { x: 0, y: 4 * scale },
    ];
    const stitches = new FillStitchElement([rectangle], '#000', { solidFill: true }).digitize({
      ...settings, letteringGraphics: true, rowSpacing: scale, fillStitchLength: 3 * scale,
      pullCompensation: 0, stitchScaleCompensation: scale,
    });
    const rows = [0, 1, 2, 3].map(y => stitches.filter(s => s.cmd === STITCH && s.y === y * scale));
    const interior = rows.map(row => row.map(s => s.x).filter(x => x > 0 && x < width * scale).sort((a, b) => a - b));
    expect(new Set(interior.map(row => row.join(','))).size).toBe(4);
    for (const row of rows) {
      for (let i = 1; i < row.length; i++) {
        const length = Math.abs(row[i].x - row[i - 1].x) / scale;
        expect(length).toBeGreaterThanOrEqual(0.5 - 1e-8);
        expect(length).toBeLessThanOrEqual(3 + 1e-8);
      }
    }
  });

  it.each([{ evenOddFill: true }, { respectHoles: true }])('routes around a counter with %s', fillMode => {
    const outer: Point[] = [
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 },
    ];
    const hole: Point[] = [
      { x: 4, y: 4 }, { x: 16, y: 4 }, { x: 16, y: 16 }, { x: 4, y: 16 },
    ];
    const stitches = new FillStitchElement([outer, hole], '#000', {
      solidFill: true, ...fillMode, trimJumpDistance: 3,
    }).digitize({ ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0 });

    expect(stitches.some(stitch => stitch.cmd === TRIM || stitch.cmd === JUMP)).toBe(false);
    for (let i = 1; i < stitches.length; i++) {
      if (stitches[i - 1].cmd !== STITCH || stitches[i].cmd !== STITCH) continue;
      const from = stitches[i - 1];
      const to = stitches[i];
      const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.1);
      for (let step = 0; step <= steps; step++) {
        const x = from.x + (to.x - from.x) * step / Math.max(steps, 1);
        const y = from.y + (to.y - from.y) * step / Math.max(steps, 1);
        expect(x > 4.01 && x < 15.99 && y > 4.01 && y < 15.99).toBe(false);
      }
    }
  });

  it('routes through the filled stem of a letter without crossing its open notch', () => {
    // Simplified contour from the kitchen lettering benchmark. A straight
    // connector between its scanline branches would cross the open notch.
    const outline: Point[] = [
      [7.8, 1.9], [0, 4], [0.3, 6.5], [2.6, 9.5], [5.3, 11], [6.1, 39.5],
      [6.1, 66.8], [0, 69.1], [0.6, 74.1], [23.6, 73.9], [24.2, 68.6],
      [22.3, 68.6], [19.7, 67.1], [19.1, 38.7], [22.1, 37.1], [28.1, 35.9],
      [32.2, 37.8], [33.5, 68.1], [29.6, 68.5], [28.1, 71], [28.1, 73.4],
      [45.1, 74.2], [51.6, 73.8], [52.2, 68.8], [46.6, 67.6], [46.6, 36.1],
      [44.3, 32.5], [39.1, 27.6], [30.5, 26.9], [22.3, 29.5], [19.2, 31.7],
      [18.6, 0.2], [7.8, 1.9],
    ].map(([x, y]) => ({ x, y }));
    const scale = 7.04;
    const stitches = new FillStitchElement([outline], '#000', {
      solidFill: true, evenOddFill: true, trimJumpDistance: 3 * scale,
    }).digitize({
      ...settings, letteringGraphics: true, rowSpacing: 0.25 * scale,
      fillStitchLength: 3 * scale, pullCompensation: 0,
      stitchScaleCompensation: scale,
    });

    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    for (let index = 1; index < stitches.length; index++) {
      const from = stitches[index - 1];
      const to = stitches[index];
      if (from.cmd !== STITCH || to.cmd !== STITCH) continue;
      for (const fraction of [0.25, 0.5, 0.75]) {
        const x = from.x + (to.x - from.x) * fraction;
        const y = from.y + (to.y - from.y) * fraction;
        expect(x > 24 && x < 29 && y > 10 && y < 25).toBe(false);
      }
    }
  });

  it('thins only sub-0.5 mm tracks and jumps between separate narrow islands', () => {
    const strip = (x: number): Point[] => [
      { x, y: 0 }, { x: x + 0.45, y: 0 },
      { x: x + 0.45, y: 10 }, { x, y: 10 },
    ];
    const stitches = new FillStitchElement([strip(0), strip(2)], '#000', {
      solidFill: true, evenOddFill: true, trimJumpDistance: 3,
    }).digitize({ ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0 });
    const leftRows = new Set(stitches.filter(s => s.cmd === STITCH && s.x < 1).map(s => s.y));
    expect(leftRows.size).toBeGreaterThan(15);
    expect(leftRows.size).toBeLessThan(30); // 40 rows at full fill density
    expect(stitches.some(s => s.cmd === JUMP)).toBe(true);
    for (let i = 1; i < stitches.length; i++) {
      if (stitches[i - 1].cmd !== STITCH || stitches[i].cmd !== STITCH) continue;
      expect(stitches[i - 1].x < 1 && stitches[i].x > 1
        || stitches[i - 1].x > 1 && stitches[i].x < 1).toBe(false);
    }
  });

  it('uses a short jump between nearby islands without stitching over the gap', () => {
    const left: Point[] = [
      { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 10 }, { x: 0, y: 10 },
    ];
    const right: Point[] = [
      { x: 8, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 10 }, { x: 8, y: 10 },
    ];
    const stitches = new FillStitchElement([left, right], '#000', {
      solidFill: true, evenOddFill: true, trimJumpDistance: 3,
    }).digitize({ ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0 });

    expect(stitches.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
    const jumpIndex = stitches.findIndex(stitch => stitch.cmd === JUMP);
    expect(jumpIndex).toBeGreaterThan(0);
    expect(Math.hypot(stitches[jumpIndex].x - stitches[jumpIndex - 1].x,
      stitches[jumpIndex].y - stitches[jumpIndex - 1].y)).toBeLessThan(3);
    for (let i = 1; i < stitches.length; i++) {
      if (stitches[i - 1].cmd !== STITCH || stitches[i].cmd !== STITCH) continue;
      expect((stitches[i - 1].x < 7 && stitches[i].x > 7)
        || (stitches[i - 1].x > 7 && stitches[i].x < 7)).toBe(false);
    }
  });

  it('respects a stricter trim threshold between islands', () => {
    const left: Point[] = [
      { x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 10 }, { x: 0, y: 10 },
    ];
    const right: Point[] = [
      { x: 8, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 10 }, { x: 8, y: 10 },
    ];
    const stitches = new FillStitchElement([left, right], '#000', {
      solidFill: true, evenOddFill: true, trimJumpDistance: 1,
    }).digitize({ ...settings, letteringGraphics: true, rowSpacing: 0.25, pullCompensation: 0 });

    expect(stitches.some(stitch => stitch.cmd === TRIM)).toBe(true);
  });

  it('routes disjoint scanline spans as connected components instead of jumping every row', () => {
    const left: Point[] = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 30 },
      { x: 0, y: 30 },
    ];
    const right: Point[] = [
      { x: 20, y: 0 },
      { x: 28, y: 0 },
      { x: 28, y: 30 },
      { x: 20, y: 30 },
    ];
    const stitches = new FillStitchElement([left, right], '#000').digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });
    const jumps = stitches.filter(stitch => stitch.cmd === JUMP);

    expect(jumps.length).toBeLessThanOrEqual(2);
  });

  it('routes separated span tracks without repeatedly jumping across open gap rows', () => {
    const splitGarment: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 6, y: 10 },
      { x: 6, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    const stitches = new FillStitchElement([splitGarment], '#000').digitize({
      ...settings,
      rowSpacing: 1,
      fillStitchLength: 2,
      pullCompensation: 0,
    });

    const jumpsInOpenGapRows = stitches.filter(stitch =>
      stitch.cmd === JUMP
      && stitch.y > 4
      && stitch.y < 10
      && (Math.abs(stitch.x - 6) < 0.01 || Math.abs(stitch.x - 4) < 0.01),
    );

    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    expect(jumpsInOpenGapRows).toHaveLength(0);
  });

  it('small polygon (< 3 points) falls back to running stitch outline', () => {
    const shortLine: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const el = new FillStitchElement([shortLine], '#000');
    const stitches = el.digitize(settings);

    // Should still produce output via running stitch fallback
    expect(stitches.length).toBeGreaterThan(0);
    // All should be STITCH commands (running stitch for single polyline)
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('all coordinates are within bounding box of input polygon (with pull compensation margin)', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    const margin = settings.pullCompensation + 1.0; // pull compensation + small tolerance
    for (const s of stitches) {
      expect(s.x).toBeGreaterThanOrEqual(0 - margin);
      expect(s.x).toBeLessThanOrEqual(100 + margin);
      expect(s.y).toBeGreaterThanOrEqual(0 - margin);
      expect(s.y).toBeLessThanOrEqual(100 + margin);
    }
  });

  it('empty input returns empty output', () => {
    const el = new FillStitchElement([], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('all output coordinates are finite', () => {
    const el = new FillStitchElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('fills narrow polygons (like text glyph strokes) even with wide row spacing', () => {
    const narrowRect: Point[] = [
      { x: 0, y: 0 },
      { x: 1.5, y: 0 },
      { x: 1.5, y: 20 },
      { x: 0, y: 20 },
    ];
    const wideSpacingSettings = {
      ...settings,
      rowSpacing: 3.5,
    };
    const el = new FillStitchElement([narrowRect], '#000');
    const stitches = el.digitize(wideSpacingSettings);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('solid fill mode treats nested contours as filled photo regions instead of holes', () => {
    const outer: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const inner: Point[] = [
      { x: 6, y: 6 },
      { x: 14, y: 6 },
      { x: 14, y: 14 },
      { x: 6, y: 14 },
    ];
    const coarseSettings = {
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 2,
      pullCompensation: 0,
    };

    const normal = new FillStitchElement([outer, inner], '#000').digitize(coarseSettings);
    const solid = new FillStitchElement([outer, inner], '#000', { solidFill: true }).digitize(coarseSettings);

    const hasNormalCenterStitch = normal.some(s =>
      s.cmd === STITCH && Math.abs(s.y - 10) < 0.01 && s.x > 8 && s.x < 12,
    );
    const hasSolidCenterStitch = solid.some(s =>
      s.cmd === STITCH && Math.abs(s.y - 10) < 0.01 && s.x > 8 && s.x < 12,
    );

    expect(hasNormalCenterStitch).toBe(false);
    expect(hasSolidCenterStitch).toBe(true);
  });

  it('solid fill mode ignores contained hole contours instead of filling each as a separate island', () => {
    const outer: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const inner: Point[] = [
      { x: 6, y: 6 },
      { x: 14, y: 6 },
      { x: 14, y: 14 },
      { x: 6, y: 14 },
    ];
    const coarseSettings = {
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 2,
      pullCompensation: 0,
    };

    const outerOnly = new FillStitchElement([outer], '#000', { solidFill: true }).digitize(coarseSettings);
    const withContained = new FillStitchElement([outer, inner], '#000', { solidFill: true }).digitize(coarseSettings);

    expect(withContained.length).toBe(outerOnly.length);
  });

  it('can skip tiny generated cartoon fill islands', () => {
    const large: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const tiny: Point[] = [
      { x: 20, y: 20 },
      { x: 21, y: 20 },
      { x: 21, y: 21 },
      { x: 20, y: 21 },
    ];
    const filtered = new FillStitchElement([large, tiny], '#000', { minPolygonArea: 4 }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 2,
      pullCompensation: 0,
    });

    expect(filtered.some(stitch => stitch.x > 19 && stitch.y > 19)).toBe(false);
  });

  it('can trim between separate solid fill islands', () => {
    const leftLeg: Point[] = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 20 },
      { x: 0, y: 20 },
    ];
    const rightLeg: Point[] = [
      { x: 18, y: 0 },
      { x: 26, y: 0 },
      { x: 26, y: 20 },
      { x: 18, y: 20 },
    ];

    const stitches = new FillStitchElement([leftLeg, rightLeg], '#000', {
      solidFill: true,
      respectHoles: true,
      trimBetweenGroups: true,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    const commands = stitches.map(stitch => stitch.cmd);
    const trimIndex = commands.indexOf(TRIM);
    expect(trimIndex).toBeGreaterThan(-1);
    expect(commands[trimIndex + 1]).toBe(JUMP);
  });

  it('trims fill-component jumps above an explicit unsafe-travel threshold', () => {
    const splitShape: Point[] = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 20 },
      { x: 28, y: 20 },
      { x: 28, y: 6 },
      { x: 12, y: 6 },
      { x: 12, y: 20 },
      { x: 0, y: 20 },
    ];

    const stitches = new FillStitchElement([splitShape], '#000', {
      solidFill: true,
      trimJumpDistance: 12,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    const trimIndex = stitches.findIndex(stitch => stitch.cmd === TRIM);
    expect(trimIndex).toBeGreaterThan(-1);
    expect(stitches[trimIndex + 1]?.cmd).toBe(JUMP);
  });

  it('keeps local fill-component jumps untrimmed below an explicit unsafe-travel threshold', () => {
    const splitShape: Point[] = [
      { x: 0, y: 0 },
      { x: 24, y: 0 },
      { x: 24, y: 20 },
      { x: 14, y: 20 },
      { x: 14, y: 6 },
      { x: 10, y: 6 },
      { x: 10, y: 20 },
      { x: 0, y: 20 },
    ];

    const stitches = new FillStitchElement([splitShape], '#000', {
      solidFill: true,
      trimJumpDistance: 100,
    }).digitize({
      ...settings,
      rowSpacing: 2,
      fillStitchLength: 4,
      pullCompensation: 0,
    });

    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    expect(stitches.some(stitch => stitch.cmd === TRIM)).toBe(false);
  });

  it('avoids a dense terminal needle pair at a tapered fill tip without sewing to the next island', () => {
    const tapered: Point[] = [
      { x: 0, y: 0 }, { x: 18, y: 0 }, { x: 9, y: 10 },
    ];
    const separate: Point[] = [
      { x: 30, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 10 }, { x: 30, y: 10 },
    ];
    const stitches = new FillStitchElement([tapered, separate], '#000', {
      solidFill: true, evenOddFill: true,
    }).digitize({
      ...settings, letteringGraphics: true, rowSpacing: 0.25,
      pullCompensation: 0,
    });

    const jump = stitches.findIndex(stitch => stitch.cmd === JUMP);
    expect(jump).toBeGreaterThan(0);
    expect(stitches[jump - 1].cmd).toBe(STITCH);
    expect(stitches[jump - 1].y).toBeCloseTo(9.75);
    expect(stitches.slice(0, jump).filter(stitch => stitch.cmd === STITCH && Math.abs(stitch.y - 9.75) < 1e-8)).toHaveLength(1);
    expect(stitches[jump].x).toBe(30);
  });

  it('handles multiple polygons including small ones', () => {
    const triangle: Point[] = [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 30, y: 40 },
    ];
    const tinyLine: Point[] = [
      { x: 70, y: 70 },
      { x: 80, y: 70 },
    ];
    const el = new FillStitchElement([triangle, tinyLine], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });
});
