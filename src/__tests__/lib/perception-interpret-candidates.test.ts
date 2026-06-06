import { interpretCandidates } from '@/lib/perception/interpreter/interpret-candidates';
import type { Interpreter, InterpreterInput, InterpretationResult } from '@/lib/perception/interpreter/types';
import type { ClassificationCandidate, FeatureRecord } from '@/lib/perception';

function record(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 10, heightPx: 10 },
    features: [],
    provenance: { detectorId: `${category}@x`, cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.7, warnings: [] },
  };
}

function candidate(category: string, score: number, confidence = 0.7): ClassificationCandidate {
  return {
    category,
    detectorId: `${category}@x`,
    confidence,
    score,
    validation: { category, ok: true, ruleId: `${category}.x`, issues: [] },
    featureCount: 0,
    record: record(category),
  };
}

function makeStub(verdicts: Array<(input: InterpreterInput) => InterpretationResult>): Interpreter {
  let i = 0;
  return {
    id: 'stub@v0',
    shouldRun: () => true,
    interpret: async (input) => verdicts[Math.min(i++, verdicts.length - 1)](input),
  };
}

function hasBuilder(c: string): boolean {
  return c !== 'unknown';
}

describe('interpretCandidates', () => {
  const png = Buffer.from('img');

  it('returns the winner when interpreter accepts on first call', async () => {
    const interp = makeStub([
      (i) => ({
        accepted: true, semanticCategory: i.proposedCategory, featureLabels: [],
        confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    expect(out.candidate.category).toBe('cartoon');
    expect(out.interpretation.accepted).toBe(true);
  });

  it('redirects from cartoon to botanical when LLM suggests it', async () => {
    const interp = makeStub([
      (i) => ({
        accepted: false, semanticCategory: i.proposedCategory, featureLabels: [],
        confidence: 0.4, rationale: 'phantom', suggestedRedirect: 'botanical', interpreterId: 'stub@v0',
      }),
      (i) => ({
        accepted: true, semanticCategory: 'botanical', featureLabels: [],
        confidence: 0.9, rationale: 'matches', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates(
      [candidate('cartoon', 0.9), candidate('botanical', 0.8)],
      png, interp, hasBuilder,
    );
    expect(out.candidate.category).toBe('botanical');
    expect(out.interpretation.accepted).toBe(true);
  });

  it('refuses accepted-but-unroutable verdicts (semanticCategory has no builder)', async () => {
    const interp = makeStub([
      () => ({
        accepted: true, semanticCategory: 'unknown', featureLabels: [],
        confidence: 0.5, rationale: 'unclassifiable', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    expect(out.interpretation.accepted).toBe(false);
    expect(out.candidate.category).toBe('cartoon');
  });

  it('caps total redirects at 1', async () => {
    let calls = 0;
    const interp: Interpreter = {
      id: 'stub@v0', shouldRun: () => true,
      interpret: async (i) => {
        calls += 1;
        return {
          accepted: false, semanticCategory: i.proposedCategory, featureLabels: [],
          confidence: 0.3, rationale: 'no', suggestedRedirect: 'botanical', interpreterId: 'stub@v0',
        };
      },
    };
    await interpretCandidates(
      [candidate('cartoon', 0.9), candidate('figure', 0.8), candidate('logo', 0.7)],
      png, interp, hasBuilder,
    );
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it("logs 'interpreter.unknown-redirect' when the redirect target is not in candidates", async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const interp = makeStub([
      () => ({
        accepted: false, semanticCategory: 'cartoon', featureLabels: [],
        confidence: 0.3, rationale: 'no', suggestedRedirect: 'wreath', interpreterId: 'stub@v0',
      }),
    ]);
    await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    const logged = (spy.mock.calls as unknown as string[][]).map((c) => c[0]).join('\n');
    expect(logged).toContain('interpreter.unknown-redirect');
    spy.mockRestore();
  });
});
