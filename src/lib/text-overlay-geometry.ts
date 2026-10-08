export interface TextOverlayRegionGeometry {
  bbox: { x: number; y: number; width: number; height: number };
  fontSizeMm?: number;
}

/**
 * Returns the vertical space occupied by the rendered text in image/SVG
 * units. Embroidery fonts have an explicit physical height; ordinary text
 * uses the editable region height directly.
 */
export function getTextRegionEffectiveHeight(
  region: TextOverlayRegionGeometry,
  imageUnitsPerMm: number,
): number {
  if (typeof region.fontSizeMm !== 'number' || !Number.isFinite(region.fontSizeMm)) {
    return Math.max(0, region.bbox.height);
  }
  return Math.max(
    Math.max(0, region.bbox.height),
    (region.fontSizeMm * Math.max(0, imageUnitsPerMm)) / 0.85,
  );
}

export function getTextOverlayCanvasHeight(
  regions: readonly TextOverlayRegionGeometry[],
  imageHeight: number,
  imageUnitsPerMm: number,
  paddingRatio = 0.03,
): number {
  const maxRegionBottom = regions.length > 0
    ? Math.max(...regions.map(region => (
      region.bbox.y + getTextRegionEffectiveHeight(region, imageUnitsPerMm)
    )))
    : 0;
  return Math.max(
    imageHeight,
    maxRegionBottom + Math.round(Math.max(0, imageHeight) * paddingRatio),
  );
}
