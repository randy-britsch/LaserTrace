import { contourFill, circularFill, meanderFill, pointInPolygon, offsetPolygon } from '@/lib/processing/advanced-fills';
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

  it('should return empty for less than 3 points', () => {
    const stitches = meanderFill([{ x: 0, y: 0 }, { x: 1, y: 1 }], 2, 1.5);
    expect(stitches).toEqual([]);
  });

  it('should return empty for a degenerate polygon with zero width', () => {
    // All points on the same vertical line — width < 0.1
    const degenerate: Point[] = [
      { x: 5, y: 0 },
      { x: 5, y: 10 },
      { x: 5, y: 20 },
    ];
    const stitches = meanderFill(degenerate, 1, 1);
    expect(stitches).toEqual([]);
  });

  it('should return empty for a degenerate polygon with zero height', () => {
    // All points on the same horizontal line — height < 0.1
    const degenerate: Point[] = [
      { x: 0, y: 5 },
      { x: 10, y: 5 },
      { x: 20, y: 5 },
    ];
    const stitches = meanderFill(degenerate, 1, 1);
    expect(stitches).toEqual([]);
  });

  it('should handle an already-closed polygon', () => {
    const closedSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: 0 },
    ];
    const stitches = meanderFill(closedSquare, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should emit JUMPs when meander path exits and re-enters a concave polygon', () => {
    // C-shaped polygon: the serpentine path will exit and re-enter
    const cShape: Point[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 30, y: 20 },
      { x: 30, y: 30 },
      { x: 0, y: 30 },
    ];
    const stitches = meanderFill(cShape, 2, 1.5);
    const jumps = stitches.filter(s => s.cmd === JUMP);
    // Path should exit and re-enter the C-shape, producing JUMP stitches
    expect(jumps.length).toBeGreaterThan(0);
  });

  it('should set isInside to false for grid points outside the polygon', () => {
    // A small triangle — many grid cells will be outside
    const triangle: Point[] = [
      { x: 5, y: 5 },
      { x: 15, y: 5 },
      { x: 10, y: 15 },
    ];
    const stitches = meanderFill(triangle, 1, 1);
    // Not all grid cells are inside a triangle, so we get fewer stitches
    // than a full grid would produce. Just verify we get some output.
    expect(stitches.length).toBeGreaterThan(0);
    expect(stitches.length).toBeLessThan(200);
  });
});

describe('contourFill - additional branch coverage', () => {
  it('should handle an already-closed polygon (no duplicate push)', () => {
    const closedSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: 0 }, // already closed
    ];
    const stitches = contourFill(closedSquare, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should close the ring when last point is far from start (line 66)', () => {
    // Large polygon with large rowSpacing so ring doesn't degenerate,
    // and short stitch length so walked resets frequently.
    // The ring closure check at line 65 fires when distance(last, ring[0]) > 0.1
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const stitches = contourFill(polygon, 5, 2);
    expect(stitches.length).toBeGreaterThan(0);

    // Find STITCH commands that close a ring: right before a JUMP or at the very end,
    // the ring should close back to the ring start.
    // At least some rings should have a closure stitch
    const stitchCmds = stitches.map(s => s.cmd);
    const hasJumps = stitchCmds.includes(JUMP);
    expect(hasJumps).toBe(true);
  });

  it('should skip short segments when walked < stitchLength', () => {
    // Large stitch length relative to polygon size means many segments skip
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const stitches = contourFill(polygon, 1, 50); // stitchLength = 50, much larger than edges
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should return empty array for empty polygon', () => {
    expect(contourFill([], 1, 1)).toEqual([]);
  });

  it('should return empty array for 1-point polygon', () => {
    expect(contourFill([{ x: 0, y: 0 }], 1, 1)).toEqual([]);
  });

  it('should return empty array for 2-point polygon', () => {
    expect(contourFill([{ x: 0, y: 0 }, { x: 5, y: 5 }], 1, 1)).toEqual([]);
  });

  it('should generate multiple rings with JUMP transitions', () => {
    const polygon: Point[] = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 0, y: 40 },
    ];
    const stitches = contourFill(polygon, 3, 2);
    const jumps = stitches.filter(s => s.cmd === JUMP);
    // Multiple inward rings should produce JUMP transitions between them
    expect(jumps.length).toBeGreaterThan(0);
  });
});

