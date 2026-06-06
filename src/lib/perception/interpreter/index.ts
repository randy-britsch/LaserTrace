/**
 * Interpreter barrel + factory.
 *
 * Task 8 (this commit): the factory always returns FailOpenInterpreter.
 * Task 10 swaps in GeminiInterpreter when GOOGLE_GENERATIVE_AI_API_KEY is set.
 */

export type {
  FeatureId,
  FeatureLabel,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
  InterpretationResult,
} from './types';

export {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
} from './policy';

export { deriveFeatureIds } from './feature-id';
export { computeCacheKey, makeVerdictCache } from './cache';
export { recordVerdict, emitLog } from './telemetry';
export { buildResponseSchema, buildPromptText, SYSTEM_INSTRUCTION } from './prompt';
export { FAIL_OPEN_VERDICT, FAIL_OPEN_ID, FailOpenInterpreter } from './fail-open';

import { FailOpenInterpreter } from './fail-open';
import type { Interpreter } from './types';

/**
 * Construct the runtime Interpreter. The Gemini implementation lands in Task 10;
 * until then the factory always returns FailOpenInterpreter so the rest of the
 * pipeline can integrate against the contract without committing to network IO.
 */
export function makeInterpreter(): Interpreter {
  return new FailOpenInterpreter();
}
