/**
 * HSV + color-mask primitive tests — M-perc-4.
 */

import {
  hsvMask,
  hueRangeMask,
  inHueRange,
  rgbaToHsv,
  saturatedMask,
  type HueRange,
} from '@/lib/perception';

function rgba(pixels: Array<[number, number, number, number]>): Uint8Array {
  const out = new Uint8Array(pixels.length * 4);
  pixels.forEach((p, i) => {
    out[i * 4] = p[0]; out[i * 4 + 1] = p[1]; out[i * 4 + 2] = p[2]; out[i * 4 + 3] = p[3];
  });
  return out;
}

describe('rgbaToHsv', () => {
  it('maps primaries to canonical hues', () => {
    const buf = rgba([
      [255, 0, 0, 255],   // red → 0
      [255, 255, 0, 255], // yellow → 60
      [0, 255, 0, 255],   // green → 120
      [0, 255, 255, 255], // cyan → 180
      [0, 0, 255, 255],   // blue → 240
      [255, 0, 255, 255], // magenta → 300
    ]);
    const hsv = rgbaToHsv(buf, 6, 1);
    expect(hsv.hue[0]).toBeCloseTo(0, 1);
    expect(hsv.hue[1]).toBeCloseTo(60, 1);
    expect(hsv.hue[2]).toBeCloseTo(120, 1);
    expect(hsv.hue[3]).toBeCloseTo(180, 1);
    expect(hsv.hue[4]).toBeCloseTo(240, 1);
    expect(hsv.hue[5]).toBeCloseTo(300, 1);
    for (let i = 0; i < 6; i++) {
      expect(hsv.saturation[i]).toBeCloseTo(1, 2);
      expect(hsv.value[i]).toBeCloseTo(1, 2);
    }
  });

  it('reports zero saturation for grayscale pixels', () => {
    const buf = rgba([
      [0, 0, 0, 255],
      [128, 128, 128, 255],
      [255, 255, 255, 255],
    ]);
    const hsv = rgbaToHsv(buf, 3, 1);
    for (let i = 0; i < 3; i++) {
      expect(hsv.saturation[i]).toBeCloseTo(0, 2);
    }
    expect(hsv.value[0]).toBeCloseTo(0, 2);
    expect(hsv.value[1]).toBeCloseTo(128 / 255, 2);
    expect(hsv.value[2]).toBeCloseTo(1, 2);
  });

  it('throws on mismatched buffer length', () => {
    expect(() => rgbaToHsv(new Uint8Array(7), 2, 2)).toThrow(/buffer length/);
  });
});

describe('inHueRange', () => {
  it('treats from ≤ to as a normal closed interval', () => {
    const r: HueRange = { from: 80, to: 160 };
    expect(inHueRange(120, r)).toBe(true);
    expect(inHueRange(80, r)).toBe(true);
    expect(inHueRange(160, r)).toBe(true);
    expect(inHueRange(170, r)).toBe(false);
  });

  it('treats from > to as a wrap-around range', () => {
    const r: HueRange = { from: 350, to: 10 };
    expect(inHueRange(355, r)).toBe(true);
    expect(inHueRange(5, r)).toBe(true);
    expect(inHueRange(180, r)).toBe(false);
  });
});

describe('saturatedMask / hueRangeMask', () => {
  it('saturatedMask flags only chromatic pixels', () => {
    const buf = rgba([
      [255, 255, 255, 255], // white → S = 0
      [255, 0, 0, 255],     // red → S = 1
      [128, 128, 128, 255], // gray → S = 0
      [0, 200, 0, 255],     // green → S = 1
    ]);
    const hsv = rgbaToHsv(buf, 4, 1);
    const mask = saturatedMask(hsv);
    expect(Array.from(mask.data)).toEqual([0, 1, 0, 1]);
  });

  it('hueRangeMask isolates a specific hue band', () => {
    const buf = rgba([
      [255, 0, 0, 255],   // red
      [0, 255, 0, 255],   // green
      [0, 0, 255, 255],   // blue
    ]);
    const hsv = rgbaToHsv(buf, 3, 1);
    const greenMask = hueRangeMask(hsv, { from: 80, to: 160 });
    expect(Array.from(greenMask.data)).toEqual([0, 1, 0]);
  });

  it('hsvMask supports arbitrary predicates', () => {
    const buf = rgba([
      [255, 0, 0, 255],     // V=1
      [50, 0, 0, 255],      // V≈0.2 — below threshold
      [0, 200, 0, 255],     // V≈0.78
    ]);
    const hsv = rgbaToHsv(buf, 3, 1);
    const bright = hsvMask(hsv, (_h, _s, v) => v > 0.5);
    expect(Array.from(bright.data)).toEqual([1, 0, 1]);
  });
});
