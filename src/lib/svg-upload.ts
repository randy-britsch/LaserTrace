import { flattenPath } from '@/lib/processing/svg-path';

const VECTOR_GEOMETRY_SELECTOR = 'path,rect,circle,ellipse,line,polyline,polygon,text,use';
const EMBEDDED_RASTER_DATA_URL = /^data:image\/(?:png|jpe?g|webp|bmp);base64,/i;
const EXTERNAL_REFERENCE = /^(?:https?:|file:|\/\/|\/)/i;
const UNSUPPORTED_FEATURES: Array<[string, string]> = [
  ['text', 'live SVG text or fonts'],
  ['use', '<use> clones'],
  ['clipPath,mask', 'clipping paths or masks'],
  ['filter', 'filters'],
  ['linearGradient,radialGradient', 'gradients'],
  ['pattern', 'patterns'],
  ['style', 'embedded CSS styles'],
  ['script,foreignObject,object,iframe', 'embedded scripts or foreign content'],
  ['animate,animateMotion,animateTransform,set', 'SVG animation'],
  ['marker', 'path markers'],
];

export type SvgUploadClassification =
  | 'native-vector'
  | 'raster-only'
  | 'mixed-vector-raster'
  | 'external-or-unsupported';

export interface ResolvedSvgUpload {
  svgText: string | null;
  rasterImageData: string | null;
  classification: SvgUploadClassification;
  warning: string | null;
}

const RASTER_SIGNATURES: Record<string, (bytes: number[]) => boolean> = {
  png: (bytes) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value),
  jpeg: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  webp: (bytes) => String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP',
  bmp: (bytes) => bytes[0] === 0x42 && bytes[1] === 0x4d,
};

export function inspectRasterUpload(imageData: string): string | null {
  const match = imageData.match(/^data:image\/(png|jpe?g|webp|bmp);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) {
    return 'This image is not a supported PNG, JPEG, WebP, or BMP data stream.';
  }

  const format = match[1].toLowerCase().replace('jpg', 'jpeg');
  try {
    const binary = atob(match[2].replace(/\s+/g, '').slice(0, 32));
    const bytes = Array.from(binary, (character) => character.charCodeAt(0));
    if (!RASTER_SIGNATURES[format]?.(bytes)) {
      return `This file is labeled as ${format.toUpperCase()} but its contents do not match. Re-export the original image as PNG, JPEG, WebP, or BMP.`;
    }
  } catch {
    return 'This image data is corrupt or incomplete. Re-export the original image and upload it again.';
  }
  return null;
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
    return {
      svgText: null,
      rasterImageData: null,
      classification: 'external-or-unsupported',
      warning: 'This file is not a readable SVG. Export it as a plain SVG, PNG, JPEG, WebP, or BMP and upload it again.',
    };
  }

  const document = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = document.documentElement;
  if (document.querySelector('parsererror') || root.localName.toLowerCase() !== 'svg') {
    return {
      svgText: null,
      rasterImageData: null,
      classification: 'external-or-unsupported',
      warning: 'This SVG is malformed or is not actually an SVG file. Re-export it as a plain SVG or raster image and upload it again.',
    };
  }

  const vectors = document.querySelectorAll(VECTOR_GEOMETRY_SELECTOR);
  const images = Array.from(document.querySelectorAll('image'));
  const imageHrefs = images.map((image) => (
    image.getAttribute('href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''
  ));
  const hasExternalImage = imageHrefs.some((href) => !EMBEDDED_RASTER_DATA_URL.test(href) || EXTERNAL_REFERENCE.test(href));
  const unsupported = UNSUPPORTED_FEATURES
    .filter(([selector]) => document.querySelector(selector))
    .map(([, label]) => label);
  if (document.querySelector('[transform]')) unsupported.push('element transforms');
  if (document.querySelector('[class]')) unsupported.push('CSS classes');

  if (hasExternalImage || unsupported.length > 0) {
    const details = hasExternalImage ? ['externally linked images', ...unsupported] : unsupported;
    return {
      svgText: null,
      rasterImageData: null,
      classification: 'external-or-unsupported',
      warning: `This SVG uses ${Array.from(new Set(details)).join(', ')}, which cannot be converted reliably. In Inkscape, use Path > Object to Path and export a plain SVG or PNG.`,
    };
  }

  if (vectors.length > 0 && images.length > 0) {
    return {
      svgText: null,
      rasterImageData: null,
      classification: 'mixed-vector-raster',
      warning: 'This SVG mixes vector artwork with embedded raster images. Flatten it to a PNG or convert all artwork to vector paths before uploading.',
    };
  }

  if (vectors.length > 0) {
    const normalizedSvg = normalizeBasicShapes(document, svgText);
    const hasDrawablePath = Array.from(document.querySelectorAll('path')).some((path) => {
      if (path.closest('defs,symbol')) return false;
      try {
        return flattenPath(path.getAttribute('d') ?? '').some((polyline) => polyline.length >= 2);
      } catch {
        return false;
      }
    });
    if (!hasDrawablePath) {
      return {
        svgText: null,
        rasterImageData: null,
        classification: 'external-or-unsupported',
        warning: 'This SVG contains no drawable vector paths. Re-export visible artwork as a plain SVG or PNG and upload it again.',
      };
    }
    return {
      svgText: normalizedSvg,
      rasterImageData: null,
      classification: 'native-vector',
      warning: null,
    };
  }

  const href = imageHrefs[0];
  if (images.length !== 1 || !href || !EMBEDDED_RASTER_DATA_URL.test(href)) {
    return {
      svgText: null,
      rasterImageData: null,
      classification: 'external-or-unsupported',
      warning: 'This SVG has no supported vector paths or embedded image to convert. Export visible artwork as a plain SVG or PNG and upload it again.',
    };
  }

  return {
    svgText: null,
    rasterImageData: href.replace(/\s+/g, ''),
    classification: 'raster-only',
    warning: null,
  };
}

