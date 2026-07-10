import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '@/app/api/color-trace/route';
import { POST as preparePost } from '@/app/api/embroidery/prepare/route';

const { dir: FIXTURES_DIR } = resolveEmbroideryFixtureCorpus();
const WESTLAKE_FILE = path.join(FIXTURES_DIR, 'westlake-logo.png');
const SLC_FILE = path.join(FIXTURES_DIR, 'slc-temple.png');
const PLUMERIA_FILE = path.join(FIXTURES_DIR, 'plumeria.png');

const westlakeTest = fs.existsSync(WESTLAKE_FILE) ? test : test.skip;
const slcTest = fs.existsSync(SLC_FILE) ? test : test.skip;
const plumeriaTest = fs.existsSync(PLUMERIA_FILE) ? test : test.skip;

jest.setTimeout(30000);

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
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

async function runPrepare(imageData: string, regularizationEnabled: boolean): Promise<{ analyze: any; prepare: any }> {
  const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
  const analyze = await analyzeRes.json();
  const traceRes = await colorTracePost(buildRequest('http://localhost:3000/api/color-trace', { imageData }));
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
    patchRegularization: regularizationEnabled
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

  return { analyze, prepare };
}

describe('manual QA patch contour regularization prototype', () => {
  plumeriaTest('emits regularization diagnostics and candidate outcomes for patch flow', async () => {
    const imageData = await fileToDataUrl(PLUMERIA_FILE);
    const withoutReg = await runPrepare(imageData, false);
    const withReg = await runPrepare(imageData, true);

    expect(['patch-simplified', 'manual-review']).toContain(withoutReg.analyze.analysis.recommendedPipeline);
    expect(withReg.prepare.patchPrep).toBeDefined();
    expect(withReg.prepare.patchPrep.regularization).toBeDefined();

    const regularization = withReg.prepare.patchPrep.regularization;
    expect(regularization.keptReviewCount).toBeGreaterThanOrEqual(0);
    expect(regularization.candidateFillCount).toBeGreaterThanOrEqual(0);
    expect(regularization.closedRegionCount).toBeGreaterThanOrEqual(regularization.candidateFillCount);

    expect(
      withReg.prepare.summary.reviewCount < withoutReg.prepare.summary.reviewCount
      || regularization.candidateFillCount > 0
      || regularization.skippedAmbiguousCount > 0
      || regularization.skippedTooSmallCount > 0
      || regularization.skippedTooLargeCount > 0,
    ).toBe(true);
  });

  westlakeTest('does not include patch regularization diagnostics on logo flow', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);
    const withoutReg = await runPrepare(imageData, false);
    const withReg = await runPrepare(imageData, true);

    expect(withoutReg.analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect(withReg.prepare.patchPrep).toBeUndefined();
    expect(withReg.prepare.summary).toMatchObject(withoutReg.prepare.summary);
  });

  slcTest('does not include patch regularization diagnostics on non-patch flow', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);
    const withoutReg = await runPrepare(imageData, false);
    const withReg = await runPrepare(imageData, true);

    expect(withReg.prepare.patchPrep).toBeUndefined();
    expect(withReg.prepare.summary).toMatchObject(withoutReg.prepare.summary);
  });
});
