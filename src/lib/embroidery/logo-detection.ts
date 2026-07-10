export interface LogoDetectionSignals {
  hasTransparentBackground: boolean;
  dominantColorCount: number;
  edgeDensity: number;
  largeFlatRegionRatio: number;
  gradientScore: number;
  textOrMarkLikeShapeCount?: number;
  aspectRatio: number;
}

export interface LogoDetectionResult {
  isLogoLike: boolean;
  confidence: number;
  reasons: string[];
  warnings: string[];
}

export function detectLogoLikeSignals(signals: LogoDetectionSignals): LogoDetectionResult {
  const reasons: string[] = [];
  const warnings: string[] = [];
  let score = 0;

  if (signals.hasTransparentBackground) {
    score += 0.24;
    reasons.push('transparent background');
  }

  if (signals.dominantColorCount <= 4) {
    score += 0.24;
    reasons.push('few dominant colors');
  } else if (signals.dominantColorCount <= 8) {
    score += 0.12;
  } else if (signals.dominantColorCount <= 16 && signals.largeFlatRegionRatio >= 0.4 && signals.gradientScore <= 0.3) {
    score += 0.14;
    reasons.push('anti-aliased low-color palette');
  } else if (signals.dominantColorCount >= 18) {
    score -= 0.18;
    reasons.push('too many dominant colors');
  }

  if (signals.largeFlatRegionRatio >= 0.55) {
    score += 0.22;
    reasons.push('large flat regions');
  } else if (signals.largeFlatRegionRatio >= 0.38) {
    score += 0.1;
  } else if (signals.largeFlatRegionRatio < 0.2) {
    score -= 0.28;
    reasons.push('insufficient filled regions');
  }

  if (signals.gradientScore <= 0.18) {
    score += 0.18;
    reasons.push('limited shading transitions');
  } else if (signals.gradientScore <= 0.3) {
    score += 0.08;
    warnings.push('anti-aliased edges may inflate the apparent color count');
  } else if (signals.gradientScore >= 0.6) {
    score -= 0.28;
    reasons.push('gradient-heavy shading');
  }

  const compactShapeCount = signals.textOrMarkLikeShapeCount ?? 0;
  if (compactShapeCount >= 1 && compactShapeCount <= 12) {
    score += 0.12;
    reasons.push('compact mark/text components');
  }

  if (signals.aspectRatio >= 1.4 && signals.aspectRatio <= 4.5) {
    score += 0.08;
    reasons.push('wordmark-like aspect ratio');
  }

  if (signals.edgeDensity >= 0.06 && signals.edgeDensity <= 0.34) {
    score += 0.06;
  } else if (signals.edgeDensity > 0.42 && signals.largeFlatRegionRatio < 0.28) {
    score -= 0.08;
  }

  const confidence = clamp(score, 0, 1);
  const isLogoLike = confidence >= 0.55 && signals.largeFlatRegionRatio >= 0.22 && signals.gradientScore < 0.65;

  return {
    isLogoLike,
    confidence,
    reasons,
    warnings,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}