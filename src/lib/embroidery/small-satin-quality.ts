export interface SmallSatinQualityWarning {
  originalPaths: number;
  widthMm: number;
}

/** A fast warning signal for unusually dense small raster traces. */
export function assessSmallSatinQuality(
  tracedSvg: string | null,
  widthMm: number | null,
): SmallSatinQualityWarning | null {
  if (!tracedSvg || widthMm == null || !Number.isFinite(widthMm)
    || widthMm < 10 || widthMm > 50) return null;

  if (!/\bdata-source-width\s*=/.test(tracedSvg)) return null;
  const engravingGroup = /<g\b[^>]*\bid=["']engraving-paths["'][^>]*>([\s\S]*?)<\/g>/i.exec(tracedSvg);
  if (!engravingGroup) return null;
  const originalPaths = engravingGroup[1].match(/<path\b/gi)?.length ?? 0;
  return originalPaths >= Math.max(30, Math.ceil(widthMm * 2))
    ? { originalPaths, widthMm }
    : null;
}
