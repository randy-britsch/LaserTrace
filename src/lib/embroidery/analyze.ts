import sharp from 'sharp';
import type {
  EmbroideryAnalysis,
  EmbroideryImageMetrics,
  EmbroideryImageType,
  EmbroideryPipelineRecommendation,
} from './types';
import { detectLogoLikeSignals, type LogoDetectionSignals } from './logo-detection';
import { detectEdgeBackground } from '../color-quantization';
import { removeNoisyTranslucentFringe } from './alpha-artifact-cleanup';

const SAMPLE_MAX_DIMENSION = 384;
const ALPHA_OPAQUE_THRESHOLD = 245;
const MIN_OPAQUE_ALPHA = 24;
const MAX_DOMINANT_COLORS = 8;
const COLOR_QUANT_STEP = 16;
const COARSE_COLOR_QUANT_STEP = 48;
const DOMINANT_COLOR_MIN_SHARE = 0.015;

export async function analyzeEmbroideryImage(imageBuffer: Buffer): Promise<EmbroideryAnalysis> {
  const metrics = await computeEmbroideryMetrics(imageBuffer);
  return createEmbroideryAnalysis(metrics);
}

export function createEmbroideryAnalysis(metrics: EmbroideryImageMetrics): EmbroideryAnalysis {
  const { detectedType, recommendedPipeline, confidence, classificationReason } = classifyEmbroideryMetrics(metrics);
  const monochromeFlatGraphic = isOpaqueMonochromeSilhouetteMark(metrics);
  const recommendedLetteringGraphics = recommendedPipeline === 'lettering-graphics'
    || (recommendedPipeline === 'logo-fill'
    && (classificationReason === 'logo-signals'
      || classificationReason === 'detailed-transparent-logo'
      || classificationReason === 'flat-chromatic-print-on-white'
      || classificationReason === 'pale-graphic-on-white')
    && isMultiLineLetteringGraphics(metrics));
  const paleGraphic = isPaleGraphicOnWhite(metrics);
  const flatPrint = classificationReason === 'flat-chromatic-print-on-white'
    || classificationReason === 'opaque-emblem-logo'
    || classificationReason === 'transparent-multicolor-lettering'
    || classificationReason === 'opaque-monochrome-lettering'
    || classificationReason === 'opaque-monochrome-graphic-with-lettering'
    || classificationReason === 'opaque-bold-multiline-lettering';
  const boldPrint = classificationReason === 'opaque-bold-lettering';
  const stitchMetrics = monochromeFlatGraphic ? {
    ...metrics,
    // Quantized RGB bins count antialiased edge shades and slight channel noise as
    // separate colors. Flat monochrome artwork uses one foreground thread color.
    estimatedColorCount: 1,
    hasGradients: false,
    tinyDetailScore: metrics.subjectTinyDetailScore ?? metrics.tinyDetailScore,
    connectedComponentCount: metrics.subjectComponentCount ?? metrics.connectedComponentCount,
  } : paleGraphic || flatPrint || boldPrint ? {
    ...metrics,
    estimatedColorCount: boldPrint ? metrics.subjectEffectiveColorCount ?? metrics.estimatedColorCount
      : flatPrint ? metrics.dominantColorCount ?? metrics.estimatedColorCount
      : metrics.subjectEffectiveColorCount ?? metrics.estimatedColorCount,
    hasGradients: flatPrint ? false : metrics.hasGradients,
    tinyDetailScore: metrics.subjectTinyDetailScore ?? metrics.tinyDetailScore,
    connectedComponentCount: metrics.subjectComponentCount ?? metrics.connectedComponentCount,
  } : metrics;

  const score = computeStitchabilityScore(stitchMetrics, recommendedPipeline);
  const recommendedMinWidthMm = computeRecommendedMinWidthMm(stitchMetrics, recommendedPipeline);
  const warnings = buildWarnings(stitchMetrics, recommendedPipeline, score);

  return {
    detectedType,
    recommendedPipeline,
    recommendedLetteringGraphics,
    confidence,
    classificationReason,
    image: {
      width: metrics.width,
      height: metrics.height,
      format: metrics.format,
      hasAlpha: metrics.hasAlpha,
      hasTransparentBackground: metrics.hasTransparentBackground,
    },
    color: {
      estimatedColorCount: stitchMetrics.estimatedColorCount,
      dominantColors: metrics.dominantColors,
      hasGradients: stitchMetrics.hasGradients,
      isMostlyMonochrome: metrics.isMostlyMonochrome,
    },
    geometry: {
      edgeDensity: roundTo(metrics.edgeDensity, 4),
      tinyDetailScore: roundTo(stitchMetrics.tinyDetailScore, 4),
      connectedComponentCount: stitchMetrics.connectedComponentCount,
    },
    stitchability: {
      score,
      recommendedMinWidthMm,
      warnings,
    },
  };
}

function isMultiLineLetteringGraphics(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (metrics.letteringRowBandCount ?? 0) >= 5
    && Math.max(metrics.connectedComponentCount, metrics.subjectComponentCount ?? 0) >= 35
    && aspectRatio >= 0.65
    && aspectRatio <= 1.1
    && (metrics.hasTransparentBackground || (metrics.nearWhiteRatio ?? 0) >= 0.65)
    && metrics.edgeDensity >= 0.035
    && metrics.edgeDensity <= 0.3;
}

function isDenseTransparentLetteringLayout(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return metrics.hasTransparentBackground
    && (metrics.letteringRowBandCount ?? 0) >= 3
    && metrics.connectedComponentCount >= 128
    && (metrics.subjectComponentCount ?? 0) >= 35
    && (metrics.subjectComponentCount ?? Infinity) <= 96
    && metrics.tinyDetailScore >= 0.9
    && aspectRatio >= 0.65
    && aspectRatio <= 1.1
    && metrics.edgeDensity >= 0.035
    && metrics.edgeDensity <= 0.3;
}

function isTransparentMulticolorLetteringGraphics(metrics: EmbroideryImageMetrics): boolean {
  return metrics.hasTransparentBackground
    && (isMultiLineLetteringGraphics(metrics) || isDenseTransparentLetteringLayout(metrics))
    && (metrics.dominantColorCount ?? 0) >= 2
    && (metrics.dominantColorCount ?? Infinity) <= 8
    && (metrics.largeFlatRegionRatio ?? 0) >= 0.4
    && (metrics.gradientScore ?? Infinity) <= 0.9
    && metrics.estimatedColorCount <= 64;
}

