/**
 * Hybrid redirect algorithm.
 *
 * Validates the winning candidate first. On rejection-with-redirect, tries
 * the redirect target's candidate (cap: 1 redirect total). If everyone is
 * rejected, returns the top candidate with an escalation verdict so the UI
 * can light up the override dropdown.
 *
 * `hasBuilder` is injected to keep this module independent of the builder
 * registry (which lives in Phase 3) — pass `() => true` in pre-Phase-3
 * call sites; pass `getBuilder` once builders land.
 */

import type { Category } from '../types/category';
import type { ClassificationCandidate } from '../classifier';
import type { FeatureRecord } from '../types/feature-record';
import type { Interpreter, InterpretationResult } from './types';
import { emitLog } from './telemetry';

export interface InterpretCandidatesOutput {
  candidate: ClassificationCandidate & { record: FeatureRecord };
  interpretation: InterpretationResult;
}

function synthSkipped(candidate: ClassificationCandidate & { record: FeatureRecord }): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: candidate.category,
    featureLabels: [],
    confidence: candidate.confidence,
    rationale: 'policy: skipped',
    interpreterId: 'policy-skipped@v1',
  };
}

function synthEscalation(candidate: ClassificationCandidate & { record: FeatureRecord }): InterpretationResult {
  return {
    accepted: false,
    semanticCategory: candidate.category,
    featureLabels: [],
    confidence: 0,
    rationale: 'all candidates rejected; user override required',
    interpreterId: 'escalation@v1',
  };
}

export async function interpretCandidates(
  candidates: ReadonlyArray<ClassificationCandidate & { record: FeatureRecord }>,
  originalImagePng: Buffer,
  interpreter: Interpreter,
  hasBuilder: (c: Category) => boolean,
): Promise<InterpretCandidatesOutput> {
  if (candidates.length === 0) {
    throw new Error('interpretCandidates: empty candidate list');
  }

  let spentRedirects = 0;
  for (const candidate of candidates) {
    if (!interpreter.shouldRun(candidate.category, candidate.confidence)) {
      return { candidate, interpretation: synthSkipped(candidate) };
    }

    const verdict = await interpreter.interpret({
      record: candidate.record,
      originalImagePng,
      proposedCategory: candidate.category,
      detectorConfidence: candidate.confidence,
    });

    if (verdict.accepted && hasBuilder(verdict.semanticCategory)) {
      return { candidate, interpretation: verdict };
    }

    if (verdict.suggestedRedirect && spentRedirects < 1) {
      spentRedirects += 1;
      const redirectTarget = candidates.find((c) => c.category === verdict.suggestedRedirect);
      if (redirectTarget) {
        const redirectVerdict = await interpreter.interpret({
          record: redirectTarget.record,
          originalImagePng,
          proposedCategory: redirectTarget.category,
          detectorConfidence: redirectTarget.confidence,
        });
        if (redirectVerdict.accepted && hasBuilder(redirectVerdict.semanticCategory)) {
          return { candidate: redirectTarget, interpretation: redirectVerdict };
        }
      } else {
        emitLog('interpreter.unknown-redirect', {
          suggested: verdict.suggestedRedirect,
          availableCategories: candidates.map((c) => c.category),
        });
      }
    }
    // rejected (or accepted-but-unroutable) without usable redirect → next candidate
  }

  return { candidate: candidates[0], interpretation: synthEscalation(candidates[0]) };
}
