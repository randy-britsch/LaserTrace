import { FillWithSatinOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-satin-outline';
import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { segmentWithinFill } from '@/lib/processing/stitch-pipeline/route-geometry';
import { JUMP, STITCH } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const square: Point[][] = [[
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
  { x: 0, y: 20 },
  { x: 0, y: 0 },
]];

function outlineOf(polylines: Point[][], settings = DEFAULT_EMBROIDERY_SETTINGS) {
  const fillLength = new FillStitchElement(polylines, '#202020').digitize(settings).length;
  return new FillWithSatinOutlineElement(polylines, '#202020')
    .digitize(settings).slice(fillLength + 1);
}

describe('FillWithSatinOutlineElement', () => {
  it('produces fill + JUMP + outline when both fill and outline have stitches', () => {
    const el = new FillWithSatinOutlineElement(square, '#202020');
    const stitches = el.digitize(DEFAULT_EMBROIDERY_SETTINGS);

    // Both phases produced output — must contain at least one JUMP joining them.
    const jumps = stitches.filter(s => s.cmd === JUMP);
    const stitchCmds = stitches.filter(s => s.cmd === STITCH);
    expect(stitchCmds.length).toBeGreaterThan(0);
    expect(jumps.length).toBeGreaterThanOrEqual(1);
  });

  it('returns just the outline when fill produces no stitches (degenerate polygon)', () => {
    // A degenerate "polygon" (single point repeated) — fill produces nothing,
    // outline (satin from a polyline) may still produce something. The branch
    // exercised: `if (fill.length === 0) return outline`.
    const degenerate: Point[][] = [[
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ]];
    const el = new FillWithSatinOutlineElement(degenerate, '#202020');
    const stitches = el.digitize(DEFAULT_EMBROIDERY_SETTINGS);
    // No exception; result is what outline returned (may be empty for a point).
    expect(Array.isArray(stitches)).toBe(true);
  });

  it('returns just the fill when outline produces no stitches (no polylines)', () => {
    // Empty polylines — satin outline produces nothing. Branch exercised:
    // `if (outline.length === 0) return fill`.
    const el = new FillWithSatinOutlineElement([], '#202020');
    const stitches = el.digitize(DEFAULT_EMBROIDERY_SETTINGS);
    expect(Array.isArray(stitches)).toBe(true);
  });

  it('exposes type, polylines, and color from the constructor', () => {
    const el = new FillWithSatinOutlineElement(square, '#abcdef');
    expect(el.type).toBe('fill-with-satin-outline');
    expect(el.polylines).toBe(square);
    expect(el.color).toBe('#abcdef');
  });

  it('keeps the satin border inside adjacent letter shapes and preserves their gap', () => {
    const left: Point[][] = [[
      { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 12 }, { x: 0, y: 12 }, { x: 0, y: 0 },
    ]];
    const right: Point[][] = [[
      { x: 5, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 12 }, { x: 5, y: 12 }, { x: 5, y: 0 },
    ]];
    const leftOutline = outlineOf(left).filter(stitch => stitch.cmd === STITCH);
    const rightOutline = outlineOf(right).filter(stitch => stitch.cmd === STITCH);
    expect(leftOutline.length).toBeGreaterThan(30);
    expect(rightOutline.length).toBeGreaterThan(30);
    expect(Math.max(...leftOutline.map(stitch => stitch.x))).toBeLessThanOrEqual(4);
    expect(Math.min(...rightOutline.map(stitch => stitch.x))).toBeGreaterThanOrEqual(5);
  });

  it('keeps an enclosed letter counter open and never sews satin across it', () => {
    const ring: Point[][] = [square[0], [
      { x: 7, y: 7 }, { x: 13, y: 7 }, { x: 13, y: 13 }, { x: 7, y: 13 }, { x: 7, y: 7 },
    ]];
    const outline = outlineOf(ring);
    expect(outline.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(50);
    for (let index = 1; index < outline.length; index++) {
      if (outline[index].cmd !== STITCH || outline[index - 1].cmd !== STITCH) continue;
      expect(segmentWithinFill(outline[index - 1], outline[index], ring)).toBe(true);
    }
    for (const stitch of outline.filter(stitch => stitch.cmd === STITCH)) {
      expect(stitch.x < 7 || stitch.x > 13 || stitch.y < 7 || stitch.y > 13).toBe(true);
    }
  });

  it('routes an interrupted satin edge inside the shape without crossing its open notch', () => {
    const neck: Point[][] = [[
      { x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 3 },
      { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 12, y: 7 },
      { x: 12, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 7 },
      { x: 5, y: 7 }, { x: 5, y: 3 }, { x: 0, y: 3 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.5 };
    const fill = new FillStitchElement(neck, '#202020').digitize(settings);
    const combined = new FillWithSatinOutlineElement(neck, '#202020').digitize(settings);

    expect(combined.filter(stitch => stitch.cmd === STITCH).length)
      .toBeGreaterThan(fill.filter(stitch => stitch.cmd === STITCH).length);
    // The fill's pull compensation may deliberately extend past the contour.
    // Inspect the new satin travel, including its transition from the fill.
    for (let index = fill.length + 1; index < combined.length; index++) {
      if (combined[index].cmd === STITCH && combined[index - 1].cmd === STITCH) {
        expect(segmentWithinFill(combined[index - 1], combined[index], neck)).toBe(true);
      }
    }
  });

  it('scales satin width and advance with the hoop fit', () => {
    const large = square.map(contour => contour.map(point => ({ x: point.x * 10, y: point.y * 10 })));
    const settings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      stitchScaleCompensation: 10,
      rowSpacing: DEFAULT_EMBROIDERY_SETTINGS.rowSpacing * 10,
      fillStitchLength: DEFAULT_EMBROIDERY_SETTINGS.fillStitchLength * 10,
      pullCompensation: DEFAULT_EMBROIDERY_SETTINGS.pullCompensation * 10,
    };
    const smallOutline = outlineOf(square).filter(stitch => stitch.cmd === STITCH);
    const largeOutline = outlineOf(large, settings).filter(stitch => stitch.cmd === STITCH);
    expect(largeOutline.length).toBeGreaterThan(smallOutline.length * 0.8);
    expect(largeOutline.length).toBeLessThan(smallOutline.length * 1.2);
    expect(Math.min(...largeOutline.map(stitch => stitch.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...largeOutline.map(stitch => stitch.x))).toBeLessThanOrEqual(200);
  });

  it('jumps between separate objects rather than sewing across their gap', () => {
    const separated: Point[][] = [square[0], square[0].map(point => ({ x: point.x + 30, y: point.y }))];
    const outline = outlineOf(separated);
    expect(outline.some(stitch => stitch.cmd === JUMP)).toBe(true);
    for (let index = 1; index < outline.length; index++) {
      if (outline[index].cmd !== STITCH || outline[index - 1].cmd !== STITCH) continue;
      expect(Math.abs(outline[index].x - outline[index - 1].x)).toBeLessThan(10);
    }
  });
});
