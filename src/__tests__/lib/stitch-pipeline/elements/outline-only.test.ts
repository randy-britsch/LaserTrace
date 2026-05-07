import { OutlineOnlyElement } from '@/lib/processing/stitch-pipeline/elements/outline-only';
import { STITCH, JUMP, TRIM } from '@/lib/processing/stitch-pipeline/types';
import { DEFAULT_EMBROIDERY_SETTINGS } from '@/lib/types';
import type { Point } from '@/lib/processing/svg-path';

const settings = { ...DEFAULT_EMBROIDERY_SETTINGS, runningStitchLength: 2.5, outlineOnly: true };

// Clockwise square (outer): positive signed area in Y-down coords
const cwSquare: Point[] = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

// Counterclockwise square (hole): negative signed area in Y-down coords
const ccwSquare: Point[] = [
  { x: 0, y: 0 },
  { x: 0, y: 100 },
  { x: 100, y: 100 },
  { x: 100, y: 0 },
];

// Small inner CCW square (hole inside outer)
const ccwInnerSquare: Point[] = [
  { x: 30, y: 30 },
  { x: 30, y: 70 },
  { x: 70, y: 70 },
  { x: 70, y: 30 },
];

describe('OutlineOnlyElement', () => {
  it('clockwise outer contour produces stitches (positive signed area in Y-down coords)', () => {
    const el = new OutlineOnlyElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('counterclockwise hole contour is SKIPPED (negative signed area)', () => {
    // When there's a mix of CW and CCW, only CW (outer) should produce stitches.
    // But when ALL contours have same winding, the fallback treats all as outer.
    // So test the mixed case: CW outer + CCW hole
    const el = new OutlineOnlyElement([cwSquare, ccwInnerSquare], '#000');
    const stitches = el.digitize(settings);

    // Should produce stitches for the CW outer, but not the CCW hole
    expect(stitches.length).toBeGreaterThan(0);

    // Count stitches: only the outer contour (perimeter ~400mm at 2.5mm spacing ~ 160 stitches)
    // The inner CCW hole should be filtered out
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);

    // A single 100x100 square has perimeter 400, at 2.5mm spacing ~ 160 stitches
    // If the hole was also stitched, we'd have ~320 stitches
    // Only outer should give ~160
    expect(stitchOnly.length).toBeGreaterThan(50);
    expect(stitchOnly.length).toBeLessThan(250);
  });

  it('mix of outer + hole: only outer contours produce stitches', () => {
    const el = new OutlineOnlyElement([cwSquare, ccwInnerSquare], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);

    // All stitch coordinates should be on the outer contour boundary, not inner hole
    // Outer contour goes along edges of 0-100 range
    // Inner hole edges are at x=30,70 and y=30,70
    // Check that no stitches trace the inner hole path
    const innerPathStitches = stitchOnly.filter(s => {
      const onInnerX = (Math.abs(s.x - 30) < 1 || Math.abs(s.x - 70) < 1);
      const onInnerY = (Math.abs(s.y - 30) < 1 || Math.abs(s.y - 70) < 1);
      const inInnerRange = s.x >= 29 && s.x <= 71 && s.y >= 29 && s.y <= 71;
      // A stitch is on the inner path if it's on an inner edge AND within inner range
      return onInnerX && onInnerY && inInnerRange;
    });

    // Most stitches should be along outer perimeter, not inner hole
    // Inner path stitches should be 0 (hole is skipped)
    expect(innerPathStitches.length).toBe(0);
  });

  it('ALL output coordinates are FINITE (not NaN, not Infinity) - Bug #1 fix', () => {
    // Test with various contour types to ensure no NaN coordinates leak through
    const contours = [cwSquare, ccwInnerSquare];
    const el = new OutlineOnlyElement(contours, '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
      expect(Number.isNaN(s.x)).toBe(false);
      expect(Number.isNaN(s.y)).toBe(false);
      expect(s.x).not.toBe(Infinity);
      expect(s.x).not.toBe(-Infinity);
      expect(s.y).not.toBe(Infinity);
      expect(s.y).not.toBe(-Infinity);
    }
  });

  it('all coordinates are finite for single outer contour', () => {
    const el = new OutlineOnlyElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('all coordinates are finite for CCW-only contours (Ink/Stitch fallback)', () => {
    // When all contours have same winding (all CCW), fallback treats all as outer
    const el = new OutlineOnlyElement([ccwSquare], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('Ink/Stitch fallback: when all contours have same winding, all are treated as outer', () => {
    // Two CW squares (same winding) — both should be treated as outer
    const cwSquare2: Point[] = [
      { x: 200, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 300 },
      { x: 200, y: 300 },
    ];
    const el = new OutlineOnlyElement([cwSquare, cwSquare2], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    // Both squares should produce stitches: ~160 + ~160 = ~320 total stitches
    expect(stitchOnly.length).toBeGreaterThan(200);
  });

  it('Ink/Stitch fallback: all CCW contours treated as outer when no CW exists', () => {
    const ccwSquare2: Point[] = [
      { x: 200, y: 200 },
      { x: 200, y: 300 },
      { x: 300, y: 300 },
      { x: 300, y: 200 },
    ];
    const el = new OutlineOnlyElement([ccwSquare, ccwSquare2], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    // Both CCW squares should produce stitches (fallback)
    expect(stitchOnly.length).toBeGreaterThan(200);
  });

  it('stitch count is > 0 for valid outer contours', () => {
    const el = new OutlineOnlyElement([cwSquare], '#000');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('multiple outer contours get JUMP between them', () => {
    const cwSquare2: Point[] = [
      { x: 200, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 300 },
      { x: 200, y: 300 },
    ];
    const el = new OutlineOnlyElement([cwSquare, cwSquare2], '#000');
    const stitches = el.digitize(settings);

    const jumpCount = stitches.filter(s => s.cmd === JUMP).length;
    const trimCount = stitches.filter(s => s.cmd === TRIM).length;
    expect(jumpCount).toBeGreaterThanOrEqual(1);
    expect(trimCount).toBeGreaterThanOrEqual(1);
  });

  it('empty polylines returns empty output', () => {
    const el = new OutlineOnlyElement([], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('open polylines (< 3 points) are treated as outer', () => {
    const openLine: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 50 },
    ];
    const el = new OutlineOnlyElement([openLine], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);
    for (const s of stitches) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
    }
  });

  it('stitch spacing matches runningStitchLength approximately', () => {
    const el = new OutlineOnlyElement([cwSquare], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    // Check spacing between consecutive stitches on the same segment
    for (let i = 1; i < Math.min(stitchOnly.length, 20); i++) {
      const dx = stitchOnly[i].x - stitchOnly[i - 1].x;
      const dy = stitchOnly[i].y - stitchOnly[i - 1].y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      // Spacing should be close to 2.5mm (or slightly less for endpoint stitches)
      expect(dist).toBeLessThan(settings.runningStitchLength + 1.0);
    }
  });
});
