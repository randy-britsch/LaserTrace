import { evaluateFillSafety } from '@/lib/embroidery/fill-safety';

describe('fill safety', () => {
  it('estimates large fill stitch counts and widens spacing when over the per-object cap', () => {
    const decision = evaluateFillSafety({
      areaMm2: 9300,
      fillSpacingMm: 0.4,
      maxFillStitchLengthMm: 3,
    });

    expect(decision.estimatedStitches).toBeGreaterThan(25000);
    expect(decision.adjustedSpacingMm).toBeGreaterThan(0.4);
    expect(decision.warnings.some((warning) => warning.includes('increased fill spacing'))).toBe(true);
  });

  it('flags extremely large background-like fills for review after spacing adjustment is exhausted', () => {
    const decision = evaluateFillSafety({
      areaMm2: 9800,
      fillSpacingMm: 0.6,
      maxFillStitchLengthMm: 3,
      designAreaMm2: 10000,
      colorHex: '#ffffff',
    });

    expect(decision.shouldReview).toBe(true);
    expect(decision.warnings.some((warning) => warning.includes('possible background'))).toBe(true);
  });

  it('can allow large light fills when the caller knows they are logo details', () => {
    const decision = evaluateFillSafety({
      areaMm2: 5600,
      fillSpacingMm: 0.6,
      maxFillStitchLengthMm: 3,
      designAreaMm2: 10000,
      colorHex: '#ffffff',
    }, {
      backgroundLikeAreaRatio: 0.98,
      reviewLightBackgroundFills: false,
    });

    expect(decision.shouldReview).toBe(false);
    expect(decision.warnings.some((warning) => warning.includes('possible background'))).toBe(false);
  });
});
