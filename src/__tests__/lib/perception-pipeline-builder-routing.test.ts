import {
  runPerception,
  _resetBuiltInDetectorsForTests,
  installBuiltInDetectors,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
  clearBuilders,
} from '@/lib/perception';
import fs from 'node:fs';
import path from 'node:path';

describe('runPerception with builder-backed hasBuilder', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
    _resetBuiltInBuildersForTests();
    clearBuilders();
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('with builders installed, accepted verdicts route to a builder-backed category', async () => {
    installBuiltInDetectors();
    installBuiltInBuilders();
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    if (!fs.existsSync(samplePath)) {
      console.warn('Skipping: public/samples/floyd.png not present.');
      return;
    }
    const bytes = fs.readFileSync(samplePath);
    const result = await runPerception({ imageBytes: bytes });
    const builderCategories = ['cartoon', 'architecture', 'botanical', 'figure', 'logo'];
    expect(builderCategories).toContain(result.featureRecord.category);
    expect(result.interpretation.accepted).toBe(true);
  });
});
