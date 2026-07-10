import type {
  EmbroideryObject,
  LogoPrepDebug,
} from './object-model';
import type { LogoObjectPrepResult } from './logo-object-prep';
import type { LogoReviewRecoveryResult } from './logo-review-recovery';

export function buildLogoPrepDebug(
  objects: EmbroideryObject[],
  logoPrep?: LogoObjectPrepResult | null,
  logoRecovery?: LogoReviewRecoveryResult | null,
): LogoPrepDebug {
  const designAreaMm2 = resolveDesignAreaMm2(objects);
  const remainingReviewObjects = objects
    .filter((object) => object.role === 'review')
    .map((object) => {
      const areaMm2 = object.geometry.areaMm2
        ?? Math.max(0, object.geometry.bounds.width * object.geometry.bounds.height);
      const areaRatio = designAreaMm2 > 0 ? areaMm2 / designAreaMm2 : undefined;

      return {
        id: object.id,
        areaMm2,
        areaRatio,
        minWidthMm: object.geometry.minWidthMm,
        maxWidthMm: object.geometry.maxWidthMm,
        reason: inferReviewReason(object.warnings),
      };
    });

  const overBudgetReviewCount = remainingReviewObjects.filter((item) => item.reason === 'over-budget').length;

  return {
    promotedFillCount: logoPrep?.summary.promotedFillCount ?? 0,
    promotedSatinCount: logoPrep?.summary.promotedSatinCount ?? 0,
    recoveredFillCount: logoRecovery?.summary.recoveredFillCount ?? 0,
    recoveredSatinCount: logoRecovery?.summary.recoveredSatinCount ?? 0,
    keptReviewCount: logoRecovery?.summary.keptReviewCount ?? remainingReviewObjects.length,
    keptBackgroundLikeCount: logoRecovery?.summary.skippedBackgroundLikeCount
      ?? remainingReviewObjects.filter((item) => item.reason === 'background-like').length,
    overBudgetReviewCount,
    remainingReviewObjects,
  };
}

function inferReviewReason(warnings: string[]): string {
  const normalized = warnings.map((warning) => warning.toLowerCase());

  if (normalized.some((warning) => warning.includes('possible background') || warning.includes('likely background'))) {
    return 'background-like';
  }
  if (normalized.some((warning) => warning.includes('exceeded safety budget'))) {
    return 'over-budget';
  }
  if (normalized.some((warning) => warning.includes('open or ambiguous path'))) {
    return 'open-or-ambiguous';
  }

  return 'manual-review';
}

function resolveDesignAreaMm2(objects: EmbroideryObject[]): number {
  let maxX = 0;
  let maxY = 0;
  for (const object of objects) {
    const bounds = object.geometry.bounds;
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }
  return Math.max(1, maxX * maxY);
}
