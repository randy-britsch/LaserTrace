import { contourFill, circularFill, meanderFill } from '@/lib/processing/advanced-fills';
import { STITCH, JUMP } from '@/lib/processing/stitch';
import type { Point } from '@/lib/processing/svg-path';

describe('contourFill', () => {
  // Simple square polygon
  const square: Point[] = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];

  it('should generate stitches from a square', () => {
    const stitches = contourFill(square, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = contourFill(square, 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should return empty for less than 3 points', () => {
    const stitches = contourFill([{ x: 0, y: 0 }, { x: 1, y: 1 }], 2, 1.5);
    expect(stitches.length).toBe(0);
  });
});

describe('circularFill', () => {
  const square: Point[] = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];

  it('should generate stitches', () => {
    const stitches = circularFill(square, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = circularFill(square, 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle a circular polygon', () => {
    const circle: Point[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      circle.push({ x: 40 + Math.cos(a) * 10, y: 10 + Math.sin(a) * 10 });
    }
    const stitches = circularFill(circle, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });
});

describe('meanderFill', () => {
  const square: Point[] = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];

  it('should generate a serpentine fill', () => {
    const stitches = meanderFill(square, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = meanderFill(square, 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should fill a large area with many stitches', () => {
    const bigSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
      { x: 0, y: 50 },
    ];
    const stitches = meanderFill(bigSquare, 3, 2);
    expect(stitches.length).toBeGreaterThan(50);
  });

  it('should stay within polygon bounds (approximately)', () => {
    const stitches = meanderFill(square, 2, 1.5);
    const stitchOnly = stitches.filter(s => s.cmd === STITCH);
    for (const s of stitchOnly) {
      expect(s.x).toBeGreaterThanOrEqual(-2);
      expect(s.x).toBeLessThanOrEqual(22);
      expect(s.y).toBeGreaterThanOrEqual(-2);
      expect(s.y).toBeLessThanOrEqual(22);
    }
  });
});
