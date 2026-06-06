/**
 * Interpreter barrel + factory.
 *
 * Task 8: factory always returns FailOpenInterpreter.
 * Task 10: factory branches on GOOGLE_GENERATIVE_AI_API_KEY — returns GeminiInterpreter when set.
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
export { GeminiInterpreter } from './gemini-interpreter';

import { FailOpenInterpreter } from './fail-open';
import { GeminiInterpreter } from './gemini-interpreter';
import type { Interpreter } from './types';

export function makeInterpreter(): Interpreter {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!key) return new FailOpenInterpreter();
  return new GeminiInterpreter(key);
}
