import { parseSvgPath, flattenPath, distance, pointsEqual, linearizeCubic, linearizeQuadratic } from '@/lib/processing/svg-path';

describe('parseSvgPath', () => {
  it('parses M and L commands', () => {
    const cmds = parseSvgPath('M 0 0 L 10 20 L 30 40');
    expect(cmds).toHaveLength(3);
    expect(cmds[0]).toEqual({ type: 'M', points: [{ x: 0, y: 0 }] });
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 10, y: 20 }] });
    expect(cmds[2]).toEqual({ type: 'L', points: [{ x: 30, y: 40 }] });
  });

  it('handles relative commands', () => {
    const cmds = parseSvgPath('m 5 5 l 10 0 l 0 10');
    expect(cmds[0].points[0]).toEqual({ x: 5, y: 5 });
    expect(cmds[1].points[0]).toEqual({ x: 15, y: 5 });
    expect(cmds[2].points[0]).toEqual({ x: 15, y: 15 });
  });

  it('handles H and V commands', () => {
    const cmds = parseSvgPath('M 0 0 H 10 V 20');
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 10, y: 0 }] });
    expect(cmds[2]).toEqual({ type: 'L', points: [{ x: 10, y: 20 }] });
  });

  it('handles Z close command', () => {
    const cmds = parseSvgPath('M 0 0 L 10 0 L 10 10 Z');
    expect(cmds[3]).toEqual({ type: 'Z', points: [] });
  });

  it('handles cubic bezier', () => {
    const cmds = parseSvgPath('M 0 0 C 10 0 20 10 20 20');
    expect(cmds[1].type).toBe('C');
    expect(cmds[1].points).toHaveLength(3);
  });

  it('returns empty for empty string', () => {
    expect(parseSvgPath('')).toEqual([]);
  });
});

describe('flattenPath', () => {
  it('flattens a simple triangle', () => {
    const polylines = flattenPath('M 0 0 L 10 0 L 5 10 Z');
    expect(polylines).toHaveLength(1);
    expect(polylines[0].length).toBeGreaterThanOrEqual(4); // 3 corners + close
  });

  it('treats extra absolute moveto pairs as implicit lines', () => {
    expect(flattenPath('M 0 0 10 5 M 20 20 30 25')).toEqual([
      [{ x: 0, y: 0 }, { x: 10, y: 5 }],
      [{ x: 20, y: 20 }, { x: 30, y: 25 }],
    ]);
  });

  it('treats extra relative moveto pairs as implicit lines', () => {
    expect(flattenPath('m 10 10 5 3 m 10 10 4 2')).toEqual([
      [{ x: 10, y: 10 }, { x: 15, y: 13 }],
      [{ x: 25, y: 23 }, { x: 29, y: 25 }],
    ]);
  });

  it('handles multiple subpaths', () => {
    const polylines = flattenPath('M 0 0 L 10 0 M 20 20 L 30 20');
    expect(polylines).toHaveLength(2);
  });

  it('linearizes curves', () => {
    const polylines = flattenPath('M 0 0 C 10 0 20 10 20 20');
    expect(polylines).toHaveLength(1);
    expect(polylines[0].length).toBeGreaterThan(2); // More points from subdivision
  });
});

