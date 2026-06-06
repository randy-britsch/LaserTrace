import type { Category } from '../types/category';
import type { InterpretationResult } from './types';

export interface VerdictContext {
  proposedCategory: Category;
  detectorConfidence: number;
  featureCount: number;
}

/**
 * Single per-verdict JSON log line. On Vercel: function logs.
 * No image bytes, filenames, or URLs — see spec § Telemetry.
 */
export function recordVerdict(
  verdict: InterpretationResult,
  ctx: VerdictContext,
  durationMs: number,
): void {
  const line = {
    event: 'interpreter.verdict',
    ts: new Date().toISOString(),
    interpreterId: verdict.interpreterId,
    proposedCategory: ctx.proposedCategory,
    semanticCategory: verdict.semanticCategory,
    accepted: verdict.accepted,
    confidence: verdict.confidence,
    redirectedTo: verdict.suggestedRedirect ?? null,
    rationale: verdict.rationale,
    detectorConfidence: ctx.detectorConfidence,
    featureCount: ctx.featureCount,
    durationMs,
  };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}

/**
 * Coded structured log for non-verdict operational events
 * (failure-ladder codes + bridge.* events). Same namespace.
 */
export function emitLog(code: string, fields: Record<string, unknown> = {}): void {
  const line = {
    event: code,
    ts: new Date().toISOString(),
    ...fields,
  };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}
