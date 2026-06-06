import type {
  FeatureId,
  FeatureLabel,
  InterpretationResult,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
} from '@/lib/perception/interpreter/types';

describe('interpreter/types', () => {
  it('compiles a minimal InterpretationResult', () => {
    const v: InterpretationResult = {
      accepted: true,
      semanticCategory: 'botanical',
      featureLabels: [],
      confidence: 0.8,
      rationale: 'matches palette',
      interpreterId: 'unit-test@v0',
    };
    expect(v.accepted).toBe(true);
  });

  it('compiles a FeatureLabel and FeatureId', () => {
    const id: FeatureId = 'petal-0';
    const label: FeatureLabel = { featureId: id, label: 'outer petal', confidence: 0.9 };
    expect(label.featureId).toBe('petal-0');
  });

  it('compiles an InterpreterPolicy union', () => {
    const ps: InterpreterPolicy[] = ['always', 'low_confidence_only', 'off'];
    expect(ps).toHaveLength(3);
  });

  it('Interpreter contract has id + shouldRun + interpret', () => {
    const stub: Interpreter = {
      id: 'stub@v0',
      shouldRun: () => true,
      interpret: async (input: InterpreterInput) => ({
        accepted: true,
        semanticCategory: input.proposedCategory,
        featureLabels: [],
        confidence: 1,
        rationale: 'stub',
        interpreterId: 'stub@v0',
      }),
    };
    expect(stub.id).toBe('stub@v0');
  });
});