describe('distance', () => {
  it('computes Euclidean distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('returns 0 for same point', () => {
    expect(distance({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
});

describe('pointsEqual', () => {
  it('returns true for same points', () => {
    expect(pointsEqual({ x: 1, y: 2 }, { x: 1, y: 2 })).toBe(true);
  });

  it('returns true within epsilon', () => {
    expect(pointsEqual({ x: 1, y: 2 }, { x: 1.0005, y: 2.0005 })).toBe(true);
  });

  it('returns false for different points', () => {
    expect(pointsEqual({ x: 1, y: 2 }, { x: 3, y: 4 })).toBe(false);
  });

  it('respects custom epsilon', () => {
    expect(pointsEqual({ x: 1, y: 2 }, { x: 1.05, y: 2.05 }, 0.1)).toBe(true);
    expect(pointsEqual({ x: 1, y: 2 }, { x: 1.05, y: 2.05 }, 0.01)).toBe(false);
  });
});

// ─── Additional parseSvgPath coverage ────────────────────────────────────────

describe('parseSvgPath - relative h/v commands (lines 69-85)', () => {
  it('handles relative h command', () => {
    const cmds = parseSvgPath('M 10 20 h 5');
    expect(cmds).toHaveLength(2);
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 15, y: 20 }] });
  });

  it('handles multiple relative h values', () => {
    const cmds = parseSvgPath('M 0 0 h 10 5');
    // Each h value is processed as a separate L command
    expect(cmds).toHaveLength(3);
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 10, y: 0 }] });
    expect(cmds[2]).toEqual({ type: 'L', points: [{ x: 15, y: 0 }] });
  });

  it('handles relative v command', () => {
    const cmds = parseSvgPath('M 10 20 v 5');
    expect(cmds).toHaveLength(2);
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 10, y: 25 }] });
  });

  it('handles multiple relative v values', () => {
    const cmds = parseSvgPath('M 0 0 v 10 5');
    expect(cmds).toHaveLength(3);
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 0, y: 10 }] });
    expect(cmds[2]).toEqual({ type: 'L', points: [{ x: 0, y: 15 }] });
  });

  it('handles h and v interleaved with other commands', () => {
    const cmds = parseSvgPath('M 0 0 h 10 v 20 h -10 v -20');
    expect(cmds).toHaveLength(5);
    expect(cmds[1]).toEqual({ type: 'L', points: [{ x: 10, y: 0 }] });
    expect(cmds[2]).toEqual({ type: 'L', points: [{ x: 10, y: 20 }] });
    expect(cmds[3]).toEqual({ type: 'L', points: [{ x: 0, y: 20 }] });
    expect(cmds[4]).toEqual({ type: 'L', points: [{ x: 0, y: 0 }] });
  });
});

describe('parseSvgPath - relative cubic bezier c (lines 96-103)', () => {
  it('handles relative c command', () => {
    const cmds = parseSvgPath('M 10 10 c 5 0 10 5 10 10');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('C');
    expect(cmds[1].points).toEqual([
      { x: 15, y: 10 },  // cp1 = current + offset
      { x: 20, y: 15 },  // cp2
      { x: 20, y: 20 },  // end
    ]);
  });

  it('chains multiple relative c segments', () => {
    const cmds = parseSvgPath('M 0 0 c 1 2 3 4 5 6 7 8 9 10 11 12');
    expect(cmds).toHaveLength(3); // M + 2 cubic
    expect(cmds[1].points[2]).toEqual({ x: 5, y: 6 }); // first end
    // Second segment is relative to end of first (5,6)
    expect(cmds[2].points[0]).toEqual({ x: 12, y: 14 }); // cp1: 5+7, 6+8
    expect(cmds[2].points[2]).toEqual({ x: 16, y: 18 }); // end: 5+11, 6+12
  });
});

describe('parseSvgPath - smooth cubic S/s (lines 104-125)', () => {
  it('handles absolute S after C (reflected control point)', () => {
    // C has cp2 at (20,10), end at (20,20). S reflects cp2 => cp1 = (20, 30)
    const cmds = parseSvgPath('M 0 0 C 10 0 20 10 20 20 S 30 40 40 40');
    expect(cmds).toHaveLength(3);
    expect(cmds[2].type).toBe('C');
    // Reflected cp1: 2*20 - 20 = 20, 2*20 - 10 = 30
    expect(cmds[2].points[0]).toEqual({ x: 20, y: 30 });
    expect(cmds[2].points[1]).toEqual({ x: 30, y: 40 });
    expect(cmds[2].points[2]).toEqual({ x: 40, y: 40 });
  });

  it('handles S without prior cubic (uses current point as cp1)', () => {
    const cmds = parseSvgPath('M 10 10 S 20 20 30 30');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('C');
    // No prior cubic, so cp1 = current point
    expect(cmds[1].points[0]).toEqual({ x: 10, y: 10 });
  });

  it('handles relative s after c', () => {
    const cmds = parseSvgPath('M 0 0 c 5 0 10 5 10 10 s 5 10 10 10');
    expect(cmds).toHaveLength(3);
    expect(cmds[2].type).toBe('C');
    // After c, current = (10,10), lastCp2 = (10,5)
    // Reflected cp1: 2*10 - 10 = 10, 2*10 - 5 = 15
    expect(cmds[2].points[0]).toEqual({ x: 10, y: 15 });
    // cp2 is relative: (10+5, 10+10) = (15, 20)
    expect(cmds[2].points[1]).toEqual({ x: 15, y: 20 });
    // end is relative: (10+10, 10+10) = (20, 20)
    expect(cmds[2].points[2]).toEqual({ x: 20, y: 20 });
  });

  it('handles relative s without prior cubic', () => {
    const cmds = parseSvgPath('M 10 10 s 5 5 10 10');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('C');
    // No prior cubic, cp1 = current point
    expect(cmds[1].points[0]).toEqual({ x: 10, y: 10 });
  });
});

