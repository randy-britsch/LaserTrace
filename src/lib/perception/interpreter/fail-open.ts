import type { Category } from '../types/category';
import type { Interpreter, InterpreterInput, InterpretationResult } from './types';

export const FAIL_OPEN_ID = 'fail-open@v1';

/**
 * The one true fail-open verdict shape. Every code path that fails open
 * MUST go through this factory so telemetry can detect it via
 * `interpreterId === 'fail-open@v1'` AND `confidence === 0`.
 */
export function FAIL_OPEN_VERDICT(input: InterpreterInput, reasonCode: string): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: input.proposedCategory,
    featureLabels: [],
    confidence: 0,
    rationale: `fail-open: ${reasonCode}`,
    interpreterId: FAIL_OPEN_ID,
  };
}

/**
 * Interpreter that always fails open. Used when no API key is configured
 * — it emits a verdict so downstream code always has one to read.
 */
export class FailOpenInterpreter implements Interpreter {
  readonly id = FAIL_OPEN_ID;
  shouldRun(_category: Category, _detectorConfidence: number): boolean {
    return true;
  }
  async interpret(input: InterpreterInput): Promise<InterpretationResult> {
    return FAIL_OPEN_VERDICT(input, 'interpreter.disabled');
  }
}
