import type { EmbroideryAnalysis } from './types';
import type { EmbroideryObject } from './object-model';
import { classifyEmbroideryObject } from './object-classifier';
import type { EmbroideryObjectClassificationMode } from './object-classifier';
import { computeShapeMetrics } from './shape-metrics';
import { EMBROIDERY_SOURCE_REGION_ROLE, EMBROIDERY_SVG_ATTR, type EmbroiderySvgSourceRegionRole } from '../embroidery-svg-contract';
import { flattenPath, type Point } from '@/lib/processing/svg-path';
import {
  recoverLineArtObjects,
  shouldAttemptLineArtRecovery,
  type LineArtRecoveryOptions,
} from './line-art-recovery';

interface AdapterInput {
  svgContent: string;
  hoopWidthMm: number;
  hoopHeightMm: number;
  fitArtworkToHoop?: boolean;
  designWidthMm?: number;
  mode?: EmbroideryObjectClassificationMode;
  analysis?: EmbroideryAnalysis;
  recoveryOptions?: LineArtRecoveryOptions;
}

interface PathSource {
  d: string;
  color: string;
  id?: string;
  sourceRegionId?: string;
  sourceRegionIds?: string[];
  sourceRegionRole?: EmbroiderySvgSourceRegionRole;
  sourceOutlineWidth?: number;
  sourceKind: EmbroideryObject['source']['kind'];
  wasOpenBeforePaintClosure?: boolean;
  points?: Point[];
}

interface SvgMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const SHORT_HEX_COLOR_RE = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const MIN_WIDE_OUTLINE_WIDTH_MM = 1.1;
const MAX_OUTLINE_RUN_SPACING_MM = 0.45;
const MAX_OUTLINE_MITER_RATIO = 2.5;

