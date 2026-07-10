export interface FillSafetyOptions {
  maxEstimatedFillStitchesPerObject?: number;
  maxEstimatedFillStitchesTotal?: number;
  minFillSpacingMm?: number;
  largeFillAreaMm2?: number;
  backgroundLikeAreaRatio?: number;
  reviewLightBackgroundFills?: boolean;
}

export interface FillSafetyDecision {
  allowed: boolean;
  adjustedSpacingMm?: number;
  shouldSkip?: boolean;
  shouldReview?: boolean;
  warnings: string[];
  estimatedStitches: number;
}

export interface FillSafetyInput {
  areaMm2: number;
  fillSpacingMm: number;
  maxFillStitchLengthMm: number;
  designAreaMm2?: number;
  colorHex?: string;
  currentTotalEstimatedStitches?: number;
}

const DEFAULT_OPTIONS: Required<FillSafetyOptions> = {
  maxEstimatedFillStitchesPerObject: 25000,
  maxEstimatedFillStitchesTotal: 75000,
  minFillSpacingMm: 0.6,
  largeFillAreaMm2: 2500,
  backgroundLikeAreaRatio: 0.85,
  reviewLightBackgroundFills: true,
};

const CONSERVATIVE_ESTIMATE_MULTIPLIER = 3.5;
const LIGHT_COLOR_AREA_RATIO = 0.5;

export function evaluateFillSafety(
  input: FillSafetyInput,
  options: FillSafetyOptions = {},
): FillSafetyDecision {
  const cfg = { ...DEFAULT_OPTIONS, ...options };
  const warnings: string[] = [];
  const startSpacing = Math.max(input.fillSpacingMm, cfg.minFillSpacingMm);
  const rawEstimatedStitches = estimateFillStitches(input.areaMm2, input.fillSpacingMm, input.maxFillStitchLengthMm);
  let estimatedStitches = rawEstimatedStitches;
  let adjustedSpacingMm = startSpacing;

  if (estimatedStitches > cfg.maxEstimatedFillStitchesPerObject) {
    adjustedSpacingMm = solveSpacingForTarget(
      input.areaMm2,
      input.maxFillStitchLengthMm,
      cfg.maxEstimatedFillStitchesPerObject,
      adjustedSpacingMm,
    );
    estimatedStitches = estimateFillStitches(input.areaMm2, adjustedSpacingMm, input.maxFillStitchLengthMm);
    warnings.push(`Fill safety increased fill spacing to ${adjustedSpacingMm.toFixed(2)} mm.`);
  }

  const currentTotal = input.currentTotalEstimatedStitches ?? 0;
  const remainingBudget = Math.max(1, cfg.maxEstimatedFillStitchesTotal - currentTotal);
  if (estimatedStitches > remainingBudget) {
    adjustedSpacingMm = solveSpacingForTarget(
      input.areaMm2,
      input.maxFillStitchLengthMm,
      remainingBudget,
      adjustedSpacingMm,
    );
    estimatedStitches = estimateFillStitches(input.areaMm2, adjustedSpacingMm, input.maxFillStitchLengthMm);
    warnings.push(`Fill safety widened spacing again to respect the total fill budget.`);
  }

  const areaRatio = input.designAreaMm2 && input.designAreaMm2 > 0
    ? input.areaMm2 / input.designAreaMm2
    : 0;
  const hugeArea = input.areaMm2 >= cfg.largeFillAreaMm2;
  const likelyBackground = areaRatio >= cfg.backgroundLikeAreaRatio
    || (cfg.reviewLightBackgroundFills && hugeArea && areaRatio >= LIGHT_COLOR_AREA_RATIO && isLightColor(input.colorHex));

  const shouldReview = likelyBackground;
  if (shouldReview) {
    warnings.push(`Large fill looks like a possible background (${Math.round(areaRatio * 100)}% of design area).`);
  }

  return {
    allowed: !shouldReview,
    adjustedSpacingMm,
    shouldReview,
    warnings,
    estimatedStitches: rawEstimatedStitches,
  };
}

export function estimateFillStitches(
  areaMm2: number,
  fillSpacingMm: number,
  maxFillStitchLengthMm: number,
): number {
  const spacing = Math.max(0.05, fillSpacingMm);
  const maxLen = Math.max(0.1, maxFillStitchLengthMm);
  return Math.max(1, Math.round((Math.max(0, areaMm2) / (spacing * maxLen)) * CONSERVATIVE_ESTIMATE_MULTIPLIER));
}

function solveSpacingForTarget(
  areaMm2: number,
  maxFillStitchLengthMm: number,
  targetStitches: number,
  minimumSpacingMm: number,
): number {
  const target = Math.max(1, targetStitches);
  const maxLen = Math.max(0.1, maxFillStitchLengthMm);
  const rawSpacing = (Math.max(0, areaMm2) * CONSERVATIVE_ESTIMATE_MULTIPLIER) / (target * maxLen);
  return roundTo(Math.max(minimumSpacingMm, rawSpacing), 3);
}

function isLightColor(colorHex?: string): boolean {
  if (!colorHex || !/^#[0-9a-f]{6}$/i.test(colorHex)) return false;
  const r = Number.parseInt(colorHex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(colorHex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(colorHex.slice(5, 7), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance >= 0.72;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
