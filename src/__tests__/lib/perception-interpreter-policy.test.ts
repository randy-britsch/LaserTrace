import {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
} from '@/lib/perception/interpreter/policy';

describe('interpreter/policy', () => {
  it("DEFAULT_POLICY is 'always' everywhere except 'unknown'", () => {
    expect(DEFAULT_POLICY.cartoon).toBe('always');
    expect(DEFAULT_POLICY.botanical).toBe('always');
    expect(DEFAULT_POLICY.architecture).toBe('always');
    expect(DEFAULT_POLICY.figure).toBe('always');
    expect(DEFAULT_POLICY.logo).toBe('always');
    expect(DEFAULT_POLICY.unknown).toBe('off');
  });

  it("STEADY_STATE_POLICY relaxes non-phantom-prone categories", () => {
    expect(STEADY_STATE_POLICY.cartoon).toBe('always');
    expect(STEADY_STATE_POLICY.figure).toBe('always');
    expect(STEADY_STATE_POLICY.botanical).toBe('low_confidence_only');
    expect(STEADY_STATE_POLICY.architecture).toBe('low_confidence_only');
    expect(STEADY_STATE_POLICY.logo).toBe('low_confidence_only');
  });

  it('resolveEffectivePolicy honors env override per category', () => {
    expect(resolveEffectivePolicy('cartoon', { cartoon: 'off' })).toBe('off');
    expect(resolveEffectivePolicy('cartoon', {})).toBe('always');
  });

  it('shouldRun: always-category always runs', () => {
    expect(shouldRun('always', 0.99, 0.65)).toBe(true);
    expect(shouldRun('always', 0.10, 0.65)).toBe(true);
  });

  it('shouldRun: off-category never runs', () => {
    expect(shouldRun('off', 0.99, 0.65)).toBe(false);
    expect(shouldRun('off', 0.10, 0.65)).toBe(false);
  });

  it('shouldRun: low_confidence_only fires below threshold only', () => {
    expect(shouldRun('low_confidence_only', 0.60, 0.65)).toBe(true);
    expect(shouldRun('low_confidence_only', 0.65, 0.65)).toBe(false);
    expect(shouldRun('low_confidence_only', 0.80, 0.65)).toBe(false);
  });

  it('loadPolicyEnv parses INTERPRETER_POLICY_<CATEGORY> env vars', async () => {
    const { loadPolicyEnv } = await import('@/lib/perception/interpreter/policy');
    const out = loadPolicyEnv({
      INTERPRETER_POLICY_BOTANICAL: 'low_confidence_only',
      INTERPRETER_POLICY_LOGO: 'off',
      INTERPRETER_POLICY_GARBAGE: 'banana',
      SOMETHING_ELSE: 'always',
    } as unknown as NodeJS.ProcessEnv);
    expect(out).toEqual({ botanical: 'low_confidence_only', logo: 'off' });
  });
});