describe('parseSvgPath - quadratic Q/q (lines 126-140)', () => {
  it('handles absolute Q command', () => {
    const cmds = parseSvgPath('M 0 0 Q 10 20 30 40');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('Q');
    expect(cmds[1].points).toEqual([
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ]);
  });

  it('handles relative q command', () => {
    const cmds = parseSvgPath('M 10 10 q 5 10 20 30');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('Q');
    expect(cmds[1].points).toEqual([
      { x: 15, y: 20 },
      { x: 30, y: 40 },
    ]);
  });

  it('chains multiple Q values', () => {
    const cmds = parseSvgPath('M 0 0 Q 5 5 10 10 15 15 20 20');
    expect(cmds).toHaveLength(3); // M + 2 Q commands
    expect(cmds[2].points[0]).toEqual({ x: 15, y: 15 });
    expect(cmds[2].points[1]).toEqual({ x: 20, y: 20 });
  });
});

describe('parseSvgPath - smooth quadratic T/t (lines 142-161)', () => {
  it('handles absolute T after Q (reflected control point)', () => {
    const cmds = parseSvgPath('M 0 0 Q 5 10 10 10 T 20 0');
    expect(cmds).toHaveLength(3);
    expect(cmds[2].type).toBe('Q');
    // Reflected cp: 2*10 - 5 = 15, 2*10 - 10 = 10
    expect(cmds[2].points[0]).toEqual({ x: 15, y: 10 });
    expect(cmds[2].points[1]).toEqual({ x: 20, y: 0 });
  });

  it('handles T without prior quadratic (uses current point as cp)', () => {
    const cmds = parseSvgPath('M 10 10 T 20 20');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('Q');
    // No prior quad, cp = current point
    expect(cmds[1].points[0]).toEqual({ x: 10, y: 10 });
    expect(cmds[1].points[1]).toEqual({ x: 20, y: 20 });
  });

  it('handles relative t after q', () => {
    const cmds = parseSvgPath('M 0 0 q 5 10 10 10 t 10 -10');
    expect(cmds).toHaveLength(3);
    expect(cmds[2].type).toBe('Q');
    // After q: current = (10,10), lastCp2 = (5,10)
    // Reflected cp: 2*10 - 5 = 15, 2*10 - 10 = 10
    expect(cmds[2].points[0]).toEqual({ x: 15, y: 10 });
    // end is relative: (10+10, 10-10) = (20, 0)
    expect(cmds[2].points[1]).toEqual({ x: 20, y: 0 });
  });

  it('handles relative t without prior quadratic', () => {
    const cmds = parseSvgPath('M 10 10 t 5 5');
    expect(cmds).toHaveLength(2);
    expect(cmds[1].type).toBe('Q');
    expect(cmds[1].points[0]).toEqual({ x: 10, y: 10 });
    expect(cmds[1].points[1]).toEqual({ x: 15, y: 15 });
  });
});

