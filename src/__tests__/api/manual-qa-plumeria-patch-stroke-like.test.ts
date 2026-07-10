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

async function runPrepare(imageData: string): Promise<{ analyze: any; prepare: any }> {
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
    patchRegularization: {
      enabled: true,
      maxEndpointGapMm: 2,
      minClosedAreaMm2: 4,
      maxClosureAreaRatio: 0.7,
      maxClosedRegionCount: 50,
    },
  }));
  const prepare = await prepareRes.json();

  return { analyze, prepare };
}

describe('manual QA patch stroke-like false positive control', () => {
  plumeriaTest('retains useful candidate fills without promoting all closeable contours', async () => {
    const imageData = await fileToDataUrl(PLUMERIA_FILE);
    const { analyze, prepare } = await runPrepare(imageData);

    expect(['patch-simplified', 'manual-review']).toContain(analyze.analysis.recommendedPipeline);
    expect(prepare.patchPrep).toBeDefined();
    expect(prepare.patchPrep.regularization).toBeDefined();

    const reg = prepare.patchPrep.regularization;
    expect(reg.candidateFillCount).toBeGreaterThan(0);
    expect(reg.candidateFillCount).toBeLessThan(reg.inputReviewCount ?? Number.POSITIVE_INFINITY);
    expect(reg.skippedStrokeLikeCount).toBeGreaterThanOrEqual(0);
    expect(prepare.summary.fillCount).toBeGreaterThan(0);
  });

  westlakeTest('keeps logo flow untouched by stroke-like patch controls', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);
    const { analyze, prepare } = await runPrepare(imageData);

    expect(analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect(prepare.patchPrep).toBeUndefined();
  });

  slcTest('keeps line-art flow untouched by stroke-like patch controls', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);
    const { prepare } = await runPrepare(imageData);

    expect(prepare.patchPrep).toBeUndefined();
  });
});
