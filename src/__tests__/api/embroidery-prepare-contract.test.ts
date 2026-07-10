import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/embroidery/prepare/route';

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/embroidery/prepare', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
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

describe('POST /api/embroidery/prepare response contract', () => {
  it('returns stable top-level and object schema', async () => {
    const imageData = await createDataUrl();
    const svgContent = '<svg viewBox="0 0 100 100"><path id="a" d="M 0 0 L 40 0 L 40 40 L 0 40 Z" fill="#003366"/><path id="b" d="M 60 10 L 95 10 L 95 20" stroke="#111111" fill="none"/></svg>';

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

    expect(data).toEqual(
      expect.objectContaining({
        analysis: expect.any(Object),
        objects: expect.any(Array),
        summary: expect.objectContaining({
          objectCount: expect.any(Number),
          fillCount: expect.any(Number),
          satinCount: expect.any(Number),
          runningCount: expect.any(Number),
          ignoredCount: expect.any(Number),
          reviewCount: expect.any(Number),
          warnings: expect.any(Array),
        }),
      }),
    );

    for (const object of data.objects as Array<Record<string, unknown>>) {
      expect(object).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          role: expect.stringMatching(/^(fill|satin|running|ignore|review|applique)$/),
          source: expect.any(Object),
          color: expect.any(Object),
          geometry: expect.objectContaining({
            bounds: expect.any(Object),
          }),
          stitch: expect.any(Object),
          warnings: expect.any(Array),
        }),
      );
    }
  });
});