export function classifyEmbroideryMetrics(
  metrics: EmbroideryImageMetrics,
): {
  detectedType: EmbroideryImageType;
  recommendedPipeline: EmbroideryPipelineRecommendation;
  confidence: number;
  classificationReason?: string;
} {
  const lineArtSignal =
    metrics.isMostlyMonochrome
    && metrics.estimatedColorCount <= 4
    && metrics.edgeDensity >= 0.03
    && !metrics.hasGradients;
  const antialiasedMonochromeLineArt = isAntialiasedMonochromeLineArt(metrics);
  const thinChromaticLineArt = isThinChromaticLineArt(metrics);
  const vectorLineArt = (metrics.vectorOpenStrokePathCount ?? 0) >= 2
    && metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome;
  const opaqueMonochromeWordmarkLogo = isOpaqueMonochromeWordmarkLogo(metrics);
  const opaqueBoldMultilineLettering = isOpaqueBoldMultilineLettering(metrics);

  if (hasBakedCheckerboardBackground(metrics)) {
    return {
      detectedType: 'photo',
      recommendedPipeline: 'manual-review',
      confidence: 0.96,
      classificationReason: 'baked-checkerboard-background',
    };
  }

  if (vectorLineArt) {
    return {
      detectedType: 'line-art',
      recommendedPipeline: 'line-running',
      confidence: 0.96,
      classificationReason: 'svg-open-strokes',
    };
  }

  if ((metrics.vectorOpenStrokePathCount ?? 0) > 0 && metrics.hasTransparentBackground) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'manual-review',
      confidence: 0.6,
      classificationReason: 'sparse-svg-strokes',
    };
  }

  if (isPaleGraphicOnWhite(metrics)) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.8,
      classificationReason: 'pale-graphic-on-white',
    };
  }

  if (opaqueMonochromeWordmarkLogo) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.78,
      classificationReason: 'opaque-monochrome-wordmark-logo',
    };
  }

  if (isOpaqueMonochromeSilhouetteMark(metrics)) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.78,
      classificationReason: 'opaque-monochrome-silhouette-mark',
    };
  }

  if (isOpaqueMonochromeQuoteLettering(metrics) || opaqueBoldMultilineLettering) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'lettering-graphics',
      confidence: opaqueBoldMultilineLettering ? 0.84 : 0.82,
      classificationReason: opaqueBoldMultilineLettering
        ? 'opaque-bold-multiline-lettering'
        : 'opaque-monochrome-lettering',
    };
  }

  if (isOpaqueMonochromeGraphicWithLettering(metrics)) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'lettering-graphics',
      confidence: 0.82,
      classificationReason: 'opaque-monochrome-graphic-with-lettering',
    };
  }

  if (isOpaqueBoldMulticolorLettering(metrics)) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'lettering-graphics',
      confidence: 0.78,
      classificationReason: 'opaque-bold-lettering',
    };
  }

  if (lineArtSignal || antialiasedMonochromeLineArt || thinChromaticLineArt) {
    return {
      detectedType: 'line-art',
      recommendedPipeline: 'line-running',
      confidence: antialiasedMonochromeLineArt ? 0.84 : thinChromaticLineArt ? 0.82 : 0.9,
      classificationReason: antialiasedMonochromeLineArt
        ? 'antialiased-monochrome-line-art'
        : thinChromaticLineArt ? 'thin-chromatic-line-art' : 'line-art-signals',
    };
  }

  const logoSignals = buildLogoDetectionSignals(metrics);
  const logoDetection = detectLogoLikeSignals(logoSignals);
  const photoLike = isPhotoLikeArtwork(metrics, logoSignals);
  const detailedTransparentEmblem = isDetailedTransparentEmblemLogo(metrics, logoSignals);
  const transparentMascotLogo = isTransparentMascotLogo(metrics, logoSignals);
  const opaqueWhiteBackgroundLogo = isOpaqueWhiteBackgroundLogo(metrics, logoSignals);
  const opaqueEmblemLogo = isOpaqueEmblemLogo(metrics, logoSignals);
  const transparentRenderedCharacter = isTransparentRenderedCharacter(metrics, logoSignals);
  const flatTransparentCharacter = isFlatTransparentCharacterArt(metrics, logoSignals);
  const flatOpaqueCharacter = isFlatOpaqueWhiteBackgroundCharacterArt(metrics, logoSignals);
  const flatOpaqueIllustration = isFlatOpaqueWhiteBackgroundIllustration(metrics, logoSignals);
  const gradientWordmark = !photoLike && isGradientWordmarkLogo(metrics, logoSignals);
  const severeLowResolutionLogoSource = isSevereLowResolutionLogoSource(metrics)
    && (logoDetection.isLogoLike || detailedTransparentEmblem || opaqueWhiteBackgroundLogo);
  // Flat, high-contrast wordmarks (e.g. brand wordmarks) are filled letterforms with
  // very few real colors and large flat regions. Anti-aliasing inflates the raw color
  // count and they are often monochrome on an opaque background, which previously routed
  // them to patch-simplified. Detect them explicitly so they reach the logo-flat pipeline.
  const flatWordmark = !photoLike && isFlatWordmarkLogo(metrics, logoSignals);
  const wordmarkPromoted = flatWordmark && metrics.isMostlyMonochrome && !metrics.hasTransparentBackground;
  const logoSignal =
    (logoDetection.isLogoLike || detailedTransparentEmblem || opaqueWhiteBackgroundLogo)
    && (!photoLike || detailedTransparentEmblem || opaqueWhiteBackgroundLogo || opaqueEmblemLogo)
    && metrics.tinyDetailScore < 0.85
    && (!metrics.isMostlyMonochrome || metrics.hasTransparentBackground || flatWordmark);

  if (severeLowResolutionLogoSource) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.68,
      classificationReason: 'low-resolution-jpeg-logo',
    };
  }

  if (gradientWordmark) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.8,
      classificationReason: 'gradient-wordmark-logo',
    };
  }

  if (transparentRenderedCharacter && isOverDetailedTransparentRender(metrics, logoSignals)) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'manual-review',
      confidence: 0.84,
      classificationReason: 'over-detailed-transparent-render',
    };
  }

  if (isTransparentMulticolorLetteringGraphics(metrics)) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'lettering-graphics',
      confidence: 0.8,
      classificationReason: 'transparent-multicolor-lettering',
    };
  }

  if (transparentMascotLogo) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: Math.max(0.74, roundTo(logoDetection.confidence, 2)),
      classificationReason: 'transparent-mascot-logo',
    };
  }

  if (transparentRenderedCharacter) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      confidence: 0.78,
      classificationReason: 'transparent-rendered-character',
    };
  }

  if (flatTransparentCharacter) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      confidence: 0.8,
      classificationReason: 'flat-transparent-character',
    };
  }

  if (flatOpaqueCharacter) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      confidence: 0.78,
      classificationReason: 'flat-opaque-character',
    };
  }

  if (isFlatChromaticPrintOnWhite(metrics)) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: 0.82,
      classificationReason: 'flat-chromatic-print-on-white',
    };
  }

  if (flatOpaqueIllustration) {
    return {
      detectedType: 'illustration',
      recommendedPipeline: 'patch-simplified',
      confidence: 0.76,
      classificationReason: 'flat-opaque-illustration',
    };
  }

  if (opaqueWhiteBackgroundLogo) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: Math.max(0.72, roundTo(logoDetection.confidence, 2)),
      classificationReason: 'opaque-white-background-logo',
    };
  }

  if (opaqueEmblemLogo) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: Math.max(0.72, roundTo(logoDetection.confidence, 2)),
      classificationReason: 'opaque-emblem-logo',
    };
  }

  if (detailedTransparentEmblem) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: Math.max(0.72, roundTo(logoDetection.confidence, 2)),
      classificationReason: 'detailed-transparent-logo',
    };
  }

  if (logoSignal) {
    return {
      detectedType: 'logo',
      recommendedPipeline: 'logo-fill',
      confidence: Math.max(0.72, roundTo(logoDetection.confidence, 2)),
      classificationReason: wordmarkPromoted ? 'flat-wordmark-logo' : 'logo-signals',
    };
  }

  if (metrics.hasGradients || metrics.estimatedColorCount > 32) {
    return {
      detectedType: metrics.estimatedColorCount > 48 ? 'photo' : 'illustration',
      recommendedPipeline: metrics.estimatedColorCount > 64 ? 'manual-review' : 'patch-simplified',
      confidence: 0.74,
      classificationReason: 'complex-source',
    };
  }

  return {
    // Unknown artwork should not silently inherit the logo fill strategy. The
    // specialized routes above require positive evidence; when none matched,
    // leave the choice to review instead of treating a fallback as a finding.
    detectedType: 'illustration',
    recommendedPipeline: 'manual-review',
    confidence: 0.35,
    classificationReason: 'ambiguous-source',
  };
}

