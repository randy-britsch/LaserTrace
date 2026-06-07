/**
 * RGBA → 8-bit grayscale conversion.
 *
 * Pure function; no WASM dep. Uses ITU-R BT.601 luma coefficients
 * (0.299 R + 0.587 G + 0.114 B), matching what OpenCV's `cvtColor`
 * with `COLOR_RGBA2GRAY` produces, so detector thresholds carry over
 * if we ever swap to a WASM backend.
 *
 * Status: M-perc-2.
 */

export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export function rgbaToGray(rgba: Uint8Array | Buffer, width: number, height: number): GrayImage {
  const expected = width * height * 4;
  if (rgba.length !== expected) {
    throw new Error(
      `rgbaToGray: buffer length ${rgba.length} != width*height*4 (${expected})`,
    );
  }
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    const a = rgba[i + 3];
    // Treat transparent pixels as white. PNG decoders (and sharp.ensureAlpha)
    // can store arbitrary RGB at alpha=0 — typically (0,0,0) — which would
    // otherwise be classified as "dark foreground" by Otsu thresholding and
    // pollute every downstream connected-component step. Treating
    // alpha < 16 as white makes transparent backgrounds behave like real
    // white-paper backgrounds.
    if (a < 16) {
      out[j] = 255;
      continue;
    }
    // Integer luma — avoids a float multiply per pixel.
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29 + 128) >>> 8;
  }
  return { data: out, width, height };
}
