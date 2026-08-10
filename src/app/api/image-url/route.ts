/**
 * POST /api/image-url
 *
 * Fetches a remote image URL and returns it as a data URL for the existing
 * image conversion flow.
 */

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 15;

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
type ImageUrlRequest = {
  imageUrl?: unknown;
};

class ImageUrlError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as ImageUrlRequest;
    const imageUrl = parseImageUrl(body.imageUrl);
    const response = await fetchRemoteImage(imageUrl);

    if (!response.ok) {
      throw new ImageUrlError(`Could not fetch image URL (${response.status}).`, 400);
    }

    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > MAX_IMAGE_SIZE) {
      throw new ImageUrlError('Image must be under 10 MB.', 413);
    }

    const imageBuffer = await readLimitedBuffer(response);
    const headerContentType = normalizeContentType(response.headers.get('content-type'));
    const contentType = detectImageContentType(imageBuffer, headerContentType);
    if (!contentType) {
      throw new ImageUrlError('URL must point to a PNG, JPEG, WebP, BMP, or SVG image.', 415);
    }

    const finalUrl = new URL(response.url || imageUrl.href);

    return NextResponse.json({
      success: true,
      imageData: `data:${contentType};base64,${imageBuffer.toString('base64')}`,
      fileName: getFileName(finalUrl, contentType),
      contentType,
      size: imageBuffer.byteLength,
    });
  } catch (error) {
    if (error instanceof ImageUrlError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }

    console.error('Image URL import error:', error);
    return NextResponse.json(
      { success: false, error: 'Could not load image URL.' },
      { status: 500 },
    );
  }
}

function parseImageUrl(value: unknown): URL {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ImageUrlError('Enter an image URL.', 400);
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ImageUrlError('Enter a valid image URL.', 400);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ImageUrlError('Image URL must start with http:// or https://.', 400);
  }

  return url;
}

async function fetchRemoteImage(url: URL, redirects = 0): Promise<Response> {
  await validatePublicRemoteHost(url);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        Accept: 'image/png,image/jpeg,image/webp,image/bmp,image/svg+xml',
        'User-Agent': 'LaserTrace image URL importer',
      },
    });

    if (isRedirect(response.status)) {
      if (redirects >= MAX_REDIRECTS) {
        throw new ImageUrlError('Image URL has too many redirects.', 400);
      }

      const location = response.headers.get('location');
      if (!location) {
        throw new ImageUrlError('Image URL redirected without a location.', 400);
      }

      return fetchRemoteImage(new URL(location, url), redirects + 1);
    }

    return response;
  } catch (error) {
    if (error instanceof ImageUrlError) {
      throw error;
    }

    throw new ImageUrlError('Could not fetch image URL.', 400);
  } finally {
    clearTimeout(timeout);
  }
}

async function validatePublicRemoteHost(url: URL) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();

  if (
    hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || (!hostname.includes('.') && !hostname.includes(':'))
  ) {
    throw new ImageUrlError('Image URL must use a public hostname.', 400);
  }

  if (isIP(hostname)) {
    if (!isPublicIp(hostname)) {
      throw new ImageUrlError('Image URL must use a public address.', 400);
    }
    return;
  }

  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicIp(address))) {
    throw new ImageUrlError('Image URL must resolve to a public address.', 400);
  }
}

function isPublicIp(address: string): boolean {
  const normalized = address.replace(/^\[|\]$/g, '').toLowerCase();

  if (isIP(normalized) === 4) {
    const [a, b] = normalized.split('.').map(Number);
    return !(
      a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || a >= 224
    );
  }

  if (isIP(normalized) === 6) {
    return !(
      normalized === '::'
      || normalized === '::1'
      || normalized.startsWith('fc')
      || normalized.startsWith('fd')
      || normalized.startsWith('fe8')
      || normalized.startsWith('fe9')
      || normalized.startsWith('fea')
      || normalized.startsWith('feb')
      || normalized.startsWith('ff')
    );
  }

  return false;
}

function normalizeContentType(contentType: string | null): string | null {
  return contentType?.split(';')[0]?.trim().toLowerCase() || null;
}

function detectImageContentType(buffer: Buffer, headerContentType: string | null): string | null {
  const sniffedRasterType = detectRasterContentType(buffer);
  if (sniffedRasterType) return sniffedRasterType;

  if (headerContentType === 'image/svg+xml' && looksLikeSvg(buffer)) {
    return headerContentType;
  }

  return null;
}

function detectRasterContentType(buffer: Buffer): string | null {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.byteLength >= 12
    && buffer.subarray(0, 4).toString('ascii') === 'RIFF'
    && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp';
  }
  return null;
}

function looksLikeSvg(buffer: Buffer): boolean {
  const prefix = buffer.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return prefix.startsWith('<svg') || prefix.startsWith('<?xml');
}

async function readLimitedBuffer(response: Response): Promise<Buffer> {
  if (!response.body) {
    const imageBuffer = Buffer.from(await response.arrayBuffer());
    if (imageBuffer.byteLength > MAX_IMAGE_SIZE) {
      throw new ImageUrlError('Image must be under 10 MB.', 413);
    }
    return imageBuffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > MAX_IMAGE_SIZE) {
      throw new ImageUrlError('Image must be under 10 MB.', 413);
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks, totalBytes);
}

function getFileName(url: URL, contentType: string): string {
  const extension = getExtension(contentType);
  const lastPathPart = url.pathname.split('/').filter(Boolean).at(-1);
  const decodedName = lastPathPart ? decodeURIComponent(lastPathPart) : '';
  const safeName = decodedName.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').trim();

  if (!safeName) {
    return `remote-image${extension}`;
  }

  if (/\.[a-z0-9]{2,5}$/i.test(safeName)) {
    return safeName;
  }

  return `${safeName}${extension}`;
}

function getExtension(contentType: string): string {
  switch (contentType) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/bmp':
      return '.bmp';
    case 'image/webp':
      return '.webp';
    case 'image/svg+xml':
      return '.svg';
    default:
      return '.png';
  }
}

function isRedirect(status: number): boolean {
  return status >= 300 && status < 400;
}
