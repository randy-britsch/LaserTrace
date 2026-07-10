import {
  detectLogoLikeSignals,
  type LogoDetectionSignals,
} from '@/lib/embroidery/logo-detection';

function makeSignals(overrides: Partial<LogoDetectionSignals> = {}): LogoDetectionSignals {
  return {
    hasTransparentBackground: false,
    dominantColorCount: 6,
    edgeDensity: 0.08,
    largeFlatRegionRatio: 0.48,
    gradientScore: 0.1,
    textOrMarkLikeShapeCount: 3,
    aspectRatio: 1.8,
    ...overrides,
  };
}

describe('logo detection heuristic', () => {
  it('flags low-color flat logos as logo-like', () => {
    const result = detectLogoLikeSignals(makeSignals({
      dominantColorCount: 4,
      largeFlatRegionRatio: 0.62,
      gradientScore: 0.05,
      textOrMarkLikeShapeCount: 2,
    }));

    expect(result.isLogoLike).toBe(true);
    expect(result.confidence).toBeGreaterThan(0.7);
    expect(result.reasons).toContain('few dominant colors');
  });

  it('flags transparent logos as logo-like', () => {
    const result = detectLogoLikeSignals(makeSignals({
      hasTransparentBackground: true,
      dominantColorCount: 3,
      largeFlatRegionRatio: 0.58,
    }));

    expect(result.isLogoLike).toBe(true);
    expect(result.reasons).toContain('transparent background');
  });

  it('keeps anti-aliased low-color logos logo-like', () => {
    const result = detectLogoLikeSignals(makeSignals({
      dominantColorCount: 14,
      largeFlatRegionRatio: 0.44,
      gradientScore: 0.22,
      edgeDensity: 0.17,
      textOrMarkLikeShapeCount: 4,
    }));

    expect(result.isLogoLike).toBe(true);
    expect(result.warnings).toContain('anti-aliased edges may inflate the apparent color count');
  });

  it('does not misclassify gradient-rich illustrations as logos', () => {
    const result = detectLogoLikeSignals(makeSignals({
      dominantColorCount: 28,
      largeFlatRegionRatio: 0.18,
      gradientScore: 0.78,
      edgeDensity: 0.22,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1.1,
    }));

    expect(result.isLogoLike).toBe(false);
    expect(result.confidence).toBeLessThan(0.5);
    expect(result.reasons).toContain('gradient-heavy shading');
  });

  it('does not misclassify sparse line art as logos', () => {
    const result = detectLogoLikeSignals(makeSignals({
      dominantColorCount: 2,
      edgeDensity: 0.19,
      largeFlatRegionRatio: 0.12,
      gradientScore: 0,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 0.7,
    }));

    expect(result.isLogoLike).toBe(false);
    expect(result.reasons).toContain('insufficient filled regions');
  });
});