import { FAIL_OPEN_VERDICT, FailOpenInterpreter } from '@/lib/perception/interpreter/fail-open';
import type { InterpreterInput } from '@/lib/perception/interpreter/types';
import type { FeatureRecord } from '@/lib/perception';

function fakeInput(): InterpreterInput {
  const record: FeatureRecord = {
    schemaVersion: 1,
    category: 'cartoon',
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: 'x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.5, warnings: [] },
  };
  return { record, originalImagePng: Buffer.from('img'), proposedCategory: 'cartoon', detectorConfidence: 0.5 };
}

describe('interpreter/fail-open', () => {
  it('FAIL_OPEN_VERDICT accepts the proposed category with confidence 0', () => {
    const v = FAIL_OPEN_VERDICT(fakeInput(), 'interpreter.network-error');
    expect(v.accepted).toBe(true);
    expect(v.semanticCategory).toBe('cartoon');
    expect(v.confidence).toBe(0);
    expect(v.interpreterId).toBe('fail-open@v1');
    expect(v.rationale).toBe('fail-open: interpreter.network-error');
    expect(v.featureLabels).toEqual([]);
  });

  it('FailOpenInterpreter.shouldRun returns true (it always runs to emit a verdict)', () => {
    const interp = new FailOpenInterpreter();
    expect(interp.shouldRun('cartoon', 0.9)).toBe(true);
  });

  it('FailOpenInterpreter.interpret returns FAIL_OPEN_VERDICT shape', async () => {
    const interp = new FailOpenInterpreter();
    const v = await interp.interpret(fakeInput());
    expect(v.accepted).toBe(true);
    expect(v.interpreterId).toBe('fail-open@v1');
  });
});
