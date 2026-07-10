import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '@/app/api/color-trace/route';
import { POST as preparePost } from '@/app/api/embroidery/prepare/route';
import { POST as digitizePost } from '@/app/api/embroidery/digitize/route';
import { POST as coordinatesPost } from '@/app/api/embroidery/coordinates/route';
import { POST as comparePost } from '@/app/api/embroidery/compare/route';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import {
  embroideryFamilyStressCoverageFloors,
  embroideryFamilyFixtures,
  type EmbroideryFamilyFixture,
  type EmbroideryFixtureFamily,
} from '@/__tests__/fixtures/embroidery-family-fixtures';
import { scoreEmbroideryQuality } from '@/lib/embroidery/quality-score';

const fixtureCorpus = resolveEmbroideryFixtureCorpus();
const hasExplicitFixturesDir = fixtureCorpus.explicit;
const FIXTURES_DIR = fixtureCorpus.dir;
const MAX_COMMANDS = 75000;

jest.setTimeout(300000);

function fixtureById(id: string): EmbroideryFamilyFixture {
  const fixture = embroideryFamilyFixtures.find((entry) => entry.id === id);
  if (!fixture) {
    throw new Error(`Missing fixture manifest entry: ${id}`);
  }
  return fixture;
}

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

function scoreFamilyToQaFamily(family: EmbroideryFamilyFixture['family']) {
  return family;
}

async function collectFixtureSignals(fixture: EmbroideryFamilyFixture) {
  const filePath = path.join(FIXTURES_DIR, fixture.fixture);
  const imageData = await fileToDataUrl(filePath);

  const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
  const analyze = await analyzeRes.json();

  const traceRes = await colorTracePost(buildRequest('http://localhost:3000/api/color-trace', {
    imageData,
    hoopWidth: 100,
    hoopHeight: 100,
    artworkStyle: 'auto',
    perceptionCategoryHint: 'auto',
  }));
  const trace = await traceRes.json();

  const patchLane = fixture.family === 'patch-illustration' || fixture.family === 'photo-like-manual-review';

  const prepareRes = await preparePost(buildRequest('http://localhost:3000/api/embroidery/prepare', {
    imageData,
    svgContent: trace.svg,
    hoopWidthMm: 100,
    hoopHeightMm: 100,
    patchSimplification: patchLane
      ? {
        enabled: true,
        maxColors: 6,
        minRegionAreaMm2: 1.8,
        mergeTinyRegions: true,
        smoothRegions: true,
      }
      : undefined,
    patchRegularization: patchLane
      ? {
        enabled: true,
        maxEndpointGapMm: 2,
        minClosedAreaMm2: 4,
        maxClosureAreaRatio: 0.7,
        maxClosedRegionCount: 50,
      }
      : undefined,
  }));
  const prepare = await prepareRes.json();

  const digitizeRes = await digitizePost(buildRequest('http://localhost:3000/api/embroidery/digitize', {
    objects: prepare.objects,
    options: {
      widthMm: 100,
      heightMm: 100,
      trimDistanceMm: 8,
      groupByColor: true,
    },
  }));
  const digitize = await digitizeRes.json();

  const coordinatesRes = await coordinatesPost(buildRequest('http://localhost:3000/api/embroidery/coordinates', {
    plan: digitize.plan,
    options: {
      defaultRunningStitchLengthMm: 2.5,
      defaultFillSpacingMm: 0.4,
      defaultSatinSpacingMm: 0.35,
      pathAwareFill: true,
      defaultFillAngleDeg: 45,
    },
  }));
  const coordinates = await coordinatesRes.json();

  const compareRes = await comparePost(buildRequest('http://localhost:3000/api/embroidery/compare', {
    svg: trace.svg,
    format: 'dst',
    options: {
      widthMm: 100,
      heightMm: 100,
      includePreviewSvg: true,
      classificationMode: analyze.analysis?.recommendedPipeline === 'logo-fill' ? 'logo-fill' : undefined,
      enablePatchModernPreview: patchLane,
      patchPrep: patchLane ? prepare.patchPrep : undefined,
      preparedFillCount: patchLane ? prepare.summary?.fillCount : undefined,
      preparedObjects: patchLane ? prepare.objects : undefined,
      patchCoordinateSafety: patchLane
        ? {
          pathAwareFill: true,
          fillAngleDeg: 45,
          maxEstimatedFillStitchesPerObject: 15000,
          maxEstimatedFillStitchesTotal: 50000,
          maxCoordinateCommands: MAX_COMMANDS,
          minFillSpacingMm: 0.7,
        }
        : undefined,
    },
  }));
  const compare = await compareRes.json();

  return scoreEmbroideryQuality({
    family: scoreFamilyToQaFamily(fixture.family),
    detectedPipeline: analyze.analysis?.recommendedPipeline,
    objectCountsByRole: {
      fill: prepare.summary?.fillCount ?? 0,
      satin: prepare.summary?.satinCount ?? 0,
      running: prepare.summary?.runningCount ?? 0,
      ignored: prepare.summary?.ignoredCount ?? 0,
      review: prepare.summary?.reviewCount ?? 0,
      total: prepare.summary?.objectCount ?? 0,
    },
    stitchCount: {
      coordinate: coordinates.coordinatePlan?.summary?.stitchCount ?? 0,
      legacy: compare.legacy?.metrics?.stitchCount,
      modern: compare.modern?.metrics?.stitchCount,
    },
    commandCount: {
      coordinate: coordinates.coordinatePlan?.summary?.commandCount ?? 0,
      modern: compare.modern?.pipelineDebug?.patchPipelineDebug?.coordinateSummary?.commandCount
        ?? compare.modern?.metrics?.commandCount,
      maxAllowed: MAX_COMMANDS,
    },
    coordinateWarnings: coordinates.coordinatePlan?.warnings ?? [],
    modernSuccess: Boolean(compare.modern?.success),
    modernErrors: Array.isArray(compare.modern?.errors) ? compare.modern.errors : [],
    modernWarnings: Array.isArray(compare.modern?.warnings) ? compare.modern.warnings : [],
    exportDebug: compare.modern?.pipelineDebug?.patchPipelineDebug?.exportDebug,
    logoPrep: prepare.logoPrep,
    patchPrep: prepare.patchPrep,
    patchPipelineDebug: compare.modern?.pipelineDebug?.patchPipelineDebug,
    reasonsContext: {
      modernEligible:
        (analyze.analysis?.recommendedPipeline === 'logo-fill' && Boolean(compare.modern?.success))
        || (patchLane && Boolean(compare.modern?.success)),
    },
  });
}

