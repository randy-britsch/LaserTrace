export interface TextOverlayRegionGeometry {
  bbox: { x: number; y: number; width: number; height: number };
  fontSizeMm?: number;
}

/** Keep an authored caption's source box wide enough to render at its selected
 * physical height. The embroidery font renderer otherwise scales the entire
 * word down to a narrow stale OCR/editor box, creating a dense micro-caption.
 */
export function fitBelowImageCaptionBox(
  box: { x: number; y: number; width: number; height: number },
  glyphBounds: { width: number; height: number },
  requestedHeight: number,
  canvasWidth: number,
  margin: number,
): typeof box {
  if (!(glyphBounds.width > 0 && glyphBounds.height > 0 && requestedHeight > 0 && canvasWidth > 0)) return box;
  const safeMargin = Math.max(0, margin);
  const availableWidth = Math.max(0, canvasWidth - safeMargin * 2);
  const requiredWidth = requestedHeight * glyphBounds.width / glyphBounds.height;
  const width = Math.min(availableWidth, Math.max(box.width, requiredWidth));
  if (width === box.width) return box;
  const center = box.x + box.width / 2;
  const x = Math.max(safeMargin, Math.min(canvasWidth - safeMargin - width, center - width / 2));
  return { ...box, x, width };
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
