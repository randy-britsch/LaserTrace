/**
 * Bridge from PerceptionResult → LayeredSVG.
 *
 * Routes on interpretation.semanticCategory (interpreter is authoritative
 * on category routing — see spec § "Gate vs. interpreter precedence"),
 * with a defense-in-depth fallback to featureRecord.category if no
 * builder exists for the routed category. Hard failure (throw) only
 * when neither category has a builder — that's a registry-drift bug.
 */

import { getBuilder } from './builders';
import { emitLog } from './interpreter/telemetry';
import type { PerceptionResult } from './pipeline';
import type { LayeredSVG } from './builders/types';

/**
 * Caller is responsible for `installBuiltInBuilders()`. The pipeline already
 * does it; tests that want explicit control over the registry can register
 * their own fakes without this function clobbering them.
 */
export async function buildLayeredSvg(
  result: PerceptionResult,
  hoopMm: { widthMm: number; heightMm: number },
  originalImagePng: Buffer,
): Promise<LayeredSVG> {
  // Route on the authoritative category. interpretation.semanticCategory
  // is the corrected category after a redirect; otherwise equals
  // featureRecord.category.
  const routingCategory = result.interpretation?.semanticCategory
    ?? result.featureRecord.category;

  const builder = getBuilder(routingCategory);
  if (!builder) {
    // Defense in depth — interpretCandidates already refuses to return an
    // accepted verdict whose semanticCategory has no builder. Reaching
    // here means a registry-drift bug.
    const fallback = getBuilder(result.featureRecord.category);
    if (!fallback) {
      throw new Error(
        `No builder for routed category '${routingCategory}' or detector category ` +
          `'${result.featureRecord.category}' — builder/detector registry drift.`,
      );
    }
    emitLog('bridge.unroutable-verdict', {
      routingCategory,
      fellBackTo: result.featureRecord.category,
    });
    return fallback.build({
      record: result.featureRecord,
      interpretation: result.interpretation,
      originalImagePng,
      hoopMm,
    });
  }

  return builder.build({
    record: result.featureRecord,
    interpretation: result.interpretation,
    originalImagePng,
    hoopMm,
  });
}
