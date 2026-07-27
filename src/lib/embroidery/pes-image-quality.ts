import sharp from 'sharp';
import { readPes } from '../processing/embroidery-reader';
import { STITCH, type StitchPlan } from '../processing/stitch';

export type PesImageQualityStatus = 'pass' | 'watch' | 'fail';

export interface PesImageQualityOptions {
  maxDimension?: number;
  sourceForegroundThreshold?: number;
  convertedForegroundThreshold?: number;
  shadeMaxCount?: number;
  minShadeCoverageRatio?: number;
  targetShapeIou?: number;
  maxMeanColorDelta?: number;
}

export interface PesShadeMatch {
  sourceColor: string;
  sourcePixelRatio: number;
  nearestConvertedColor: string | null;
  colorDelta: number | null;
  coverageRatio: number;
  status: PesImageQualityStatus;
  recommendation: string | null;
}

export interface PesImageQualityReport {
  status: PesImageQualityStatus;
  source: {
    width: number;
    height: number;
    foregroundRatio: number;
    shadeCount: number;
  };
  converted: {
    width: number;
    height: number;
    foregroundRatio: number;
    shadeCount: number;
    source: 'ezstitch-render' | 'internal-pes-render';
  };
  metrics: {
    shapeIou: number;
    missingForegroundRatio: number;
    extraForegroundRatio: number;
    meanColorDelta: number;
    meanLuminanceShift: number;
    shadeCoverageScore: number;
  };
  shades: PesShadeMatch[];
  recommendations: string[];
}