function isPaleGraphicOnWhite(metrics: EmbroideryImageMetrics): boolean {
  return !metrics.hasTransparentBackground
    && (metrics.nearWhiteRatio ?? 0) >= 0.7
    && (metrics.subjectCoverage ?? 0) >= 0.02
    && (metrics.subjectCoverage ?? 1) <= 0.45
    && (metrics.subjectComponentCount ?? 0) >= 1
    && (metrics.subjectComponentCount ?? Infinity) <= 32
    && (metrics.subjectTinyDetailScore ?? 1) <= 0.2
    && (metrics.subjectFlatColorShare ?? 0) >= 0.7
    && (metrics.subjectEffectiveColorCount ?? Infinity) <= 12
    && (metrics.chromaticForegroundRatio ?? 0) >= 0.01
    && metrics.edgeDensity <= 0.12
    && !metrics.hasGradients;
}

function isThinChromaticLineArt(metrics: EmbroideryImageMetrics): boolean {
  return !metrics.hasTransparentBackground
    && (metrics.nearWhiteRatio ?? 0) >= 0.7
    && (metrics.chromaticForegroundRatio ?? 0) >= 0.015
    && (metrics.chromaticForegroundRatio ?? 1) <= 0.25
    && (metrics.chromaticSolidInteriorRatio ?? 1) <= 0.08
    && metrics.edgeDensity >= 0.03;
}

function isOpaqueWhiteBackgroundLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    !metrics.hasTransparentBackground
    && (metrics.nearWhiteRatio ?? 0) >= 0.45
    && signals.largeFlatRegionRatio >= 0.65
    && signals.dominantColorCount <= 10
    && signals.gradientScore <= 0.45
    && metrics.edgeDensity >= 0.04
    && metrics.edgeDensity <= 0.34
    && metrics.connectedComponentCount <= 64
    && aspectRatio >= 0.7
    && aspectRatio <= 1.4
    && metrics.width <= 1200
    && metrics.height <= 1200
  );
}

function isOpaqueMonochromeSilhouetteMark(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  const subjectTinyDetailScore = metrics.subjectTinyDetailScore ?? metrics.tinyDetailScore;
  return (
    !metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome
    && !metrics.hasGradients
    && (metrics.nearWhiteRatio ?? 0) >= 0.55
    // Allow RGB antialiasing and generated-image channel noise to inflate the
    // fine quantized count, while requiring a genuinely small coarse palette.
    && metrics.estimatedColorCount <= 128
    && (metrics.dominantColorCount ?? Infinity) <= 6
    && (metrics.largeFlatRegionRatio ?? 0) >= 0.8
    && (metrics.gradientScore ?? 1) <= 0.18
    && metrics.edgeDensity >= 0.03
    && metrics.edgeDensity <= 0.18
    && subjectTinyDetailScore <= 0.85
    && metrics.connectedComponentCount <= 32
    && (metrics.letteringRowBandCount ?? 0) < 2
    && aspectRatio >= 0.65
    && aspectRatio <= 1.5
    && Math.max(metrics.width, metrics.height) >= 400
  );
}

function isOpaqueMonochromeGraphicWithLettering(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return !metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome
    && !metrics.hasGradients
    && (metrics.nearWhiteRatio ?? 0) >= 0.55
    // Treat grayscale edge antialiasing as one ink color when the source is
    // otherwise a flat, high-contrast graphic with a separate text row.
    && metrics.estimatedColorCount <= 160
    && (metrics.dominantColorCount ?? Infinity) <= 8
    && (metrics.largeFlatRegionRatio ?? 0) >= 0.8
    && (metrics.gradientScore ?? 1) <= 0.18
    && metrics.edgeDensity >= 0.03
    && metrics.edgeDensity <= 0.18
    && metrics.tinyDetailScore <= 0.75
    && metrics.connectedComponentCount <= 64
    && (metrics.letteringRowBandCount ?? 0) >= 2
    && aspectRatio >= 0.4
    && aspectRatio <= 2.5
    && Math.max(metrics.width, metrics.height) >= 600;
}

function isOpaqueEmblemLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  const hasFlatPaletteDespiteAntialiasing = metrics.hasGradients
    && metrics.format !== 'jpeg'
    && metrics.format !== 'jpg'
    && metrics.tinyDetailScore <= 0.05
    && signals.dominantColorCount <= 8
    && signals.largeFlatRegionRatio >= 0.55
    && signals.gradientScore <= 0.65
    && (metrics.chromaticSolidInteriorRatio ?? 0) >= 0.5;
  return (
    !metrics.hasTransparentBackground
    && (metrics.nearWhiteRatio ?? 0) >= 0.35
    && metrics.estimatedColorCount <= 192
    && (!metrics.hasGradients || hasFlatPaletteDespiteAntialiasing)
    && metrics.tinyDetailScore <= 0.22
    && metrics.edgeDensity >= 0.035
    && metrics.edgeDensity <= 0.22
    && metrics.connectedComponentCount <= 32
    && signals.dominantColorCount <= 12
    && signals.largeFlatRegionRatio >= 0.55
    && signals.gradientScore <= (hasFlatPaletteDespiteAntialiasing ? 0.65 : 0.35)
    && aspectRatio >= 0.7
    && aspectRatio <= 2.2
  );
}

function isTransparentRenderedCharacter(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  return (
    metrics.hasTransparentBackground
    && metrics.estimatedColorCount > 96
    && metrics.hasGradients
    && signals.dominantColorCount >= 8
    && signals.largeFlatRegionRatio < 0.65
    && metrics.tinyDetailScore >= 0.75
    && metrics.connectedComponentCount >= 32
    && metrics.edgeDensity <= 0.12
    && metrics.width >= 500
    && metrics.height >= 500
  );
}

function isOverDetailedTransparentRender(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  return (
    metrics.hasTransparentBackground
    && metrics.hasGradients
    && metrics.estimatedColorCount >= 192
    && metrics.tinyDetailScore >= 0.94
    && signals.dominantColorCount >= 10
    && signals.largeFlatRegionRatio < 0.5
  );
}

