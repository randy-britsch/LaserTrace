import {
  traceComponentContour,
  simplifyContour,
} from '@/lib/perception/cv/contours';
import type { ConnectedComponentsResult } from '@/lib/perception';
import type { Vec2 } from '@/lib/perception';

/** Build a ConnectedComponentsResult from an ASCII mask: '#'=label, '.'=bg. */
function ccFromAscii(rows: string[], targetLabel = 1): ConnectedComponentsResult {
  const height = rows.length;
  const width = rows[0].length;
  const labels = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      labels[y * width + x] = rows[y][x] === '#' ? targetLabel : 0;
    }
  }
  return { labels, width, height, components: [] };
}

describe('traceComponentContour', () => {
  it('returns [] when label is absent', () => {
    const cc = ccFromAscii(['....', '....']);
    expect(traceComponentContour(cc, 1)).toEqual([]);
  });

  it('returns a single vertex for a 1×1 component', () => {
    const cc = ccFromAscii(['...', '.#.', '...']);
    expect(traceComponentContour(cc, 1)).toEqual([{ x: 1, y: 1 }]);
  });

  it('traces a 3×3 solid square as a 4-vertex ring (the bbox corners)', () => {
    // A 3×3 solid square: all 9 cells foreground.
    const cc = ccFromAscii([
      '#####',
      '#####',
      '#####',
    ].map((s) => s.slice(0, 3)));
    const contour = traceComponentContour(cc, 1);
    // Moore-neighbor on a solid square visits the 8 perimeter pixels in order.
    expect(contour.length).toBe(8);
    // First pixel is the top-left.
    expect(contour[0]).toEqual({ x: 0, y: 0 });
    // All vertices on the perimeter of the 3×3.
    for (const p of contour) {
      expect(p.x === 0 || p.x === 2 || p.y === 0 || p.y === 2).toBe(true);
    }
  });

  it('traces a hollow shape\'s outer boundary (does not enter the hole)', () => {
    // 5×5 square with a hole in the middle.
    const cc = ccFromAscii([
      '#####',
      '#####',
      '##.##',
      '#####',
      '#####',
    ]);
    const contour = traceComponentContour(cc, 1);
    // 16 perimeter pixels of a 5×5 square.
    expect(contour.length).toBe(16);
    // The middle hole pixel must not appear in the contour.
    expect(contour.find((p) => p.x === 2 && p.y === 2)).toBeUndefined();
  });

  it('handles a thin L-shape without infinite loop', () => {
    const cc = ccFromAscii([
      '#...',
      '#...',
      '#...',
      '####',
    ]);
    const contour = traceComponentContour(cc, 1);
    expect(contour.length).toBeGreaterThan(0);
    expect(contour.length).toBeLessThan(100); // safety: not blown up
    // Must include the corner pixels
    expect(contour.find((p) => p.x === 0 && p.y === 0)).toBeDefined();
    expect(contour.find((p) => p.x === 3 && p.y === 3)).toBeDefined();
    expect(contour.find((p) => p.x === 0 && p.y === 3)).toBeDefined();
  });

  it('ignores other labels', () => {
    // Two distinct components; we trace label=1 only.
    const labels = new Int32Array(16);
    // 4×4 grid
    // Row 0: 1 1 . 2
    // Row 1: 1 1 . 2
    // Row 2: . . . .
    // Row 3: . . . .
    labels[0] = 1; labels[1] = 1; labels[3] = 2;
    labels[4] = 1; labels[5] = 1; labels[7] = 2;
    const cc: ConnectedComponentsResult = { labels, width: 4, height: 4, components: [] };
    const a = traceComponentContour(cc, 1);
    const b = traceComponentContour(cc, 2);
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    // No overlap between the two contours
    for (const p of a) {
      expect(b.find((q) => q.x === p.x && q.y === p.y)).toBeUndefined();
    }
  });
});

describe('simplifyContour', () => {
  it('returns input when ≤2 points', () => {
    expect(simplifyContour([], 1)).toEqual([]);
    expect(simplifyContour([{ x: 0, y: 0 }], 1)).toEqual([{ x: 0, y: 0 }]);
    expect(simplifyContour([{ x: 0, y: 0 }, { x: 5, y: 5 }], 1)).toEqual([
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ]);
  });

  it('reduces a near-linear sequence to its endpoints when tolerance is high', () => {
    const pts: Vec2[] = [
      { x: 0, y: 0 }, { x: 1, y: 0.1 }, { x: 2, y: 0.2 },
      { x: 3, y: 0.1 }, { x: 4, y: 0 },
    ];
    const out = simplifyContour(pts, 1.0);
    expect(out.length).toBeLessThanOrEqual(3);
  });

  it('preserves a 90-degree corner at the bbox extremes', () => {
    const pts: Vec2[] = [
      { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 },
      { x: 10, y: 5 }, { x: 10, y: 10 },
    ];
    const out = simplifyContour(pts, 0.5);
    // Corners at (0,0), (10,0), (10,10) preserved.
    expect(out.find((p) => p.x === 0 && p.y === 0)).toBeDefined();
    expect(out.find((p) => p.x === 10 && p.y === 0)).toBeDefined();
    expect(out.find((p) => p.x === 10 && p.y === 10)).toBeDefined();
  });

  it('drops vertices below tolerance for a wiggly line', () => {
    // 100 points along a slightly wavy line; tolerance large enough to drop wiggles
    const pts: Vec2[] = [];
    for (let i = 0; i < 100; i++) {
      pts.push({ x: i, y: Math.sin(i * 0.5) * 0.3 });
    }
    const out = simplifyContour(pts, 1.0);
    expect(out.length).toBeLessThan(pts.length / 4);
  });
});
