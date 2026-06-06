import fs from 'node:fs';
import path from 'node:path';
import { runPerception, _resetBuiltInDetectorsForTests } from '@/lib/perception';

/**
 * Live end-to-end fixture test. Network-gated: skipped unless
 * GOOGLE_GENERATIVE_AI_API_KEY is set. This is Phase 2 Task 2's deliverable.
 */
const liveTest = process.env.GOOGLE_GENERATIVE_AI_API_KEY ? test : test.skip;

describe('Interpreter live fixture (Phase 2 Task 2 deliverable)', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
  });

  liveTest('floyd.png: cartoon detector wins and Gemini accepts', async () => {
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    expect(fs.existsSync(samplePath)).toBe(true);
    const bytes = fs.readFileSync(samplePath);

    const result = await runPerception({ imageBytes: bytes });

    // The detector layer picks cartoon for floyd today (per M-perc-2 detector behaviour).
    // The interpreter should AGREE — that's the known-true case for Phase 2 Task 2.
    expect(result.interpretation.interpreterId).toBe('gemini-flash@v1');
    expect(result.interpretation.accepted).toBe(true);
    expect(result.interpretation.semanticCategory).toBe('cartoon');
    expect(result.interpretation.confidence).toBeGreaterThanOrEqual(0.6);

    // Diagnostics for the hand-back report.
    // eslint-disable-next-line no-console
    console.log('FIXTURE VERDICT', JSON.stringify({
      detectorCategory: result.featureRecord.category,
      semanticCategory: result.interpretation.semanticCategory,
      accepted: result.interpretation.accepted,
      confidence: result.interpretation.confidence,
      rationale: result.interpretation.rationale,
    }, null, 2));
  }, 30_000);
});