function normalizeBasicShapes(document: Document, originalSvg: string): string {
  const shapes = Array.from(document.querySelectorAll('rect,circle,ellipse,line,polyline,polygon'));
  if (shapes.length === 0) return originalSvg;

  for (const shape of shapes) {
    const pathData = shapeToPathData(shape);
    if (!pathData) continue;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    for (const attribute of Array.from(shape.attributes)) {
      if (!['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'points'].includes(attribute.name)) {
        path.setAttribute(attribute.name, attribute.value);
      }
    }
    path.setAttribute('d', pathData);
    shape.replaceWith(path);
  }

  return new XMLSerializer().serializeToString(document.documentElement);
}

function shapeToPathData(shape: Element): string | null {
  const number = (name: string, fallback = 0) => Number(shape.getAttribute(name) ?? fallback);
  const finite = (...values: number[]) => values.every(Number.isFinite);

  switch (shape.localName.toLowerCase()) {
    case 'rect': {
      const x = number('x');
      const y = number('y');
      const width = number('width');
      const height = number('height');
      return finite(x, y, width, height) && width > 0 && height > 0
        ? `M ${x} ${y} H ${x + width} V ${y + height} H ${x} Z`
        : null;
    }
    case 'circle': {
      const cx = number('cx');
      const cy = number('cy');
      const radius = number('r');
      return finite(cx, cy, radius) && radius > 0
        ? `M ${cx - radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx + radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx - radius} ${cy} Z`
        : null;
    }
    case 'ellipse': {
      const cx = number('cx');
      const cy = number('cy');
      const rx = number('rx');
      const ry = number('ry');
      return finite(cx, cy, rx, ry) && rx > 0 && ry > 0
        ? `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`
        : null;
    }
    case 'line': {
      const x1 = number('x1');
      const y1 = number('y1');
      const x2 = number('x2');
      const y2 = number('y2');
      return finite(x1, y1, x2, y2) ? `M ${x1} ${y1} L ${x2} ${y2}` : null;
    }
    case 'polyline':
    case 'polygon': {
      const points = (shape.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (points.length < 4 || points.length % 2 !== 0 || !finite(...points)) return null;
      const commands = [`M ${points[0]} ${points[1]}`];
      for (let index = 2; index < points.length; index += 2) {
        commands.push(`L ${points[index]} ${points[index + 1]}`);
      }
      if (shape.localName.toLowerCase() === 'polygon') commands.push('Z');
      return commands.join(' ');
    }
    default:
      return null;
  }
}