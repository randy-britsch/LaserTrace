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

async function runPrepare(imageData: string, enablePatchSimplification: boolean): Promise<{ analyze: any; prepare: any }> {
  const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
  const analyze = await analyzeRes.json();
  const traceRes = await colorTracePost(buildRequest('http://localhost:3000/api/color-trace', { imageData }));
  const trace = await traceRes.json();
  const prepareRes = await preparePost(buildRequest('http://localhost:3000/api/embroidery/prepare', {
    imageData,
    svgContent: trace.svg,
    hoopWidthMm: 100,
    hoopHeightMm: 100,
    patchSimplification: enablePatchSimplification
      ? {
        enabled: true,
        maxColors: 6,
        minRegionAreaMm2: 1.8,
        mergeTinyRegions: true,
        smoothRegions: true,
      }
      : undefined,
  }));
  const prepare = await prepareRes.json();

  return { analyze, prepare };
}

describe('manual QA patch simplification prototype', () => {
  plumeriaTest('produces simplification counts and clearer candidates for patch/illustration flow', async () => {
    const imageData = await fileToDataUrl(PLUMERIA_FILE);
    const base = await runPrepare(imageData, false);
    const simplified = await runPrepare(imageData, true);

    expect(['patch-simplified', 'manual-review']).toContain(base.analyze.analysis.recommendedPipeline);
    expect(base.prepare.patchPrep).toBeDefined();
    expect(simplified.prepare.patchPrep).toBeDefined();
    expect(simplified.prepare.patchPrep.simplification).toBeDefined();

    const simplification = simplified.prepare.patchPrep.simplification;
    expect(simplification.inputObjectCount).toBe(base.prepare.summary.objectCount);
    expect(simplification.outputObjectCount).toBe(simplified.prepare.summary.objectCount);
    expect(simplification.simplifiedColorCount).toBeLessThanOrEqual(6);
    expect(simplification.candidateFillCount).toBeGreaterThanOrEqual(0);

    expect(
      simplified.prepare.summary.reviewCount < base.prepare.summary.reviewCount
      || simplification.candidateFillCount > 0
      || simplification.simplifiedColorCount < (simplification.estimatedOriginalColorCount ?? Number.POSITIVE_INFINITY)
      || simplification.mergedRegionCount > 0,
    ).toBe(true);
  });

  westlakeTest('does not apply patch simplification to logo flows', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);
    const base = await runPrepare(imageData, false);
    const simplified = await runPrepare(imageData, true);

    expect(base.analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect(simplified.prepare.patchPrep).toBeUndefined();
    expect(simplified.prepare.logoPrep).toBeDefined();
    expect(simplified.prepare.summary).toMatchObject(base.prepare.summary);
  });

  slcTest('does not apply patch simplification to non-patch line-art flows', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);
    const base = await runPrepare(imageData, false);
    const simplified = await runPrepare(imageData, true);

    expect(base.analyze.analysis.recommendedPipeline).not.toBe('logo-fill');
    expect(simplified.prepare.patchPrep).toBeUndefined();
    expect(simplified.prepare.summary).toMatchObject(base.prepare.summary);
  });
});