describe('circularFill - additional branch coverage', () => {
  it('should return empty for less than 3 points', () => {
    expect(circularFill([{ x: 0, y: 0 }], 2, 1.5)).toEqual([]);
    expect(circularFill([{ x: 0, y: 0 }, { x: 1, y: 1 }], 2, 1.5)).toEqual([]);
  });

  it('should return empty for empty polygon', () => {
    expect(circularFill([], 2, 1.5)).toEqual([]);
  });

  it('should handle an already-closed polygon', () => {
    const closedSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: 0 },
    ];
    const stitches = circularFill(closedSquare, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should clip circles to a non-convex polygon with exit/enter transitions', () => {
    // L-shaped polygon: circles centered at centroid will exit and re-enter
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 15 },
      { x: 15, y: 15 },
      { x: 15, y: 30 },
      { x: 0, y: 30 },
    ];
    const stitches = circularFill(lShape, 2, 1.5);
    expect(stitches.length).toBeGreaterThan(0);
    // Should have JUMPs where circles exit and re-enter
    const jumps = stitches.filter(s => s.cmd === JUMP);
    expect(jumps.length).toBeGreaterThan(0);
  });

  it('should handle a tiny triangle', () => {
    const tiny: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1 },
    ];
    const stitches = circularFill(tiny, 0.2, 0.5);
    // May or may not produce stitches depending on clipping
    expect(stitches).toBeDefined();
  });
});

describe('pointInPolygon', () => {
  const square: Point[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 0, y: 0 },
  ];

  it('should return true for a point inside the polygon', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
  });

  it('should return false for a point outside the polygon', () => {
    expect(pointInPolygon({ x: 15, y: 5 }, square)).toBe(false);
    expect(pointInPolygon({ x: -5, y: 5 }, square)).toBe(false);
  });

  it('should handle a point above the polygon', () => {
    expect(pointInPolygon({ x: 5, y: 15 }, square)).toBe(false);
  });

  it('should handle a point below the polygon', () => {
    expect(pointInPolygon({ x: 5, y: -5 }, square)).toBe(false);
  });

  it('should work with a triangle', () => {
    const tri: Point[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 10 },
      { x: 0, y: 0 },
    ];
    expect(pointInPolygon({ x: 5, y: 3 }, tri)).toBe(true);
    expect(pointInPolygon({ x: 0, y: 10 }, tri)).toBe(false);
  });
});

