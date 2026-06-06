/**
 * HSV-based color masking.
 *
 * `hsvMask(image, predicate)` produces a BinaryImage where pixels
 * matching the predicate are foreground. The two helpers
 * `saturatedMask` and `hueRangeMask` cover the cases the botanical
 * detector needs (M-perc-4).
 *
 * Status: M-perc-4.
 */

import type { BinaryImage } from './threshold';
import type { HsvImage, HueRange } from './hsv';
import { inHueRange } from './hsv';

export type HsvPredicate = (h: number, s: number, v: number) => boolean;

export function hsvMask(image: HsvImage, predicate: HsvPredicate): BinaryImage {
  const { hue, saturation, value, width, height } = image;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    data[i] = predicate(hue[i], saturation[i], value[i]) ? 1 : 0;
  }
  return { data, width, height };
}

/** "Colored" pixels — non-white, non-black, non-gray. */
export function saturatedMask(
  image: HsvImage,
  options: { minSaturation?: number; minValue?: number } = {},
): BinaryImage {
  const minS = options.minSaturation ?? 0.25;
  const minV = options.minValue ?? 0.2;
  return hsvMask(image, (_h, s, v) => s >= minS && v >= minV);
}

/** Pixels whose hue falls in `range` AND meets minimum saturation/value. */
export function hueRangeMask(
  image: HsvImage,
  range: HueRange,
  options: { minSaturation?: number; minValue?: number } = {},
): BinaryImage {
  const minS = options.minSaturation ?? 0.25;
  const minV = options.minValue ?? 0.2;
  return hsvMask(image, (h, s, v) => s >= minS && v >= minV && inHueRange(h, range));
}