export function adaptSvgToEmbroideryObjects(input: AdapterInput): EmbroideryObject[] {
  const geometry = readSvgGeometry(input.svgContent);
  const globalPathTransform = readGlobalPathTransform(input.svgContent);
  const paths = filterLikelyEdgeBackgroundSources(
    extractPathSources(input.svgContent),
    geometry,
    globalPathTransform,
  ).flatMap(expandTextPathSource);
  const contentBounds = input.fitArtworkToHoop && paths.length > 0
    ? boundsForPathSources(paths, globalPathTransform)
    : null;
  const artworkBounds = contentBounds ?? { x: 0, y: 0, width: geometry.width, height: geometry.height };
  const requestedWidth = input.designWidthMm && Number.isFinite(input.designWidthMm) && input.designWidthMm > 0
    ? input.designWidthMm
    : input.hoopWidthMm;
  const scale = Math.min(requestedWidth / artworkBounds.width, input.hoopWidthMm / artworkBounds.width, input.hoopHeightMm / artworkBounds.height);
  const offsetX = (input.hoopWidthMm - artworkBounds.width * scale) / 2 - artworkBounds.x * scale;
  const offsetY = (input.hoopHeightMm - artworkBounds.height * scale) / 2 - artworkBounds.y * scale;
  const scaleMm = {
    x: scale,
    y: scale,
  };
  const lineArtRecoveryEnabled = shouldAttemptLineArtRecovery({
    mode: input.mode,
    analysis: input.analysis,
    scaleMm,
  });
  const transformScale = globalPathTransform
    ? Math.sqrt(Math.abs(globalPathTransform.a * globalPathTransform.d - globalPathTransform.b * globalPathTransform.c))
    : 1;

  const baseObjects = paths.map((path, index) => {
    const boundsPx = estimatePathBounds(path.d, globalPathTransform);
    const bounds = {
      x: roundTo(offsetX + boundsPx.x * scale, 3),
      y: roundTo(offsetY + boundsPx.y * scale, 3),
      width: roundTo(boundsPx.width * scale, 3),
      height: roundTo(boundsPx.height * scale, 3),
    };
    const isClosed = /[zZ]\s*$/.test(path.d.trim());
    const metrics = computeShapeMetrics({
      bounds,
      isClosed,
    });
    const centerlinePolylines = path.sourceKind === 'centerline'
      ? flattenPath(path.d).map((polyline) => polyline.map((point) => {
        const x = globalPathTransform
          ? globalPathTransform.a * point.x + globalPathTransform.c * point.y + globalPathTransform.e
          : point.x;
        const y = globalPathTransform
          ? globalPathTransform.b * point.x + globalPathTransform.d * point.y + globalPathTransform.f
          : point.y;
        return {
          x: roundTo(offsetX + x * scale, 3),
          y: roundTo(offsetY + y * scale, 3),
        };
      }))
      : undefined;
    const sourceOutlineWidthMm = path.sourceOutlineWidth === undefined
      ? undefined
      : roundTo(path.sourceOutlineWidth * transformScale * scale, 3);
    const centerlinePoints = centerlinePolylines
      ? input.mode === 'logo-fill'
        && path.sourceRegionRole === EMBROIDERY_SOURCE_REGION_ROLE.outline
        && sourceOutlineWidthMm !== undefined
        && sourceOutlineWidthMm >= MIN_WIDE_OUTLINE_WIDTH_MM
        ? expandWideSourceOutline(centerlinePolylines, sourceOutlineWidthMm)
        : centerlinePolylines.flatMap((polyline, polylineIndex) => polyline.map((point, pointIndex) => ({
            ...point,
            ...(pointIndex === 0 && (
              polylineIndex > 0
              || path.sourceRegionRole === EMBROIDERY_SOURCE_REGION_ROLE.outline
            ) ? { jump: true } : {}),
          })))
      : undefined;

    const baseObject: EmbroideryObject = {
      id: `obj-${index + 1}`,
      source: {
        kind: path.sourceKind,
        sourceId: path.id,
        sourceRegionId: path.sourceRegionId,
        sourceRegionIds: path.sourceRegionIds,
        sourceRegionRole: path.sourceRegionRole,
        sourceOutlineWidthMm,
        openFillInLineArt: lineArtRecoveryEnabled && path.wasOpenBeforePaintClosure || undefined,
      },
      role: 'review',
      color: {
        hex: normalizeColor(path.color),
      },
      geometry: {
        pathData: path.d,
        points: centerlinePoints ?? path.points?.map((point) => ({
          x: roundTo(offsetX + point.x * scale, 3),
          y: roundTo(offsetY + point.y * scale, 3),
        })),
        bounds: metrics.bounds,
        areaMm2: roundTo(metrics.areaMm2, 3),
        minWidthMm: roundTo(metrics.minWidthMm, 3),
        maxWidthMm: roundTo(metrics.maxWidthMm, 3),
      },
      stitch: {},
      order: index,
      warnings: [],
    };

    return baseObject;
  });

  const recoveredObjects = lineArtRecoveryEnabled
    ? recoverLineArtObjects(
        baseObjects,
        {
          mode: input.mode,
          analysis: input.analysis,
          scaleMm,
        },
        input.recoveryOptions,
      )
    : baseObjects;

  return recoveredObjects.map((object) => classifyEmbroideryObject(object, {
    mode: input.mode,
    scaleMm,
  }));
}

/** Aspect ratio of the paths the embroidery adapter actually sizes, excluding image margins. */
export function embroideryArtworkAspectRatio(svgContent: string): number | null {
  const geometry = readSvgGeometry(svgContent);
  const transform = readGlobalPathTransform(svgContent);
  const paths = filterLikelyEdgeBackgroundSources(
    extractPathSources(svgContent),
    geometry,
    transform,
  ).flatMap(expandTextPathSource);
  const bounds = boundsForPathSources(paths, transform);
  return bounds && bounds.width > 0 && bounds.height > 0 ? bounds.width / bounds.height : null;
}

