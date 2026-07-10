import { NextRequest } from 'next/server';
import { POST } from '@/app/api/embroidery/digitize/route';
import type { EmbroideryObject } from '@/lib/embroidery/object-model';

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/digitize', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

function makeObject(id: string, role: EmbroideryObject['role'], hex: string, x: number, y: number): EmbroideryObject {
  return {
    id,
    source: { kind: 'svg-path' },
    role,
    color: { hex },
    geometry: {
      pathData: `M ${x} ${y} L ${x + 10} ${y} L ${x + 10} ${y + 10} L ${x} ${y + 10} Z`,
      bounds: { x, y, width: 10, height: 10 },
      areaMm2: 100,
      minWidthMm: 10,
      maxWidthMm: 10,
    },
    stitch: {
      density: 0.45,
      stitchAngle: 45,
      underlay: true,
      pullCompensationMm: 0.2,
    },
    warnings: [],
  };
}

describe('POST /api/embroidery/digitize', () => {
  it('validates objects array', async () => {
    const res = await POST(buildRequest({ objects: 'bad' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('validates object entries', async () => {
    const res = await POST(buildRequest({ objects: [{ foo: 'bar' }] }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns plan and summary', async () => {
    const objects = [
      makeObject('a', 'fill', '#111111', 0, 0),
      makeObject('b', 'satin', '#111111', 30, 0),
      makeObject('c', 'running', '#222222', 60, 0),
      makeObject('d', 'review', '#333333', 90, 0),
    ];

    const res = await POST(buildRequest({
      objects,
      options: {
        widthMm: 120,
        heightMm: 80,
        trimDistanceMm: 8,
        groupByColor: true,
      },
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);

    expect(data).toMatchObject({
      plan: {
        id: expect.any(String),
        sourceObjectIds: expect.any(Array),
        widthMm: expect.any(Number),
        heightMm: expect.any(Number),
        units: 'mm',
        threadPalette: expect.any(Array),
        operations: expect.any(Array),
        summary: {
          operationCount: expect.any(Number),
          fillCount: expect.any(Number),
          satinCount: expect.any(Number),
          runningCount: expect.any(Number),
          colorChangeCount: expect.any(Number),
          trimCount: expect.any(Number),
          estimatedStitchCount: expect.any(Number),
          estimatedThreadChanges: expect.any(Number),
        },
        warnings: expect.any(Array),
      },
      previewSvg: expect.any(String),
    });

    expect(data.plan.operations.length).toBeGreaterThan(0);
  });
});
