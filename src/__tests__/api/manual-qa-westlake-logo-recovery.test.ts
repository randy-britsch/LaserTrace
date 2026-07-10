import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '@/app/api/color-trace/route';
import { POST as preparePost } from '@/app/api/embroidery/prepare/route';
import { POST as digitizePost } from '@/app/api/embroidery/digitize/route';
import { POST as coordinatesPost } from '@/app/api/embroidery/coordinates/route';
import { POST as exportDebugPost } from '@/app/api/embroidery/export-debug/route';

const { dir: FIXTURES_DIR } = resolveEmbroideryFixtureCorpus();
const WESTLAKE_FILE = path.join(FIXTURES_DIR, 'westlake-logo.png');
const westlakeTest = fs.existsSync(WESTLAKE_FILE) ? test : test.skip;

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

async function createWestlakeDataUrl(): Promise<string> {
  const bytes = await fs.promises.readFile(WESTLAKE_FILE);
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

describe('manual QA Westlake logo recovery', () => {
  westlakeTest('recovers reviewed logo regions while keeping coordinate generation bounded', async () => {
    const imageData = await createWestlakeDataUrl();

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

    const digitizeRes = await digitizePost(buildRequest('http://localhost:3000/api/embroidery/digitize', {
      objects: prepare.objects,
      options: {
        widthMm: 100,
        heightMm: 100,
        trimDistanceMm: 8,
        groupByColor: true,
        classificationMode: 'logo-fill',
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

    const exportRes = await exportDebugPost(buildRequest('http://localhost:3000/api/embroidery/export-debug', {
      coordinatePlan: coordinates.coordinatePlan,
      format: 'dst',
    }));
    const exported = await exportRes.json();

    expect(analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect((prepare.summary.fillCount ?? 0) + (prepare.summary.satinCount ?? 0)).toBeGreaterThanOrEqual(2);
    expect(prepare.summary.reviewCount).toBeLessThan(5);
    expect(coordinates.coordinatePlan.summary.stitchCount).toBeLessThan(75000);
    expect(exportRes.status).toBe(200);
    expect(exported.success).toBe(true);
  });
});