export function buildEmbroideryObjectsPreviewSvg(
  objects: EmbroideryObject[],
  hoopWidthMm: number,
  hoopHeightMm: number,
): string {
  const rects = objects.map((object) => {
    const bounds = object.geometry.bounds;
    const stroke = roleStrokeColor(object.role);
    return `<rect x="${bounds.x}" y="${bounds.y}" width="${Math.max(bounds.width, 0.2)}" height="${Math.max(bounds.height, 0.2)}" fill="none" stroke="${stroke}" stroke-width="0.25" data-role="${object.role}"/>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${hoopWidthMm}mm" height="${hoopHeightMm}mm" viewBox="0 0 ${hoopWidthMm} ${hoopHeightMm}">\n  <rect x="0" y="0" width="${hoopWidthMm}" height="${hoopHeightMm}" fill="white"/>\n  <g id="embroidery-objects-preview">\n    ${rects.join('\n    ')}\n  </g>\n</svg>`;
}

function extractPathSources(svg: string): PathSource[] {
  const sources: PathSource[] = [];
  const groupRegex = /<g\b([^>]*)>([\s\S]*?)<\/g>/gi;
  let groupMatch: RegExpExecArray | null;

  // Group-first so the embroidery thread color can be inherited.
  while ((groupMatch = groupRegex.exec(svg)) !== null) {
    const attrs = groupMatch[1] ?? '';
    const content = groupMatch[2] ?? '';
    const groupColor = readAttribute(attrs, EMBROIDERY_SVG_ATTR.threadColor)
      ?? readAttribute(attrs, 'fill')
      ?? '#111827';
    const pathRegex = /<path\b([^>]*?)\/?\s*>/gi;
    let pathMatch: RegExpExecArray | null;
    while ((pathMatch = pathRegex.exec(content)) !== null) {
      const pathAttrs = pathMatch[1] ?? '';
      const d = readAttribute(pathAttrs, 'd');
      if (!d) continue;
      const stroke = readAttribute(pathAttrs, 'stroke');
      const fill = readAttribute(pathAttrs, 'fill');
      const textId = readTextSourceId(pathAttrs);
      const pathData = textId ? d : pathDataForPaint(d, fill);
      const textIsClosed = textId ? isClosedPathData(pathData) : false;
      const sourceKind: EmbroideryObject['source']['kind'] = isCenterlinePath(fill, stroke)
        ? 'centerline'
        : 'svg-path';

      sources.push({
        d: pathData,
        wasOpenBeforePaintClosure: !textId && Boolean(fill && fill.toLowerCase() !== 'none') && !isClosedPathData(d),
        color: resolvePathColor(fill, stroke, groupColor),
        id: textId ?? readPathSourceId(pathAttrs),
        sourceRegionId: readSourceRegionId(pathAttrs),
        sourceRegionIds: readSourceRegionIds(pathAttrs),
        sourceRegionRole: readSourceRegionRole(pathAttrs),
        sourceOutlineWidth: readSourceOutlineWidth(pathAttrs),
        sourceKind: textId && !textIsClosed ? 'centerline' : sourceKind,
      });
    }
  }

  // Remaining top-level paths.
  const stripped = svg.replace(/<g\b[^>]*>[\s\S]*?<\/g>/gi, '');
  const topPathRegex = /<path\b([^>]*?)\/?\s*>/gi;
  let topMatch: RegExpExecArray | null;
  while ((topMatch = topPathRegex.exec(stripped)) !== null) {
    const attrs = topMatch[1] ?? '';
    const d = readAttribute(attrs, 'd');
    if (!d) continue;
    const stroke = readAttribute(attrs, 'stroke');
    const fill = readAttribute(attrs, 'fill');
    const textId = readTextSourceId(attrs);
    const pathData = textId ? d : pathDataForPaint(d, fill);
    const textIsClosed = textId ? isClosedPathData(pathData) : false;
    const sourceKind: EmbroideryObject['source']['kind'] = isCenterlinePath(fill, stroke)
      ? 'centerline'
      : 'svg-path';
    sources.push({
      d: pathData,
      wasOpenBeforePaintClosure: !textId && Boolean(fill && fill.toLowerCase() !== 'none') && !isClosedPathData(d),
      color: resolvePathColor(fill, stroke, '#111827'),
      id: textId ?? readPathSourceId(attrs),
      sourceRegionId: readSourceRegionId(attrs),
      sourceRegionIds: readSourceRegionIds(attrs),
      sourceRegionRole: readSourceRegionRole(attrs),
      sourceOutlineWidth: readSourceOutlineWidth(attrs),
      sourceKind: textId && !textIsClosed ? 'centerline' : sourceKind,
    });
  }

  return sources;
}

function filterLikelyEdgeBackgroundSources(
  sources: PathSource[],
  geometry: { width: number; height: number },
  transform?: SvgMatrix,
): PathSource[] {
  const hasForegroundPath = sources.some((source) => !isLikelyEdgeBackgroundSource(source, geometry, transform));
  if (!hasForegroundPath) return sources;
  return sources.filter((source) => !isLikelyEdgeBackgroundSource(source, geometry, transform));
}

function isLikelyEdgeBackgroundSource(source: PathSource, geometry: { width: number; height: number }, transform?: SvgMatrix): boolean {
  if (source.sourceKind !== 'svg-path') return false;
  if (source.sourceRegionRole !== undefined) return false;
  if (!isClosedPathData(source.d)) return false;
  if (!isNeutralBackgroundColor(source.color)) return false;

  const bounds = estimatePathBounds(source.d, transform);
  const tolerance = Math.max(geometry.width, geometry.height) * 0.01 + 0.5;
  const left = bounds.x <= tolerance;
  const top = bounds.y <= tolerance;
  const right = bounds.x + bounds.width >= geometry.width - tolerance;
  const bottom = bounds.y + bounds.height >= geometry.height - tolerance;
  const touchedEdges = [left, top, right, bottom].filter(Boolean).length;
  if (touchedEdges < 2) return false;

  const areaRatio = (bounds.width * bounds.height) / Math.max(1, geometry.width * geometry.height);
  return areaRatio >= 0.12;
}

function isNeutralBackgroundColor(color: string): boolean {
  const value = normalizeColor(color);
  if (!HEX_COLOR_RE.test(value)) return false;
  const r = Number.parseInt(value.slice(1, 3), 16);
  const g = Number.parseInt(value.slice(3, 5), 16);
  const b = Number.parseInt(value.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min <= 10 && (max <= 30 || min >= 235);
}

function expandTextPathSource(path: PathSource): PathSource[] {
  if (!isTextPathSource(path)) return [path];
  if (isClosedPathData(path.d)) return [path];
  const polylines = flattenPath(path.d, 0.4).filter((points) => points.length >= 2);
  if (polylines.length === 0) return [path];
  return polylines.map((points, index) => ({
    ...path,
    d: pointsToPathData(points),
    id: `${path.id}:subpath:${index + 1}`,
    points,
  }));
}

function isTextPathSource(path: PathSource): boolean {
  return path.id?.startsWith('text-overlay') ?? false;
}

function isClosedPathData(pathData: string): boolean {
  return /[zZ]\s*$/.test(pathData.trim());
}

function pathDataForPaint(pathData: string, fill: string | null): string {
  const fillValue = (fill ?? '').trim().toLowerCase();
  if (!fillValue || fillValue === 'none' || isClosedPathData(pathData)) return pathData;
  return `${pathData.trim()} Z`;
}

function readTextSourceId(attrs: string): string | undefined {
  return readAttribute(attrs, 'data-text') ? 'text-overlay' : undefined;
}

function pointsToPathData(points: Point[]): string {
  if (points.length === 0) return '';
  const [first, ...rest] = points;
  return `M ${formatPoint(first)} ${rest.map((point) => `L ${formatPoint(point)}`).join(' ')}`.trim();
}

function formatPoint(point: Point): string {
  return `${roundTo(point.x, 3)} ${roundTo(point.y, 3)}`;
}

function readPathSourceId(attrs: string): string | undefined {
  const id = readAttribute(attrs, 'id');
  if (id) return id;
  if (readAttribute(attrs, 'data-logo-detail-overlay') === 'true') return 'logo-detail-overlay';
  return readAttribute(attrs, EMBROIDERY_SVG_ATTR.lineArtSourceInk) === 'true'
    ? 'line-art-source-ink'
    : undefined;
}

function readSourceRegionId(attrs: string): string | undefined {
  return readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionId)?.trim() || undefined;
}

function readSourceRegionIds(attrs: string): string[] | undefined {
  const ids = readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionIds)
    ?.split(/\s+/)
    .map((value) => value.trim())
    .filter(Boolean);
  return ids && ids.length > 0 ? ids : undefined;
}

function readSourceRegionRole(attrs: string): EmbroiderySvgSourceRegionRole | undefined {
  const role = readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionRole);
  return Object.values(EMBROIDERY_SOURCE_REGION_ROLE).includes(role as EmbroiderySvgSourceRegionRole)
    ? role as EmbroiderySvgSourceRegionRole
    : undefined;
}

