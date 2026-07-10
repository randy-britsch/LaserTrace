export interface PatchStrokeLikenessScore {
  score: number;
  reasons: string[];
  isStrokeLike: boolean;
}

export function scorePatchStrokeLikeness(input: {
  areaMm2?: number;
  minWidthMm?: number;
  maxWidthMm?: number;
  aspectRatio?: number;
  pointCount?: number;
  perimeterMm?: number;
}): PatchStrokeLikenessScore {
  const reasons: string[] = [];
  let score = 0;

  const areaMm2 = finiteOr(input.areaMm2, 0);
  const minWidthMm = finiteOr(input.minWidthMm, 0);
  const maxWidthMm = finiteOr(input.maxWidthMm, 0);
  const aspectRatio = finiteOr(input.aspectRatio, inferAspectRatio(minWidthMm, maxWidthMm));
  const perimeterMm = finiteOr(input.perimeterMm, 0);

  if (aspectRatio >= 8) {
    score += 0.45;
    reasons.push(`high-aspect-ratio:${aspectRatio.toFixed(2)}`);
  }

  if (minWidthMm > 0 && minWidthMm < 1.0) {
    score += 0.35;
    reasons.push(`thin-min-width:${minWidthMm.toFixed(2)}mm`);
  }

  if (areaMm2 > 0 && areaMm2 < 6 && maxWidthMm > 8) {
    score += 0.25;
    reasons.push(`small-area-wide-span:${areaMm2.toFixed(2)}mm2/${maxWidthMm.toFixed(2)}mm`);
  }

  if (areaMm2 > 0 && perimeterMm > 0 && perimeterMm / Math.max(0.1, areaMm2) >= 3) {
    score += 0.2;
    reasons.push(`high-perimeter-area-ratio:${(perimeterMm / Math.max(0.1, areaMm2)).toFixed(2)}`);
  }

  if (finiteOr(input.pointCount, 0) >= 30 && areaMm2 < 20) {
    score += 0.1;
    reasons.push(`dense-points-for-area:${input.pointCount}`);
  }

  const normalized = Math.max(0, Math.min(1, score));
  return {
    score: roundTo(normalized, 3),
    reasons,
    isStrokeLike: normalized >= 0.5,
  };
}

function inferAspectRatio(minWidthMm: number, maxWidthMm: number): number {
  if (minWidthMm <= 0 || maxWidthMm <= 0) return 0;
  return maxWidthMm / Math.max(0.001, minWidthMm);
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