function isFlatTransparentCharacterArt(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    metrics.hasTransparentBackground
    && metrics.hasGradients
    && metrics.estimatedColorCount >= 96
    && signals.dominantColorCount <= 10
    && signals.largeFlatRegionRatio >= 0.55
    && signals.gradientScore <= 0.62
    && metrics.tinyDetailScore >= 0.65
    && metrics.edgeDensity >= 0.08
    && metrics.edgeDensity <= 0.24
    && metrics.connectedComponentCount <= 96
    && aspectRatio >= 0.45
    && aspectRatio <= 1.1
  );
}

function isFlatOpaqueWhiteBackgroundCharacterArt(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const format = metrics.format?.toLowerCase();
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    !metrics.hasTransparentBackground
    && format !== 'jpeg'
    && format !== 'jpg'
    && (metrics.nearWhiteRatio ?? 0) >= 0.35
    && metrics.estimatedColorCount >= 96
    && metrics.hasGradients
    && signals.dominantColorCount <= 14
    && signals.largeFlatRegionRatio >= 0.45
    && signals.gradientScore <= 0.72
    && metrics.tinyDetailScore >= 0.65
    && metrics.edgeDensity >= 0.08
    && metrics.edgeDensity <= 0.24
    && metrics.connectedComponentCount <= 96
    && aspectRatio >= 0.45
    && aspectRatio <= 1.4
    && Math.max(metrics.width, metrics.height) >= 600
  );
}

function isFlatOpaqueWhiteBackgroundIllustration(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const format = metrics.format?.toLowerCase();
  const aspectRatio = aspectRatioForMetrics(metrics);
  const hasOutlinedPalette = metrics.dominantColors.some(isDarkDominantColor)
    || (
      metrics.edgeDensity >= 0.16
      && metrics.dominantColors.length >= 4
      && metrics.dominantColors.every(isNearWhiteDominantColor)
    );
  return (
    !metrics.hasTransparentBackground
    && format !== 'jpeg'
    && format !== 'jpg'
    && (metrics.nearWhiteRatio ?? 0) >= 0.3
    && metrics.estimatedColorCount >= 64
    && hasOutlinedPalette
    && signals.dominantColorCount <= 20
    && signals.largeFlatRegionRatio >= 0.32
    && signals.gradientScore <= 0.78
    && metrics.tinyDetailScore >= 0.55
    && metrics.edgeDensity >= 0.08
    && metrics.edgeDensity <= 0.38
    && metrics.connectedComponentCount >= 24
    && metrics.connectedComponentCount <= 450
    && aspectRatio >= 0.45
    && aspectRatio <= 1.6
    && Math.max(metrics.width, metrics.height) >= 600
  );
}

function isAntialiasedMonochromeLineArt(metrics: EmbroideryImageMetrics): boolean {
  const transparentMonochromeLineArt = metrics.hasTransparentBackground
    && metrics.connectedComponentCount >= 12
    && metrics.edgeDensity >= 0.18
    && metrics.dominantColors.every(isNearBlackWhiteOrGrey);

  return (
    metrics.isMostlyMonochrome
    && !metrics.hasGradients
    && metrics.estimatedColorCount <= 160
    && metrics.edgeDensity >= 0.12
    && metrics.edgeDensity <= 0.55
    && metrics.tinyDetailScore <= 1
    && ((metrics.nearWhiteRatio ?? 0) >= 0.35 || transparentMonochromeLineArt)
    && metrics.dominantColors.length >= 2
    && metrics.dominantColors.every(isNearBlackWhiteOrGrey)
  );
}

function hasBakedCheckerboardBackground(metrics: EmbroideryImageMetrics): boolean {
  return !metrics.hasTransparentBackground && (metrics.bakedCheckerboardScore ?? 0) >= 0.35;
}

function isOpaqueMonochromeWordmarkLogo(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    metrics.isMostlyMonochrome
    && !metrics.hasTransparentBackground
    && !metrics.hasGradients
    && metrics.estimatedColorCount <= 160
    && metrics.tinyDetailScore <= 0.2
    && metrics.edgeDensity >= 0.055
    && metrics.edgeDensity <= 0.26
    && metrics.connectedComponentCount >= 1
    && metrics.connectedComponentCount <= 32
    && (metrics.nearWhiteRatio ?? 0) >= 0.35
    && aspectRatio >= 1.65
    && aspectRatio <= 8
    && Math.max(metrics.width, metrics.height) >= 250
    && metrics.dominantColors.length >= 2
    && metrics.dominantColors.every(isNearBlackWhiteOrGrey)
  );
}

function isOpaqueMonochromeQuoteLettering(metrics: EmbroideryImageMetrics): boolean {
  const coverage = metrics.subjectCoverage ?? 0;
  return !metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome
    && !metrics.hasGradients
    && (metrics.nearWhiteRatio ?? 0) >= 0.72
    && (metrics.letteringRowBandCount ?? 0) >= 3
    && (metrics.subjectComponentCount ?? 0) >= 65
    && (metrics.subjectComponentCount ?? Infinity) <= 350
    && coverage >= 0.06
    && coverage <= 0.35
    && (metrics.subjectFlatColorShare ?? 0) >= 0.7
    && (metrics.subjectEffectiveColorCount ?? Infinity) <= 8
    && metrics.edgeDensity >= 0.1
    && metrics.edgeDensity <= 0.35;
}

function isOpaqueBoldMultilineLettering(metrics: EmbroideryImageMetrics): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return !metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome
    && !metrics.hasGradients
    && (metrics.nearWhiteRatio ?? 0) >= 0.45
    && (metrics.letteringRowBandCount ?? 0) >= 2
    && (metrics.subjectComponentCount ?? 0) >= 8
    && (metrics.subjectComponentCount ?? Infinity) <= 48
    && (metrics.subjectCoverage ?? 0) >= 0.2
    && (metrics.subjectCoverage ?? Infinity) <= 0.55
    && (metrics.subjectTinyDetailScore ?? 1) <= 0.1
    && (metrics.subjectFlatColorShare ?? 0) >= 0.88
    && (metrics.subjectEffectiveColorCount ?? Infinity) <= 8
    && metrics.edgeDensity >= 0.08
    && metrics.edgeDensity <= 0.3
    && aspectRatio >= 0.65
    && aspectRatio <= 1.6
    && Math.max(metrics.width, metrics.height) >= 250;
}

function isOpaqueBoldMulticolorLettering(metrics: EmbroideryImageMetrics): boolean {
  const coverage = metrics.subjectCoverage ?? 0;
  return !metrics.hasTransparentBackground
    && metrics.isMostlyMonochrome === false
    && (metrics.nearWhiteRatio ?? 0) >= 0.55
    && (metrics.bakedCheckerboardScore ?? 0) < 0.1
    && coverage >= 0.3
    && coverage <= 0.5
    && (metrics.subjectComponentCount ?? 0) >= 20
    && (metrics.subjectComponentCount ?? Infinity) <= 80
    && (metrics.subjectTinyDetailScore ?? 1) <= 0.3
    && (metrics.subjectFlatColorShare ?? 0) >= 0.6
    && (metrics.subjectEffectiveColorCount ?? Infinity) <= 10
    && (metrics.chromaticForegroundRatio ?? 0) >= 0.2
    && (metrics.chromaticSolidInteriorRatio ?? 0) >= 0.65
    && (metrics.largeFlatRegionRatio ?? 0) >= 0.6
    && (metrics.gradientScore ?? 1) <= 0.55
    && metrics.edgeDensity >= 0.1
    && metrics.edgeDensity <= 0.25
    && aspectRatioForMetrics(metrics) >= 0.85
    && aspectRatioForMetrics(metrics) <= 1.2;
}

