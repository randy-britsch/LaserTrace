import { NextRequest } from 'next/server';
import { POST } from '@/app/api/embroidery/coordinates/route';
import type { StitchPlan } from '@/lib/embroidery/stitch-plan';

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/coordinates', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

function makePlan(): StitchPlan {
  return {
    id: 'plan-1',
    sourceObjectIds: ['obj-1'],
    widthMm: 100,
    heightMm: 80,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#111111' }],
    operations: [
      {
        id: 'op-1',
        type: 'running',
        objectId: 'obj-1',
        colorHex: '#111111',
        geometry: {
          points: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
        },
        stitchSettings: {},
        estimatedStitches: 8,
        warnings: [],
      },
    ],
    summary: {
      operationCount: 1,
      fillCount: 0,
      satinCount: 0,
      runningCount: 1,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 8,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

describe('POST /api/embroidery/coordinates', () => {
  it('validates missing plan', async () => {
    const res = await POST(buildRequest({}));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns coordinatePlan and previewSvg', async () => {
    const res = await POST(buildRequest({
      plan: makePlan(),
      options: {
        defaultRunningStitchLengthMm: 2.5,
        defaultFillSpacingMm: 0.4,
        defaultSatinSpacingMm: 0.35,
      },
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data).toMatchObject({
      coordinatePlan: {
        id: expect.any(String),
        units: 'mm',
        widthMm: expect.any(Number),
        heightMm: expect.any(Number),
        threadPalette: expect.any(Array),
        commands: expect.any(Array),
        summary: {
          commandCount: expect.any(Number),
          stitchCount: expect.any(Number),
          jumpCount: expect.any(Number),
          trimCount: expect.any(Number),
          colorChangeCount: expect.any(Number),
          stopCount: expect.any(Number),
          threadChanges: expect.any(Number),
        },
        warnings: expect.any(Array),
      },
      previewSvg: expect.any(String),
    });
  });
});