function readSourceOutlineWidth(attrs: string): number | undefined {
  const width = Number(readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceOutlineWidth));
  return Number.isFinite(width) && width > 0 ? width : undefined;
}

function expandWideSourceOutline(polylines: Point[][], widthMm: number): Array<Point & { jump?: boolean }> {
  const passCount = Math.max(3, Math.min(9, Math.ceil(widthMm / MAX_OUTLINE_RUN_SPACING_MM) + 1));
  const passSpacing = widthMm / (passCount - 1);
  const expanded: Array<Point & { jump?: boolean }> = [];

  for (const polyline of polylines) {
    if (polyline.length < 2) continue;
    const isClosed = polyline.length > 3 && samePoint(polyline[0], polyline[polyline.length - 1]);
    const uniquePointCount = isClosed ? polyline.length - 1 : polyline.length;
    for (let passIndex = 0; passIndex < passCount; passIndex += 1) {
      const offset = (passIndex - (passCount - 1) / 2) * passSpacing;
      for (let pointIndex = 0; pointIndex < polyline.length; pointIndex += 1) {
        const point = polyline[pointIndex];
        const normal = outlineOffsetNormal(polyline, pointIndex, uniquePointCount, isClosed, offset);
        expanded.push({
          x: roundTo(point.x + normal.x, 3),
          y: roundTo(point.y + normal.y, 3),
          ...(pointIndex === 0 ? { jump: true } : {}),
        });
      }
    }
  }

  return expanded;
}

