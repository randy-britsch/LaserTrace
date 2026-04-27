/**
 * Image quality analysis and conservative enhancement before vector tracing.
 *
 * Upscaling cannot create missing detail, but low-resolution sources often
 * trace better when Potrace receives more pixels around small edges.
 */

import sharp from 'sharp';
import type { ImageQualityLevel, ImageQualityReport } from '../types';

interface QualityMetrics {
  width: number;
  height: number;
  contrastScore: number;
  sharpnessScore: number;
  edgeDensity: number;
  score: number;
  level: ImageQualityLevel;
  reasons: string[];
  recommendedScale: number;
}

export interface ImageEnhancementResult {
  buffer: Buffer;
  quality: ImageQualityReport;
}

const SAMPLE_MAX_DIMENSION = 512;
const TARGET_MIN_DIMENSION = 384;
const TARGET_PIXEL_AREA = TARGET_MIN_DIMENSION * TARGET_MIN_DIMENSION;
const MAX_UPSCALE_FACTOR = 4;
const MAX_UPSCALED_DIMENSION = 1600;
const UPSCALE_EPSILON = 0.05;

export async function analyzeAndEnhanceImage(
  imageBuffer: Buffer,
  traceType: string = 'brightness',
): Promise<ImageEnhancementResult> {
  const metrics = await analyzeImageQuality(imageBuffer);
  const upscaleFactor = metrics.recommendedScale;
  // Deep relief traces tonal gradients — upscaling adds interpolation
  // artifacts that get traced as false concentric rings between layers.
  const shouldUpscale = traceType !== 'deep_relief' && upscaleFactor > 1 + UPSCALE_EPSILON;

  if (!shouldUpscale) {
    return {
      buffer: imageBuffer,
      quality: buildQualityReport(metrics, false, 1, metrics.width, metrics.height),
    };
  }

  const effectiveWidth = Math.max(1, Math.round(metrics.width * upscaleFactor));
  const effectiveHeight = Math.max(1, Math.round(metrics.height * upscaleFactor));
  const upscaledBuffer = await sharp(imageBuffer)
    .rotate()
    .resize(effectiveWidth, effectiveHeight, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    })
    .sharpen({ sigma: 0.8 })
    .png()
    .toBuffer();

  return {
    buffer: upscaledBuffer,
    quality: buildQualityReport(metrics, true, upscaleFactor, effectiveWidth, effectiveHeight),
  };
}

async function analyzeImageQuality(imageBuffer: Buffer): Promise<QualityMetrics> {
  const source = sharp(imageBuffer, { failOn: 'none' }).rotate();
  const metadata = await source.metadata();
  const width = metadata.width || 0;
  const height = metadata.height || 0;

  if (width <= 0 || height <= 0) {
    throw new Error('Could not read image dimensions');
  }

  const { data, info } = await sharp(imageBuffer, { failOn: 'none' })
    .rotate()
    .grayscale()
    .removeAlpha()
    .resize({
      width: SAMPLE_MAX_DIMENSION,
      height: SAMPLE_MAX_DIMENSION,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = new Uint8Array(data);
  const contrastScore = computeContrastScore(pixels);
  const { sharpnessScore, edgeDensity } = computeEdgeMetrics(pixels, info.width, info.height);
  const resolutionScore = computeResolutionScore(width, height);
  const detailScore = Math.min(100, Math.round((edgeDensity / 0.08) * 100));
  const score = Math.round(
    resolutionScore * 0.45 +
    contrastScore * 0.2 +
    sharpnessScore * 0.2 +
    detailScore * 0.15,
  );
  const level = getQualityLevel(score);
  const reasons = buildReasons(width, height, contrastScore, sharpnessScore, edgeDensity);
  const recommendedScale = computeRecommendedScale(width, height);

  return {
    width,
    height,
    contrastScore,
    sharpnessScore,
    edgeDensity,
    score,
    level,
    reasons,
    recommendedScale,
  };
}

function computeContrastScore(pixels: Uint8Array): number {
  if (pixels.length === 0) return 0;

  let sum = 0;
  for (let i = 0; i < pixels.length; i++) {
    sum += pixels[i];
  }

  const mean = sum / pixels.length;
  let variance = 0;
  for (let i = 0; i < pixels.length; i++) {
    const delta = pixels[i] - mean;
    variance += delta * delta;
  }

  const standardDeviation = Math.sqrt(variance / pixels.length);
  return clamp(Math.round((standardDeviation / 64) * 100), 0, 100);
}

function computeEdgeMetrics(
  pixels: Uint8Array,
  width: number,
  height: number,
): { sharpnessScore: number; edgeDensity: number } {
  if (width < 3 || height < 3) {
    return { sharpnessScore: 0, edgeDensity: 0 };
  }

  let laplacianEnergy = 0;
  let edgeCount = 0;
  let samples = 0;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const center = pixels[idx];
      const left = pixels[idx - 1];
      const right = pixels[idx + 1];
      const up = pixels[idx - width];
      const down = pixels[idx + width];
      const laplacian = Math.abs(left + right + up + down - center * 4);
      const gradient = Math.abs(right - left) + Math.abs(down - up);

      laplacianEnergy += laplacian * laplacian;
      if (gradient > 48) {
        edgeCount++;
      }
      samples++;
    }
  }

  const laplacianVariance = laplacianEnergy / samples;
  const sharpnessScore = clamp(Math.round((laplacianVariance / 650) * 100), 0, 100);
  const edgeDensity = samples === 0 ? 0 : edgeCount / samples;

  return { sharpnessScore, edgeDensity };
}

