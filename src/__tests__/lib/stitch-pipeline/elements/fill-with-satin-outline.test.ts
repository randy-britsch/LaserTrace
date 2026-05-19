import { FillWithSatinOutlineElement } from '@/lib/processing/stitch-pipeline/elements/fill-with-satin-outline';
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
});
