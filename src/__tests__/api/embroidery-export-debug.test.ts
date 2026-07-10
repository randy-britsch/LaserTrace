import { NextRequest } from 'next/server';
import { POST } from '@/app/api/embroidery/export-debug/route';
import type { StitchCoordinatePlan } from '@/lib/embroidery/stitch-coordinates';

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/export-debug', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

function makeCoordinatePlan(): StitchCoordinatePlan {
  return {
    id: 'coords-1',
    units: 'mm',
    widthMm: 100,
    heightMm: 80,
    threadPalette: [
      { id: 'thread-1', colorHex: '#111111' },
      { id: 'thread-2', colorHex: '#ff0000' },
    ],
    commands: [
      { type: 'color-change', x: 0, y: 0, colorHex: '#111111' },
      { type: 'jump', x: 0, y: 0 },
      { type: 'stitch', x: 1, y: 1, colorHex: '#111111' },
      { type: 'stitch', x: 2, y: 1, colorHex: '#111111' },
      { type: 'trim', x: 2, y: 1 },
    ],
    summary: {
      commandCount: 5,
      stitchCount: 2,
      jumpCount: 1,
      trimCount: 1,
      colorChangeCount: 1,
      stopCount: 0,
      threadChanges: 1,
    },
    warnings: [],
  };
}

describe('POST /api/embroidery/export-debug', () => {
  it('validates missing coordinatePlan', async () => {
    const res = await POST(buildRequest({ format: 'dst' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('validates unsupported format', async () => {
    const res = await POST(buildRequest({
      coordinatePlan: makeCoordinatePlan(),
      format: 'xxx',
    }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns file payload for tiny coordinate plan', async () => {
    const res = await POST(buildRequest({
      coordinatePlan: makeCoordinatePlan(),
      format: 'dst',
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data).toMatchObject({
      writerInput: {
        units: 'mm',
        widthMm: expect.any(Number),
        heightMm: expect.any(Number),
        threads: expect.any(Array),
        commands: expect.any(Array),
        metadata: {
          source: 'stitch-coordinate-plan',
          generatedAt: expect.any(String),
          commandCount: expect.any(Number),
          stitchCount: expect.any(Number),
          colorChangeCount: expect.any(Number),
          trimCount: expect.any(Number),
        },
        warnings: expect.any(Array),
      },
      fileBase64: expect.any(String),
      filename: expect.stringMatching(/experimental-stitch-coordinate-plan\.dst$/),
      mimeType: 'application/octet-stream',
      warnings: expect.any(Array),
    });

    expect(data.fileBase64.length).toBeGreaterThan(0);
    expect(data.writerInput.commands[data.writerInput.commands.length - 1].type).toBe('end');
  });
});
