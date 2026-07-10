import {
  intersectPolygonWithHorizontalScanline,
  generateClippedScanlineSegments,
} from '@/lib/embroidery/geometry/scanline';
import { closeRing } from '@/lib/embroidery/geometry/polygon';

describe('geometry/scanline', () => {
  it('clips rectangle into one segment per row', () => {
    const ring = closeRing([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 },
    ]);

    const row = intersectPolygonWithHorizontalScanline(ring, 2);
    expect(row).toEqual([{ y: 2, x1: 0, x2: 10 }]);
  });

  it('clips triangle into varying width segments', () => {
    const ring = closeRing([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 10 },
    ]);

    const low = intersectPolygonWithHorizontalScanline(ring, 1)[0];
    const high = intersectPolygonWithHorizontalScanline(ring, 8)[0];

    expect(low.x2 - low.x1).toBeGreaterThan(high.x2 - high.x1);
  });

  it('handles vertex intersections without duplicate segments', () => {
    const ring = closeRing([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);

    const atBottom = intersectPolygonWithHorizontalScanline(ring, 0);
    const atTop = intersectPolygonWithHorizontalScanline(ring, 10);

    expect(atBottom.length).toBe(1);
    expect(atTop.length).toBe(0);
  });

  it('multiple rings produce deterministic sorted segments', () => {
    const segments = generateClippedScanlineSegments(
      [
        closeRing([{ x: 20, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 6 }, { x: 20, y: 6 }]),
        closeRing([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }]),
      ],
      { spacingMm: 3 },
    );

    const firstRow = segments.filter((segment) => segment.y === 0);
    expect(firstRow).toHaveLength(2);
    expect(firstRow[0].x1).toBeLessThan(firstRow[1].x1);
  });

  // A letter "O": a 20x20 outer ring with a 10x10 counter (hole) at its center.
  const outerRing = closeRing([
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ]);
  const innerCounter = closeRing([
    { x: 5, y: 5 },
    { x: 15, y: 5 },
    { x: 15, y: 15 },
    { x: 5, y: 15 },
  ]);

  it('default (independent) rule fills the counter solid', () => {
    const segments = generateClippedScanlineSegments([outerRing, innerCounter], {
      spacingMm: 2,
    });

    // At a row passing through the hole (y=10), the unioned outer span covers the
    // full width, so the counter is filled solid (legacy behavior preserved).
    const throughHole = segments.filter((segment) => Math.abs(segment.y - 10) < 1e-6);
    expect(throughHole.length).toBeGreaterThan(0);
    expect(throughHole.some((s) => s.x1 <= 5 && s.x2 >= 15)).toBe(true);
  });

  it('even-odd rule carves the counter empty', () => {
    const segments = generateClippedScanlineSegments([outerRing, innerCounter], {
      spacingMm: 2,
      fillRule: 'even-odd',
    });

    // At a row through the hole there must be two spans flanking the empty
    // counter: [0,5] and [15,20] — never a single span bridging the gap.
    const throughHole = segments.filter((segment) => Math.abs(segment.y - 10) < 1e-6);
    expect(throughHole).toHaveLength(2);
    expect(throughHole[0]).toMatchObject({ x1: 0, x2: 5 });
    expect(throughHole[1]).toMatchObject({ x1: 15, x2: 20 });
    // No stitch crosses the counter interior (5..15).
    expect(throughHole.some((s) => s.x1 < 15 && s.x2 > 5 && !(s.x2 <= 5 || s.x1 >= 15))).toBe(false);
  });

  it('even-odd rule matches independent for a single ring (no counter)', () => {
    const independent = generateClippedScanlineSegments([outerRing], { spacingMm: 2 });
    const evenOdd = generateClippedScanlineSegments([outerRing], {
      spacingMm: 2,
      fillRule: 'even-odd',
    });

    expect(evenOdd).toEqual(independent);
  });
});
