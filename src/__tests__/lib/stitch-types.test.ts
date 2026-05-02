import { digitizeSatinColumn, digitizeBeanStitch, digitizeZigzag } from '@/lib/processing/stitch-types';
import { STITCH, JUMP } from '@/lib/processing/stitch';
import type { Point } from '@/lib/processing/svg-path';

describe('digitizeSatinColumn', () => {
  const simplePath: Point[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 20, y: 0 },
    { x: 30, y: 0 },
  ];

  it('should generate stitches from a path', () => {
    const stitches = digitizeSatinColumn([simplePath], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeSatinColumn([simplePath], 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle multiple paths', () => {
    const path2: Point[] = [
      { x: 0, y: 10 },
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ];
    const stitches = digitizeSatinColumn([simplePath, path2], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
    // Should have a JUMP between the two paths
    const hasJump = stitches.some(s => s.cmd === JUMP);
    expect(hasJump).toBe(true);
  });

  it('should handle a curved path', () => {
    const curve: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 3 },
      { x: 10, y: 5 },
      { x: 15, y: 3 },
      { x: 20, y: 0 },
    ];
    const stitches = digitizeSatinColumn([curve], 2, 1.5);
    expect(stitches.length).toBeGreaterThan(4);
  });

  it('should return empty for a single-point path', () => {
    const stitches = digitizeSatinColumn([[{ x: 0, y: 0 }]], 2, 1.5);
    expect(stitches.length).toBe(0);
  });
});

describe('digitizeBeanStitch', () => {
  const paths: Point[][] = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
  ];

  it('should produce stitches with tripling', () => {
    const stitches = digitizeBeanStitch(paths, 3, 1);
    expect(stitches.length).toBeGreaterThan(0);
    // Bean stitch should produce more stitches than points due to tripling
    expect(stitches.length).toBeGreaterThan(3);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeBeanStitch(paths, 3, 1);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should handle multiple polylines with jumps', () => {
    const multiPaths: Point[][] = [
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 20, y: 10 }, { x: 30, y: 10 }],
    ];
    const stitches = digitizeBeanStitch(multiPaths, 3, 1);
    const hasJump = stitches.some(s => s.cmd === JUMP);
    expect(hasJump).toBe(true);
  });

  it('should return empty for empty input', () => {
    const stitches = digitizeBeanStitch([], 3, 1);
    expect(stitches.length).toBe(0);
  });
});

describe('digitizeZigzag', () => {
  const paths: Point[][] = [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }],
  ];

  it('should produce zigzag stitches', () => {
    const stitches = digitizeZigzag(paths, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should produce only STITCH and JUMP commands', () => {
    const stitches = digitizeZigzag(paths, 2, 1.5);
    for (const s of stitches) {
      expect([STITCH, JUMP]).toContain(s.cmd);
    }
  });

  it('should oscillate perpendicular to the path', () => {
    // For a horizontal path, zigzag should have y values both above and below
    const horiz: Point[][] = [[
      { x: 0, y: 10 },
      { x: 50, y: 10 },
    ]];
    const stitches = digitizeZigzag(horiz, 2, 3);
    const yValues = stitches.filter(s => s.cmd === STITCH).map(s => s.y);
    const minY = Math.min(...yValues);
    const maxY = Math.max(...yValues);
    // Should have variation in Y
    expect(maxY - minY).toBeGreaterThan(1);
  });
});
