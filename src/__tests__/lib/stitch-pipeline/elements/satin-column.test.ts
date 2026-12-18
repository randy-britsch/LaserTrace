import { SatinColumnElement } from '@/lib/processing/stitch-pipeline/elements/satin-column';
import { STITCH, JUMP } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  rowSpacing: 0.45,
  pullCompensation: 0.2,
};

describe('SatinColumnElement', () => {
  it.each(['center_run', 'edge_run', 'contour', 'zigzag_parallel', 'perpendicular'] as const)(
    'applies %s underlay to satin columns', underlayType => {
      const line: Point[] = [{ x: 0, y: 50 }, { x: 100, y: 50 }];
      const element = new SatinColumnElement([line], '#000', 2.4);
      const withoutUnderlay = element.digitize({ ...settings, underlayType: 'none' });
      const withUnderlay = element.digitize({ ...settings, underlayType });

      expect(withUnderlay.filter(stitch => stitch.cmd === STITCH).length)
        .toBeGreaterThan(withoutUnderlay.filter(stitch => stitch.cmd === STITCH).length);
    },
  );

  it('uses distinct edge, contour, parallel zig-zag, and perpendicular satin paths', () => {
    const element = new SatinColumnElement([[{ x: 0, y: 50 }, { x: 100, y: 50 }],], '#000', 2.4);
    const edge = element.digitize({ ...settings, underlayType: 'edge_run' });
    const contour = element.digitize({ ...settings, underlayType: 'contour' });
    const parallel = element.digitize({ ...settings, underlayType: 'zigzag_parallel' });
    const perpendicular = element.digitize({ ...settings, underlayType: 'perpendicular' });

    expect(contour.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(edge.filter(stitch => stitch.cmd === STITCH).length);
    expect(parallel).not.toEqual(perpendicular);
  });

  it('straight line produces zigzag cross-stitches', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const el = new SatinColumnElement([line], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);

    // Satin produces alternating left/right stitches => Y values should vary above and below centerline
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    const yValues = stitchOnly.map(s => s.y);
    const hasAbove = yValues.some(y => y < 50);
    const hasBelow = yValues.some(y => y > 50);

    expect(hasAbove).toBe(true);
    expect(hasBelow).toBe(true);
  });

  it('column width is approximately rowSpacing * 4', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const el = new SatinColumnElement([line], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    const yValues = stitchOnly.map(s => s.y);
    const minY = Math.min(...yValues);
    const maxY = Math.max(...yValues);
    const measuredWidth = maxY - minY;

    // Expected column width = rowSpacing * 4 = 0.45 * 4 = 1.8mm
    // With pull compensation 0.2, total half-width = 1.8/2 + 0.2 = 1.1
    // Total width ~ 2.2mm
    const expectedWidth = settings.rowSpacing * 4 + settings.pullCompensation * 2;
    expect(measuredWidth).toBeCloseTo(expectedWidth, 0);
  });

  it('uses the explicit width for source-derived outlines', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const el = new SatinColumnElement([line], '#000', 2.4);
    const stitches = el.digitize(settings);
    const yValues = stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y);
    const measuredWidth = Math.max(...yValues) - Math.min(...yValues);

    expect(measuredWidth).toBeCloseTo(2.4 + settings.pullCompensation * 2, 1);
  });

  it('caps satin width for short broad source outlines', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 6, y: 50 },
    ];
    const stitches = new SatinColumnElement([line], '#000', 2.4).digitize(settings);
    const yValues = stitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y);
    const measuredWidth = Math.max(...yValues) - Math.min(...yValues);

    expect(measuredWidth).toBeCloseTo(6 / 4 + settings.pullCompensation * 2, 1);
  });

  it('extends open source-outline ends by half the satin width', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const xValues = new SatinColumnElement([line], '#000', 2.4)
      .digitize(settings)
      .filter(stitch => stitch.cmd === STITCH)
      .map(stitch => stitch.x);

    expect(Math.min(...xValues)).toBeCloseTo(-1.2, 5);
    expect(Math.max(...xValues)).toBeCloseTo(101.2, 5);
  });

  it('caps measured source-outline row spacing for short outlines too', () => {
    const shortOutline: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    const stitches = new SatinColumnElement([shortOutline], '#000', 2.4)
      .digitize({ ...settings, rowSpacing: 0.7 })
      .filter(stitch => stitch.cmd === STITCH);
    const satinStitches = stitches.slice(-Math.round(10 / 0.45) - 1);
    const maxStep = Math.max(...satinStitches.slice(1).map((stitch, index) => (
      Math.abs(stitch.x - satinStitches[index].x)
    )));

    expect(maxStep).toBeLessThanOrEqual(0.47);
  });

  it('removes a short returning loop from the right-tree outline', () => {
    const tracedTreeOutline: Point[] = [
      { x: 392.285, y: 390.046 },
      { x: 390.951, y: 391.376 },
      { x: 388.282, y: 391.376 },
      { x: 386.948, y: 392.706 },
      { x: 384.279, y: 392.706 },
      { x: 382.944, y: 394.036 },
      { x: 380.275, y: 394.036 },
      { x: 369.6, y: 394.036 },
      { x: 368.265, y: 392.706 },
      { x: 368.265, y: 390.046 },
      { x: 369.6, y: 388.716 },
      { x: 369.6, y: 375.416 },
      { x: 372.269, y: 372.756 },
      { x: 369.6, y: 374.086 },
      { x: 369.6, y: 375.416 },
      { x: 368.265, y: 374.086 },
    ];
    const scaledTreeOutline = tracedTreeOutline.map(point => ({ x: point.x * 0.2, y: point.y * 0.2 }));
    const cleanTreeOutline = scaledTreeOutline.filter((_, index) => ![12, 13, 14].includes(index));
    const noisyStitches = new SatinColumnElement([scaledTreeOutline], '#24384a', 3.4).digitize(settings);
    const cleanStitches = new SatinColumnElement([cleanTreeOutline], '#24384a', 3.4).digitize(settings);

    expect(noisyStitches).toEqual(cleanStitches);
  });

  it('densifies measured source-outline satin stitches along the path', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const stitches = new SatinColumnElement([line], '#000', 2.4).digitize(settings);
    const underlayEndIndex = stitches.findIndex((stitch, index) => (
      Math.abs(stitch.x - 101.2) < 1e-6
      && stitch.y === 50
      && stitches[index + 1]?.cmd === STITCH
    ));
    const satinStitches = stitches.slice(underlayEndIndex + 1);
    const maxAlongPathStep = Math.max(...satinStitches.slice(1).map((stitch, index) => (
      Math.abs(stitch.x - satinStitches[index].x)
    )));

    expect(underlayEndIndex).toBeGreaterThan(0);
    expect(maxAlongPathStep).toBeLessThanOrEqual(0.46);
  });

  it('keeps loop-heavy long source outlines dense after removing trace noise', () => {
    const noisyLine: Point[] = [{ x: 0, y: 0 }];
    for (let index = 0; index < 20; index++) {
      noisyLine.push({ x: 0.1, y: 0.1 }, { x: 0.01, y: 0.01 });
    }
    noisyLine.push({ x: 3.5, y: 0 });
    const stitches = new SatinColumnElement([noisyLine], '#000', 0.5).digitize({
      ...settings,
      rowSpacing: 2,
    });
    const underlayEndIndex = stitches.findIndex((stitch, index) => (
      Math.abs(stitch.x - 3.75) < 1e-6
      && stitch.y === 0
      && stitches[index + 1]?.cmd === STITCH
    ));
    const satinStitches = stitches.slice(underlayEndIndex + 1);
    const maxAlongPathStep = Math.max(...satinStitches.slice(1).map((stitch, index) => (
      Math.abs(stitch.x - satinStitches[index].x)
    )));

    expect(underlayEndIndex).toBeGreaterThan(0);
    expect(maxAlongPathStep).toBeLessThanOrEqual(0.46);
  });

  it('uses standard row spacing for short broad source-outline dividers', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 10, y: 50 },
    ];
    const stitches = new SatinColumnElement([line], '#000', 2.4).digitize(settings);
    const underlayEndIndex = stitches.findIndex((stitch, index) => (
      Math.abs(stitch.x - 11.2) < 1e-6
      && stitch.y === 50
      && stitches[index + 1]?.cmd === STITCH
    ));
    const satinStitches = stitches.slice(underlayEndIndex + 1);
    const maxAlongPathStep = Math.max(...satinStitches.slice(1).map((stitch, index) => (
      Math.abs(stitch.x - satinStitches[index].x)
    )));

    expect(underlayEndIndex).toBeGreaterThan(0);
    expect(maxAlongPathStep).toBeGreaterThan(0.4);
    expect(maxAlongPathStep).toBeLessThanOrEqual(0.46);
  });

  it('keeps long closed source-outline satin as compact as open outlines', () => {
    const openLine: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    const closedSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 25, y: 0 },
      { x: 25, y: 25 },
      { x: 0, y: 25 },
      { x: 0, y: 0 },
    ];
    const openStitches = new SatinColumnElement([openLine], '#000', 2.4).digitize(settings);
    const closedStitches = new SatinColumnElement([closedSquare], '#000', 2.4).digitize(settings);

    expect(closedStitches.length).toBeLessThanOrEqual(openStitches.length + 1);
  });

  it('caps center-run stitch length across a sharp source-outline peak', () => {
    const peak: Point[] = [
      { x: 0, y: 10 },
      { x: 10, y: 0 },
      { x: 20, y: 10 },
    ];
    const stitches = new SatinColumnElement([peak], '#000', 2.4).digitize(settings);
    const peakEndOffset = 1.2 * Math.SQRT1_2;
    const underlayEndIndex = stitches.findIndex((stitch, index) => (
      Math.abs(stitch.x - (20 + peakEndOffset)) < 1e-6
      && Math.abs(stitch.y - (10 + peakEndOffset)) < 1e-6
      && stitches[index + 1]?.cmd === STITCH
    ));
    const underlay = stitches.slice(0, underlayEndIndex + 1);
    const longestUnderlayStitch = Math.max(...underlay.slice(1).map((stitch, index) => (
      Math.hypot(stitch.x - underlay[index].x, stitch.y - underlay[index].y)
    )));

    expect(underlayEndIndex).toBeGreaterThan(0);
    expect(longestUnderlayStitch).toBeLessThanOrEqual(3);
  });

  it('skips source-outline fragments shorter than their measured satin width', () => {
    const fragment: Point[] = [
      { x: 0, y: 50 },
      { x: 1, y: 50 },
    ];
    const stitches = new SatinColumnElement([fragment], '#000', 2.4).digitize(settings);

    expect(stitches).toHaveLength(0);
  });

  it('smooths traced source-outline jitter without removing its sharp peak', () => {
    const noisyPeak: Point[] = [
      { x: 0, y: 5 },
      { x: 1, y: 4.1 },
      { x: 2, y: 2.9 },
      { x: 3, y: 2.1 },
      { x: 4, y: 0.9 },
      { x: 5, y: 0 },
      { x: 6, y: 1.1 },
      { x: 7, y: 1.9 },
      { x: 8, y: 3.1 },
      { x: 9, y: 3.9 },
      { x: 10, y: 5 },
    ];
    const cleanPeak: Point[] = [
      { x: 0, y: 5 },
      { x: 5, y: 0 },
      { x: 10, y: 5 },
    ];
    const noisyStitches = new SatinColumnElement([noisyPeak], '#000', 2.4).digitize(settings);
    const cleanStitches = new SatinColumnElement([cleanPeak], '#000', 2.4).digitize(settings);

    expect(noisyStitches).toEqual(cleanStitches);
  });

  it('pull compensation expands stitches outward', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];

    const noCompSettings = { ...settings, pullCompensation: 0 };
    const elNoComp = new SatinColumnElement([line], '#000');
    const stitchesNoComp = elNoComp.digitize(noCompSettings);

    const withCompSettings = { ...settings, pullCompensation: 1.0 };
    const elWithComp = new SatinColumnElement([line], '#000');
    const stitchesWithComp = elWithComp.digitize(withCompSettings);

    const getYRange = (stitches: { x: number; y: number; cmd: number }[]) => {
      const yVals = stitches.filter(s => s.cmd === STITCH).map(s => s.y);
      return Math.max(...yVals) - Math.min(...yVals);
    };

    const rangeNoComp = getYRange(stitchesNoComp);
    const rangeWithComp = getYRange(stitchesWithComp);

    // Pull compensation should make the range wider
    expect(rangeWithComp).toBeGreaterThan(rangeNoComp);
  });

  it('short polyline (< 2 points) is skipped', () => {
    const single: Point[] = [{ x: 50, y: 50 }];
    const el = new SatinColumnElement([single], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('empty polylines returns empty output', () => {
    const el = new SatinColumnElement([], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('all output coordinates are finite', () => {
    const line: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 100, y: 0 },
    ];
    const el = new SatinColumnElement([line], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('multiple polylines get JUMP between them', () => {
    const line1: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ];
    const line2: Point[] = [
      { x: 0, y: 50 },
      { x: 50, y: 50 },
    ];
    const el = new SatinColumnElement([line1, line2], '#000');
    const stitches = el.digitize(settings);

    const jumpCount = stitches.filter(s => s.cmd === JUMP).length;
    expect(jumpCount).toBeGreaterThanOrEqual(1);
  });

  it('continues the satin pass from the underlay endpoint without an internal jump', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const el = new SatinColumnElement([line], '#000');
    const stitches = el.digitize(settings);

    const centerRunEndIdx = stitches.findIndex((stitch, index) => (
      stitch.cmd === STITCH
      && stitch.x === 100
      && stitch.y === 50
      && stitches[index + 1]?.cmd === STITCH
    ));

    expect(centerRunEndIdx).toBeGreaterThan(0);
    expect(stitches[centerRunEndIdx + 1].x).toBeCloseTo(100, 5);
    expect(stitches.slice(0, centerRunEndIdx + 2).some(stitch => stitch.cmd === JUMP)).toBe(false);
    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(false);
  });

  it('provides a reverse-sewing variant that starts at the opposite endpoint', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const variants = new SatinColumnElement([line], '#000', 2.4).digitizeVariants(settings);

    expect(variants).toHaveLength(2);
    expect(variants[0][0]).toMatchObject({ x: -1.2, y: 50, cmd: STITCH });
    expect(variants[1][0]).toMatchObject({ x: 101.2, y: 50, cmd: STITCH });
    expect(variants.every(variant => !variant.some(stitch => stitch.cmd === JUMP))).toBe(true);
  });

  it('rotates closed columns to provide multiple nearby start points', () => {
    const ring: Point[] = [
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 0 },
      { x: 0, y: 0 },
    ];
    const variants = new SatinColumnElement([ring], '#000', 2.4).digitizeVariants(settings);
    const starts = new Set(variants.map(variant => `${variant[0].x},${variant[0].y}`));

    expect(variants.length).toBeGreaterThan(2);
    expect(starts.size).toBeGreaterThan(2);
    expect(variants.every(variant => !variant.some(stitch => stitch.cmd === JUMP))).toBe(true);
  });

  it('sews both short image lines and one-pixel trace pieces as narrow zigzags', () => {
    const shortLine: Point[] = [{ x: 0, y: 0 }, { x: 0.8, y: 0 }];
    const spur: Point[] = [{ x: 0, y: 0 }, { x: 0.2, y: 0 }];
    const shortStitches = new SatinColumnElement([shortLine], '#000', 0.5, undefined, true)
      .digitize({ ...settings, pullCompensation: 0 });
    const sideValues = shortStitches.filter(stitch => stitch.cmd === STITCH).map(stitch => stitch.y);

    expect(shortStitches.length).toBeGreaterThan(3);
    expect(Math.max(...sideValues) - Math.min(...sideValues)).toBeGreaterThan(0.4);
    const spurStitches = new SatinColumnElement([spur], '#000', 0.35, undefined, true)
      .digitize({ ...settings, pullCompensation: 0 });
    expect(spurStitches.length).toBeGreaterThan(3);
    expect(Math.max(...spurStitches.map(stitch => stitch.y))
      - Math.min(...spurStitches.map(stitch => stitch.y))).toBeGreaterThan(0.3);
  });
});
