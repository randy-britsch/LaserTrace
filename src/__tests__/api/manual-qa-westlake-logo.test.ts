import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { resolveEmbroideryFixtureCorpus } from '@/__tests__/fixtures/embroidery-fixture-corpus';
import { POST } from '@/app/api/embroidery/analyze/route';

const { dir: FIXTURES_DIR } = resolveEmbroideryFixtureCorpus();
const WESTLAKE_FILE = path.join(FIXTURES_DIR, 'westlake-logo.png');
const westlakeTest = fs.existsSync(WESTLAKE_FILE) ? test : test.skip;

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/analyze', {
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

describe('manual QA Westlake logo routing', () => {
  westlakeTest('routes the representative Westlake sample to logo-fill', async () => {
    const imageData = await createWestlakeDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.analysis.detectedType).toBe('logo');
    expect(data.analysis.recommendedPipeline).toBe('logo-fill');
  });
});