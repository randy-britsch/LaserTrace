import {
  generateTatamiFill,
  defaultFillParams,
  type FillParams,
  type PolygonWithHoles,
  type Vec2,
} from '@/lib/embroidery-v2';

const square = (x: number, y: number, s: number): Vec2[] => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];

function totalStitches(runs: { points: Vec2[] }[]): number {
  return runs.reduce((acc, r) => acc + Math.max(0, r.points.length - 1), 0);
}

function totalPoints(runs: { points: Vec2[] }[]): number {
  return runs.reduce((acc, r) => acc + r.points.length, 0);
}

describe('embroidery-v2 / generateTatamiFill', () => {
  const params = (overrides: Partial<FillParams> = {}): FillParams => ({
    ...defaultFillParams(),
    ...overrides,
  });

  it('produces a non-empty fill for a 20mm × 20mm square at default params', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const runs = generateTatamiFill(poly, params());
    expect(runs.length).toBeGreaterThan(0);
    // 20mm / 0.4mm rowSpacing ≈ 50 rows; with maxStitchLength=3mm each row
    // should produce ~7 stitches → on the order of hundreds of stitches.
    expect(totalStitches(runs)).toBeGreaterThan(100);
  });

  it('respects rowSpacing — half the spacing produces ~2× the rows', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const sparse = generateTatamiFill(poly, params({ rowSpacing: 0.8 }));
    const dense = generateTatamiFill(poly, params({ rowSpacing: 0.4 }));
    const sparseRows = countDistinctRows(sparse);
    const denseRows = countDistinctRows(dense);
    expect(denseRows).toBeGreaterThan(sparseRows * 1.6);
    expect(denseRows).toBeLessThan(sparseRows * 2.4);
  });

  it('respects maxStitchLength — stitches never exceed the limit by > 1%', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 30), holes: [] };
    const runs = generateTatamiFill(poly, params({ maxStitchLength: 2.5 }));
    for (const r of runs) {
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1];
        const b = r.points[i];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        // Allow a small tolerance for the boustrophedon turn-around.
        expect(d).toBeLessThanOrEqual(2.5 * 1.01 + 1e-6);
      }
    }
  });

  it('all stitch points lie inside the polygon (≤ small epsilon)', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 30), holes: [] };
    const runs = generateTatamiFill(poly, params());
    for (const r of runs) {
      for (const p of r.points) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-6);
        expect(p.x).toBeLessThanOrEqual(30 + 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(-1e-6);
        expect(p.y).toBeLessThanOrEqual(30 + 1e-6);
      }
    }
  });

  it('handles polygons with a hole (donut) — no stitch crosses through hole', () => {
    // 30×30 outer with 10×10 hole centred.
    const poly: PolygonWithHoles = {
      outer: square(0, 0, 30),
      holes: [square(10, 10, 10)],
    };
    const runs = generateTatamiFill(poly, params({ angle: 0 }));
    expect(runs.length).toBeGreaterThan(0);

    // No segment midpoint should land strictly inside the hole rectangle
    // (10..20, 10..20). Allow a tiny boundary tolerance.
    const tol = 0.01;
    for (const r of runs) {
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1];
        const b = r.points[i];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const insideHole =
          mx > 10 + tol && mx < 20 - tol && my > 10 + tol && my < 20 - tol;
        expect(insideHole).toBe(false);
      }
    }
  });

  it('alternates row direction (boustrophedon)', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const runs = generateTatamiFill(poly, params({ angle: 0 }));
    // For angle=0 each row's stitches share a y; consecutive rows should
    // start at opposite x-extremes.
    const points = runs.flatMap((r) => r.points);
    const rows = new Map<string, Vec2[]>();
    for (const p of points) {
      const key = p.y.toFixed(3);
      const arr = rows.get(key) ?? [];
      arr.push(p);
      rows.set(key, arr);
    }
    const sortedKeys = Array.from(rows.keys())
      .map(parseFloat)
      .sort((a, b) => a - b);
    if (sortedKeys.length < 2) {
      throw new Error('expected at least 2 rows');
    }
    // Take the first 4 rows; they should alternate starting-x relative to ending-x.
    const directions: number[] = [];
    for (const y of sortedKeys.slice(0, 4)) {
      const row = rows.get(y.toFixed(3))!;
      directions.push(Math.sign(row[row.length - 1].x - row[0].x));
    }
    // At least one direction flip among the first few rows.
    const flips = directions.slice(1).filter((d, i) => d !== directions[i]).length;
    expect(flips).toBeGreaterThan(0);
  });

  it('passes=2 produces approximately twice the stitches (orthogonal second pass)', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const single = generateTatamiFill(poly, params({ passes: 1 }));
    const dual = generateTatamiFill(poly, params({ passes: 2 }));
    expect(totalPoints(dual)).toBeGreaterThan(totalPoints(single) * 1.7);
    expect(totalPoints(dual)).toBeLessThan(totalPoints(single) * 2.3);
  });

  it('respects the angle parameter (45° rotates rows)', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 20), holes: [] };
    const angled = generateTatamiFill(poly, params({ angle: Math.PI / 4 }));
    expect(angled.length).toBeGreaterThan(0);
    // For a square at 45° rows, neither x nor y should be constant within
    // a single run for very long: stitches should advance diagonally.
    let diagonalEvidence = 0;
    for (const r of angled) {
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1];
        const b = r.points[i];
        if (Math.abs(b.x - a.x) > 0.1 && Math.abs(b.y - a.y) > 0.1) {
          diagonalEvidence++;
        }
      }
    }
    expect(diagonalEvidence).toBeGreaterThan(10);
  });

  it('applies row-to-row stagger so adjacent rows do not share x positions', () => {
    const poly: PolygonWithHoles = { outer: square(0, 0, 30), holes: [] };
    const runs = generateTatamiFill(
      poly,
      params({ angle: 0, staggers: 4, rowSpacing: 0.5, maxStitchLength: 3 }),
    );
    const points = runs.flatMap((r) => r.points);
    // Group points by row.
    const rowsMap = new Map<string, number[]>();
    for (const p of points) {
      const key = p.y.toFixed(4);
      const arr = rowsMap.get(key) ?? [];
      arr.push(p.x);
      rowsMap.set(key, arr);
    }
    const sortedRowKeys = Array.from(rowsMap.keys())
      .map(parseFloat)
      .sort((a, b) => a - b);

    // Compare interior x coords (drop start/end which are pinned at the edges).
    const interiorXSets = sortedRowKeys.slice(0, 4).map((y) => {
      const xs = rowsMap.get(y.toFixed(4))!.slice().sort((a, b) => a - b);
      return new Set(xs.slice(1, -1).map((x) => x.toFixed(3)));
    });
    // At least two rows should have *different* interior x sets.
    let differing = 0;
    for (let i = 1; i < interiorXSets.length; i++) {
      const a = interiorXSets[i - 1];
      const b = interiorXSets[i];
      let same = a.size === b.size;
      if (same) {
        for (const v of a) {
          if (!b.has(v)) {
            same = false;
            break;
          }
        }
      }
      if (!same) differing++;
    }
    expect(differing).toBeGreaterThan(0);
  });
});

function countDistinctRows(runs: { points: Vec2[] }[]): number {
  const ys = new Set<string>();
  for (const r of runs) {
    for (const p of r.points) {
      ys.add(p.y.toFixed(3));
    }
  }
  return ys.size;
}
