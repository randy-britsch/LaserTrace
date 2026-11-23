import { planTracedSatinClearance } from '@/lib/processing/stitch-pipeline/traced-satin-clearance';
import { SatinColumnElement } from '@/lib/processing/stitch-pipeline/elements/satin-column';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import { STITCH } from '@/lib/processing/stitch';

it('protects compact window details while leaving long adjacent facade lines satin', () => {
  const roofA = [{ x: 0, y: 0 }, { x: 20, y: 0 }];
  const roofB = [{ x: 0, y: 0.6 }, { x: 20, y: 0.6 }];
  const window = [
    { x: 10, y: 15 }, { x: 10, y: 8 }, { x: 11.5, y: 5 },
    { x: 13, y: 8 }, { x: 13, y: 15 }, { x: 10, y: 15 },
  ];
  const mullionA = [{ x: 11, y: 8 }, { x: 11, y: 14 }];
  const mullionB = [{ x: 11.6, y: 8 }, { x: 11.6, y: 14 }];

  const plan = planTracedSatinClearance([[roofA], [roofB], [window], [mullionA], [mullionB]], 1.2);

  expect(plan.widths[0][0]).toBe(1.2);
  expect(plan.widths[1][0]).toBe(1.2);
  expect(plan.detailRegions.length).toBeGreaterThan(0);
  expect(plan.detailRegions.some(region => region.minY <= 1 && region.minX <= 8)).toBe(true);
  expect(plan.widths[3][0]).toBeNull();
  expect(plan.widths[4][0]).toBeNull();

  const roofStitches = new SatinColumnElement([roofA], '#222222', 1.2, plan.detailRegions)
    .digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.35, pullCompensation: 0 })
    .filter(stitch => stitch.cmd === STITCH);
  expect(roofStitches.some(stitch => stitch.x > 9 && stitch.x < 14 && Math.abs(stitch.y) > 0.5)).toBe(true);
});

it('continues a long satin column as running stitches through a window opening', () => {
  const element = new SatinColumnElement(
    [[{ x: 0, y: 0 }, { x: 0, y: 10 }]],
    '#222222',
    1.2,
    [{ minX: -1, maxX: 1, minY: 4, maxY: 6 }],
  );
  const stitches = element.digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.35, pullCompensation: 0 })
    .filter(stitch => stitch.cmd === STITCH);

  expect(stitches.filter(stitch => stitch.y > 4.1 && stitch.y < 5.9)
    .every(stitch => Math.abs(stitch.x) < 0.01)).toBe(true);
  expect(stitches.some(stitch => stitch.y > 7 && Math.abs(stitch.x) > 0.5)).toBe(true);
});

it('does not suppress a clear column with its own detail region in either route direction', () => {
  const facade = [
    { x: 0, y: 0 }, { x: 0, y: 10 },
    { x: 4, y: 10 }, { x: 4, y: 0 },
  ];
  const clearance = planTracedSatinClearance([[facade]], 1.2);
  expect(clearance.widths[0][0]).toBe(1.2);
  expect(clearance.detailRegions).toHaveLength(1);
  const element = new SatinColumnElement([facade], '#222222', 1.2, clearance.detailRegions);
  const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.35, pullCompensation: 0 };
  for (const stitches of [element.digitize(settings), ...element.digitizeVariants(settings)]) {
    expect(stitches.some(stitch => stitch.cmd === STITCH
      && stitch.y > 2 && stitch.y < 8 && stitch.x < -0.5)).toBe(true);
    expect(stitches.some(stitch => stitch.cmd === STITCH
      && stitch.y > 2 && stitch.y < 8 && stitch.x > 4.5)).toBe(true);
  }
});

it.each([true, false])('keeps tightly spaced window contours running (closed: %s)', closed => {
  const window = [
    { x: 0, y: 0 }, { x: 0, y: 8 },
    { x: 0.6, y: 8 }, { x: 0.6, y: 0 },
  ];
  if (closed) window.push(window[0]);
  const clearance = planTracedSatinClearance([[window]], 1.2);
  expect(clearance.widths[0][0]).toBeNull();
});

it('keeps both sides of a tight window as real zigzag columns in every-line coverage', () => {
  const left = [{ x: 0, y: 0 }, { x: 0, y: 8 }];
  const right = [{ x: 0.6, y: 0 }, { x: 0.6, y: 8 }];
  const clearance = planTracedSatinClearance([[left], [right]], 1.2, true);
  const widths = clearance.widths.flat();
  expect(widths.every(width => width !== null && width >= 0.35 && width < 1.2)).toBe(true);

  for (const [index, path] of [left, right].entries()) {
    const stitches = new SatinColumnElement([path], '#222222', widths[index]!, undefined)
      .digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.35, pullCompensation: 0 })
      .filter(stitch => stitch.cmd === STITCH);
    const xValues = stitches.map(stitch => stitch.x);
    expect(stitches.length).toBeGreaterThan(10);
    expect(Math.max(...xValues) - Math.min(...xValues)).toBeGreaterThan(0.3);
  }
});

it('uses wider satin on a larger design while preserving the compact design minimum', () => {
  const left = [{ x: 0, y: 0 }, { x: 0, y: 8 }];
  const right = [{ x: 0.6, y: 0 }, { x: 0.6, y: 8 }];
  const small = planTracedSatinClearance([[left], [right]], 1.2, true);
  const large = planTracedSatinClearance([
    [left], [right],
    [[{ x: 95, y: 145 }, { x: 100, y: 150 }]],
  ], 1.2, true);
  expect(small.widths[0][0]).toBe(0.35);
  expect(large.widths[0][0]).toBe(0.55);
  expect(large.widths[1][0]).toBe(0.55);
});
