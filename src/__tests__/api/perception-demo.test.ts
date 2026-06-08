/**
 * Tests for the /api/perception-demo route.
 *
 * Focus: the `category` form field added in M-perc-CategoryOverride.
 * We assert that
 *   1. omitting `category` (auto) returns `forcedCategory: null`.
 *   2. `category=auto` is treated identically to omitting it.
 *   3. a built-in category force is echoed back as `forcedCategory`.
 *   4. an unknown category string returns HTTP 400 without invoking
 *      the pipeline.
 *   5. existing validation (missing image, unsupported type) still
 *      returns its prior status codes.
 *
 * The deterministic detector path is sufficient — we never set
 * GOOGLE_GENERATIVE_AI_API_KEY in the test env so the fail-open
 * interpreter is used and no network calls are made.
 */

import sharp from 'sharp';
import { POST, type PerceptionDemoResponse } from '@/app/api/perception-demo/route';

// 96×96 white PNG with a black-rectangle outline + two square eyes +
// a horizontal mouth bar — the same shape the cartoon detector
// recognises (mirrors `smileyPixels` in color-trace-perception.test.ts).
const W = 96;
const H = 96;

function blank(): Uint8Array {
  const px = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) px[i] = 255;
  return px;
}

function fillRect(rgb: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: [number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < 0 || x >= W || y < 0 || y >= H) continue;
    const i = (y * W + x) * 3;
    rgb[i] = c[0]; rgb[i + 1] = c[1]; rgb[i + 2] = c[2];
  }
}

async function smileyPng(): Promise<Buffer> {
  const px = blank();
  for (let x = 10; x <= 86; x++) {
    fillRect(px, x, 10, x, 10, [0, 0, 0]);
    fillRect(px, x, 86, x, 86, [0, 0, 0]);
  }
  for (let y = 10; y <= 86; y++) {
    fillRect(px, 10, y, 10, y, [0, 0, 0]);
    fillRect(px, 86, y, 86, y, [0, 0, 0]);
  }
  fillRect(px, 28, 32, 34, 38, [0, 0, 0]);
  fillRect(px, 62, 32, 68, 38, [0, 0, 0]);
  fillRect(px, 32, 62, 64, 64, [0, 0, 0]);
  return await sharp(Buffer.from(px), { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer();
}

function makeRequest(form: FormData): Request {
  return new Request('http://localhost/api/perception-demo', {
    method: 'POST',
    body: form,
  });
}

describe('POST /api/perception-demo', () => {
  let pngBytes: Uint8Array<ArrayBuffer>;

  beforeAll(async () => {
    // Copy into a fresh ArrayBuffer-backed Uint8Array so the Blob
    // constructor accepts it under TS strict (Buffer's underlying
    // ArrayBufferLike is too loose for `BlobPart`).
    const buf = await smileyPng();
    const ab = new ArrayBuffer(buf.byteLength);
    const view = new Uint8Array(ab);
    view.set(buf);
    pngBytes = view;
  });

  it('returns 400 when no image field is present', async () => {
    const form = new FormData();
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/image/i);
  });

  it('returns 415 for an unsupported content type', async () => {
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/gif' }), 'in.gif');
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(415);
  });

  it('omitting category leaves forcedCategory null', async () => {
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'in.png');
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(200);
    const body = (await res.json()) as PerceptionDemoResponse;
    expect(body.forcedCategory).toBeNull();
    expect(body.finalCategory).toEqual(expect.any(String));
  }, 30_000);

  it('category=auto behaves the same as omitting the field', async () => {
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'in.png');
    form.append('category', 'auto');
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(200);
    const body = (await res.json()) as PerceptionDemoResponse;
    expect(body.forcedCategory).toBeNull();
  }, 30_000);

  it('category=cartoon forces the cartoon builder and echoes forcedCategory', async () => {
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'in.png');
    form.append('category', 'cartoon');
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(200);
    const body = (await res.json()) as PerceptionDemoResponse;
    expect(body.forcedCategory).toBe('cartoon');
    expect(body.finalCategory).toBe('cartoon');
  }, 30_000);

  it('rejects unknown category strings with 400', async () => {
    const form = new FormData();
    form.append('image', new Blob([pngBytes], { type: 'image/png' }), 'in.png');
    form.append('category', 'banana');
    const res = await POST(makeRequest(form));
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(/banana/);
    expect(json.error).toMatch(/auto/i);
  });
});
