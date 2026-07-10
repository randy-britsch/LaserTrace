import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import {
  embroideryFamilyCoverageFloors,
  embroideryFamilyFixtures,
  embroideryFamilyStressCoverageFloors,
  type EmbroideryFamilyFixture,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import { scoreEmbroideryQuality } from '@/lib/embroidery/quality-score';

const fixtureCorpus = resolveEmbroideryFixtureCorpus();
const hasExplicitFixturesDir = fixtureCorpus.explicit;
const FIXTURES_DIR = fixtureCorpus.dir;

jest.setTimeout(300000);

function buildRequest(url: string, body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest(url, {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

async function fileToDataUrl(filePath: string): Promise<string> {
  const bytes = await fs.promises.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

const fixtures = embroideryFamilyFixtures.filter((fixture) =>
  fs.existsSync(path.join(FIXTURES_DIR, fixture.fixture)),
);
const describeWithFixtureCorpus = fixtures.length > 0 || hasExplicitFixturesDir
  ? describe
  : describe.skip;

describeWithFixtureCorpus('embroidery fixture policy runtime checks (12M)', () => {

  it('keeps broader representative evidence coverage above family floors', () => {
    const counts: Record<EmbroideryFixtureFamily, number> = {
      'logo-flat': 0,
      'line-art': 0,
      'patch-illustration': 0,
      'photo-like-manual-review': 0,
    };
    const stressCounts: Record<EmbroideryFixtureFamily, number> = {
      'logo-flat': 0,
      'line-art': 0,
      'patch-illustration': 0,
      'photo-like-manual-review': 0,
    };

    for (const fixture of fixtures) {
      counts[fixture.family] += 1;
      if (fixture.evidenceTier === 'stress-edge') {
        stressCounts[fixture.family] += 1;
      }
    }

    for (const [family, floor] of Object.entries(embroideryFamilyCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      expect(counts[family]).toBeGreaterThanOrEqual(floor);
    }
    for (const [family, floor] of Object.entries(embroideryFamilyStressCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      expect(stressCounts[family]).toBeGreaterThanOrEqual(floor);
    }
  });

  it('matches expected analyze pipeline and explicit manual-review block policy', async () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(3);

    for (const fixture of fixtures) {
      const imageData = await fileToDataUrl(path.join(FIXTURES_DIR, fixture.fixture));
      const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
      const analyze = await analyzeRes.json();

      expect(analyze.success).toBe(true);
      expect(analyze.analysis?.recommendedPipeline).toBe(fixture.policy.expectedPipeline);

      const score = scoreEmbroideryQuality({
        family: fixture.family,
        detectedPipeline: analyze.analysis?.recommendedPipeline,
        reasonsContext: {
          modernEligible: false,
        },
      });

      if (fixture.policy.expectedManualReviewBlock) {
        expect(score.overallQuality).toBe('blocked');
        expect(score.reasons).toEqual(expect.arrayContaining([
          'photo-like/manual-review input was not promoted to modern export',
          'no unsafe coordinate/export behavior was attempted',
        ]));
      }
    }
  });
});
