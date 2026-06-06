import { runPerception, _resetBuiltInDetectorsForTests } from '@/lib/perception';
import fs from 'node:fs';
import path from 'node:path';

describe('runPerception with Interpreter (Task 12)', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('result.interpretation is present and fail-open by default (no API key)', async () => {
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    if (!fs.existsSync(samplePath)) {
      console.warn('Skipping: public/samples/floyd.png not present.');
      return;
    }
    const bytes = fs.readFileSync(samplePath);
    const result = await runPerception({ imageBytes: bytes });
    expect(result.interpretation).toBeDefined();
    expect(result.interpretation.interpreterId).toBe('fail-open@v1');
    expect(result.interpretation.accepted).toBe(true);
    expect(result.interpretation.semanticCategory).toBe(result.featureRecord.category);
  });
});
