const VECTOR_GEOMETRY_SELECTOR = 'path,rect,circle,ellipse,line,polyline,polygon,text,use';
const EMBEDDED_RASTER_DATA_URL = /^data:image\/(?:png|jpe?g|webp|bmp);base64,/i;

export interface ResolvedSvgUpload {
  svgText: string | null;
  rasterImageData: string | null;
}

export function decodeSvgUpload(imageData: string): string | null {
  const trimmed = imageData.trim();
  if (trimmed.startsWith('<svg') || trimmed.startsWith('<?xml')) return imageData;
  const match = imageData.match(/^data:image\/svg\+xml(;charset=[^;,]+)?(;base64)?,(.*)$/i);
  if (!match) return null;
  const payload = match[3] ?? '';
  try {
    return match[2]
      ? atob(payload)
      : decodeURIComponent(payload);
  } catch {
    return null;
  }
}

export function resolveSvgUpload(imageData: string): ResolvedSvgUpload {
  const svgText = decodeSvgUpload(imageData);
  if (!svgText || typeof DOMParser === 'undefined') {
    return { svgText, rasterImageData: null };
  }

  const document = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (document.querySelector('parsererror') || document.querySelector(VECTOR_GEOMETRY_SELECTOR)) {
    return { svgText, rasterImageData: null };
  }

  const image = document.querySelector('image');
  const href = image?.getAttribute('href') ?? image?.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
  if (!href || !EMBEDDED_RASTER_DATA_URL.test(href)) {
    return { svgText, rasterImageData: null };
  }

  return {
    svgText: null,
    rasterImageData: href.replace(/\s+/g, ''),
  };
}