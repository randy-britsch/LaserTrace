import { generateSatinStitches } from '@/lib/embroidery/satin-generator';

describe('satin-generator', () => {
  it('generates alternating satin stitches across narrow dimension for horizontal columns', () => {
    const result = generateSatinStitches({
      bounds: { x: 0, y: 0, width: 10, height: 2 },
      spacingMm: 1,
      edgeInsetMm: 0,
    });

    expect(result.majorAxis).toBe('horizontal');
    expect(result.points.length).toBeGreaterThan(0);

    for (let i = 0; i < Math.min(8, result.points.length - 1); i += 2) {
      expect(result.points[i].y).not.toBe(result.points[i + 1].y);
    }
  });

  it('uses major/minor axis correctly for vertical columns', () => {
    const result = generateSatinStitches({
      bounds: { x: 5, y: 10, width: 2, height: 12 },
      spacingMm: 1,
      edgeInsetMm: 0,
    });

    expect(result.majorAxis).toBe('vertical');
    expect(result.majorLengthMm).toBeCloseTo(12, 3);
    expect(result.minorWidthMm).toBeCloseTo(2, 3);

    for (let i = 0; i < Math.min(8, result.points.length - 1); i += 2) {
      expect(result.points[i].x).not.toBe(result.points[i + 1].x);
    }
  });

  it('respects spacing along major axis', () => {
    const result = generateSatinStitches({
      bounds: { x: 0, y: 0, width: 9, height: 1.5 },
      spacingMm: 1.5,
      edgeInsetMm: 0,
    });

    const sampleXs = result.points.filter((_, idx) => idx % 2 === 0).map((point) => point.x);
    for (let i = 1; i < sampleXs.length; i++) {
      expect(sampleXs[i] - sampleXs[i - 1]).toBeGreaterThanOrEqual(1.49);
    }
  });

  it('respects satin edge inset', () => {
    const result = generateSatinStitches({
      bounds: { x: 0, y: 0, width: 10, height: 4 },
      spacingMm: 1,
      edgeInsetMm: 0.5,
    });

    expect(result.points.every((point) => point.x >= 0.5 && point.x <= 9.5)).toBe(true);
    expect(result.points.every((point) => point.y >= 0.5 && point.y <= 3.5)).toBe(true);
  });
});
