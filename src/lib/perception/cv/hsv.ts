/**
 * RGBA → HSV conversion.
 *
 * Output ranges (matches OpenCV's `CV_32F` HSV convention):
 *   H ∈ [0, 360)  — degrees on the color wheel.
 *   S ∈ [0, 1]    — chroma / saturation.
 *   V ∈ [0, 1]    — brightness.
 *
 * Pixel layout: H[i], S[i], V[i] are stored in three parallel arrays so
 * downstream masks can iterate one channel without striding. Detectors
 * usually only need H + S (e.g. "saturated yellows") so this is faster
 * than packed AoS.
 *
 * Status: M-perc-4.
 */

export interface HsvImage {
  hue: Float32Array;        // length = width * height; degrees in [0, 360)
  saturation: Float32Array; // length = width * height; [0, 1]
  value: Float32Array;      // length = width * height; [0, 1]
  width: number;
  height: number;
}

export function rgbaToHsv(rgba: Uint8Array | Buffer, width: number, height: number): HsvImage {
  const expected = width * height * 4;
  if (rgba.length !== expected) {
    throw new Error(`rgbaToHsv: buffer length ${rgba.length} != width*height*4 (${expected})`);
  }
  const n = width * height;
  const hue = new Float32Array(n);
  const saturation = new Float32Array(n);
  const value = new Float32Array(n);

  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const r = rgba[i] / 255;
    const g = rgba[i + 1] / 255;
    const b = rgba[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;

    value[p] = max;
    saturation[p] = max === 0 ? 0 : delta / max;

    if (delta === 0) {
      hue[p] = 0;
    } else if (max === r) {
      hue[p] = 60 * (((g - b) / delta) % 6);
    } else if (max === g) {
      hue[p] = 60 * ((b - r) / delta + 2);
    } else {
      hue[p] = 60 * ((r - g) / delta + 4);
    }
    if (hue[p] < 0) hue[p] += 360;
  }
  return { hue, saturation, value, width, height };
}

/**
 * Inclusive hue range. Supports wrap-around (e.g. red is `[350, 10]` —
 * `from > to` means "hue ≥ from OR hue ≤ to").
 */
export interface HueRange {
  from: number;
  to: number;
}

export function inHueRange(h: number, range: HueRange): boolean {
  if (range.from <= range.to) return h >= range.from && h <= range.to;
  return h >= range.from || h <= range.to;
}
