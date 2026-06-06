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
    // Integer luma — avoids a float multiply per pixel.
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29 + 128) >>> 8;
  }
  return { data: out, width, height };
}
