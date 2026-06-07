/**
 * Downsize an image before sending it to the LLM.
 *
 * Gemini Flash auto-resizes large images server-side, but we still pay
 * for upload bytes and Google's per-image preprocessing. Pre-resizing
 * here reduces both. The CV detector sees the original (via
 * `ingestImage`'s own resize), so this only shrinks the bytes that
 * reach Gemini.
 *
 * Returns the input unchanged when the image is already small enough.
 * The "small enough" check is metadata-only (no decode), so the common
 * case (small images) is fast.
 */

import sharp from 'sharp';

export interface ResizeOptions {
  /** Max pixel length of the longest edge. Default 1024. */
  maxDim?: number;
}

export const DEFAULT_MAX_LLM_IMAGE_DIM = 1024;

export async function resizeForLlm(png: Buffer, opts: ResizeOptions = {}): Promise<Buffer> {
  const maxDim = opts.maxDim ?? DEFAULT_MAX_LLM_IMAGE_DIM;
  const img = sharp(png);
  const meta = await img.metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) return png;            // unknown dims; punt
  if (w <= maxDim && h <= maxDim) return png;
  const scale = maxDim / Math.max(w, h);
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));
  return img.resize(targetW, targetH).png().toBuffer();
}
