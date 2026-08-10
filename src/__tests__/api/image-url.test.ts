/**
 * Tests for POST /api/image-url
 */

import * as dns from 'node:dns/promises';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/image-url/route';

jest.mock('node:dns/promises', () => ({
  lookup: jest.fn(),
}));

function buildRequest(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/image-url', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('POST /api/image-url', () => {
  const lookupMock = dns.lookup as jest.MockedFunction<typeof dns.lookup>;

  beforeEach(() => {
    lookupMock.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never);
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': '8',
        },
      },
    ));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should return 400 when no image URL is provided', async () => {
    const req = buildRequest({ imageUrl: '' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('Enter an image URL');
  });

  it('should fetch a public image URL as a data URL', async () => {
    const req = buildRequest({ imageUrl: 'https://example.com/artwork.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.imageData).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(data.fileName).toBe('artwork.png');
    expect(data.contentType).toBe('image/png');
    expect(data.size).toBe(8);
  });

  it('should correct mislabeled supported raster content by sniffing the bytes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': '4',
        },
      },
    ));

    const req = buildRequest({ imageUrl: 'https://example.com/artwork.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.imageData).toBe('data:image/jpeg;base64,/9j/4A==');
    expect(data.fileName).toBe('artwork.png');
    expect(data.contentType).toBe('image/jpeg');
  });

  it('should reject mislabeled non-image bytes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      new Uint8Array([1, 2, 3]),
      {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': '3',
        },
      },
    ));

    const req = buildRequest({ imageUrl: 'https://example.com/artwork.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(415);
    expect(data.success).toBe(false);
    expect(data.error).toContain('PNG, JPEG, WebP, BMP, or SVG');
  });

  it('should fetch a public SVG URL as a data URL', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      '<svg viewBox="0 0 10 10"></svg>',
      {
        status: 200,
        headers: {
          'content-type': 'image/svg+xml; charset=utf-8',
          'content-length': '31',
        },
      },
    ));

    const req = buildRequest({ imageUrl: 'https://example.com/artwork.svg' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.imageData).toBe(`data:image/svg+xml;base64,${Buffer.from('<svg viewBox="0 0 10 10"></svg>').toString('base64')}`);
    expect(data.fileName).toBe('artwork.svg');
    expect(data.contentType).toBe('image/svg+xml');
  });

  it('should reject non-image content types', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      'not an image',
      {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      },
    ));

    const req = buildRequest({ imageUrl: 'https://example.com/readme.txt' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(415);
    expect(data.success).toBe(false);
    expect(data.error).toContain('PNG, JPEG, WebP, BMP, or SVG');
  });

  it('should reject images larger than 10 MB by content length', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(
      new Uint8Array([1]),
      {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': String(11 * 1024 * 1024),
        },
      },
    ));

    const req = buildRequest({ imageUrl: 'https://example.com/huge.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(413);
    expect(data.success).toBe(false);
    expect(data.error).toContain('10 MB');
  });

  it('should reject private IP URLs', async () => {
    const req = buildRequest({ imageUrl: 'http://127.0.0.1/image.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('public address');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('should reject hostnames that resolve to private addresses', async () => {
    lookupMock.mockResolvedValue([
      { address: '192.168.1.10', family: 4 },
    ] as never);

    const req = buildRequest({ imageUrl: 'https://example.com/image.png' });
    const res = await POST(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.success).toBe(false);
    expect(data.error).toContain('public address');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