function isNearBlackWhiteOrGrey(hex: string): boolean {
  const match = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!match) return false;
  const value = match[1];
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return max - min <= 18 && (luminance <= 45 || luminance >= 210 || (luminance >= 90 && luminance <= 190));
}

function isDarkDominantColor(hex: string): boolean {
  const match = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!match) return false;
  const value = match[1];
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return 0.299 * red + 0.587 * green + 0.114 * blue <= 55;
}

function isNearWhiteDominantColor(hex: string): boolean {
  const match = hex.match(/^#?([0-9a-f]{6})$/i);
  if (!match) return false;
  const value = match[1];
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return Math.min(red, green, blue) >= 240;
}

function isSevereLowResolutionLogoSource(metrics: EmbroideryImageMetrics): boolean {
  const longestSide = Math.max(metrics.width, metrics.height);
  const format = metrics.format?.toLowerCase();
  const isJpeg = format === 'jpeg' || format === 'jpg';
  return (
    isJpeg
    && longestSide < 600
    && !metrics.hasTransparentBackground
    && metrics.tinyDetailScore >= 0.75
    && (metrics.hasGradients || metrics.estimatedColorCount > 96)
  );
}

function isLowResolutionEmbroiderySource(metrics: EmbroideryImageMetrics): boolean {
  return Math.max(metrics.width, metrics.height) < 600;
}

function isDetailedLogoLikeSource(metrics: EmbroideryImageMetrics): boolean {
  return metrics.tinyDetailScore >= 0.45 || metrics.edgeDensity > 0.2 || metrics.estimatedColorCount > 48 || metrics.hasGradients;
}

function isDetailedTransparentEmblemLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    metrics.hasTransparentBackground
    && metrics.estimatedColorCount <= 128
    && signals.dominantColorCount <= 18
    && signals.largeFlatRegionRatio >= 0.32
    && signals.gradientScore <= 0.55
    && metrics.edgeDensity >= 0.04
    && metrics.edgeDensity <= 0.28
    && metrics.connectedComponentCount <= 64
    && aspectRatio >= 0.7
    && aspectRatio <= 1.4
  );
}

function isTransparentMascotLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    metrics.hasTransparentBackground
    && metrics.hasGradients
    && metrics.estimatedColorCount <= 192
    && signals.dominantColorCount <= 10
    && signals.largeFlatRegionRatio >= 0.55
    && signals.gradientScore <= 0.62
    && metrics.edgeDensity >= 0.12
    && metrics.edgeDensity <= 0.28
    && metrics.connectedComponentCount <= 16
    && aspectRatio >= 0.7
    && aspectRatio <= 1.15
    && Math.max(metrics.width, metrics.height) >= 600
  );
}

function aspectRatioForMetrics(metrics: EmbroideryImageMetrics): number {
  return metrics.aspectRatio ?? (metrics.width / Math.max(metrics.height, 1));
}

/**
 * Recognizes flat, high-contrast wordmark / simple brand-mark artwork: filled letterforms
 * with minimal real colors, large flat regions and no gradient shading. Kept strict so
 * photo-like, illustration-heavy or line-art inputs are not promoted into logo-flat.
 */
function isFlatWordmarkLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const shapeCount = signals.textOrMarkLikeShapeCount ?? metrics.connectedComponentCount;
  return (
    !metrics.hasGradients
    && signals.gradientScore <= 0.2
    && signals.dominantColorCount <= 6
    && signals.largeFlatRegionRatio >= 0.55
    && metrics.tinyDetailScore <= 0.2
    && metrics.edgeDensity <= 0.34
    && metrics.connectedComponentCount <= 24
    && shapeCount >= 1
    && shapeCount <= 24
    && metrics.estimatedColorCount <= 96
  );
}

function isFlatChromaticPrintOnWhite(metrics: EmbroideryImageMetrics): boolean {
  return !metrics.hasTransparentBackground
    && (metrics.nearWhiteRatio ?? 0) >= 0.72
    && (metrics.subjectCoverage ?? 0) >= 0.08
    && (metrics.subjectCoverage ?? 1) <= 0.4
    && (metrics.subjectComponentCount ?? 0) >= 24
    && (metrics.subjectComponentCount ?? Infinity) <= 160
    && (metrics.subjectTinyDetailScore ?? 1) <= 0.35
    && (metrics.subjectFlatColorShare ?? 0) >= 0.62
    && (metrics.subjectEffectiveColorCount ?? Infinity) <= 20
    && (metrics.dominantColorCount ?? 0) >= 2
    && (metrics.dominantColorCount ?? Infinity) <= 5
    && (metrics.largeFlatRegionRatio ?? 0) >= 0.78
    && (metrics.gradientScore ?? 1) <= 0.12
    && (metrics.chromaticForegroundRatio ?? 0) >= 0.04
    && (metrics.chromaticSolidInteriorRatio ?? 0) >= 0.22
    && metrics.edgeDensity >= 0.06
    && metrics.edgeDensity <= 0.28;
}

function isGradientWordmarkLogo(
  metrics: EmbroideryImageMetrics,
  signals: LogoDetectionSignals,
): boolean {
  const shapeCount = signals.textOrMarkLikeShapeCount ?? metrics.connectedComponentCount;
  const aspectRatio = aspectRatioForMetrics(metrics);
  return (
    metrics.hasTransparentBackground
    && metrics.hasGradients
    && metrics.estimatedColorCount <= 64
    && signals.dominantColorCount <= 6
    && signals.largeFlatRegionRatio >= 0.48
    && signals.gradientScore <= 0.7
    && metrics.tinyDetailScore <= 0.8
    && metrics.edgeDensity >= 0.05
    && metrics.edgeDensity <= 0.2
    && metrics.connectedComponentCount >= 2
    && metrics.connectedComponentCount <= 24
    && shapeCount >= 2
    && shapeCount <= 24
    && aspectRatio >= 2.5
    && aspectRatio <= 6
  );
}

function countSeparatedForegroundBands(mask: Uint8Array, width: number, height: number): number {
  const minRowPixels = Math.max(6, Math.round(width * 0.04));
  const minBandHeight = Math.max(7, Math.round(height * 0.025));
  const splitGap = Math.max(4, Math.round(height * 0.018));
  const rowCounts = new Uint16Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rowCounts[y] += mask[y * width + x];
  }

  let bands = 0;
  let start = -1;
  let last = -1;
  const addBand = () => {
    if (start < 0 || last - start + 1 < minBandHeight) return;
    let occupiedColumns = 0;
    for (let x = 0; x < width; x++) {
      for (let y = start; y <= last; y++) {
        if (!mask[y * width + x]) continue;
        occupiedColumns++;
        break;
      }
    }
    if (occupiedColumns >= width * 0.45) bands++;
  };

  for (let y = 0; y < height; y++) {
    if (rowCounts[y] < minRowPixels) continue;
    if (start < 0) start = y;
    else if (y - last > splitGap) {
      addBand();
      start = y;
    }
    last = y;
  }
  addBand();
  return bands;
}

