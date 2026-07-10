import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '@/app/api/color-trace/route';
import { POST as preparePost } from '@/app/api/embroidery/prepare/route';
import { POST as comparePost } from '@/app/api/embroidery/compare/route';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import {
  embroideryFamilyFixtures,
  type EmbroideryFamilyFixture,
} from '@/__tests__/fixtures/embroidery-family-fixtures';

const fixtureCorpus = resolveEmbroideryFixtureCorpus();
const hasExplicitFixturesDir = fixtureCorpus.explicit;
const FIXTURES_DIR = fixtureCorpus.dir;
const MAX_COMMANDS = 75000;

interface PatchFixtureExpectation {
  fixture: string;
  expectedBehavior: {
    patchPrepPresent: boolean;
    mayHaveFillCandidates: boolean;
    safetyMustHold: boolean;
    modernPreviewOptInOnly: boolean;
    expectManualReview: boolean;
  };
}

interface BridgeRunResult {
  analyze: any;
  trace: any;
  prepare: any;
  compare: any;
}

interface BridgeSetup {
  imageData: string;
  analyze: any;
  trace: any;
  prepare: any;
}

function fixtureById(id: string): EmbroideryFamilyFixture {
  const fixture = embroideryFamilyFixtures.find((entry) => entry.id === id);
  if (!fixture) {
    throw new Error(`Missing fixture manifest entry: ${id}`);
  }
  return fixture;
}

const patchFixtures: PatchFixtureExpectation[] = embroideryFamilyFixtures
  .filter((entry) => entry.expectations.patchPrep)
  .map((entry) => ({
    fixture: entry.fixture,
    expectedBehavior: {
      patchPrepPresent: Boolean(entry.expectations.patchPrep),
      mayHaveFillCandidates: true,
      safetyMustHold: Boolean(entry.expectations.safetyMustHold),
      modernPreviewOptInOnly: Boolean(entry.expectations.patchPreviewOptInOnly),
      expectManualReview: Boolean(entry.expectations.expectManualReview),
    },
  }));

const WESTLAKE_FILE = path.join(FIXTURES_DIR, fixtureById('westlake-logo').fixture);
const SLC_FILE = path.join(FIXTURES_DIR, fixtureById('slc-temple').fixture);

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

async function preparePatchBridge(imageData: string): Promise<BridgeSetup> {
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

  const prepareRes = await preparePost(buildRequest('http://localhost:3000/api/embroidery/prepare', {
    imageData,
    svgContent: trace.svg,
    hoopWidthMm: 100,
    hoopHeightMm: 100,
    patchSimplification: {
      enabled: true,
      maxColors: 6,
      minRegionAreaMm2: 1.8,
      mergeTinyRegions: true,
      smoothRegions: true,
    },
    patchRegularization: {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.7,
      maxClosedRegionCount: 50,
    },
  }));
  const prepare = await prepareRes.json();

  return { imageData, analyze, trace, prepare };
}

async function comparePatchBridge(setup: BridgeSetup, enablePatchPreview: boolean): Promise<any> {
  const compareRes = await comparePost(buildRequest('http://localhost:3000/api/embroidery/compare', {
    svg: setup.trace.svg,
    format: 'dst',
    options: {
      widthMm: 100,
      heightMm: 100,
      includePreviewSvg: true,
      classificationMode: setup.analyze.analysis?.recommendedPipeline === 'logo-fill' ? 'logo-fill' : undefined,
      enablePatchModernPreview: enablePatchPreview,
      patchPrep: setup.prepare.patchPrep,
      preparedFillCount: setup.prepare.summary?.fillCount,
      preparedObjects: setup.prepare.objects,
      patchCoordinateSafety: {
        pathAwareFill: true,
        fillAngleDeg: 45,
        maxEstimatedFillStitchesPerObject: 15000,
        maxEstimatedFillStitchesTotal: 50000,
        maxCoordinateCommands: MAX_COMMANDS,
        minFillSpacingMm: 0.7,
      },
    },
  }));
  return compareRes.json();
}

async function runPatchBridge(imageData: string, enablePatchPreview: boolean): Promise<BridgeRunResult> {
  const setup = await preparePatchBridge(imageData);
  const compare = await comparePatchBridge(setup, enablePatchPreview);
  return { analyze: setup.analyze, trace: setup.trace, prepare: setup.prepare, compare };
}

const availablePatchFixtures = patchFixtures.filter((entry) =>
  fs.existsSync(path.join(FIXTURES_DIR, entry.fixture)),
);
const describeWithFixtureCorpus = availablePatchFixtures.length > 0 || hasExplicitFixturesDir
  ? describe
  : describe.skip;