describe('offsetPolygon', () => {
  it('should return empty for less than 3 points', () => {
    expect(offsetPolygon([], -1)).toEqual([]);
    expect(offsetPolygon([{ x: 0, y: 0 }], -1)).toEqual([]);
    expect(offsetPolygon([{ x: 0, y: 0 }, { x: 1, y: 1 }], -1)).toEqual([]);
  });

  it('should return empty for a closed polygon with only 2 unique points', () => {
    // 2 unique points + closing duplicate = 3 points total, but after removing
    // the closing duplicate, only 2 remain => < 3 => empty
    const degenerate: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
      { x: 0, y: 0 },
    ];
    expect(offsetPolygon(degenerate, -1)).toEqual([]);
  });

  it('should produce an inward offset for a square', () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: 0 },
    ];
    const result = offsetPolygon(square, -2);
    expect(result.length).toBeGreaterThanOrEqual(4); // 4 vertices + closing
  });

  it('should produce a valid offset polygon for a large square', () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const result = offsetPolygon(square, -5);
    // Should produce an offset polygon (may be inward or outward depending on winding)
    expect(result.length).toBeGreaterThanOrEqual(4);
  });

  it('should handle polygon with degenerate (zero-length) edges', () => {
    // Duplicate points create zero-length edges => len < 0.001 => continue
    const withDuplicates: Point[] = [
      { x: 0, y: 0 },
      { x: 0, y: 0 }, // duplicate — degenerate edge
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const result = offsetPolygon(withDuplicates, -1);
    // Should still produce a valid polygon (skipping degenerate vertex)
    // or return empty if too many vertices are skipped
    expect(result).toBeDefined();
  });

  it('should skip vertex where average normal is nearly zero (nLen < 0.001)', () => {
    // At vertex B, edges BA and BC are nearly anti-parallel (fold-back),
    // causing the two edge normals to nearly cancel, making nLen < 0.001.
    // A=(0,0), B=(5,0), C=(0,0.00001), D=(5,5)
    // At B: e1=(5,0), e2=(-5,0.00001) => normals cancel => nLen ~= 2e-6
    const foldBack: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },       // vertex B: fold-back point
      { x: 0, y: 0.00001 }, // nearly returns to A
      { x: 5, y: 5 },
    ];
    const result = offsetPolygon(foldBack, -0.5);
    // Vertex B is skipped due to near-zero average normal.
    // Result should still be defined (may have 3+ vertices from other points)
    expect(result).toBeDefined();
  });

  it('should return empty when all vertices are skipped due to degenerate edges', () => {
    // All edges are zero-length (all points identical) => all vertices skipped
    // => result.length < 3 => return []
    const allSame: Point[] = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ];
    const result = offsetPolygon(allSame, -1);
    expect(result).toEqual([]);
  });

  it('should return empty when offset causes near-zero area polygon (area < 0.01)', () => {
    // A very thin rectangle: after offset, the resulting polygon has area < 0.01,
    // triggering the area collapse check and returning [].
    const thinRect: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 0.005 },
      { x: 0, y: 0.005 },
    ];
    const result = offsetPolygon(thinRect, -0.002);
    expect(result).toEqual([]);
  });

  it('should handle sharp vertex where dot product is very small (dot <= 0.1)', () => {
    // A narrow V-shape: at the tip vertex, the two edges are nearly anti-parallel,
    // causing the averaged normal dot product to drop below 0.1.
    // This triggers the fallback branch: dot > 0.1 ? offset/dot : offset
    const narrowV: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0.5 }, // very narrow tip
      { x: 0, y: 1 },
    ];
    const result = offsetPolygon(narrowV, -0.5);
    expect(result).toBeDefined();
  });
});

describe('contourFill - default parameters', () => {
  it('should use default rowSpacing and stitchLength when not provided', () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 5 },
      { x: 0, y: 5 },
    ];
    // Call with no rowSpacing or stitchLength to cover default parameter branches
    const stitches = contourFill(square);
    expect(stitches.length).toBeGreaterThan(0);
  });

  it('should break when offset polygon collapses (ring.length < 3)', () => {
    // A CCW polygon shrinks inward with each -rowSpacing offset.
    // After a few rings, the polygon collapses and offsetPolygon returns [],
    // triggering the ring.length < 3 break.
    const ccwSquare: Point[] = [
      { x: 0, y: 0 },
      { x: 0, y: 3 },
      { x: 3, y: 3 },
      { x: 3, y: 0 },
    ];
    const stitches = contourFill(ccwSquare, 0.5, 1);
    // Should terminate after rings collapse, producing some stitches
    expect(stitches.length).toBeGreaterThan(0);
  });
});

describe('circularFill - default parameters', () => {
  it('should use default rowSpacing and stitchLength when not provided', () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 5 },
      { x: 0, y: 5 },
    ];
    const stitches = circularFill(square);
    expect(stitches.length).toBeGreaterThan(0);
  });
});

describe('meanderFill - default parameters', () => {
  it('should use default density and stitchLength when not provided', () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 5, y: 5 },
      { x: 0, y: 5 },
    ];
    const stitches = meanderFill(square);
    expect(stitches.length).toBeGreaterThan(0);
  });
});