async function computeEmbroideryMetrics(imageBuffer: Buffer): Promise<EmbroideryImageMetrics> {
  const image = sharp(imageBuffer, { failOn: 'none' }).rotate();
  const metadata = await image.metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const format = metadata.format;

  if (width <= 0 || height <= 0) {
    throw new Error('Could not read image dimensions');
  }

  const hasAlpha = Boolean(metadata.hasAlpha);
  const { data, info } = await image
    .resize({
      width: SAMPLE_MAX_DIMENSION,
      height: SAMPLE_MAX_DIMENSION,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (hasAlpha) removeNoisyTranslucentFringe(data);

  const sampleWidth = info.width;
  const sampleHeight = info.height;
  const pixelCount = sampleWidth * sampleHeight;

  const gray = new Uint8Array(pixelCount);
  const darkMask = new Uint8Array(pixelCount);
  const chromaticMask = new Uint8Array(pixelCount);

  let transparentCount = 0;
  let validPixels = 0;
  let nearWhiteCount = 0;
  let lowSatCount = 0;
  let chromaticForegroundCount = 0;

  const quantizedColorCounts = new Map<number, number>();
  const coarseColorCounts = new Map<number, number>();
  const colorCounts = new Map<string, number>();

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];

    if (a < ALPHA_OPAQUE_THRESHOLD) {
      transparentCount++;
    }

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = Math.round(lum);

    if (a < MIN_OPAQUE_ALPHA) {
      continue;
    }

    validPixels++;

    const maxChannel = Math.max(r, g, b);
    const minChannel = Math.min(r, g, b);
    const saturation = maxChannel > 0 ? (maxChannel - minChannel) / maxChannel : 0;
    if (maxChannel - minChannel >= 80 && minChannel <= 180) {
      chromaticMask[i] = 1;
      chromaticForegroundCount++;
    }
    if (saturation < 0.12) {
      lowSatCount++;
    }

    if (lum >= 242 && saturation <= 0.08) {
      nearWhiteCount++;
    }

    if (lum < 110) {
      darkMask[i] = 1;
    }

    const qr = Math.floor(r / COLOR_QUANT_STEP);
    const qg = Math.floor(g / COLOR_QUANT_STEP);
    const qb = Math.floor(b / COLOR_QUANT_STEP);
    const key = (qr << 8) | (qg << 4) | qb;
    quantizedColorCounts.set(key, (quantizedColorCounts.get(key) ?? 0) + 1);

    const cr = Math.floor(r / COARSE_COLOR_QUANT_STEP);
    const cg = Math.floor(g / COARSE_COLOR_QUANT_STEP);
    const cb = Math.floor(b / COARSE_COLOR_QUANT_STEP);
    const coarseKey = (cr << 8) | (cg << 4) | cb;
    coarseColorCounts.set(coarseKey, (coarseColorCounts.get(coarseKey) ?? 0) + 1);

    const colorKey = `${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
    colorCounts.set(colorKey, (colorCounts.get(colorKey) ?? 0) + 1);
  }

  const edgeDensity = computeEdgeDensity(gray, sampleWidth, sampleHeight);
  let chromaticSolidInteriorCount = 0;
  for (let y = 1; y < sampleHeight - 1; y++) {
    for (let x = 1; x < sampleWidth - 1; x++) {
      const index = y * sampleWidth + x;
      if (!chromaticMask[index]) continue;
      let surrounded = true;
      for (let dy = -1; dy <= 1 && surrounded; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!chromaticMask[index + dy * sampleWidth + dx]) {
            surrounded = false;
            break;
          }
        }
      }
      if (surrounded) chromaticSolidInteriorCount++;
    }
  }
  const connectedComponentCount = countConnectedComponents(darkMask, sampleWidth, sampleHeight);
  const tinyDetailScore = computeTinyDetailScore(darkMask, sampleWidth, sampleHeight);
  const bakedCheckerboardScore = computeBakedCheckerboardScore(gray, sampleWidth, sampleHeight);

  const estimatedColorCount = Math.max(1, quantizedColorCounts.size);
  const dominantColors = Array.from(colorCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_DOMINANT_COLORS)
    .map(([hex]) => `#${hex}`);
  const coarseShares = Array.from(coarseColorCounts.values())
    .sort((a, b) => b - a)
    .map((count) => count / Math.max(1, validPixels));
  const dominantColorCount = coarseShares.filter((share) => share >= DOMINANT_COLOR_MIN_SHARE).length;
  const largeFlatRegionRatio = coarseShares.slice(0, 2).reduce((sum, share) => sum + share, 0);

  const isMostlyMonochrome = validPixels > 0 ? lowSatCount / validPixels >= 0.85 : true;
  const nearWhiteRatio = validPixels > 0 ? nearWhiteCount / validPixels : 0;
  const hasTransparentBackground = hasAlpha && pixelCount > 0 && transparentCount / pixelCount >= 0.08;
  let letteringRowBandCount: number | undefined;
  let subjectComponentCount: number | undefined;
  if (hasTransparentBackground) {
    const foreground = new Uint8Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      if (data[i * 4 + 3] >= MIN_OPAQUE_ALPHA) foreground[i] = 1;
    }
    letteringRowBandCount = countSeparatedForegroundBands(foreground, sampleWidth, sampleHeight);
    subjectComponentCount = countConnectedComponents(foreground, sampleWidth, sampleHeight);
  }

  // White paper and subtle JPEG/PNG background noise should not turn a small,
  // flat illustration into a "photo". Reuse the trace's edge-connected white
  // background rule; enclosed cream petals remain foreground because their
  // blue channel falls below the background threshold.
  let subjectCoverage: number | undefined;
  let subjectTinyDetailScore: number | undefined;
  let subjectFlatColorShare: number | undefined;
  let subjectEffectiveColorCount: number | undefined;
  if (!hasTransparentBackground && nearWhiteRatio >= 0.55) {
    const rgb = new Uint8Array(pixelCount * 3);
    for (let i = 0; i < pixelCount; i++) {
      rgb.set(data.subarray(i * 4, i * 4 + 3), i * 3);
    }
    const background = detectEdgeBackground(rgb, sampleWidth, sampleHeight);
    const subject = new Uint8Array(pixelCount);
    const subjectColors = new Map<number, number>();
    let subjectPixels = 0;
    for (let i = 0; i < pixelCount; i++) {
      if (background[i] || data[i * 4 + 3] < MIN_OPAQUE_ALPHA) continue;
      subject[i] = 1;
      subjectPixels++;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const key = (Math.floor(r / COARSE_COLOR_QUANT_STEP) << 8)
        | (Math.floor(g / COARSE_COLOR_QUANT_STEP) << 4)
        | Math.floor(b / COARSE_COLOR_QUANT_STEP);
      subjectColors.set(key, (subjectColors.get(key) ?? 0) + 1);
    }
    const shares = [...subjectColors.values()].sort((a, b) => b - a);
    subjectCoverage = subjectPixels / pixelCount;
    subjectComponentCount = countConnectedComponents(subject, sampleWidth, sampleHeight);
    subjectTinyDetailScore = computeTinyDetailScore(subject, sampleWidth, sampleHeight);
    subjectFlatColorShare = shares.slice(0, 4).reduce((sum, count) => sum + count, 0) / Math.max(1, subjectPixels);
    subjectEffectiveColorCount = shares.filter(count => count / Math.max(1, subjectPixels) >= DOMINANT_COLOR_MIN_SHARE).length;
    letteringRowBandCount = countSeparatedForegroundBands(subject, sampleWidth, sampleHeight);
  }

  const chromaticForegroundRatio = chromaticForegroundCount / Math.max(1, pixelCount);
  const chromaticSolidInteriorRatio = chromaticSolidInteriorCount / Math.max(1, chromaticForegroundCount);
  const thinChromaticInk = nearWhiteRatio >= 0.7
    && chromaticForegroundRatio >= 0.015
    && chromaticForegroundRatio <= 0.25
    && chromaticSolidInteriorRatio <= 0.08
    && edgeDensity >= 0.03;
  const hasGradients = estimatedColorCount > 24 && !isMostlyMonochrome && !thinChromaticInk;
  const gradientScore = computeGradientScore(coarseShares);
  const aspectRatio = width / Math.max(height, 1);
  const textOrMarkLikeShapeCount = connectedComponentCount <= 24 ? connectedComponentCount : 0;

  return {
    width,
    height,
    format,
    hasAlpha,
    hasTransparentBackground,
    estimatedColorCount,
    dominantColors,
    hasGradients,
    isMostlyMonochrome,
    edgeDensity,
    tinyDetailScore,
    connectedComponentCount,
    dominantColorCount,
    largeFlatRegionRatio: roundTo(largeFlatRegionRatio, 4),
    gradientScore: roundTo(gradientScore, 4),
    textOrMarkLikeShapeCount,
    aspectRatio: roundTo(aspectRatio, 4),
    nearWhiteRatio: roundTo(nearWhiteRatio, 4),
    chromaticForegroundRatio: roundTo(chromaticForegroundRatio, 4),
    chromaticSolidInteriorRatio: roundTo(chromaticSolidInteriorRatio, 4),
    bakedCheckerboardScore: roundTo(bakedCheckerboardScore, 4),
    subjectCoverage,
    subjectComponentCount,
    subjectTinyDetailScore,
    subjectFlatColorShare,
    subjectEffectiveColorCount,
    letteringRowBandCount,
    ...(format === 'svg' ? { vectorOpenStrokePathCount: countOpenUnfilledSvgStrokes(imageBuffer) } : {}),
  };
}

