import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import { POST as analyzePost } from '@/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '@/app/api/color-trace/route';
import { POST as preparePost } from '@/app/api/embroidery/prepare/route';
import { POST as comparePost } from '@/app/api/embroidery/compare/route';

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

async function runCompare(imageData: string, enablePatchPreview: boolean): Promise<{ analyze: any; prepare: any; compare: any }> {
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

  const compareRes = await comparePost(buildRequest('http://localhost:3000/api/embroidery/compare', {
    svg: trace.svg,
    format: 'dst',
    options: {
      widthMm: 100,
      heightMm: 100,
      includePreviewSvg: true,
      classificationMode: analyze.analysis.recommendedPipeline === 'logo-fill' ? 'logo-fill' : undefined,
      enablePatchModernPreview: enablePatchPreview,
      patchPrep: prepare.patchPrep,
      preparedFillCount: prepare.summary.fillCount,
      patchCoordinateSafety: {
        pathAwareFill: true,
        fillAngleDeg: 45,
        maxEstimatedFillStitchesPerObject: 15000,
        maxEstimatedFillStitchesTotal: 50000,
        maxCoordinateCommands: 75000,
        minFillSpacingMm: 0.7,
      },
    },
  }));
  const compare = await compareRes.json();

  return { analyze, prepare, compare };
}

describe('manual QA patch coordinate safety preview', () => {
  plumeriaTest('reaches patch coordinate/export preview safely under opt-in gate', async () => {
    const imageData = await fileToDataUrl(PLUMERIA_FILE);
    const { prepare, compare } = await runCompare(imageData, true);

    expect(prepare.patchPrep).toBeDefined();
    expect(prepare.patchPrep.regularization.candidateFillCount).toBeGreaterThan(0);
    expect(prepare.summary.fillCount).toBeGreaterThan(0);

    expect(compare.success).toBe(true);
    expect(compare.modern.pipelineDebug.patchPipelineDebug).toBeDefined();
    expect(compare.modern.success || compare.modern.pipelineDebug.patchPipelineDebug.exportDebug.succeeded === false).toBe(true);

    if (compare.modern.success) {
      expect(compare.modern.pipelineDebug.patchPipelineDebug.coordinateSummary.commandCount).toBeLessThanOrEqual(75000);
      expect(compare.modern.pipelineDebug.patchPipelineDebug.coordinateSummary.stitchCount).toBeLessThanOrEqual(50000);
    }

    const exportDebug = compare.modern.pipelineDebug.patchPipelineDebug.exportDebug;
    expect(exportDebug.succeeded || typeof exportDebug.errorMessage === 'string').toBe(true);
  });

  westlakeTest('keeps westlake logo comparison unchanged with no patchPipelineDebug', async () => {
    const imageData = await fileToDataUrl(WESTLAKE_FILE);
    const { analyze, compare } = await runCompare(imageData, true);

    expect(analyze.analysis.recommendedPipeline).toBe('logo-fill');
    expect(compare.modern.pipelineDebug?.patchPipelineDebug).toBeUndefined();
  });

  slcTest('keeps SLC line-art/manual-review comparison unchanged with no patchPipelineDebug', async () => {
    const imageData = await fileToDataUrl(SLC_FILE);
    const { compare } = await runCompare(imageData, true);

    expect(compare.modern.pipelineDebug?.patchPipelineDebug).toBeUndefined();
  });
});