describeWithFixtureCorpus('manual QA patch family expansion (11C-7)', () => {

  it('includes more than one patch/illustration fixture in local QA corpus', () => {
    expect(availablePatchFixtures.length).toBeGreaterThan(1);
  });

  it('proves family-level patch behavior and safety across multiple fixtures', async () => {
    const runs: Array<{
      fixture: string;
      analyze: any;
      prepare: any;
      compareEnabled: any;
      compareDisabled: any;
    }> = [];

    for (const fixture of availablePatchFixtures) {
      const filePath = path.join(FIXTURES_DIR, fixture.fixture);
      const imageData = await fileToDataUrl(filePath);

      const setup = await preparePatchBridge(imageData);
      // Verify the bridge only appears when patch preview is explicitly enabled.
      const enabledCompare = await comparePatchBridge(setup, true);
      const disabledCompare = await comparePatchBridge(setup, false);

      runs.push({
        fixture: fixture.fixture,
        analyze: setup.analyze,
        prepare: setup.prepare,
        compareEnabled: enabledCompare,
        compareDisabled: disabledCompare,
      });

      expect(setup.prepare.success).toBe(true);
      expect(enabledCompare.success).toBe(true);
      expect(enabledCompare.legacy?.success).toBe(true);
      expect(enabledCompare.modern?.success).toBe(true);

      if (fixture.expectedBehavior.patchPrepPresent) {
        expect(setup.prepare.patchPrep).toBeDefined();
      }
      if (fixture.expectedBehavior.mayHaveFillCandidates) {
        expect((setup.prepare.patchPrep?.regularization?.candidateFillCount ?? 0) + (setup.prepare.summary?.fillCount ?? 0)).toBeGreaterThan(0);
      }
      if (fixture.expectedBehavior.expectManualReview) {
        expect(setup.analyze.analysis?.recommendedPipeline).toBe('manual-review');
      }
      if (fixture.expectedBehavior.modernPreviewOptInOnly) {
        expect(disabledCompare.modern?.pipelineDebug?.patchPipelineDebug).toBeUndefined();
      }

      const bridge = enabledCompare.modern?.pipelineDebug?.patchPipelineDebug;
      if (bridge) {
        if (fixture.expectedBehavior.safetyMustHold) {
          expect(bridge.coordinateSummary.commandCount).toBeLessThanOrEqual(MAX_COMMANDS);
        }
        expect(bridge.exportDebug.errorMessage ?? '').toBe('');
      }
    }

    const nonPlumeria = runs.filter((run) => run.fixture.toLowerCase() !== 'plumeria.png');

    // Acceptance: at least one non-Plumeria fixture reaches patchPrep diagnostics.
    const nonPlumeriaWithPatchPrep = nonPlumeria.filter((run) => run.prepare.patchPrep);
    expect(nonPlumeriaWithPatchPrep.length).toBeGreaterThan(0);

    // Acceptance: at least one non-Plumeria fixture reaches coordinate preview safely,
    // or has explicit stage diagnostics explaining why it did not.
    const nonPlumeriaWithPreviewFill = nonPlumeria.filter((run) => {
      const bridge = run.compareEnabled.modern?.pipelineDebug?.patchPipelineDebug;
      return (bridge?.coordinateSummary?.fillCommandCount ?? 0) > 0
        && (bridge?.coordinateSummary?.commandCount ?? 0) <= MAX_COMMANDS;
    });

    const nonPlumeriaWithExplicitReason = nonPlumeria.filter((run) => {
      const bridge = run.compareEnabled.modern?.pipelineDebug?.patchPipelineDebug;
      if (!bridge) return false;
      const fillObjects = bridge.objectSummary?.fill ?? 0;
      const fillOps = bridge.stitchPlanSummary?.fillOps ?? 0;
      const fillCommands = bridge.coordinateSummary?.fillCommandCount ?? 0;
      return (fillObjects > 0 && fillOps === 0) || (fillOps > 0 && fillCommands === 0);
    });

    expect(nonPlumeriaWithPreviewFill.length + nonPlumeriaWithExplicitReason.length).toBeGreaterThan(0);
  });

  const westlakeTest = fs.existsSync(WESTLAKE_FILE) ? test : test.skip;
  const slcTest = fs.existsSync(SLC_FILE) ? test : test.skip;

  westlakeTest('keeps Westlake unchanged (no patchPipelineDebug)', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);
    const run = await runPatchBridge(imageData, true);

    expect(run.analyze.analysis?.recommendedPipeline).toBe('logo-fill');
    expect(run.compare.modern?.pipelineDebug?.patchPipelineDebug).toBeUndefined();
  });

  slcTest('keeps SLC unchanged (no patchPipelineDebug)', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);
    const run = await runPatchBridge(imageData, true);

    expect(run.compare.modern?.pipelineDebug?.patchPipelineDebug).toBeUndefined();
  });
});