function countOpenUnfilledSvgStrokes(imageBuffer: Buffer): number {
  const svg = imageBuffer.toString('utf8');
  const elements = svg.matchAll(/<(path|polyline|line)\b([^>]*)>/gi);
  let count = 0;

  for (const [, tagName, rawAttributes] of elements) {
    const attributes = new Map<string, string>();
    for (const [, name, quotedValue, unquotedValue] of rawAttributes.matchAll(
      /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    )) {
      attributes.set(name.toLowerCase(), quotedValue ?? unquotedValue ?? '');
    }
    const style = attributes.get('style') ?? '';
    const styleValue = (property: string) =>
      style.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'i'))?.[1]?.trim();
    const stroke = attributes.get('stroke') ?? styleValue('stroke');
    const fill = attributes.get('fill') ?? styleValue('fill');
    const tag = tagName.toLowerCase();
    const pathData = attributes.get('d') ?? '';
    const isOpenPath = tag !== 'path' || !/\bz\s*$/i.test(pathData);
    const isUnfilled = tag === 'line' || fill?.toLowerCase() === 'none';

    if (stroke && stroke.toLowerCase() !== 'none' && isUnfilled && isOpenPath) count++;
  }

  return count;
}

function buildLogoDetectionSignals(metrics: EmbroideryImageMetrics): LogoDetectionSignals {
  return {
    hasTransparentBackground: metrics.hasTransparentBackground,
    dominantColorCount: metrics.dominantColorCount ?? Math.min(metrics.estimatedColorCount, Math.max(1, metrics.dominantColors.length)),
    edgeDensity: metrics.edgeDensity,
    largeFlatRegionRatio: metrics.largeFlatRegionRatio ?? (metrics.hasTransparentBackground ? 0.45 : 0.2),
    gradientScore: metrics.gradientScore ?? (metrics.hasGradients ? 0.7 : 0.15),
    textOrMarkLikeShapeCount: metrics.textOrMarkLikeShapeCount ?? Math.min(metrics.connectedComponentCount, 12),
    aspectRatio: metrics.aspectRatio ?? (metrics.width / Math.max(metrics.height, 1)),
  };
}

function isPhotoLikeArtwork(metrics: EmbroideryImageMetrics, signals: LogoDetectionSignals): boolean {
  return (
    metrics.estimatedColorCount > 160
    || signals.dominantColorCount >= 12
    || (!metrics.hasTransparentBackground && signals.gradientScore >= 0.6)
    || (!metrics.hasTransparentBackground && metrics.tinyDetailScore >= 0.92)
  );
}

function computeStitchabilityScore(
  metrics: EmbroideryImageMetrics,
  pipeline: EmbroideryPipelineRecommendation,
): number {
  let score = 95;

  score -= Math.min(35, Math.max(0, metrics.estimatedColorCount - 10) * 0.9);
  score -= Math.min(30, metrics.tinyDetailScore * 35);
  score -= metrics.hasGradients ? 12 : 0;
  score -= pipeline === 'manual-review' ? 15 : 0;
  if (isLowResolutionEmbroiderySource(metrics) && isDetailedLogoLikeSource(metrics)) {
    score -= 18;
  }
  if (isSevereLowResolutionLogoSource(metrics)) {
    score -= 20;
  }

  return clamp(Math.round(score), 0, 100);
}

function computeRecommendedMinWidthMm(
  metrics: EmbroideryImageMetrics,
  pipeline: EmbroideryPipelineRecommendation,
): number {
  let minWidth = 70;

  minWidth += Math.min(40, Math.max(0, metrics.estimatedColorCount - 12) * 0.8);
  minWidth += Math.min(50, metrics.tinyDetailScore * 55);
  minWidth += metrics.hasGradients ? 20 : 0;
  if (isLowResolutionEmbroiderySource(metrics) && isDetailedLogoLikeSource(metrics)) minWidth += 35;
  if (pipeline === 'manual-review') minWidth += 25;
  if (pipeline === 'line-running') minWidth -= 10;

  return clamp(Math.round(minWidth), 45, 220);
}

