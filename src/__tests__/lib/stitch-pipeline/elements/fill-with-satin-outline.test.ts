import { FillWithSatinOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-satin-outline';
import { FillStitchElement } from '@/lib/processing/stitch-pipeline/elements/fill-stitch';
import { segmentWithinFill } from '@/lib/processing/stitch-pipeline/route-geometry';
import { JUMP, STITCH, TRIM } from '@/lib/processing/stitch-pipeline/types';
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
  const fillLength = new FillStitchElement(polylines, '#202020', {
    edgeClearance: 1.3 * (settings.stitchScaleCompensation ?? 1),
  }).digitize(settings).length;
  const combined = new FillWithSatinOutlineElement(polylines, '#202020').digitize(settings);
  return combined.slice(fillLength + (combined[fillLength]?.cmd === JUMP ? 1 : 0));
}

function distanceToEdge(point: Point, contours: Point[][]): number {
  let nearest = Infinity;
  for (const contour of contours) {
    for (let index = 1; index < contour.length; index++) {
      const a = contour[index - 1], b = contour[index];
      const dx = b.x - a.x, dy = b.y - a.y;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared > 0
        ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared)) : 0;
      nearest = Math.min(nearest, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
    }
  }
  return nearest;
}

describe('FillWithSatinOutlineElement', () => {
  it('joins fill to satin inside the edge band when a short safe route exists', () => {
    const el = new FillWithSatinOutlineElement(square, '#202020');
    const stitches = el.digitize(DEFAULT_EMBROIDERY_SETTINGS);

    const jumps = stitches.filter(s => s.cmd === JUMP);
    const stitchCmds = stitches.filter(s => s.cmd === STITCH);
    expect(stitchCmds.length).toBeGreaterThan(0);
    expect(jumps).toHaveLength(0);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd === STITCH && stitches[index - 1].cmd === STITCH) {
        expect(segmentWithinFill(stitches[index - 1], stitches[index], square)).toBe(true);
      }
    }
  });

  it('reserves the satin edge band instead of laying tatami under it', () => {
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.5, pullCompensation: 0, fillMethod: 'tatami' as const };
    const filledCenter = new FillStitchElement(square, '#202020', { edgeClearance: 1.3 })
      .digitize(settings);
    const combined = new FillWithSatinOutlineElement(square, '#202020').digitize(settings);

    expect(combined.slice(0, filledCenter.length)).toEqual(filledCenter);
    expect(filledCenter.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    for (const stitch of filledCenter.filter(stitch => stitch.cmd === STITCH)) {
      expect(distanceToEdge(stitch, square)).toBeGreaterThanOrEqual(1.299);
    }
    expect(combined.filter(stitch => stitch.cmd === STITCH).length)
      .toBeLessThan(new FillStitchElement(square, '#202020').digitize(settings).length
        + outlineOf(square, settings).length);
  });

  it('keeps optional supporting underlay inside the center', () => {
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      letteringGraphics: true, rowSpacing: 0.5, pullCompensation: 0,
      fillMethod: 'tatami_underlay' as const };
    const center = new FillStitchElement(square, '#202020', {
      solidFill: true, respectHoles: true, edgeClearance: 1.3,
    }).digitize(settings);
    expect(center.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    for (const stitch of center.filter(stitch => stitch.cmd === STITCH)) {
      expect(distanceToEdge(stitch, square)).toBeGreaterThanOrEqual(1.25);
    }
  });

  it('uses satin alone when a narrow stroke has no interior left to fill', () => {
    const narrow: Point[][] = [[
      { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 18 },
      { x: 0, y: 18 }, { x: 0, y: 0 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.4, pullCompensation: 0, fillMethod: 'tatami' as const };
    const center = new FillStitchElement(narrow, '#202020', { edgeClearance: 1.3 })
      .digitize(settings);
    const stitches = new FillWithSatinOutlineElement(narrow, '#202020').digitize(settings);

    expect(center.filter(stitch => stitch.cmd === STITCH)).toHaveLength(0);
    expect(stitches.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(30);
    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd === STITCH && stitches[index - 1].cmd === STITCH) {
        expect(segmentWithinFill(stitches[index - 1], stitches[index], narrow)).toBe(true);
      }
    }
  });

  it('keeps complete fill when a narrow shape has no reliable satin rail', () => {
    const narrow: Point[][] = [[
      { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 18 },
      { x: 0, y: 18 }, { x: 0, y: 0 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.25, pullCompensation: 0, fillMethod: 'tatami' as const };
    const plainFill = new FillStitchElement(narrow, '#202020').digitize(settings);
    const combined = new FillWithSatinOutlineElement(narrow, '#202020').digitize(settings);

    expect(plainFill.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    expect(combined).toEqual(plainFill);
  });

  it('keeps a narrow ring filled while its counter remains open', () => {
    const ring: Point[][] = [square[0], [
      { x: 1, y: 1 }, { x: 19, y: 1 },
      { x: 19, y: 19 }, { x: 1, y: 19 }, { x: 1, y: 1 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.25, pullCompensation: 0, fillMethod: 'tatami' as const };
    const plainFill = new FillStitchElement(ring, '#202020').digitize(settings);
    const combined = new FillWithSatinOutlineElement(ring, '#202020').digitize(settings);

    expect(combined).toEqual(plainFill);
    expect(combined.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    for (const stitch of combined.filter(stitch => stitch.cmd === STITCH)) {
      expect(stitch.x <= 1 || stitch.x >= 19 || stitch.y <= 1 || stitch.y >= 19).toBe(true);
    }
  });

  it('ends an interrupted satin loop at its gap instead of jumping back across it', () => {
    const neck: Point[][] = [[
      { x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 3 },
      { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 12, y: 7 },
      { x: 12, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 7 },
      { x: 5, y: 7 }, { x: 5, y: 3 }, { x: 0, y: 3 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.5, fillMethod: 'tatami' as const };
    const stitches = new FillWithSatinOutlineElement(neck, '#202020').digitize(settings);

    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(1);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd === STITCH && stitches[index - 1].cmd === STITCH) {
        expect(segmentWithinFill(stitches[index - 1], stitches[index], neck)).toBe(true);
      }
    }
  });

  it('keeps tatami connectors out of a concave satin edge band', () => {
    const elbow: Point[][] = [[
      { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 4 },
      { x: 4, y: 4 }, { x: 4, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
    ]];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.5, pullCompensation: 0, fillMethod: 'tatami' as const,
      letteringGraphics: true };
    const center = new FillStitchElement(elbow, '#202020', {
      solidFill: true, respectHoles: true, edgeClearance: 1.3,
    }).digitize(settings);
    expect(center.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    for (let index = 1; index < center.length; index++) {
      if (center[index].cmd !== STITCH || center[index - 1].cmd !== STITCH) continue;
      const previous = center[index - 1], current = center[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(current.x - previous.x,
        current.y - previous.y) / 0.25));
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        expect(distanceToEdge({
          x: previous.x + (current.x - previous.x) * t,
          y: previous.y + (current.y - previous.y) * t,
        }, elbow)).toBeGreaterThanOrEqual(1.25);
      }
    }
  });

  it('uses one fill treatment when automatic satin conversion is selected', () => {
    const settings = {
      ...DEFAULT_EMBROIDERY_SETTINGS,
      letteringGraphics: true,
      automaticSatinConversion: true,
      rowSpacing: 0.25,
      pullCompensation: 0,
    };
    const narrow: Point[][] = [[
      { x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 0 },
    ]];
    const fillOptions = { solidFill: true, respectHoles: true };
    const singlePass = new FillWithSatinOutlineElement(narrow, '#202020', fillOptions).digitize(settings);
    const convertedFill = new FillStitchElement(narrow, '#202020', fillOptions).digitize(settings);
    const layered = new FillWithSatinOutlineElement(narrow, '#202020', fillOptions)
      .digitize({ ...settings, automaticSatinConversion: false });

    expect(singlePass).toEqual(convertedFill);
    expect(singlePass.length).toBeLessThan(layered.length);
    expect(singlePass.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    expect(singlePass.filter(stitch => stitch.cmd === TRIM)).toHaveLength(0);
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
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.5, pullCompensation: 0, fillMethod: 'tatami' as const };
    const center = new FillStitchElement(ring, '#202020', {
      solidFill: true, respectHoles: true, edgeClearance: 1.3,
    }).digitize(settings);
    expect(center.filter(stitch => stitch.cmd === STITCH).length).toBeGreaterThan(0);
    for (let index = 1; index < center.length; index++) {
      if (center[index].cmd !== STITCH || center[index - 1].cmd !== STITCH) continue;
      expect(segmentWithinFill(center[index - 1], center[index], ring)).toBe(true);
      const length = Math.hypot(center[index].x - center[index - 1].x,
        center[index].y - center[index - 1].y);
      for (let step = 0; step <= Math.ceil(length / 0.25); step++) {
        const t = step / Math.max(1, Math.ceil(length / 0.25));
        const sample = {
          x: center[index - 1].x + t * (center[index].x - center[index - 1].x),
          y: center[index - 1].y + t * (center[index].y - center[index - 1].y),
        };
        expect(distanceToEdge(sample, ring)).toBeGreaterThanOrEqual(1.25);
      }
    }
  });

  it('connects neighboring satin contours through a narrow filled ring without crossing its counter', () => {
    const ring: Point[][] = [square[0], [
      { x: 1.5, y: 1.5 }, { x: 18.5, y: 1.5 },
      { x: 18.5, y: 18.5 }, { x: 1.5, y: 18.5 }, { x: 1.5, y: 1.5 },
    ]];
    const stitches = new FillWithSatinOutlineElement(ring, '#202020')
      .digitize({ ...DEFAULT_EMBROIDERY_SETTINGS, rowSpacing: 0.4, fillMethod: 'tatami' });

    expect(stitches.filter(stitch => stitch.cmd === JUMP)).toHaveLength(0);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd === STITCH && stitches[index - 1].cmd === STITCH) {
        expect(segmentWithinFill(stitches[index - 1], stitches[index], ring)).toBe(true);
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
    const stitches = new FillWithSatinOutlineElement(separated, '#202020')
      .digitize(DEFAULT_EMBROIDERY_SETTINGS);
    expect(stitches.some(stitch => stitch.cmd === JUMP)).toBe(true);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd !== STITCH || stitches[index - 1].cmd !== STITCH) continue;
      expect(Math.abs(stitches[index].x - stitches[index - 1].x)).toBeLessThan(10);
    }
  });

  it('keeps a thin separate detail when its neighbor receives a satin border', () => {
    const thin: Point[] = [
      { x: 25, y: 0 }, { x: 25.5, y: 0 }, { x: 25.5, y: 5 },
      { x: 25, y: 5 }, { x: 25, y: 0 },
    ];
    const settings = { ...DEFAULT_EMBROIDERY_SETTINGS,
      rowSpacing: 0.5, pullCompensation: 0, fillMethod: 'tatami' as const };
    const stitches = new FillWithSatinOutlineElement([square[0], thin], '#202020')
      .digitize(settings);
    expect(stitches.some(stitch => stitch.cmd === STITCH && stitch.x >= 25)).toBe(true);
    for (let index = 1; index < stitches.length; index++) {
      if (stitches[index].cmd !== STITCH || stitches[index - 1].cmd !== STITCH) continue;
      expect(Math.abs(stitches[index].x - stitches[index - 1].x)).toBeLessThan(10);
    }
  });
});
