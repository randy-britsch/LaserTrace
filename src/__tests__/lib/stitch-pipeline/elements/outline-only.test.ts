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

  it('both outer envelope and inner contour are stitched', () => {
    const el = new OutlineOnlyElement([cwSquare, ccwInnerSquare], '#000');
    const stitches = el.digitize(settings);

    expect(stitches.length).toBeGreaterThan(0);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);

    // Both contours: outer ~400mm + inner ~160mm at 2.5mm → ~224 stitches
    expect(stitchOnly.length).toBeGreaterThan(150);
  });

  it('stitches appear on both outer and inner contour boundaries', () => {
    const el = new OutlineOnlyElement([cwSquare, ccwInnerSquare], '#000');
    const stitches = el.digitize(settings);

    const stitchOnly = stitches.filter(s => s.cmd === STITCH);

    const outerStitches = stitchOnly.filter(s =>
      Math.abs(s.x) < 1 || Math.abs(s.x - 100) < 1 ||
      Math.abs(s.y) < 1 || Math.abs(s.y - 100) < 1,
    );
    const innerStitches = stitchOnly.filter(s =>
      (Math.abs(s.x - 30) < 1 || Math.abs(s.x - 70) < 1 ||
       Math.abs(s.y - 30) < 1 || Math.abs(s.y - 70) < 1) &&
      s.x >= 29 && s.x <= 71 && s.y >= 29 && s.y <= 71,
    );

    expect(outerStitches.length).toBeGreaterThan(0);
    expect(innerStitches.length).toBeGreaterThan(0);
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

  it('open polylines (< 3 points) are stitched if long enough', () => {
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

  it('tiny polylines below minimum perimeter are filtered out', () => {
    const tinyLine: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    const el = new OutlineOnlyElement([tinyLine], '#000');
    const stitches = el.digitize(settings);

    expect(stitches).toHaveLength(0);
  });

  it('thin banner polylines are skipped (perimeter² / bbox_area is high)', () => {
    // A 60mm × 8mm banner — perimeter 136mm, bbox area 480, intricacy ≈ 2.4.
    // That alone wouldn't trip the filter, BUT cursive text traces have a
    // wavy outer perimeter much longer than a clean rectangle. Simulate that
    // with a notched perimeter so perimeter² / bbox_area lands above 5.
    const wavyBanner: Point[] = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const x = (i / steps) * 80;
      // Alternate notches above/below to inflate perimeter beyond the
      // rectangle's straight-edge baseline.
      const y = i % 2 === 0 ? 0 : 4;
      wavyBanner.push({ x, y });
    }
    for (let i = steps; i >= 0; i--) {
      const x = (i / steps) * 80;
      const y = i % 2 === 0 ? 20 : 16;
      wavyBanner.push({ x, y });
    }
    const el = new OutlineOnlyElement([wavyBanner], '#000');
    const stitches = el.digitize(settings);
    expect(stitches).toHaveLength(0);
  });

  it('compact rectangular shapes are kept (perimeter² / bbox_area near 1)', () => {
    // A 50mm × 30mm rectangle: perimeter 160, bbox area 1500, intricacy ≈
    // 1.07. Well below the threshold — keep it.
    const rect: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 30 },
      { x: 0, y: 30 },
    ];
    const el = new OutlineOnlyElement([rect], '#000');
    const stitches = el.digitize(settings);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
  });

  it('small thin shapes (e.g. needle/pole inside a logo) are kept by the perimeter floor', () => {
    // A 1mm × 8mm thin pole has perimeter ≈ 18mm < the 20mm floor for the
    // intricacy filter. The polyline is kept regardless of its aspect ratio.
    const pole: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 8 },
      { x: 0, y: 8 },
    ];
    const el = new OutlineOnlyElement([pole], '#000');
    const stitches = el.digitize(settings);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('large compact silhouettes (logo/temple shape) are kept', () => {
    // A 50mm × 50mm rough silhouette: perimeter 200, bbox area 2500,
    // intricacy = 1. Compact — keep.
    const big: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
      { x: 0, y: 50 },
    ];
    const el = new OutlineOnlyElement([big], '#000');
    const stitches = el.digitize(settings);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    expect(stitchOnly.length).toBeGreaterThan(0);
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