function outlineOffsetNormal(
  polyline: Point[],
  pointIndex: number,
  uniquePointCount: number,
  isClosed: boolean,
  offset: number,
): Point {
  const point = polyline[pointIndex];
  const previousIndex = pointIndex === 0
    ? (isClosed ? uniquePointCount - 1 : 0)
    : pointIndex - 1;
  const nextIndex = pointIndex === uniquePointCount && isClosed
    ? 1
    : pointIndex === polyline.length - 1
      ? (isClosed ? 1 : polyline.length - 1)
      : pointIndex + 1;
  const previous = polyline[previousIndex];
  const next = polyline[nextIndex];
  const incoming = unitVector(point.x - previous.x, point.y - previous.y);
  const outgoing = unitVector(next.x - point.x, next.y - point.y);

  if (!incoming || !outgoing || pointIndex === 0 && !isClosed || pointIndex === polyline.length - 1 && !isClosed) {
    const direction = incoming ?? outgoing;
    return direction ? { x: -direction.y * offset, y: direction.x * offset } : { x: 0, y: 0 };
  }

  const incomingNormal = { x: -incoming.y, y: incoming.x };
  const outgoingNormal = { x: -outgoing.y, y: outgoing.x };
  const bisector = unitVector(
    incomingNormal.x + outgoingNormal.x,
    incomingNormal.y + outgoingNormal.y,
  ) ?? incomingNormal;
  const projection = Math.abs(bisector.x * outgoingNormal.x + bisector.y * outgoingNormal.y);
  const miterLength = Math.min(
    Math.abs(offset) / Math.max(projection, 1 / MAX_OUTLINE_MITER_RATIO),
    Math.abs(offset) * MAX_OUTLINE_MITER_RATIO,
  );
  const sign = Math.sign(offset);
  return { x: bisector.x * miterLength * sign, y: bisector.y * miterLength * sign };
}

function unitVector(x: number, y: number): Point | null {
  const length = Math.hypot(x, y);
  return length > 0 ? { x: x / length, y: y / length } : null;
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4;
}