interface ImageSample {
  width: number;
  height: number;
  data: Uint8Array;
  background: Rgb;
  foreground: Uint8Array;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface ColorBucket {
  color: Rgb;
  count: number;
  key: string;
}

const DEFAULT_MAX_DIMENSION = 512;
const DEFAULT_FOREGROUND_THRESHOLD = 30;
const DEFAULT_SHADE_MAX_COUNT = 12;
const DEFAULT_MIN_SHADE_COVERAGE_RATIO = 0.65;
const DEFAULT_TARGET_SHAPE_IOU = 0.82;
const DEFAULT_MAX_MEAN_COLOR_DELTA = 42;

export async function evaluatePesImageQuality(input: {
  sourceImage: Buffer;
  ezstitchRender?: Buffer;
  pesFile?: Buffer;
  options?: PesImageQualityOptions;
}): Promise<PesImageQualityReport> {
  const options = input.options ?? {};
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const sourceForegroundThreshold = options.sourceForegroundThreshold ?? DEFAULT_FOREGROUND_THRESHOLD;
  const convertedForegroundThreshold = options.convertedForegroundThreshold ?? DEFAULT_FOREGROUND_THRESHOLD;
  const rawSource = await loadImageSample(input.sourceImage, maxDimension, sourceForegroundThreshold);
  const convertedSource = input.ezstitchRender
    ? { buffer: input.ezstitchRender, source: 'ezstitch-render' as const }
    : { buffer: await renderPesToPng(input.pesFile ?? missingPesFile(), rawSource.width, rawSource.height), source: 'internal-pes-render' as const };
  const rawConverted = await loadImageSample(convertedSource.buffer, maxDimension, convertedForegroundThreshold, rawSource.width, rawSource.height);
  const { source, converted } = await normalizeForegroundComparison(
    rawSource,
    rawConverted,
    sourceForegroundThreshold,
    convertedForegroundThreshold,
  );

  const sourceForegroundCount = countMask(source.foreground);
  const convertedForegroundCount = countMask(converted.foreground);
  const shape = compareShapeMasks(source.foreground, converted.foreground, sourceForegroundCount, convertedForegroundCount);
  const color = compareForegroundColors(source, converted);
  const sourceBuckets = dominantForegroundBuckets(source, options.shadeMaxCount ?? DEFAULT_SHADE_MAX_COUNT);
  const convertedBuckets = dominantForegroundBuckets(converted, options.shadeMaxCount ?? DEFAULT_SHADE_MAX_COUNT);
  const shades = matchSourceShades(source, converted, sourceBuckets, convertedBuckets, options.minShadeCoverageRatio ?? DEFAULT_MIN_SHADE_COVERAGE_RATIO);
  const shadeCoverageScore = shades.length === 0
    ? 1
    : shades.reduce((sum, shade) => sum + Math.min(1, shade.coverageRatio), 0) / shades.length;

  const recommendations = buildRecommendations({
    shapeIou: shape.iou,
    missingForegroundRatio: shape.missingForegroundRatio,
    extraForegroundRatio: shape.extraForegroundRatio,
    meanColorDelta: color.meanColorDelta,
    meanLuminanceShift: color.meanLuminanceShift,
    shadeCoverageScore,
    shades,
    sourceShadeCount: sourceBuckets.length,
    convertedShadeCount: convertedBuckets.length,
    usedInternalRender: convertedSource.source === 'internal-pes-render',
    targetShapeIou: options.targetShapeIou ?? DEFAULT_TARGET_SHAPE_IOU,
    maxMeanColorDelta: options.maxMeanColorDelta ?? DEFAULT_MAX_MEAN_COLOR_DELTA,
  });

  const status = determineStatus({
    shapeIou: shape.iou,
    meanColorDelta: color.meanColorDelta,
    shadeCoverageScore,
    missingShadeCount: shades.filter((shade) => shade.status === 'fail').length,
    targetShapeIou: options.targetShapeIou ?? DEFAULT_TARGET_SHAPE_IOU,
    maxMeanColorDelta: options.maxMeanColorDelta ?? DEFAULT_MAX_MEAN_COLOR_DELTA,
  });

  return {
    status,
    source: {
      width: source.width,
      height: source.height,
      foregroundRatio: roundRatio(sourceForegroundCount / source.foreground.length),
      shadeCount: sourceBuckets.length,
    },
    converted: {
      width: converted.width,
      height: converted.height,
      foregroundRatio: roundRatio(convertedForegroundCount / converted.foreground.length),
      shadeCount: convertedBuckets.length,
      source: convertedSource.source,
    },
    metrics: {
      shapeIou: roundRatio(shape.iou),
      missingForegroundRatio: roundRatio(shape.missingForegroundRatio),
      extraForegroundRatio: roundRatio(shape.extraForegroundRatio),
      meanColorDelta: round(color.meanColorDelta, 2),
      meanLuminanceShift: round(color.meanLuminanceShift, 3),
      shadeCoverageScore: roundRatio(shadeCoverageScore),
    },
    shades,
    recommendations,
  };
}

export async function renderPesToPng(pesFile: Buffer, width: number, height: number): Promise<Buffer> {
  const plan = readPes(pesFile);
  return renderStitchPlanToPng(plan, width, height);
}

async function renderStitchPlanToPng(plan: StitchPlan, width: number, height: number): Promise<Buffer> {
  const bounds = stitchBounds(plan);
  const padding = Math.max(8, Math.round(Math.min(width, height) * 0.04));
  const designWidth = Math.max(1, bounds.maxX - bounds.minX);
  const designHeight = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min((width - padding * 2) / designWidth, (height - padding * 2) / designHeight);
  const offsetX = padding + (width - padding * 2 - designWidth * scale) / 2 - bounds.minX * scale;
  const offsetY = padding + (height - padding * 2 - designHeight * scale) / 2 - bounds.minY * scale;
  const lineWidth = Math.max(1.2, Math.min(4.5, scale * 0.45));
  const paths: string[] = [];

  for (const block of plan.blocks) {
    if (block.stitches.length < 2) continue;
    const strokeWidth = estimateFillStrokeWidth(block.stitches, scale, lineWidth);
    let d = '';
    let lastPoint = block.stitches[0];
    d += `M ${tx(lastPoint.x)} ${ty(lastPoint.y)}`;

    for (let index = 1; index < block.stitches.length; index++) {
      const stitch = block.stitches[index];
      if (stitch.cmd === STITCH) {
        d += ` L ${tx(stitch.x)} ${ty(stitch.y)}`;
      } else {
        d += ` M ${tx(stitch.x)} ${ty(stitch.y)}`;
      }
      lastPoint = stitch;
    }

    paths.push(`<path d="${d}" fill="none" stroke="${escapeXml(block.color)}" stroke-width="${strokeWidth.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff"/>${paths.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();

  function tx(value: number): string {
    return (value * scale + offsetX).toFixed(2);
  }

  function ty(value: number): string {
    return (value * scale + offsetY).toFixed(2);
  }
}

function estimateFillStrokeWidth(stitches: StitchPlan['blocks'][number]['stitches'], scale: number, fallback: number): number {
  let jumpCount = 0;
  const rowYs: number[] = [];
  let inRun = false;

  for (const stitch of stitches) {
    if (stitch.cmd === STITCH) {
      if (!inRun) {
        rowYs.push(stitch.y * scale);
        inRun = true;
      }
    } else {
      jumpCount++;
      inRun = false;
    }
  }

  if (jumpCount <= 20 || rowYs.length < 3) return fallback;

  rowYs.sort((a, b) => a - b);
  const uniqueYs: number[] = [];
  for (const y of rowYs) {
    if (uniqueYs.length === 0 || Math.abs(y - uniqueYs[uniqueYs.length - 1]) > 0.35) {
      uniqueYs.push(y);
    }
  }

  const gaps: number[] = [];
  for (let index = 1; index < uniqueYs.length; index++) {
    const gap = uniqueYs[index] - uniqueYs[index - 1];
    if (gap > 0.35) gaps.push(gap);
  }
  if (gaps.length === 0) return fallback;
  gaps.sort((a, b) => a - b);
  const medianGap = gaps[Math.floor(gaps.length / 2)];
  return Math.max(fallback, Math.min(5.5, medianGap * 1.12));
}

async function loadImageSample(buffer: Buffer, maxDimension: number, foregroundThreshold: number, width?: number, height?: number): Promise<ImageSample> {
  const image = sharp(buffer, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' });
  const resized = width && height
    ? image.resize(width, height, { fit: 'fill' })
    : image.resize({ width: maxDimension, height: maxDimension, fit: 'inside', withoutEnlargement: true });
  const { data, info } = await resized.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sample = new Uint8Array(data);
  const background = estimateBackground(sample, info.width, info.height);
  const foreground = buildForegroundMask(sample, background, foregroundThreshold);
  return { width: info.width, height: info.height, data: sample, background, foreground };
}

async function normalizeForegroundComparison(
  source: ImageSample,
  converted: ImageSample,
  sourceForegroundThreshold: number,
  convertedForegroundThreshold: number,
): Promise<{ source: ImageSample; converted: ImageSample }> {
  return {
    source: await normalizeSampleToForegroundBounds(source, source.width, source.height, sourceForegroundThreshold),
    converted: await normalizeSampleToForegroundBounds(converted, source.width, source.height, convertedForegroundThreshold),
  };
}

async function normalizeSampleToForegroundBounds(
  sample: ImageSample,
  targetWidth: number,
  targetHeight: number,
  foregroundThreshold: number,
): Promise<ImageSample> {
  const bounds = foregroundBounds(sample.foreground, sample.width, sample.height);
  if (!bounds) return sample;

  const boundsWidth = bounds.maxX - bounds.minX + 1;
  const boundsHeight = bounds.maxY - bounds.minY + 1;
  const pad = Math.max(3, Math.round(Math.max(boundsWidth, boundsHeight) * 0.08));
  const left = Math.max(0, bounds.minX - pad);
  const top = Math.max(0, bounds.minY - pad);
  const right = Math.min(sample.width - 1, bounds.maxX + pad);
  const bottom = Math.min(sample.height - 1, bounds.maxY + pad);

  const normalized = await sharp(Buffer.from(sample.data), {
    raw: { width: sample.width, height: sample.height, channels: 4 },
  })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .resize(targetWidth, targetHeight, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .png()
    .toBuffer();

  return loadImageSample(normalized, Math.max(targetWidth, targetHeight), foregroundThreshold, targetWidth, targetHeight);
}

function foregroundBounds(mask: Uint8Array, width: number, height: number): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let index = 0; index < mask.length; index++) {
    if (mask[index] !== 1) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

function estimateBackground(data: Uint8Array, width: number, height: number): Rgb {
  const points = [
    pixelAt(data, width, 0, 0),
    pixelAt(data, width, Math.max(0, width - 1), 0),
    pixelAt(data, width, 0, Math.max(0, height - 1)),
    pixelAt(data, width, Math.max(0, width - 1), Math.max(0, height - 1)),
  ];
  return {
    r: Math.round(points.reduce((sum, point) => sum + point.r, 0) / points.length),
    g: Math.round(points.reduce((sum, point) => sum + point.g, 0) / points.length),
    b: Math.round(points.reduce((sum, point) => sum + point.b, 0) / points.length),
  };
}

function buildForegroundMask(data: Uint8Array, background: Rgb, threshold: number): Uint8Array {
  const pixelCount = data.length / 4;
  const mask = new Uint8Array(pixelCount);
  for (let index = 0; index < pixelCount; index++) {
    const offset = index * 4;
    const alpha = data[offset + 3];
    const distance = rgbDistance({ r: data[offset], g: data[offset + 1], b: data[offset + 2] }, background);
    mask[index] = alpha > 24 && distance >= threshold ? 1 : 0;
  }
  return mask;
}

function compareShapeMasks(source: Uint8Array, converted: Uint8Array, sourceCount: number, convertedCount: number): { iou: number; missingForegroundRatio: number; extraForegroundRatio: number } {
  let intersection = 0;
  let union = 0;
  let missing = 0;
  let extra = 0;
  for (let index = 0; index < source.length; index++) {
    const sourceOn = source[index] === 1;
    const convertedOn = converted[index] === 1;
    if (sourceOn && convertedOn) intersection++;
    if (sourceOn || convertedOn) union++;
    if (sourceOn && !convertedOn) missing++;
    if (!sourceOn && convertedOn) extra++;
  }
  return {
    iou: union === 0 ? 1 : intersection / union,
    missingForegroundRatio: sourceCount === 0 ? 0 : missing / sourceCount,
    extraForegroundRatio: convertedCount === 0 ? 0 : extra / convertedCount,
  };
}

function compareForegroundColors(source: ImageSample, converted: ImageSample): { meanColorDelta: number; meanLuminanceShift: number } {
  let deltaSum = 0;
  let luminanceShiftSum = 0;
  let count = 0;
  for (let index = 0; index < source.foreground.length; index++) {
    if (source.foreground[index] !== 1) continue;
    const sourceColor = pixelAtIndex(source.data, index);
    const convertedColor = pixelAtIndex(converted.data, index);
    deltaSum += rgbDistance(sourceColor, convertedColor);
    luminanceShiftSum += luminance(convertedColor) - luminance(sourceColor);
    count++;
  }
  return {
    meanColorDelta: count === 0 ? 0 : deltaSum / count,
    meanLuminanceShift: count === 0 ? 0 : luminanceShiftSum / count,
  };
}

function dominantForegroundBuckets(sample: ImageSample, maxCount: number): ColorBucket[] {
  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
  for (let index = 0; index < sample.foreground.length; index++) {
    if (sample.foreground[index] !== 1) continue;
    const color = pixelAtIndex(sample.data, index);
    const key = `${color.r >> 4}:${color.g >> 4}:${color.b >> 4}`;
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    bucket.r += color.r;
    bucket.g += color.g;
    bucket.b += color.b;
    bucket.count++;
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .map(([key, bucket]) => ({
      key,
      count: bucket.count,
      color: {
        r: Math.round(bucket.r / bucket.count),
        g: Math.round(bucket.g / bucket.count),
        b: Math.round(bucket.b / bucket.count),
      },
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, maxCount);
}

function matchSourceShades(source: ImageSample, converted: ImageSample, sourceBuckets: ColorBucket[], convertedBuckets: ColorBucket[], minCoverageRatio: number): PesShadeMatch[] {
  const sourceForegroundCount = Math.max(1, countMask(source.foreground));
  return sourceBuckets.map((bucket) => {
    const nearestConverted = findNearestBucket(bucket.color, convertedBuckets);
    const colorDelta = nearestConverted ? rgbDistance(bucket.color, nearestConverted.color) : null;
    const coverageRatio = shadeCoverageRatio(source, converted, bucket.color);
    const failedCoverage = coverageRatio < minCoverageRatio;
    const failedColor = colorDelta == null || colorDelta > 48;
    const status: PesImageQualityStatus = failedCoverage || failedColor
      ? 'fail'
      : coverageRatio < 0.85 || (colorDelta ?? 0) > 30
        ? 'watch'
        : 'pass';
    const recommendation = status === 'pass'
      ? null
      : `Preserve source shade ${rgbToHex(bucket.color)}; nearest PES/render shade is ${nearestConverted ? rgbToHex(nearestConverted.color) : 'missing'} with ${(coverageRatio * 100).toFixed(1)}% positional coverage.`;
    return {
      sourceColor: rgbToHex(bucket.color),
      sourcePixelRatio: roundRatio(bucket.count / sourceForegroundCount),
      nearestConvertedColor: nearestConverted ? rgbToHex(nearestConverted.color) : null,
      colorDelta: colorDelta == null ? null : round(colorDelta, 2),
      coverageRatio: roundRatio(coverageRatio),
      status,
      recommendation,
    };
  });
}

function shadeCoverageRatio(source: ImageSample, converted: ImageSample, color: Rgb): number {
  let sourceCount = 0;
  let coveredCount = 0;
  for (let index = 0; index < source.foreground.length; index++) {
    if (source.foreground[index] !== 1) continue;
    const sourceColor = pixelAtIndex(source.data, index);
    if (rgbDistance(sourceColor, color) > 36) continue;
    sourceCount++;
    const convertedColor = pixelAtIndex(converted.data, index);
    if (converted.foreground[index] === 1 && rgbDistance(convertedColor, color) <= 64) {
      coveredCount++;
    }
  }
  return sourceCount === 0 ? 1 : coveredCount / sourceCount;
}

function buildRecommendations(input: {
  shapeIou: number;
  missingForegroundRatio: number;
  extraForegroundRatio: number;
  meanColorDelta: number;
  meanLuminanceShift: number;
  shadeCoverageScore: number;
  shades: PesShadeMatch[];
  sourceShadeCount: number;
  convertedShadeCount: number;
  usedInternalRender: boolean;
  targetShapeIou: number;
  maxMeanColorDelta: number;
}): string[] {
  const recommendations: string[] = [];
  if (input.usedInternalRender) {
    recommendations.push('For final acceptance, export or screenshot the PES from EZStitch and rerun with --ezstitch-render; internal PES rendering is an approximation.');
  }
  if (input.shapeIou < input.targetShapeIou) {
    recommendations.push('Shape mismatch is high: inspect source-region ownership, background clearing, hole preservation, and path simplification before tuning thread density.');
  }
  if (input.missingForegroundRatio > 0.12) {
    recommendations.push('The PES/render is missing source foreground: reduce aggressive background suppression and verify all source regions survive trace/prep/export.');
  }
  if (input.extraForegroundRatio > 0.12) {
    recommendations.push('The PES/render adds extra stitched area: suppress edge/background artifacts and review broad underlay or late overlay groups.');
  }
  if (input.meanColorDelta > input.maxMeanColorDelta) {
    recommendations.push('Color mismatch is high: preserve source-derived thread colors, avoid collapsing distinct shade bands, and verify PES thread palette mapping.');
  }
  if (input.meanLuminanceShift < -0.12) {
    recommendations.push('Converted output is darker than the source: check late dark overlays, underlay ordering, and source-detail promotion.');
  }
  if (input.meanLuminanceShift > 0.12) {
    recommendations.push('Converted output is lighter than the source: check missing dark outlines/details and thread remapping to pale PEC colors.');
  }
  if (input.convertedShadeCount < input.sourceShadeCount) {
    recommendations.push(`The render has fewer dominant shades (${input.convertedShadeCount}) than the source (${input.sourceShadeCount}); increase palette capacity or prevent same-hue shade collapse for this family.`);
  }
  const failedShades = input.shades.filter((shade) => shade.status === 'fail');
  if (failedShades.length > 0) {
    recommendations.push(`Missing or shifted source shades: ${failedShades.slice(0, 6).map((shade) => shade.sourceColor).join(', ')}.`);
  }
  if (input.shadeCoverageScore < 0.8) {
    recommendations.push('Shade coverage is low: compare per-shade masks and ensure every major source color bucket becomes a thread/color block, not an overwritten detail layer.');
  }
  if (recommendations.length === 0) {
    recommendations.push('PES render is visually close to the source under the configured thresholds. Keep this fixture in regression coverage.');
  }
  return recommendations;
}

function determineStatus(input: {
  shapeIou: number;
  meanColorDelta: number;
  shadeCoverageScore: number;
  missingShadeCount: number;
  targetShapeIou: number;
  maxMeanColorDelta: number;
}): PesImageQualityStatus {
  if (input.shapeIou < input.targetShapeIou * 0.85 || input.meanColorDelta > input.maxMeanColorDelta * 1.5 || input.shadeCoverageScore < 0.62 || input.missingShadeCount >= 3) {
    return 'fail';
  }
  if (input.shapeIou < input.targetShapeIou || input.meanColorDelta > input.maxMeanColorDelta || input.shadeCoverageScore < 0.82 || input.missingShadeCount > 0) {
    return 'watch';
  }
  return 'pass';
}

function stitchBounds(plan: StitchPlan): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const block of plan.blocks) {
    for (const stitch of block.stitches) {
      minX = Math.min(minX, stitch.x);
      minY = Math.min(minY, stitch.y);
      maxX = Math.max(maxX, stitch.x);
      maxY = Math.max(maxY, stitch.y);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : { minX: 0, minY: 0, maxX: 1, maxY: 1 };
}

function findNearestBucket(color: Rgb, buckets: ColorBucket[]): ColorBucket | null {
  let best: ColorBucket | null = null;
  let bestDistance = Infinity;
  for (const bucket of buckets) {
    const distance = rgbDistance(color, bucket.color);
    if (distance < bestDistance) {
      best = bucket;
      bestDistance = distance;
    }
  }
  return best;
}

function pixelAt(data: Uint8Array, width: number, x: number, y: number): Rgb {
  return pixelAtIndex(data, y * width + x);
}

function pixelAtIndex(data: Uint8Array, index: number): Rgb {
  const offset = index * 4;
  return { r: data[offset], g: data[offset + 1], b: data[offset + 2] };
}

function countMask(mask: Uint8Array): number {
  let count = 0;
  for (const value of mask) count += value;
  return count;
}

function rgbDistance(left: Rgb, right: Rgb): number {
  const dr = left.r - right.r;
  const dg = left.g - right.g;
  const db = left.b - right.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function luminance(color: Rgb): number {
  return (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255;
}

function rgbToHex(color: Rgb): string {
  return `#${color.r.toString(16).padStart(2, '0')}${color.g.toString(16).padStart(2, '0')}${color.b.toString(16).padStart(2, '0')}`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function roundRatio(value: number): number {
  return round(value, 4);
}

function missingPesFile(): never {
  throw new Error('Provide either --ezstitch-render or --pes for PES image-quality verification.');
}