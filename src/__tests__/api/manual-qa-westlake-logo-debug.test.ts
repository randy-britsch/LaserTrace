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
const westlakeTest = fs.existsSync(WESTLAKE_FILE) ? test : test.skip;
const slcTest = fs.existsSync(SLC_FILE) ? test : test.skip;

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

describe('manual QA logo prep debug reporting', () => {
  westlakeTest('reports remaining reviewed logo objects with reason metadata', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);

    const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
    const analyze = await analyzeRes.json();
    const traceRes = await colorTracePost(buildRequest('http://localhost:3000/api/color-trace', { imageData }));
    const trace = await traceRes.json();
    const prepareRes = await preparePost(buildRequest('http://localhost:3000/api/embroidery/prepare', {
      imageData,
      svgContent: trace.svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    }));
    const prepare = await prepareRes.json();

    expect(analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect(prepare.logoPrep).toBeDefined();
    expect(prepare.logoPrep.remainingReviewObjects.length).toBe(prepare.summary.reviewCount);
    expect(prepare.logoPrep.remainingReviewObjects.every((item: { reason?: string }) => typeof item.reason === 'string' && item.reason.length > 0)).toBe(true);
    expect(prepare.logoPrep.remainingReviewObjects.some((item: { reason?: string }) => item.reason === 'background-like')).toBe(true);
  });

  slcTest('does not add logo prep debug metadata for non-logo flows', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);

    const analyzeRes = await analyzePost(buildRequest('http://localhost:3000/api/embroidery/analyze', { imageData }));
    const analyze = await analyzeRes.json();
    const traceRes = await colorTracePost(buildRequest('http://localhost:3000/api/color-trace', { imageData }));
    const trace = await traceRes.json();
    const prepareRes = await preparePost(buildRequest('http://localhost:3000/api/embroidery/prepare', {
      imageData,
      svgContent: trace.svg,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
    }));
    const prepare = await prepareRes.json();

    expect(analyze.analysis.recommendedPipeline).not.toBe('logo-fill');
    expect(prepare.logoPrep).toBeUndefined();
  });
});