function boundsForPathSources(paths: PathSource[], transform?: SvgMatrix): { x: number; y: number; width: number; height: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const path of paths) {
    const bound = estimatePathBounds(path.d, transform);
    minX = Math.min(minX, bound.x);
    minY = Math.min(minY, bound.y);
    maxX = Math.max(maxX, bound.x + bound.width);
    maxY = Math.max(maxY, bound.y + bound.height);
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite) || maxX <= minX || maxY <= minY) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function readSvgGeometry(svg: string): { width: number; height: number } {
  const rootMatch = svg.match(/<svg\b([^>]*)>/i);
  const rootAttrs = rootMatch?.[1] ?? '';
  const viewBox = readAttribute(rootAttrs, 'viewBox');

  if (viewBox) {
    const parts = viewBox
      .trim()
      .split(/[\s,]+/)
      .map((part) => Number(part));
    if (parts.length === 4 && parts.every((part) => Number.isFinite(part)) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }

  const width = parseDimension(readAttribute(rootAttrs, 'width')) ?? 100;
  const height = parseDimension(readAttribute(rootAttrs, 'height')) ?? 100;
  return { width, height };
}

function readGlobalPathTransform(svg: string): SvgMatrix | undefined {
  const transforms = [...svg.matchAll(/\btransform\s*=\s*(["'])([\s\S]*?)\1/gi)];
  if (transforms.length !== 1) return undefined;
  const match = transforms[0][2].trim().match(/^matrix\(\s*([^)]*)\)$/i);
  if (!match) return undefined;
  const values = match[1].trim().split(/[\s,]+/).map(Number);
  if (values.length !== 6 || values.some((value) => !Number.isFinite(value))) return undefined;
  const [a, b, c, d, e, f] = values;
  return { a, b, c, d, e, f };
}

function parseDimension(value: string | null): number | null {
  if (!value) return null;
  const number = Number.parseFloat(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function readAttribute(input: string, name: string): string | null {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = input.match(new RegExp(`\\b${escapedName}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, 'i'));
  return match?.[2] ?? null;
}

function estimatePathBounds(pathData: string, transform?: SvgMatrix): { x: number; y: number; width: number; height: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const ring of flattenPath(pathData, 0.25)) {
    for (const point of ring) {
      const x = transform
        ? transform.a * point.x + transform.c * point.y + transform.e
        : point.x;
      const y = transform
        ? transform.b * point.x + transform.d * point.y + transform.f
        : point.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

function isCenterlinePath(fill: string | null, stroke: string | null): boolean {
  const fillNormalized = (fill ?? '').trim().toLowerCase();
  const hasFill = fillNormalized !== '' && fillNormalized !== 'none';
  return !hasFill && Boolean(stroke && stroke.toLowerCase() !== 'none');
}

function normalizeColor(color: string): string {
  const value = color.trim().toLowerCase();
  const shortHex = value.match(SHORT_HEX_COLOR_RE);
  if (shortHex) {
    return `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`;
  }
  if (HEX_COLOR_RE.test(value)) return value;

  const rgb = value.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (rgb) {
    const channels = rgb.slice(1).map(Number);
    if (channels.every((channel) => channel <= 255)) {
      return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    }
  }

  return '#111827';
}

function resolvePathColor(fill: string | null, stroke: string | null, fallback: string): string {
  const fillColor = fill?.trim();
  if (fillColor && fillColor.toLowerCase() !== 'none') return normalizeColor(fillColor);

  const strokeColor = stroke?.trim();
  if (strokeColor && strokeColor.toLowerCase() !== 'none') return normalizeColor(strokeColor);

  return normalizeColor(fallback);
}

function roleStrokeColor(role: EmbroideryObject['role']): string {
  switch (role) {
    case 'fill':
      return '#0f766e';
    case 'satin':
      return '#2563eb';
    case 'running':
      return '#9333ea';
    case 'ignore':
      return '#94a3b8';
    case 'review':
      return '#dc2626';
    case 'applique':
      return '#ea580c';
    default:
      return '#111827';
  }
}

function roundTo(value: number, precision: number): number {
  const p = 10 ** precision;
  return Math.round(value * p) / p;
}
