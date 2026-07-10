import { generateFillStitches } from '@/lib/embroidery/fill-generator';

describe('fill-generator', () => {
  it('generates serpentine rows and alternates row direction', () => {
    const result = generateFillStitches({
      bounds: { x: 0, y: 0, width: 10, height: 4 },
      spacingMm: 1,
      angleDeg: 0,
      maxStitchLengthMm: 5,
      edgeMarginMm: 0,
    });

    const rows = new Map<number, Array<{ x: number; y: number }>>();
    for (const point of result.points) {
      const y = Number(point.y.toFixed(3));
      const group = rows.get(y) ?? [];
      group.push(point);
      rows.set(y, group);
    }

    const orderedRows = [...rows.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
    expect(orderedRows.length).toBeGreaterThanOrEqual(4);

    const firstRow = orderedRows[0];
    const secondRow = orderedRows[1];
    expect(firstRow[0].x).toBeLessThan(firstRow[firstRow.length - 1].x);
    expect(secondRow[0].x).toBeGreaterThan(secondRow[secondRow.length - 1].x);
  });

  it('respects fill spacing and edge margin', () => {
    const result = generateFillStitches({
      bounds: { x: 0, y: 0, width: 12, height: 6 },
      spacingMm: 1,
      angleDeg: 0,
      maxStitchLengthMm: 6,
      edgeMarginMm: 0.5,
    });

    expect(result.rowCount).toBe(6);
    expect(result.points.every((point) => point.x >= 0.5 && point.x <= 11.5)).toBe(true);
    expect(result.points.every((point) => point.y >= 0.5 && point.y <= 5.5)).toBe(true);
  });

  it('respects max stitch length along rows', () => {
    const result = generateFillStitches({
      bounds: { x: 0, y: 0, width: 10, height: 2 },
      spacingMm: 1,
      angleDeg: 0,
      maxStitchLengthMm: 2,
      edgeMarginMm: 0,
    });

    for (let i = 1; i < result.points.length; i++) {
      const a = result.points[i - 1];
      const b = result.points[i];
      if (Math.abs(a.y - b.y) > 1e-6) continue;
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      expect(distance).toBeLessThanOrEqual(2.001);
    }
  });

  it('supports a deterministic 90-degree fill angle', () => {
    const result = generateFillStitches({
      bounds: { x: 10, y: 20, width: 8, height: 6 },
      spacingMm: 1,
      angleDeg: 90,
      maxStitchLengthMm: 2,
      edgeMarginMm: 0,
    });

    const uniqueX = new Set(result.points.map((point) => Number(point.x.toFixed(3))));
    const uniqueY = new Set(result.points.map((point) => Number(point.y.toFixed(3))));

    expect(uniqueX.size).toBeGreaterThan(3);
    expect(uniqueY.size).toBeGreaterThan(3);
  });

  it('does not emit angle-0 points outside bounds', () => {
    const bounds = { x: 2, y: 3, width: 9, height: 4 };
    const result = generateFillStitches({
      bounds,
      spacingMm: 0.8,
      angleDeg: 0,
      maxStitchLengthMm: 3,
      edgeMarginMm: 0,
    });

    expect(result.points.every((point) => point.x >= bounds.x && point.x <= bounds.x + bounds.width)).toBe(true);
    expect(result.points.every((point) => point.y >= bounds.y && point.y <= bounds.y + bounds.height)).toBe(true);
  });
});
