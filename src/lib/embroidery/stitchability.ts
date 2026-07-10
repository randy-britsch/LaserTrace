import type { EmbroideryObject, EmbroideryObjectSummary } from './object-model';
import type { EmbroideryObjectClassificationMode } from './object-classifier';

export interface EmbroiderySummaryOptions {
  mode?: EmbroideryObjectClassificationMode;
}

export function summarizeEmbroideryObjects(
  objects: EmbroideryObject[],
  options: EmbroiderySummaryOptions = {},
): EmbroideryObjectSummary {
  const summary: EmbroideryObjectSummary = {
    objectCount: objects.length,
    fillCount: 0,
    satinCount: 0,
    runningCount: 0,
    ignoredCount: 0,
    reviewCount: 0,
    warnings: [],
  };

  for (const object of objects) {
    if (object.role === 'fill') summary.fillCount++;
    if (object.role === 'satin') summary.satinCount++;
    if (object.role === 'running') summary.runningCount++;
    if (object.role === 'ignore') summary.ignoredCount++;
    if (object.role === 'review') summary.reviewCount++;

    for (const warning of object.warnings) {
      const normalized = warning.trim();
      if (!normalized) continue;
      if (!summary.warnings.includes(normalized)) {
        summary.warnings.push(normalized);
      }
    }
  }

  const recoveredLineArt = objects.filter((object) => object.recovery?.recoveredAs === 'line-art-running').length;
  const recoveredLineArtSubpaths = objects.filter(
    (object) => object.recovery?.recoveredAs === 'line-art-running' && object.source.sourceId?.includes(':subpath:'),
  ).length;
  const recoveredLineArtPaths = recoveredLineArt - recoveredLineArtSubpaths;
  if (recoveredLineArt === 1) {
    summary.warnings.push('1 open line-art paths were recovered as running stitches.');
  } else if (recoveredLineArtPaths > 0) {
    summary.warnings.push(`${recoveredLineArtPaths} open line-art paths were recovered as running stitches.`);
  }
  if (recoveredLineArtSubpaths > 0 && recoveredLineArt !== 1) {
    summary.warnings.push(`Recovered ${recoveredLineArtSubpaths} open line-art subpaths as running stitch candidates.`);
  }

  const recoveredReviewRemaining = objects.filter(
    (object) => object.role === 'review' && object.warnings.some((warning) => warning.includes('Open') || warning.includes('ambiguous path')),
  ).length;
  if (recoveredLineArt > 0 && recoveredReviewRemaining > 0) {
    summary.warnings.push(`${recoveredReviewRemaining} open paths remained in review because they were too large or ambiguous.`);
  }

  const cleanupStats = objects.find((object) => object.recovery?.cleanup)?.recovery?.cleanup;
  if (cleanupStats) {
    if (cleanupStats.removedShortFragmentCount > 0) {
      summary.warnings.push(`Removed ${cleanupStats.removedShortFragmentCount} very short recovered line-art fragments.`);
    }
    if (cleanupStats.mergedFragmentCount > 0) {
      summary.warnings.push(`Merged ${cleanupStats.mergedFragmentCount} recovered line-art fragments.`);
    }
    summary.warnings.push(`Running paths after cleanup: ${cleanupStats.outputRunningCount}`);
  }

  if (options.mode === 'logo-fill') {
    const tinyIgnored = objects.filter(
      (object) => object.role === 'ignore' && object.warnings.some((warning) => warning.includes('Tiny region')),
    ).length;
    const satinCandidates = objects.filter((object) => object.role === 'satin').length;
    const openPathReview = objects.filter(
      (object) => object.role === 'review' && object.warnings.some((warning) => warning.includes('Open or ambiguous path')),
    ).length;

    summary.warnings.push(`${tinyIgnored} tiny logo details were ignored.`);
    summary.warnings.push(`${satinCandidates} narrow shapes were converted to satin candidates.`);
    summary.warnings.push(`${openPathReview} open paths need review.`);
  }

  if (options.mode === 'line-running') {
    const runningConverted = objects.filter((object) => {
      if (object.role !== 'running') return false;
      if (object.recovery?.recoveredAs === 'line-art-running') return false;
      if (object.source.kind === 'centerline') return true;
      const bounds = object.geometry.bounds;
      const minWidth = object.geometry.minWidthMm ?? Math.min(bounds.width, bounds.height);
      const isClosed = object.geometry.pathData ? /[zZ]\s*$/.test(object.geometry.pathData.trim()) : false;
      return !isClosed || minWidth <= 1.2;
    }).length;

    const tinyIgnored = objects.filter(
      (object) => object.role === 'ignore' && object.warnings.some((warning) => warning.includes('Tiny region')),
    ).length;

    const largeFilledReview = objects.filter(
      (object) => object.role === 'review' && object.warnings.some((warning) => warning.includes('Large filled region')),
    ).length;

    const satinCandidates = objects.filter((object) => object.role === 'satin').length;

    summary.warnings.push(`${runningConverted} thin line-art paths were converted to running stitches.`);
    summary.warnings.push(`${tinyIgnored} tiny specks were ignored.`);
    summary.warnings.push(`${largeFilledReview} large filled regions need review.`);
    summary.warnings.push(`${satinCandidates} bold narrow strokes were converted to satin candidates.`);
  }

  if (options.mode === 'patch-simplified') {
    const smallDetailsReview = objects.filter(
      (object) => object.role === 'review' && object.warnings.some((warning) => warning.includes('Small illustration detail')),
    ).length;

    const tinyIgnored = objects.filter(
      (object) => object.role === 'ignore' && object.warnings.some((warning) => warning.includes('Tiny region')),
    ).length;

    const satinCandidates = objects.filter((object) => object.role === 'satin').length;

    const openPathReview = objects.filter(
      (object) => object.role === 'review' && object.warnings.some((warning) => warning.includes('Open illustration path')),
    ).length;

    summary.warnings.push(`${smallDetailsReview} small illustration details need review.`);
    summary.warnings.push(`${tinyIgnored} tiny fragments were ignored.`);
    summary.warnings.push(`${satinCandidates} narrow decorative regions were converted to satin candidates.`);
    summary.warnings.push(`${openPathReview} open illustration paths need review.`);
  }

  if (summary.reviewCount > 0) {
    summary.warnings.push(`${summary.reviewCount} object(s) need manual review.`);
  }

  summary.warnings = [...new Set(summary.warnings.map((warning) => warning.trim()).filter(Boolean))];

  return summary;
}
