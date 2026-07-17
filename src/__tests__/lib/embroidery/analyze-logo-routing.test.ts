import { classifyEmbroideryMetrics } from '@/lib/embroidery/analyze';
import type { EmbroideryImageMetrics } from '@/lib/embroidery/types';

function makeMetrics(overrides: Partial<EmbroideryImageMetrics> = {}): EmbroideryImageMetrics {
  return {
    width: 600,
    height: 300,
    hasAlpha: false,
    hasTransparentBackground: false,
    estimatedColorCount: 8,
    dominantColors: ['#0d223e', '#ffffff', '#aab7c8'],
    hasGradients: false,
    isMostlyMonochrome: false,
    edgeDensity: 0.09,
    tinyDetailScore: 0.22,
    connectedComponentCount: 12,
    dominantColorCount: 4,
    largeFlatRegionRatio: 0.56,
    gradientScore: 0.14,
    textOrMarkLikeShapeCount: 4,
    aspectRatio: 2,
    ...overrides,
  };
}

describe('embroidery analyzer logo routing', () => {
  it('routes anti-aliased low-color logo metrics to logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 15,
      hasGradients: true,
      edgeDensity: 0.16,
      tinyDetailScore: 0.28,
      connectedComponentCount: 18,
      dominantColorCount: 5,
      largeFlatRegionRatio: 0.48,
      gradientScore: 0.24,
      textOrMarkLikeShapeCount: 5,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.confidence).toBeGreaterThan(0.7);
  });

  it('keeps line-art metrics out of logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 2,
      dominantColors: ['#111111', '#f8f8f8'],
      isMostlyMonochrome: true,
      edgeDensity: 0.14,
      hasGradients: false,
      tinyDetailScore: 0.48,
      connectedComponentCount: 140,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.12,
      gradientScore: 0,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 0.7,
    }));

    expect(result.detectedType).toBe('line-art');
    expect(result.recommendedPipeline).toBe('line-running');
  });

  it('keeps gradient-rich illustrations out of logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 36,
      dominantColors: ['#223344', '#557799', '#88aacc', '#ddeeff'],
      hasGradients: true,
      edgeDensity: 0.2,
      tinyDetailScore: 0.4,
      connectedComponentCount: 42,
      dominantColorCount: 14,
      largeFlatRegionRatio: 0.2,
      gradientScore: 0.76,
      textOrMarkLikeShapeCount: 0,
    }));

    expect(result.recommendedPipeline).not.toBe('logo-fill');
    expect(['patch-simplified', 'manual-review']).toContain(result.recommendedPipeline);
  });

  it('biases Westlake-like metrics to logo-fill despite open-path-like fragmentation', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 900,
      height: 520,
      estimatedColorCount: 18,
      dominantColors: ['#0d223e', '#f7f7f7', '#bcc8d4', '#7e8d9e'],
      hasGradients: true,
      edgeDensity: 0.24,
      tinyDetailScore: 0.58,
      connectedComponentCount: 33,
      dominantColorCount: 4,
      largeFlatRegionRatio: 0.64,
      gradientScore: 0.26,
      textOrMarkLikeShapeCount: 7,
      aspectRatio: 900 / 520,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
  });

  it('routes a flat NiCE-style wordmark on an opaque background to logo-fill', () => {
    // Real NiCE wordmark metrics: monochrome filled letterforms on an opaque background.
    // Anti-aliasing inflates estimatedColorCount, but the real palette and shading are flat.
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1200,
      height: 630,
      estimatedColorCount: 36,
      dominantColors: ['#ffffff', '#000000'],
      hasGradients: false,
      isMostlyMonochrome: true,
      hasTransparentBackground: false,
      hasAlpha: false,
      edgeDensity: 0.0478,
      tinyDetailScore: 0,
      connectedComponentCount: 4,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.98,
      gradientScore: 0.0078,
      textOrMarkLikeShapeCount: 4,
      aspectRatio: 1200 / 630,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('flat-wordmark-logo');
  });

  it('routes wide antialiased monochrome script wordmarks to logo-fill before line-art', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 687,
      height: 291,
      format: 'png',
      estimatedColorCount: 16,
      dominantColors: ['#ffffff', '#000000', '#fefefe', '#010101', '#fdfdfd', '#030303', '#020202', '#fcfcfc'],
      hasGradients: false,
      isMostlyMonochrome: true,
      hasTransparentBackground: false,
      hasAlpha: false,
      edgeDensity: 0.1351,
      tinyDetailScore: 0,
      connectedComponentCount: 7,
      dominantColorCount: 8,
      largeFlatRegionRatio: 0.82,
      gradientScore: 0.02,
      textOrMarkLikeShapeCount: 7,
      aspectRatio: 687 / 291,
      nearWhiteRatio: 0.64,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('opaque-monochrome-wordmark-logo');
  });

  it('routes a simple flat brand mark to logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 512,
      height: 512,
      estimatedColorCount: 6,
      dominantColors: ['#c8102e', '#ffffff'],
      hasGradients: false,
      isMostlyMonochrome: false,
      hasTransparentBackground: true,
      edgeDensity: 0.07,
      tinyDetailScore: 0.05,
      connectedComponentCount: 2,
      dominantColorCount: 2,
      largeFlatRegionRatio: 0.72,
      gradientScore: 0.05,
      textOrMarkLikeShapeCount: 2,
      aspectRatio: 1,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
  });

  it('routes clean opaque emblem logos with anti-aliased color variants to logo-fill', () => {
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 1410,
      height: 846,
      format: 'webp',
      estimatedColorCount: 143,
      dominantColors: ['#ffffff', '#0e0d8f', '#ff1301', '#fefefe', '#000000', '#010101', '#fdfdfd', '#020202'],
      hasGradients: false,
      isMostlyMonochrome: true,
      hasTransparentBackground: false,
      hasAlpha: false,
      edgeDensity: 0.104,
      tinyDetailScore: 0,
      connectedComponentCount: 8,
      dominantColorCount: 8,
      largeFlatRegionRatio: 0.82,
      gradientScore: 0.18,
      textOrMarkLikeShapeCount: 8,
      aspectRatio: 1410 / 846,
      nearWhiteRatio: 0.62,
    }));

    expect(result.detectedType).toBe('logo');
    expect(result.recommendedPipeline).toBe('logo-fill');
    expect(result.classificationReason).toBe('opaque-emblem-logo');
  });

  it('keeps a detailed monochrome photo on an opaque background out of logo-fill', () => {
    // Laie-Temple-like: monochrome + opaque, but high tiny detail and many components.
    // The flat-wordmark heuristic must not promote it into logo-flat.
    const result = classifyEmbroideryMetrics(makeMetrics({
      width: 2048,
      height: 2048,
      estimatedColorCount: 102,
      dominantColors: ['#ffffff', '#000000'],
      hasGradients: false,
      isMostlyMonochrome: true,
      hasTransparentBackground: false,
      edgeDensity: 0.1947,
      tinyDetailScore: 0.9963,
      connectedComponentCount: 268,
      dominantColorCount: 4,
      largeFlatRegionRatio: 0.5,
      gradientScore: 0.1,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1,
    }));

    expect(result.recommendedPipeline).not.toBe('logo-fill');
    expect(['patch-simplified', 'manual-review']).toContain(result.recommendedPipeline);
  });

  it('does not promote a shaded monochrome illustration into logo-fill via the wordmark path', () => {
    // Monochrome on an opaque background, but gradient-shaded with many small regions:
    // a patch-style illustration, not a flat wordmark. Must stay out of logo-fill.
    const result = classifyEmbroideryMetrics(makeMetrics({
      estimatedColorCount: 40,
      dominantColors: ['#111111', '#444444', '#888888', '#cccccc'],
      hasGradients: true,
      isMostlyMonochrome: true,
      hasTransparentBackground: false,
      edgeDensity: 0.18,
      tinyDetailScore: 0.5,
      connectedComponentCount: 60,
      dominantColorCount: 5,
      largeFlatRegionRatio: 0.4,
      gradientScore: 0.5,
      textOrMarkLikeShapeCount: 0,
      aspectRatio: 1.2,
    }));

    expect(result.recommendedPipeline).not.toBe('logo-fill');
  });
});