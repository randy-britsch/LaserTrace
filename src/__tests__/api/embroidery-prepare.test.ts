import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/embroidery/prepare/route';

function buildRequest(body: Record<string, unknown>, headers?: Record<string, string>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/prepare', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
      ...headers,
    },
  });
}

async function createDataUrl(): Promise<string> {
  const width = 80;
  const height = 80;
  const pixels = Buffer.alloc(width * height * 3, 255);
  for (let y = 10; y < 50; y++) {
    for (let x = 10; x < 50; x++) {
      const i = (y * width + x) * 3;
      pixels[i] = 20;
      pixels[i + 1] = 40;
      pixels[i + 2] = 80;
    }
  }
  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } }).png().toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

describe('POST /api/embroidery/prepare', () => {
  it('validates required input image', async () => {
    const res = await POST(buildRequest({ svgContent: '<svg></svg>' }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('validates required svg content', async () => {
    const imageData = await createDataUrl();
    const res = await POST(buildRequest({ imageData }));
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
  });

  it('returns stable schema with objects and summary', async () => {
    const imageData = await createDataUrl();
    const svgContent = '<svg viewBox="0 0 100 100"><path id="a" d="M 0 0 L 40 0 L 40 40 L 0 40 Z" fill="#003366"/></svg>';

    const res = await POST(buildRequest({
      imageData,
      svgContent,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      includePreviewSvg: true,
    }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);

    expect(data).toMatchObject({
      analysis: {
        detectedType: expect.any(String),
        recommendedPipeline: expect.any(String),
        confidence: expect.any(Number),
      },
      objects: expect.any(Array),
      summary: {
        objectCount: expect.any(Number),
        fillCount: expect.any(Number),
        satinCount: expect.any(Number),
        runningCount: expect.any(Number),
        ignoredCount: expect.any(Number),
        reviewCount: expect.any(Number),
        warnings: expect.any(Array),
      },
      previewSvg: expect.any(String),
    });

    expect(data.objects.length).toBeGreaterThan(0);
    expect(data.objects[0]).toMatchObject({
      id: expect.any(String),
      source: {
        kind: expect.any(String),
      },
      role: expect.any(String),
      color: {
        hex: expect.any(String),
      },
      geometry: {
        bounds: {
          x: expect.any(Number),
          y: expect.any(Number),
          width: expect.any(Number),
          height: expect.any(Number),
        },
      },
      warnings: expect.any(Array),
    });
  });
});
