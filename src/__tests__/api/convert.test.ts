/**
 * Tests for POST /api/convert
 *
 * These test the route handler directly by constructing NextRequest objects.
 */

import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/convert/route';
import * as processing from '@/lib/processing';

// Helper to build a NextRequest with JSON body
function buildRequest(body: Record<string, unknown>, headers?: Record<string, string>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/convert', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
      ...headers,
    },
  });
}

// Helper to create a base64-encoded test image
async function createBase64Image(w = 20, h = 20): Promise<string> {
  const buf = await sharp({
    create: { width: w, height: h, channels: 3, background: { r: 100, g: 100, b: 100 } },
  }).png().toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

describe('POST /api/convert', () => {
  it('passes the compact satin centerline option through route validation', async () => {
    const vectorize = jest.spyOn(processing, 'vectorize').mockResolvedValue({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><path d="M1 1 L19 1" stroke="#000000" fill="none"/></svg>',
      pathCount: 1,
      nodeCount: 2,
    });
    try {
      const imageData = await createBase64Image();
      const response = await POST(buildRequest({
        imageData,
        settings: { centerLine: true, preserveCenterlineBranches: true },
      }));
      expect(response.status).toBe(200);
      expect(vectorize).toHaveBeenCalled();
      expect(vectorize.mock.calls[0][3].preserveCenterlineBranches).toBe(true);
    } finally {
      vectorize.mockRestore();
    }
  });

  it('streams measured centerline work before the final SVG', async () => {
    const line = Buffer.from('<svg width="256" height="256"><path d="M20 128H236" stroke="black" stroke-width="3"/></svg>');
    const image = await sharp({ create: { width: 256, height: 256, channels: 3, background: 'white' } })
      .composite([{ input: line }]).png().toBuffer();
    const imageData = `data:image/png;base64,${image.toString('base64')}`;
    const request = buildRequest({
      imageData,
      settings: { centerLine: true, threshold: 128, minFeatureSize: 1, outputWidth: 100, outputHeight: 100 },
    }, { Accept: 'application/x-ndjson' });
    const response = await POST(request);
    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('"type":"progress"');
    let remainder = '';
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      remainder += new TextDecoder().decode(chunk.value);
    }
    const events = remainder.trim().split('\n').map(line => JSON.parse(line));
    expect(events.some(event => event.type === 'progress' && event.progress.detail.startsWith('Thinning pass'))).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'result', success: true, result: { svg: expect.stringContaining('<svg') } });
  });

  it('should return 400 when no image data provided', async () => {
    const req = buildRequest({ imageData: '', settings: {} });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('No image data');
  });

  it('should return 413 when content-length exceeds limit', async () => {
    const req = buildRequest(
      { imageData: 'x', settings: {} },
      { 'content-length': String(20 * 1024 * 1024) },
    );
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(413);
    expect(data.success).toBe(false);
    expect(data.error).toContain('too large');
  });

  it('should successfully convert a valid image', async () => {
    const imageData = await createBase64Image(30, 30);
    const req = buildRequest({
      imageData,
      settings: {
        threshold: 128,
        thresholdMode: 'binary',
        edgeDetection: false,
        smoothing: 0,
        invert: false,
        mode: 'fill',
        detailLevel: 5,
        pathSimplification: 5,
        minFeatureSize: 4,
        outputWidth: 100,
        outputHeight: 100,
        dpi: 96,
        engine: 'potrace',
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.result).toBeDefined();
    expect(data.result.svg).toContain('<svg');
    expect(typeof data.result.pathCount).toBe('number');
    expect(typeof data.result.nodeCount).toBe('number');
    expect(typeof data.result.width).toBe('number');
    expect(typeof data.result.height).toBe('number');
    expect(typeof data.result.processingTimeMs).toBe('number');
    expect(data.result.quality).toMatchObject({
      originalWidth: 30,
      originalHeight: 30,
      upscaled: true,
    });
    expect(data.result.width).toBeGreaterThan(30);
  });

  it('should validate and clamp settings', async () => {
    const imageData = await createBase64Image();
    const req = buildRequest({
      imageData,
      settings: {
        threshold: 999,       // should clamp to 255
        smoothing: -5,         // should clamp to 0
        detailLevel: 50,       // should clamp to 10
        outputWidth: 0,        // should clamp to 1
        dpi: 10000,            // should clamp to 600
        thresholdMode: 'invalid',
        mode: 'invalid',
        engine: 'invalid',
      },
    });
    const res = await POST(req);
    const data = await res.json();

    // Should still succeed because invalid values get clamped/defaulted
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
  });

  it('should handle line mode', async () => {
    const imageData = await createBase64Image();
    const req = buildRequest({
      imageData,
      settings: {
        threshold: 128,
        thresholdMode: 'binary',
        edgeDetection: false,
        smoothing: 0,
        invert: false,
        mode: 'line',
        detailLevel: 5,
        pathSimplification: 5,
        minFeatureSize: 4,
        outputWidth: 100,
        outputHeight: 100,
        dpi: 96,
        engine: 'potrace',
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(data.success).toBe(true);
  });

  it('should handle adaptive threshold mode', async () => {
    const imageData = await createBase64Image(40, 40);
    const req = buildRequest({
      imageData,
      settings: {
        threshold: 128,
        thresholdMode: 'adaptive',
        edgeDetection: false,
        smoothing: 1,
        invert: false,
        mode: 'fill',
        detailLevel: 5,
        pathSimplification: 5,
        minFeatureSize: 4,
        outputWidth: 100,
        outputHeight: 100,
        dpi: 96,
        engine: 'potrace',
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(data.success).toBe(true);
  });

  it('should handle image with data URI prefix stripped', async () => {
    const buf = await sharp({
      create: { width: 15, height: 15, channels: 3, background: { r: 50, g: 50, b: 50 } },
    }).png().toBuffer();
    const base64 = buf.toString('base64');
    // Without data URI prefix
    const req = buildRequest({
      imageData: base64,
      settings: {
        threshold: 128,
        thresholdMode: 'binary',
        edgeDetection: false,
        smoothing: 0,
        invert: false,
        mode: 'fill',
        detailLevel: 5,
        pathSimplification: 5,
        minFeatureSize: 4,
        outputWidth: 100,
        outputHeight: 100,
        dpi: 96,
        engine: 'potrace',
      },
    });
    const res = await POST(req);
    const data = await res.json();

    expect(data.success).toBe(true);
  });
});
