import { scorePatchStrokeLikeness } from '@/lib/embroidery/patch-stroke-likeness';

describe('patch stroke likeness scoring', () => {
  it('scores long skinny contours as stroke-like', () => {
    const score = scorePatchStrokeLikeness({
      areaMm2: 5,
      minWidthMm: 0.6,
      maxWidthMm: 12,
      aspectRatio: 20,
      pointCount: 24,
      perimeterMm: 40,
    });

    expect(score.isStrokeLike).toBe(true);
    expect(score.score).toBeGreaterThanOrEqual(0.5);
    expect(score.reasons.length).toBeGreaterThan(0);
  });

  it('scores compact area-bearing contours as non-stroke-like', () => {
    const score = scorePatchStrokeLikeness({
      areaMm2: 42,
      minWidthMm: 5,
      maxWidthMm: 9,
      aspectRatio: 1.8,
      pointCount: 8,
      perimeterMm: 28,
    });

    expect(score.isStrokeLike).toBe(false);
    expect(score.score).toBeLessThan(0.5);
  });
});
