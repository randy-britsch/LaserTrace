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

function makePatchFillPlan(): StitchPlan {
  return {
    id: 'patch-plan-1',
    sourceObjectIds: ['patch-1'],
    widthMm: 100,
    heightMm: 100,
    units: 'mm',
    threadPalette: [{ id: 'thread-1', colorHex: '#336699' }],
    operations: [
      {
        id: 'fill-op-1',
        type: 'fill',
        objectId: 'patch-1',
        colorHex: '#336699',
        geometry: {
          bounds: { x: 10, y: 10, width: 70, height: 60 },
        },
        stitchSettings: {
          density: 1,
        },
        estimatedStitches: 40000,
        warnings: [],
      },
    ],
    summary: {
      operationCount: 1,
      fillCount: 1,
      satinCount: 0,
      runningCount: 0,
      colorChangeCount: 0,
      trimCount: 0,
      estimatedStitchCount: 40000,
      estimatedThreadChanges: 0,
    },
    warnings: [],
  };
}

describe('POST /api/embroidery/coordinates patch safety', () => {
  it('keeps coordinate command count bounded under conservative patch limits', async () => {
    const res = await POST(buildRequest({
      plan: makePatchFillPlan(),
      options: {
        defaultFillSpacingMm: 0.4,
        defaultFillAngleDeg: 45,
        pathAwareFill: true,
        maxEstimatedFillStitchesPerObject: 15000,
        maxEstimatedFillStitchesTotal: 50000,
        minFillSpacingMm: 0.7,
        maxCoordinateCommands: 75000,
      },
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.coordinatePlan.summary.commandCount).toBeLessThanOrEqual(75000);
    expect(Array.isArray(data.coordinatePlan.warnings)).toBe(true);
  });

  it('fails gracefully when maxCoordinateCommands is too tight', async () => {
    const res = await POST(buildRequest({
      plan: makePatchFillPlan(),
      options: {
        defaultFillSpacingMm: 0.4,
        pathAwareFill: true,
        maxCoordinateCommands: 10,
      },
    }));
    const data = await res.json();

    expect(res.status).toBe(500);
    expect(data.success).toBe(false);
    expect(String(data.error)).toContain('Coordinate command limit exceeded');
  });
});
