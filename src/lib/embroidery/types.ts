export type EmbroideryImageType = 'logo' | 'line-art' | 'illustration' | 'photo';

export type EmbroideryPipelineRecommendation =
  | 'logo-fill'
  | 'lettering-graphics'
  | 'line-running'
  | 'patch-simplified'
  | 'manual-review';

export interface EmbroideryAnalysis {
  detectedType: EmbroideryImageType;
  recommendedPipeline: EmbroideryPipelineRecommendation;
  /** Use lettering-safe fill routing for a separated, multi-line composition. */
  recommendedLetteringGraphics?: boolean;
  /** Rule-based routing score for diagnostics; this is not a calibrated probability. */
  confidence: number;
  /**
   * Short machine-readable reason for the chosen pipeline (diagnostic only).
   * e.g. 'flat-wordmark-logo', 'logo-signals', 'line-art-signals', 'complex-source'.
   */
  classificationReason?: string;
  image: {
    width: number;
    height: number;
    format?: string;
    hasAlpha: boolean;
    hasTransparentBackground: boolean;
  };
  color: {
    estimatedColorCount: number;
    dominantColors: string[];
    hasGradients: boolean;
    isMostlyMonochrome: boolean;
  };
  geometry: {
    edgeDensity: number;
    tinyDetailScore: number;
    connectedComponentCount?: number;
  };
  stitchability: {
    score: number;
    recommendedMinWidthMm: number;
    warnings: string[];
  };
}

export interface EmbroideryImageMetrics {
  width: number;
  height: number;
  format?: string;
  hasAlpha: boolean;
  hasTransparentBackground: boolean;
  estimatedColorCount: number;
  dominantColors: string[];
  hasGradients: boolean;
  isMostlyMonochrome: boolean;
  edgeDensity: number;
  tinyDetailScore: number;
  connectedComponentCount: number;
  dominantColorCount?: number;
  largeFlatRegionRatio?: number;
  gradientScore?: number;
  textOrMarkLikeShapeCount?: number;
  aspectRatio?: number;
  nearWhiteRatio?: number;
  chromaticForegroundRatio?: number;
  chromaticSolidInteriorRatio?: number;
  bakedCheckerboardScore?: number;
  /** Foreground after removing edge-connected near-white paper/background. */
  subjectCoverage?: number;
  subjectComponentCount?: number;
  subjectTinyDetailScore?: number;
  subjectFlatColorShare?: number;
  subjectEffectiveColorCount?: number;
  /** Count of broad, vertically separated foreground rows at analysis resolution. */
  letteringRowBandCount?: number;
  /** SVG paths drawn as open, unfilled strokes, when the source is an SVG. */
  vectorOpenStrokePathCount?: number;
}
