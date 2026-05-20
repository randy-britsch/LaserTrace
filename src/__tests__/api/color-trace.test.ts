import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST } from '@/app/api/color-trace/route';

jest.mock('potrace', () => ({
  trace: jest.fn((_input, _options, callback) => {
    callback(
      null,
      '<svg><path d="M0 0L10 0L10 10L0 10Z M3 3L7 3L7 7L3 7Z"/></svg>',
    );
  }),
}));

function buildRequest(body: Record<string, unknown>): NextRequest {
  const jsonBody = JSON.stringify(body);
  return new NextRequest('http://localhost:3000/api/color-trace', {
    method: 'POST',
    body: jsonBody,
    headers: {
      'Content-Type': 'application/json',
      'content-length': String(jsonBody.length),
    },
  });
}

async function createSolidImageDataUrl(color: [number, number, number]): Promise<string> {
  const width = 4;
  const height = 4;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 3] = color[0];
    pixels[i * 3 + 1] = color[1];
    pixels[i * 3 + 2] = color[2];
  }

  const buffer = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buffer.toString('base64')}`;
}

describe('POST /api/color-trace', () => {
  it('preserves compound trace paths so nested holes remain holes downstream', async () => {
    const imageData = await createSolidImageDataUrl([229, 16, 20]);
    const response = await POST(buildRequest({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: 'auto',
      threadColors: ['#e51014', '#000000'],
    }));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.svg).toContain('M0 0L10 0L10 10L0 10Z M3 3L7 3L7 7L3 7Z');
    expect(data.svg).not.toContain('data-fill-mode="solid"');
    expect(data.svg.match(/<path\b/g)).toHaveLength(1);
  });
});