function buildWarnings(
  metrics: EmbroideryImageMetrics,
  pipeline: EmbroideryPipelineRecommendation,
  score: number,
): string[] {
  const warnings: string[] = [];
  const longestSide = Math.max(metrics.width, metrics.height);
  const format = metrics.format?.toLowerCase();
  const isJpeg = format === 'jpeg' || format === 'jpg';

  if (hasBakedCheckerboardBackground(metrics)) {
    warnings.push('This image appears to contain a baked checkerboard or plaid background. Use a truly transparent PNG or place the artwork on a solid white background.');
  }

  if (isSevereLowResolutionLogoSource(metrics)) {
    warnings.push('This looks like a low-resolution JPEG logo/mascot. Use a PNG or SVG logo at least 1000 px wide for cleaner embroidery.');
  } else if (isLowResolutionEmbroiderySource(metrics) && isDetailedLogoLikeSource(metrics)) {
    warnings.push('Source image is below the recommended embroidery resolution. Detailed logos work best at 1000 px wide or larger.');
  }

  if (isJpeg && longestSide < 1000 && isDetailedLogoLikeSource(metrics)) {
    warnings.push('JPEG compression artifacts may become blotchy stitch regions. Prefer SVG or transparent PNG for logos.');
  }

  if (isOverDetailedTransparentRender(metrics, buildLogoDetectionSignals(metrics))) {
    warnings.push('This rendered transparent character has too much hair/shadow texture for automatic PES export. Use a simplified embroidery-ready image or manual digitizing.');
  }

  if (metrics.tinyDetailScore > 0.45) {
    warnings.push('Many tiny regions were detected and may be merged or removed during digitizing.');
  }
  if (metrics.hasGradients) {
    warnings.push('Image contains gradients; thread colors will be simplified into larger stitchable regions.');
  }
  if (metrics.estimatedColorCount > 24 && !isThinChromaticLineArt(metrics)) {
    warnings.push('High color count detected; reducing thread colors is recommended for cleaner stitching.');
  }
  if (metrics.edgeDensity > 0.2) {
    warnings.push('Dense edge detail detected; increase design size to avoid stitch crowding.');
  }
  if (pipeline === 'manual-review') {
    warnings.push('Complex source detected; manual cleanup is recommended before final export.');
  }
  if (score < 60) {
    warnings.push('Low stitchability score; consider simplifying artwork or increasing output size.');
  }

  return warnings;
}

function computeBakedCheckerboardScore(gray: Uint8Array, width: number, height: number): number {
  if (width < 24 || height < 24) return 0;

  let strongestScore = 0;
  const maxLag = Math.min(24, Math.floor(Math.min(width, height) / 4));

  for (let lag = 4; lag <= maxLag; lag++) {
    const horizontal = computeAlternatingRepeatRatio(gray, width, height, lag, true);
    const vertical = computeAlternatingRepeatRatio(gray, width, height, lag, false);
    strongestScore = Math.max(strongestScore, Math.min(horizontal, vertical));
  }

  return strongestScore;
}

function computeAlternatingRepeatRatio(
  gray: Uint8Array,
  width: number,
  height: number,
  lag: number,
  horizontal: boolean,
): number {
  const maxX = horizontal ? width - lag * 2 : width;
  const maxY = horizontal ? height : height - lag * 2;
  let alternatingRepeats = 0;
  let eligibleSamples = 0;

  for (let y = 0; y < maxY; y++) {
    for (let x = 0; x < maxX; x++) {
      const firstIndex = y * width + x;
      const secondIndex = horizontal ? firstIndex + lag : firstIndex + lag * width;
      const thirdIndex = horizontal ? firstIndex + lag * 2 : firstIndex + lag * 2 * width;
      const first = gray[firstIndex];
      const second = gray[secondIndex];
      const third = gray[thirdIndex];

      eligibleSamples++;
      if (Math.abs(first - third) <= 12 && Math.abs(first - second) >= 24) {
        alternatingRepeats++;
      }
    }
  }

  return eligibleSamples > 0 ? alternatingRepeats / eligibleSamples : 0;
}

function computeEdgeDensity(gray: Uint8Array, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;

  let edges = 0;
  let samples = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const gx =
        -gray[(y - 1) * width + (x - 1)] + gray[(y - 1) * width + (x + 1)]
        - 2 * gray[y * width + (x - 1)] + 2 * gray[y * width + (x + 1)]
        - gray[(y + 1) * width + (x - 1)] + gray[(y + 1) * width + (x + 1)];
      const gy =
        gray[(y - 1) * width + (x - 1)] + 2 * gray[(y - 1) * width + x] + gray[(y - 1) * width + (x + 1)]
        - gray[(y + 1) * width + (x - 1)] - 2 * gray[(y + 1) * width + x] - gray[(y + 1) * width + (x + 1)];
      const mag = Math.abs(gx) + Math.abs(gy);
      if (mag > 130) edges++;
      samples++;
    }
  }

  if (samples === 0) return 0;
  return edges / samples;
}

function computeGradientScore(coarseShares: number[]): number {
  if (coarseShares.length === 0) return 0;
  const concentratedShare = coarseShares.slice(0, 2).reduce((sum, share) => sum + share, 0);
  const spreadPenalty = Math.max(0, 0.72 - concentratedShare) * 1.4;
  const extraColorPenalty = Math.max(0, coarseShares.filter((share) => share >= DOMINANT_COLOR_MIN_SHARE).length - 4) * 0.08;
  return clamp((1 - concentratedShare) * 0.45 + spreadPenalty + extraColorPenalty, 0, 1);
}

function computeTinyDetailScore(mask: Uint8Array, width: number, height: number): number {
  const visited = new Uint8Array(mask.length);
  const tinyMaxPixels = Math.max(6, Math.round((width * height) * 0.0015));
  const significantMinPixels = Math.max(20, Math.round((width * height) * 0.003));

  let tinyCount = 0;
  let significantCount = 0;

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || visited[i]) continue;
    const size = floodFill(mask, visited, width, height, i);
    if (size <= tinyMaxPixels) tinyCount++;
    if (size >= significantMinPixels) significantCount++;
  }

  if (tinyCount === 0) return 0;
  return clamp(tinyCount / Math.max(1, tinyCount + significantCount), 0, 1);
}

function countConnectedComponents(mask: Uint8Array, width: number, height: number): number {
  const visited = new Uint8Array(mask.length);
  let count = 0;

  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || visited[i]) continue;
    floodFill(mask, visited, width, height, i);
    count++;
  }

  return count;
}

function floodFill(mask: Uint8Array, visited: Uint8Array, width: number, height: number, start: number): number {
  const queue = [start];
  visited[start] = 1;
  let size = 0;

  while (queue.length > 0) {
    const idx = queue.pop() as number;
    size++;

    const x = idx % width;
    const y = (idx - x) / width;

    const neighbors = [
      x > 0 ? idx - 1 : -1,
      x < width - 1 ? idx + 1 : -1,
      y > 0 ? idx - width : -1,
      y < height - 1 ? idx + width : -1,
    ];

    for (const n of neighbors) {
      if (n < 0 || visited[n] || !mask[n]) continue;
      visited[n] = 1;
      queue.push(n);
    }
  }

  return size;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
