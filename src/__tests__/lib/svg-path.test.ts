import { parseSvgPath, flattenPath, distance, pointsEqual } from '@/lib/processing/svg-path';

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
});
