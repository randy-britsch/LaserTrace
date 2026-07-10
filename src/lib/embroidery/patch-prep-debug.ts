import type { EmbroideryAnalysis } from './types';
import type {
  EmbroideryObject,
  EmbroideryObjectSummary,
  PatchPrepDebug,
} from './object-model';
import type { PatchColorSimplificationResult } from './patch-color-simplification';
import type { PatchContourRegularizationResult } from './patch-contour-regularization';

const HIGH_COLOR_COMPLEXITY_THRESHOLD = 64;
const COMPLEX_COLOR_THRESHOLD = 32;
const FRAGMENTED_COMPONENT_THRESHOLD = 120;

export function buildPatchPrepDebug(
  analysis: EmbroideryAnalysis,
  objects: EmbroideryObject[],
  summary: EmbroideryObjectSummary,
  simplification?: PatchColorSimplificationResult | null,
  regularization?: PatchContourRegularizationResult | null,
): PatchPrepDebug {
  const openPathCount = countOpenPaths(objects);
  const closedPathCount = countClosedPaths(objects);
  const tinyIgnoredCount = objects.filter((object) => {
    if (object.role !== 'ignore') return false;
    return object.warnings.some((warning) => warning.toLowerCase().includes('tiny region'));
  }).length;
  const reviewDetailCount = objects.filter((object) => {
    if (object.role !== 'review') return false;
    return object.warnings.some((warning) => warning.toLowerCase().includes('small illustration detail'));
  }).length;

  const reviewRatio = summary.objectCount > 0
    ? summary.reviewCount / summary.objectCount
    : 0;
  const dominantColorCount = analysis.color.dominantColors.length;

  const likelyCauses: PatchPrepDebug['likelyCauses'] = [];

  if (analysis.color.estimatedColorCount >= HIGH_COLOR_COMPLEXITY_THRESHOLD) {
    likelyCauses.push('too-many-colors');
  }
  if (analysis.color.hasGradients || analysis.color.estimatedColorCount >= COMPLEX_COLOR_THRESHOLD) {
    likelyCauses.push('gradient-or-high-color-complexity');
  }
  if (
    (analysis.geometry.connectedComponentCount ?? 0) >= FRAGMENTED_COMPONENT_THRESHOLD
    || (summary.objectCount >= 20 && reviewRatio >= 0.2)
  ) {
    likelyCauses.push('fragmented-regions');
  }
  if (openPathCount > 0) {
    likelyCauses.push('open-or-ambiguous-paths');
  }
  if (tinyIgnoredCount > 0 || reviewDetailCount > 0 || analysis.geometry.tinyDetailScore >= 0.55) {
    likelyCauses.push('tiny-highlights');
  }
  if (closedPathCount === 0) {
    likelyCauses.push('no-closed-regions');
  }
  if ((regularization?.summary.closedRegionCount ?? 0) > 0) {
    likelyCauses.push('closed-nearly-complete-contours');
  }
  if ((regularization?.summary.keptReviewCount ?? 0) > 0 || openPathCount > 0) {
    likelyCauses.push('still-open-ambiguous-contours');
  }
  if ((regularization?.summary.skippedTooSmallCount ?? 0) > 0) {
    likelyCauses.push('closed-contours-too-small');
  }

  return {
    estimatedColorCount: analysis.color.estimatedColorCount,
    dominantColorCount,
    hasGradients: analysis.color.hasGradients,
    connectedComponentCount: analysis.geometry.connectedComponentCount,
    objectCount: summary.objectCount,
    reviewCount: summary.reviewCount,
    reviewRatio,
    openPathCount,
    closedPathCount,
    tinyIgnoredCount,
    reviewDetailCount,
    simplification: simplification?.summary,
    regularization: regularization?.summary,
    likelyCauses,
  };
}

function countOpenPaths(objects: EmbroideryObject[]): number {
  let count = 0;
  for (const object of objects) {
    const pathData = object.geometry.pathData;
    if (typeof pathData !== 'string' || !pathData.trim()) {
      continue;
    }
    if (!/[zZ]\s*$/.test(pathData.trim())) {
      count += 1;
      continue;
    }

    if (object.warnings.some((warning) => warning.toLowerCase().includes('open') || warning.toLowerCase().includes('ambiguous'))) {
      count += 1;
    }
  }
  return count;
}

function countClosedPaths(objects: EmbroideryObject[]): number {
  let count = 0;
  for (const object of objects) {
    const pathData = object.geometry.pathData;
    if (typeof pathData !== 'string' || !pathData.trim()) {
      continue;
    }
    if (/[zZ]\s*$/.test(pathData.trim())) {
      count += 1;
    }
  }
  return count;
}
