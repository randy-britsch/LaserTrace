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

  it('produces center-run underlay before zigzag pass', () => {
    const line: Point[] = [
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ];
    const el = new SatinColumnElement([line], '#000');
    const stitches = el.digitize(settings);

    // The first stitches should be along the centerline (y=50)
    // before a JUMP to the left rail for zigzag
    const firstJumpIdx = stitches.findIndex(s => s.cmd === JUMP);
    expect(firstJumpIdx).toBeGreaterThan(0);

    // All stitches before the JUMP should be center-run (y close to 50)
    const underlayStitches = stitches.slice(0, firstJumpIdx).filter(s => s.cmd === STITCH);
    for (const s of underlayStitches) {
      expect(s.y).toBeCloseTo(50, 0);
    }
  });
});