function computeResolutionScore(width: number, height: number): number {
  const minDimensionScore = Math.min(1, Math.min(width, height) / TARGET_MIN_DIMENSION);
  const areaScore = Math.min(1, (width * height) / TARGET_PIXEL_AREA);
  return Math.round(Math.min(minDimensionScore, areaScore) * 100);
}

function computeRecommendedScale(width: number, height: number): number {
  const minDimension = Math.min(width, height);
  const maxDimension = Math.max(width, height);
  const area = width * height;
  const minDimensionScale = minDimension < TARGET_MIN_DIMENSION
    ? TARGET_MIN_DIMENSION / minDimension
    : 1;
  const areaScale = area < TARGET_PIXEL_AREA
    ? Math.sqrt(TARGET_PIXEL_AREA / area)
    : 1;
  const dimensionCap = MAX_UPSCALED_DIMENSION / maxDimension;

  return clamp(
    Math.max(minDimensionScale, areaScale),
    1,
    Math.max(1, Math.min(MAX_UPSCALE_FACTOR, dimensionCap)),
  );
}

function buildReasons(
  width: number,
  height: number,
  contrastScore: number,
  sharpnessScore: number,
  edgeDensity: number,
): string[] {
  const reasons: string[] = [];
  const minDimension = Math.min(width, height);

  if (minDimension < TARGET_MIN_DIMENSION) {
    reasons.push(`Low source resolution (${width}x${height}) limits trace detail.`);
  }

  if (width * height < TARGET_PIXEL_AREA) {
    reasons.push('The image has limited pixel data for clean vector edges.');
  }

  if (contrastScore < 35) {
    reasons.push('Low contrast may merge details during thresholding.');
  }

  if (sharpnessScore < 35) {
    reasons.push('Soft or blurry edges may create uneven paths.');
  }

  if (edgeDensity < 0.01) {
    reasons.push('Very little edge detail was detected.');
  }

  return reasons;
}

function buildQualityReport(
  metrics: QualityMetrics,
  upscaled: boolean,
  upscaleFactor: number,
  effectiveWidth: number,
  effectiveHeight: number,
): ImageQualityReport {
  return {
    originalWidth: metrics.width,
    originalHeight: metrics.height,
    effectiveWidth,
    effectiveHeight,
    megapixels: roundTo((metrics.width * metrics.height) / 1_000_000, 3),
    score: metrics.score,
    level: metrics.level,
    needsUpscale: metrics.recommendedScale > 1 + UPSCALE_EPSILON,
    upscaled,
    upscaleFactor: roundTo(upscaleFactor, 2),
    contrastScore: metrics.contrastScore,
    sharpnessScore: metrics.sharpnessScore,
    edgeDensity: roundTo(metrics.edgeDensity, 4),
    reasons: metrics.reasons,
    recommendation: buildRecommendation(metrics, upscaled, upscaleFactor),
  };
}

function buildRecommendation(
  metrics: QualityMetrics,
  upscaled: boolean,
  upscaleFactor: number,
): string {
  if (upscaled) {
    return `Auto-upscaled ${roundTo(upscaleFactor, 2)}x before tracing to give the vectorizer cleaner edges.`;
  }

  if (metrics.level === 'good') {
    return 'Image quality looks good for SVG tracing.';
  }

  return 'Image was analyzed before tracing; try a higher contrast or higher resolution source if the SVG looks rough.';
}

function getQualityLevel(score: number): ImageQualityLevel {
  if (score >= 75) return 'good';
  if (score >= 50) return 'fair';
  return 'poor';
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