const selectedFixtures = embroideryFamilyFixtures
  .map((fixture) => fixtureById(fixture.id))
  .filter((fixture) => fs.existsSync(path.join(FIXTURES_DIR, fixture.fixture)));
const describeWithFixtureCorpus = selectedFixtures.length > 0 || hasExplicitFixturesDir
  ? describe
  : describe.skip;

describeWithFixtureCorpus('manual QA quality score coverage (12B)', () => {

  it('produces score objects with reasons across the fixture families', async () => {
    expect(selectedFixtures.length).toBeGreaterThanOrEqual(6);

    const scored = [] as Array<{ id: string; family: string; score: ReturnType<typeof scoreEmbroideryQuality> }>;
    for (const fixture of selectedFixtures) {
      // eslint-disable-next-line no-await-in-loop
      const score = await collectFixtureSignals(fixture);
      scored.push({ id: fixture.id, family: fixture.family, score });
    }

    for (const entry of scored) {
      expect(entry.score.overallQuality).toMatch(/^(blocked|poor|mixed|promising)$/);
      expect(entry.score.reasons.length).toBeGreaterThan(0);
    }

    const families = new Set(scored.map((entry) => entry.family));
    expect(families.has('logo-flat')).toBe(true);
    expect(families.has('line-art')).toBe(true);
    expect(families.has('patch-illustration') || families.has('photo-like-manual-review')).toBe(true);

    const familyCounts = scored.reduce<Record<string, number>>((counts, entry) => {
      counts[entry.family] = (counts[entry.family] ?? 0) + 1;
      return counts;
    }, {});
    expect(familyCounts['logo-flat'] ?? 0).toBeGreaterThanOrEqual(2);
    expect(familyCounts['line-art'] ?? 0).toBeGreaterThanOrEqual(2);
    expect(familyCounts['patch-illustration'] ?? 0).toBeGreaterThanOrEqual(2);
    expect(familyCounts['photo-like-manual-review'] ?? 0).toBeGreaterThanOrEqual(2);

    const observedBands = new Set(scored.map((entry) => entry.score.overallQuality));
    expect(observedBands.size).toBeGreaterThanOrEqual(2);

    const stressScored = selectedFixtures
      .filter((fixture) => fixture.evidenceTier === 'stress-edge')
      .map((fixture) => {
        const scoredFixture = scored.find((entry) => entry.id === fixture.id);
        return { fixture, scoredFixture };
      })
      .filter((entry): entry is {
        fixture: EmbroideryFamilyFixture;
        scoredFixture: { id: string; family: string; score: ReturnType<typeof scoreEmbroideryQuality> };
      } => Boolean(entry.scoredFixture));

    const stressCounts = stressScored.reduce<Record<EmbroideryFixtureFamily, number>>((counts, entry) => {
      counts[entry.fixture.family] = (counts[entry.fixture.family] ?? 0) + 1;
      return counts;
    }, {
      'logo-flat': 0,
      'line-art': 0,
      'patch-illustration': 0,
      'photo-like-manual-review': 0,
    });

    for (const [family, floor] of Object.entries(embroideryFamilyStressCoverageFloors) as Array<[EmbroideryFixtureFamily, number]>) {
      expect(stressCounts[family]).toBeGreaterThanOrEqual(floor);
    }

    for (const entry of stressScored) {
      expect(entry.fixture.policy.allowedQualityBands).toContain(entry.scoredFixture.score.overallQuality);
    }

    const photoLikes = scored.filter((entry) => entry.family === 'photo-like-manual-review');
    for (const photoLike of photoLikes) {
      expect(photoLike.score.overallQuality).toBe('blocked');
      expect(photoLike.score.reasons).toEqual(expect.arrayContaining([
        'photo-like/manual-review input was not promoted to modern export',
        'no unsafe coordinate/export behavior was attempted',
      ]));
    }
  });
});