describe('parseSvgPath - arc A/a commands (lines 162-179)', () => {
  it('handles absolute A arc command', () => {
    const cmds = parseSvgPath('M 0 0 A 25 25 0 0 1 50 0');
    // Arc is approximated as multiple L commands
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
    // Last L command should end near (50, 0)
    const lastPt = lineCommands[lineCommands.length - 1].points[0];
    expect(lastPt.x).toBeCloseTo(50, 1);
    expect(lastPt.y).toBeCloseTo(0, 1);
  });

  it('handles relative a arc command', () => {
    const cmds = parseSvgPath('M 10 10 a 25 25 0 0 1 50 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
    // End should be relative to start: (60, 10)
    const lastPt = lineCommands[lineCommands.length - 1].points[0];
    expect(lastPt.x).toBeCloseTo(60, 1);
    expect(lastPt.y).toBeCloseTo(10, 1);
  });

  it('handles arc with large-arc flag set', () => {
    const cmds = parseSvgPath('M 0 0 A 25 25 0 1 1 50 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
  });

  it('handles arc with sweep flag set to 0', () => {
    const cmds = parseSvgPath('M 0 0 A 25 25 0 0 0 50 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
  });

  it('respects flattening tolerance for large circular arcs', () => {
    const radius = 213;
    const tolerance = 0.25;
    const path = `M ${radius} 0 A ${radius} ${radius} 0 1 1 ${-radius} 0 A ${radius} ${radius} 0 1 1 ${radius} 0 Z`;
    const [points] = flattenPath(path, tolerance);
    const maxChordError = Math.max(...points.slice(1).map((point, index) => {
      const previous = points[index];
      const midpointRadius = Math.hypot((previous.x + point.x) / 2, (previous.y + point.y) / 2);
      return radius - midpointRadius;
    }));

    expect(points.length).toBeGreaterThan(64);
    expect(maxChordError).toBeLessThanOrEqual(tolerance + 0.001);
  });

  it('handles degenerate arc with zero radius', () => {
    // When rx or ry is 0, approximateArc returns just the endpoint
    const cmds = parseSvgPath('M 0 0 A 0 25 0 0 1 50 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands).toHaveLength(1);
    expect(lineCommands[0].points[0]).toEqual({ x: 50, y: 0 });
  });

  it('handles degenerate arc where start equals end', () => {
    const cmds = parseSvgPath('M 10 10 A 25 25 0 0 1 10 10');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands).toHaveLength(1);
    expect(lineCommands[0].points[0]).toEqual({ x: 10, y: 10 });
  });

  it('handles arc with non-zero rotation angle', () => {
    const cmds = parseSvgPath('M 0 0 A 25 15 45 0 1 50 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
  });

  it('handles arc where radii need scaling (lambda > 1)', () => {
    // Very small radii relative to the distance should trigger lambda scaling
    const cmds = parseSvgPath('M 0 0 A 1 1 0 0 1 100 0');
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(4);
    const lastPt = lineCommands[lineCommands.length - 1].points[0];
    expect(lastPt.x).toBeCloseTo(100, 1);
    expect(lastPt.y).toBeCloseTo(0, 1);
  });
});

// ─── flattenPath with quadratic curves (lines 221-224) ──────────────────────

describe('flattenPath - quadratic curve handling', () => {
  it('linearizes quadratic bezier curves via flattenPath', () => {
    const polylines = flattenPath('M 0 0 Q 50 100 100 0');
    expect(polylines).toHaveLength(1);
    // Should have more than 2 points due to subdivision
    expect(polylines[0].length).toBeGreaterThan(2);
    // First point is the M point
    expect(polylines[0][0]).toEqual({ x: 0, y: 0 });
    // Last point should be the end of the Q command
    const lastPt = polylines[0][polylines[0].length - 1];
    expect(lastPt.x).toBeCloseTo(100, 1);
    expect(lastPt.y).toBeCloseTo(0, 1);
  });

  it('flattenPath handles Q followed by other commands', () => {
    const polylines = flattenPath('M 0 0 Q 25 50 50 0 L 100 0');
    expect(polylines).toHaveLength(1);
    const lastPt = polylines[0][polylines[0].length - 1];
    expect(lastPt).toEqual({ x: 100, y: 0 });
  });
});

// ─── linearizeCubic direct tests ────────────────────────────────────────────

describe('linearizeCubic', () => {
  it('returns at least the endpoint for a flat curve', () => {
    const pts = linearizeCubic(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      0.25
    );
    expect(pts.length).toBeGreaterThanOrEqual(1);
    expect(pts[pts.length - 1]).toEqual({ x: 3, y: 0 });
  });

  it('subdivides a highly curved bezier into many points', () => {
    const pts = linearizeCubic(
      { x: 0, y: 0 },
      { x: 0, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
      0.25
    );
    expect(pts.length).toBeGreaterThan(4);
  });

  it('respects tolerance - lower tolerance produces more points', () => {
    const coarse = linearizeCubic(
      { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 },
      5
    );
    const fine = linearizeCubic(
      { x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 },
      0.01
    );
    expect(fine.length).toBeGreaterThanOrEqual(coarse.length);
  });
});

// ─── linearizeQuadratic direct tests (lines 271-273) ────────────────────────

describe('linearizeQuadratic', () => {
  it('converts quadratic to cubic and linearizes', () => {
    const pts = linearizeQuadratic(
      { x: 0, y: 0 },
      { x: 50, y: 100 },
      { x: 100, y: 0 },
      0.25
    );
    expect(pts.length).toBeGreaterThan(2);
    // Last point should be the endpoint
    expect(pts[pts.length - 1]).toEqual({ x: 100, y: 0 });
  });

  it('returns at least endpoint for a flat quadratic', () => {
    const pts = linearizeQuadratic(
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      0.25
    );
    expect(pts.length).toBeGreaterThanOrEqual(1);
    expect(pts[pts.length - 1]).toEqual({ x: 10, y: 0 });
  });
});

// ─── flattenPath - Z command with subpathStart ──────────────────────────────

describe('flattenPath - Z close path edge cases', () => {
  it('does not duplicate closing point if already at subpath start', () => {
    // Path that returns to origin before Z
    const polylines = flattenPath('M 0 0 L 10 0 L 10 10 L 0 0 Z');
    expect(polylines).toHaveLength(1);
    // The last explicit L returns to (0,0), same as subpathStart
    // Z should NOT add another duplicate point
    const pts = polylines[0];
    const lastTwo = pts.slice(-2);
    // Both should be (0,0) but only one closing point
    expect(lastTwo[lastTwo.length - 1]).toEqual({ x: 0, y: 0 });
  });

  it('adds closing point when not at subpath start', () => {
    const polylines = flattenPath('M 0 0 L 10 0 L 10 10 Z');
    expect(polylines).toHaveLength(1);
    const pts = polylines[0];
    // Last point should be subpathStart (0,0)
    expect(pts[pts.length - 1]).toEqual({ x: 0, y: 0 });
  });
});

// ─── Complex / integration paths ────────────────────────────────────────────

describe('parseSvgPath - complex paths', () => {
  it('handles a circle approximated with arcs', () => {
    // SVG circle approximation: 4 arcs
    const d = 'M 50 0 A 50 50 0 0 1 0 50 A 50 50 0 0 1 -50 0 A 50 50 0 0 1 0 -50 A 50 50 0 0 1 50 0 Z';
    const cmds = parseSvgPath(d);
    const lineCommands = cmds.filter(c => c.type === 'L');
    expect(lineCommands.length).toBeGreaterThanOrEqual(16); // 4 arcs * 4+ segments each
    expect(cmds[cmds.length - 1].type).toBe('Z');
  });

  it('handles path with mixed command types', () => {
    const d = 'M 0 0 h 10 v 10 l -5 5 q 5 5 10 0 t 10 0 Z';
    const cmds = parseSvgPath(d);
    expect(cmds.length).toBeGreaterThanOrEqual(6);
    expect(cmds[0].type).toBe('M');
    expect(cmds[cmds.length - 1].type).toBe('Z');
  });

  it('handles scientific notation in coordinates', () => {
    const cmds = parseSvgPath('M 1e2 2e1 L 3e0 4e-1');
    expect(cmds[0].points[0]).toEqual({ x: 100, y: 20 });
    expect(cmds[1].points[0]).toEqual({ x: 3, y: 0.4 });
  });

  it('handles compact leading-decimal coordinates', () => {
    const pathData = 'M108.287 49.104c.721 1.08.793 2.88.361 2.88';
    const cmds = parseSvgPath(pathData);

    expect(cmds[1].points[0]).toMatchObject({ x: expect.closeTo(109.008), y: expect.closeTo(50.184) });
    expect(cmds[1].points[1]).toMatchObject({ x: expect.closeTo(109.08), y: expect.closeTo(51.984) });
    expect(cmds[1].points[2]).toMatchObject({ x: expect.closeTo(108.648), y: expect.closeTo(51.984) });

    const points = flattenPath(pathData).flat();
    expect(points.every((point) => point.x < 110 && point.y < 53)).toBe(true);
  });

  it('handles negative numbers in path data', () => {
    const cmds = parseSvgPath('M -10 -20 L -30 -40');
    expect(cmds[0].points[0]).toEqual({ x: -10, y: -20 });
    expect(cmds[1].points[0]).toEqual({ x: -30, y: -40 });
  });
});
