import type { Category } from '../types/category';
import type { InterpreterPolicy } from './types';

/**
 * Default policy — `always` for every category. See spec § "Per-category policy"
 * for the rationale (always-permanent beats time-boxed measurement window).
 */
export const DEFAULT_POLICY: Readonly<Record<string, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',
  figure: 'always',
  botanical: 'always',
  architecture: 'always',
  logo: 'always',
  unknown: 'off',
});

/**
 * Contingency policy — flip to this only if free-tier quota becomes binding.
 * Phantom-detection-prone categories (cartoon, figure) stay on `always`;
 * the others drop to `low_confidence_only`.
 */
export const STEADY_STATE_POLICY: Readonly<Record<string, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',
  figure: 'always',
  botanical: 'low_confidence_only',
  architecture: 'low_confidence_only',
  logo: 'low_confidence_only',
  unknown: 'off',
});

/**
 * Resolve the effective policy for a category. Env overrides win.
 * Falls back to `DEFAULT_POLICY[category]`, then to `'always'` for
 * unknown registered categories (so new detectors get coverage by default).
 */
export function resolveEffectivePolicy(
  category: Category,
  envOverrides: Record<string, InterpreterPolicy | undefined>,
): InterpreterPolicy {
  if (envOverrides[category]) return envOverrides[category]!;
  return DEFAULT_POLICY[category] ?? 'always';
}

/** Decide whether the interpreter should run, given resolved policy + detector confidence. */
export function shouldRun(
  policy: InterpreterPolicy,
  detectorConfidence: number,
  lowConfidenceThreshold: number,
): boolean {
  if (policy === 'off') return false;
  if (policy === 'always') return true;
  return detectorConfidence < lowConfidenceThreshold;
}

/**
 * Read env-var overrides of the form INTERPRETER_POLICY_<CATEGORY>.
 * Case-insensitive on the suffix; values must be one of the policy strings.
 */
export function loadPolicyEnv(env: NodeJS.ProcessEnv = process.env): Record<string, InterpreterPolicy> {
  const out: Record<string, InterpreterPolicy> = {};
  const prefix = 'INTERPRETER_POLICY_';
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith(prefix) || !v) continue;
    if (v !== 'always' && v !== 'low_confidence_only' && v !== 'off') continue;
    out[k.slice(prefix.length).toLowerCase()] = v;
  }
  return out;
}
