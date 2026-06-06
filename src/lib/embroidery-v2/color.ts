/**
 * sRGB → CIELAB conversion and CIEDE2000 perceptual color difference.
 *
 * Why this lives in v2: the legacy laser pipeline never needed perceptual
 * matching (it engraves raster content, not catalog-bound thread). For
 * embroidery, RGB Euclidean distance is a known-bad metric — it
 * overweights green and underweights small chroma differences in dark
 * tones, leading to ugly thread choices (e.g. picking navy for a deep
 * forest green). CIEDE2000 is the modern industry standard.
 *
 * References:
 *   - Sharma, Wu, Dalal (2005) "The CIEDE2000 Color-Difference Formula".
 *   - Bruce Lindbloom's chromatic adaptation matrices (D65 reference white).
 *
 * All math is plain numeric — no allocation in the inner loop. We expose
 * the small intermediate functions so the matcher can pre-convert the
 * palette to Lab once and re-use those values.
 */

export type Rgb = [number, number, number];
export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** sRGB companding (gamma → linear). Input/output are 0..1. */
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** sRGB (0..255 ints) → CIELAB under D65 reference white. */
export function rgbToLab(rgb: Rgb): Lab {
  const r = srgbToLinear(rgb[0] / 255);
  const g = srgbToLinear(rgb[1] / 255);
  const b = srgbToLinear(rgb[2] / 255);

  // Linear sRGB → XYZ (D65). Standard Bruce Lindbloom matrix.
  const x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = r * 0.0193339 + g * 0.119192 + b * 0.9503041;

  // Normalise by D65 reference white.
  const xn = x / 0.95047;
  const yn = y / 1.0;
  const zn = z / 1.08883;

  const f = (t: number) =>
    t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;

  const fx = f(xn);
  const fy = f(yn);
  const fz = f(zn);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/**
 * CIEDE2000 ΔE between two Lab colors. Returns a non-negative number
 * roughly on a "just-noticeable difference" scale: ΔE ≈ 1 is barely
 * perceptible, ΔE ≈ 5 is a comfortable thread substitution, ΔE > 10 is
 * a clearly wrong color.
 *
 * Implementation transcribes the formulas from Sharma et al. (2005)
 * Eqs. (2)–(24). Numerically stable for the full sRGB gamut.
 */
export function ciede2000(c1: Lab, c2: Lab): number {
  const { L: L1, a: a1, b: b1 } = c1;
  const { L: L2, a: a2, b: b2 } = c2;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const Cbar = (C1 + C2) / 2;

  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cbar, 7) / (Math.pow(Cbar, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;

  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  const h1p = atan2Deg(b1, a1p);
  const h2p = atan2Deg(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp: number;
  if (C1p * C2p === 0) {
    dhp = 0;
  } else {
    let diff = h2p - h1p;
    if (diff > 180) diff -= 360;
    else if (diff < -180) diff += 360;
    dhp = diff;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * Math.PI / 180);

  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;

  let hbarp: number;
  if (C1p * C2p === 0) {
    hbarp = h1p + h2p;
  } else if (Math.abs(h1p - h2p) <= 180) {
    hbarp = (h1p + h2p) / 2;
  } else if (h1p + h2p < 360) {
    hbarp = (h1p + h2p + 360) / 2;
  } else {
    hbarp = (h1p + h2p - 360) / 2;
  }

  const T =
    1 -
    0.17 * cosDeg(hbarp - 30) +
    0.24 * cosDeg(2 * hbarp) +
    0.32 * cosDeg(3 * hbarp + 6) -
    0.2 * cosDeg(4 * hbarp - 63);

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cbarp, 7) / (Math.pow(Cbarp, 7) + Math.pow(25, 7)));
  const Sl = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(2 * dTheta * Math.PI / 180) * Rc;

  const kL = 1, kC = 1, kH = 1;
  const term1 = dLp / (kL * Sl);
  const term2 = dCp / (kC * Sc);
  const term3 = dHp / (kH * Sh);

  return Math.sqrt(term1 * term1 + term2 * term2 + term3 * term3 + Rt * term2 * term3);
}

function atan2Deg(y: number, x: number): number {
  if (y === 0 && x === 0) return 0;
  let h = (Math.atan2(y, x) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}

function cosDeg(d: number): number {
  return Math.cos((d * Math.PI) / 180);
}

/** Convenience: ΔE2000 directly from two sRGB triples. */
export function deltaE2000Rgb(a: Rgb, b: Rgb): number {
  return ciede2000(rgbToLab(a), rgbToLab(b));
}
