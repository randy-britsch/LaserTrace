import sharp from 'sharp';
import { resizeForLlm, DEFAULT_MAX_LLM_IMAGE_DIM } from '@/lib/perception/interpreter/resize-for-llm';

async function solidPng(w: number, h: number): Promise<Buffer> {
  const buf = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = 128;
    buf[i * 3 + 1] = 128;
    buf[i * 3 + 2] = 128;
  }
  return sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

async function dims(png: Buffer): Promise<{ w: number; h: number }> {
  const { width, height } = await sharp(png).metadata();
  return { w: width ?? 0, h: height ?? 0 };
}

describe('resize-for-llm', () => {
  it('returns input unchanged when both dimensions are within maxDim', async () => {
    const png = await solidPng(800, 600);
    const out = await resizeForLlm(png);
    expect(out).toBe(png);
  });

  it('returns input unchanged when exactly at maxDim', async () => {
    const png = await solidPng(DEFAULT_MAX_LLM_IMAGE_DIM, DEFAULT_MAX_LLM_IMAGE_DIM);
    const out = await resizeForLlm(png);
    expect(out).toBe(png);
  });

  it('downsizes landscape images to maxDim on the long edge, preserving aspect', async () => {
    const png = await solidPng(4000, 2000);
    const out = await resizeForLlm(png, { maxDim: 1024 });
    const { w, h } = await dims(out);
    expect(w).toBe(1024);
    expect(h).toBe(512);
  });

  it('downsizes portrait images to maxDim on the long edge, preserving aspect', async () => {
    const png = await solidPng(800, 3200);
    const out = await resizeForLlm(png, { maxDim: 800 });
    const { w, h } = await dims(out);
    expect(h).toBe(800);
    expect(w).toBe(200);
  });

  it('respects custom maxDim', async () => {
    const png = await solidPng(2000, 2000);
    const out = await resizeForLlm(png, { maxDim: 256 });
    const { w, h } = await dims(out);
    expect(w).toBe(256);
    expect(h).toBe(256);
  });

  it('reduces byte size when downsizing', async () => {
    const big = await solidPng(3000, 3000);
    const out = await resizeForLlm(big, { maxDim: 1024 });
    expect(out.length).toBeLessThan(big.length);
  });
});
