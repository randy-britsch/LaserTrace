import type { SvgGeometry, SvgPathData, SvgTransformMatrix } from './types';
import { flattenPath } from '../svg-path';
import type { Point } from '../svg-path';
import {
  EMBROIDERY_DETAIL_MODE,
  EMBROIDERY_FILL_MODE,
  EMBROIDERY_SOURCE_REGION_ROLE,
  EMBROIDERY_STITCH_ROLE,
  EMBROIDERY_SVG_ATTR,
  EMBROIDERY_TRACE_MODE,
  hasEmbroiderySvgFlag,
  hasEmbroiderySvgValue,
  isEmbroideryCartoonRenderTraceMode,
  isEmbroideryLineworkRole,
} from '../../embroidery-svg-contract';

const CSS_NAMED_COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000',
  blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  gray: '#808080', grey: '#808080', navy: '#000080', maroon: '#800000',
  silver: '#c0c0c0', aqua: '#00ffff', fuchsia: '#ff00ff', lime: '#00ff00',
  teal: '#008080', olive: '#808000',
};

const SIMILAR_THREAD_COLOR_DISTANCE = 32;
const IDENTITY_TRANSFORM: SvgTransformMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function normalizeColor(raw: string): string {
  const normalized = CSS_NAMED_COLORS[raw.toLowerCase()] ?? raw;
  const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(normalized);
  if (rgb) {
    const channels = rgb.slice(1).map(channel => Math.min(255, Number(channel)));
    return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
  }
  const shortHex = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(normalized);
  return shortHex
    ? `#${shortHex[1]}${shortHex[1]}${shortHex[2]}${shortHex[2]}${shortHex[3]}${shortHex[3]}`.toLowerCase()
    : normalized;
}

export function parseSvgGeometry(svgContent: string): SvgGeometry {
  const rootMatch = svgContent.match(/<svg\b([^>]*)>/i);
  const attrs = rootMatch?.[1] ?? '';

  const vbMatch = attrs.match(/viewBox\s*=\s*["']([^"']*)["']/i);
  const wMatch = attrs.match(/width\s*=\s*["']([\d.]+)\s*(mm|px|pt|in|cm|%)?["']/i);
  const hMatch = attrs.match(/height\s*=\s*["']([\d.]+)\s*(mm|px|pt|in|cm|%)?["']/i);

  // SVGs without a viewBox use their viewport as the user-coordinate system.
  // Inkscape exports can omit the viewBox while keeping pixel dimensions.
  const viewportWidth = wMatch && wMatch[2] !== '%' ? Number(wMatch[1]) : undefined;
  const viewportHeight = hMatch && hMatch[2] !== '%' ? Number(hMatch[1]) : undefined;
  let vbX = 0, vbY = 0;
  let vbW = viewportWidth && viewportWidth > 0 ? viewportWidth : 100;
  let vbH = viewportHeight && viewportHeight > 0 ? viewportHeight : 100;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  }

  const physicalWidth = parsePhysicalDimension(wMatch, vbW);
  const physicalHeight = parsePhysicalDimension(hMatch, vbH);

  return {
    viewBoxWidth: vbW,
    viewBoxHeight: vbH,
    physicalWidth,
    physicalHeight,
    offsetX: vbX,
    offsetY: vbY,
  };
}

export function readPreferredThreadOrder(svgContent: string): string[] | null {
  const rootAttrs = svgContent.match(/<svg\b([^>]*)>/i)?.[1] ?? '';
  const value = readAttribute(rootAttrs, EMBROIDERY_SVG_ATTR.threadOrder);
  if (!value) return null;
  const colors = value.trim().split(/\s+/).map(color => color.toLowerCase());
  if (colors.length < 2 || colors.some(color => !/^#[0-9a-f]{6}$/.test(color))
    || new Set(colors).size !== colors.length) return null;
  return colors;
}

export function applySvgTransform(point: { x: number; y: number }, transform: SvgTransformMatrix): { x: number; y: number } {
  return {
    x: transform.a * point.x + transform.c * point.y + transform.e,
    y: transform.b * point.x + transform.d * point.y + transform.f,
  };
}

export function orderSatinPathSubpaths(paths: Point[][]): Point[][] {
  if (paths.length <= 2) return paths;

  const rails = paths
    .map((points, index) => ({ index, length: points.slice(1).reduce((total, point, pointIndex) => (
      total + Math.hypot(point.x - points[pointIndex].x, point.y - points[pointIndex].y)
    ), 0) }))
    .sort((left, right) => right.length - left.length)
    .slice(0, 2)
    .map(({ index }) => index);
  const railIndices = new Set(rails);

  return [
    ...rails.map((index) => paths[index]),
    ...paths.filter((_, index) => !railIndices.has(index)),
  ];
}

function parsePhysicalDimension(match: RegExpMatchArray | null, fallback: number): number {
  if (!match) return fallback;
  if (match[2] === '%') return fallback;
  return parseFloat(match[1]);
}

export function extractPathsWithColors(svgContent: string): SvgPathData[] {
  const geometry = parseSvgGeometry(svgContent);
  const tagRegex = /<\/?(?:g|path)\b[^>]*>/gi;
  const groupStack: SvgPaintContext[] = [];
  const results: Array<SvgPathData & { attrs: string }> = [];
  let match;

  while ((match = tagRegex.exec(svgContent)) !== null) {
    const tag = match[0];
    if (/^<\/g\b/i.test(tag)) {
      groupStack.pop();
      continue;
    }

    const attrs = tag.replace(/^<\/?(?:g|path)\b/i, '').replace(/\/?>$/i, '');
    if (/^<g\b/i.test(tag)) {
      groupStack.push(mergePaintContext(groupStack.at(-1), attrs));
      if (/\/\s*>$/i.test(tag)) groupStack.pop();
      continue;
    }

    const d = readAttribute(attrs, 'd')?.trim();
    if (!d) continue;

    const paint = resolvePathPaint(groupStack.at(-1), attrs, d);
    if (!paint) continue;
    const fillRule = readPaintContext(attrs).fillRule ?? groupStack.at(-1)?.fillRule;

    const isText = /data-text\s*=\s*"true"/i.test(attrs);
    const isInkstitchSatinColumn = /^(?:true|1|yes)$/i.test(
      readAttribute(attrs, 'inkstitch:satin_column')?.trim() ?? '',
    );
    const embroideryTextElement = readAttribute(attrs, 'data-embroidery-text-element');
    const embroideryTextGroup = readAttribute(attrs, 'data-embroidery-text-group')
      ?? (isInkstitchSatinColumn ? `inkstitch-satin-${results.length}` : undefined);
    const embroiderySatinSpacingValue = Number(
      readAttribute(attrs, 'data-embroidery-satin-spacing')
        ?? (isInkstitchSatinColumn
          ? readAttribute(attrs, 'inkstitch:zigzag_spacing_mm')
            ?? readAttribute(attrs, 'inkstitch:zigzag_spacing')
          : null),
    );
    const embroiderySatinSpacing = Number.isFinite(embroiderySatinSpacingValue) && embroiderySatinSpacingValue > 0
      ? embroiderySatinSpacingValue
      : undefined;
    const embroideryRunningStitchLengthValue = Number(readAttribute(attrs, 'data-embroidery-running-stitch-length'));
    const embroideryRunningStitchLength = Number.isFinite(embroideryRunningStitchLengthValue)
      && embroideryRunningStitchLengthValue > 0
      ? embroideryRunningStitchLengthValue
      : undefined;
    const hasInkstitchCenterWalkUnderlay = isInkstitchSatinColumn
      && /^(?:true|1|yes)$/i.test(readAttribute(attrs, 'inkstitch:center_walk_underlay')?.trim() ?? '');
    const embroideryCenterWalkUnderlayStitchLengthValue = Number(
      readAttribute(attrs, 'data-embroidery-center-walk-underlay-stitch-length')
        ?? (hasInkstitchCenterWalkUnderlay
          ? readAttribute(attrs, 'inkstitch:center_walk_underlay_stitch_length_mm') ?? '2.5'
          : null),
    );
    const embroideryCenterWalkUnderlayStitchLength = Number.isFinite(embroideryCenterWalkUnderlayStitchLengthValue)
      && embroideryCenterWalkUnderlayStitchLengthValue > 0
      ? embroideryCenterWalkUnderlayStitchLengthValue
      : undefined;
    const hasSolidFillMode = hasEmbroiderySvgValue(attrs, EMBROIDERY_SVG_ATTR.fillMode, EMBROIDERY_FILL_MODE.solid)
      || hasEmbroiderySvgFlag(attrs, EMBROIDERY_SVG_ATTR.solidFill);
    const hasSparseFillMode = hasEmbroiderySvgValue(attrs, EMBROIDERY_SVG_ATTR.fillMode, EMBROIDERY_FILL_MODE.sparse)
      || hasEmbroiderySvgFlag(attrs, EMBROIDERY_SVG_ATTR.sparseFill);
    const hasLineArtFillOverlay = hasEmbroiderySvgFlag(attrs, EMBROIDERY_SVG_ATTR.lineArtFillOverlay);
    const hasLineArtSourceInk = hasEmbroiderySvgFlag(attrs, EMBROIDERY_SVG_ATTR.lineArtSourceInk);
    const stitchRole = readEmbroideryStitchRole(attrs);
    const sourceRegionId = readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionId)?.trim() || undefined;
    const sourceRegionIds = readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionIds)
      ?.split(/\s+/)
      .map((value) => value.trim())
      .filter(Boolean);
    const sourceRegionRole = readEmbroiderySourceRegionRole(attrs);
    const sourceOutlineWidthValue = Number(readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceOutlineWidth));
    const sourceOutlineWidth = Number.isFinite(sourceOutlineWidthValue) && sourceOutlineWidthValue > 0
      ? sourceOutlineWidthValue
      : undefined;
    const hasDetailLineMode = hasEmbroiderySvgValue(attrs, EMBROIDERY_SVG_ATTR.detailMode, EMBROIDERY_DETAIL_MODE.line)
      || isEmbroideryLineworkRole(stitchRole);
    const traceMode = readEmbroideryTraceMode(attrs);
    const hasCartoonTraceMode = isEmbroideryCartoonRenderTraceMode(traceMode);
    results.push({
      d,
      color: normalizeColor(paint.color),
      paintType: paint.paintType,
      fillRule,
      transform: multiplyTransforms(
        groupStack.at(-1)?.transform ?? IDENTITY_TRANSFORM,
        parseSvgTransform(readAttribute(attrs, 'transform')),
      ),
      isText: isText || undefined,
      embroiderySatinSpacing,
      embroideryRunningStitchLength,
      embroideryCenterWalkUnderlayStitchLength,
      embroideryTextElement: isInkstitchSatinColumn
        ? 'satin'
        : embroideryTextElement === 'running' || embroideryTextElement === 'satin'
          ? embroideryTextElement
        : undefined,
      embroideryTextGroup,
      fillMode: hasSolidFillMode || hasLineArtSourceInk
        ? EMBROIDERY_FILL_MODE.solid
        : hasSparseFillMode
          ? EMBROIDERY_FILL_MODE.sparse
          : undefined,
      lineArtFillOverlay: hasLineArtFillOverlay || undefined,
      lineArtSourceInk: hasLineArtSourceInk || undefined,
      detailMode: hasDetailLineMode ? EMBROIDERY_DETAIL_MODE.line : undefined,
      stitchRole,
      traceMode: hasCartoonTraceMode ? EMBROIDERY_TRACE_MODE.cartoonRender : traceMode,
      sourceRegionId,
      sourceRegionIds: sourceRegionIds && sourceRegionIds.length > 0 ? sourceRegionIds : undefined,
      sourceRegionRole,
      sourceOutlineWidth,
      attrs,
    });
  }

  const hasForegroundPath = results.some((path) => !isLikelyBackgroundPath(path, geometry));
  const hasNonArtifactForegroundPath = results.some((path) => !isLikelyBackgroundPath(path, geometry) && !isLikelyOuterStrokeArtifact(path, geometry));
  return dedupeEquivalentPaths(clusterSimilarPathColors(results
    .filter((path) => !hasForegroundPath || !isLikelyBackgroundPath(path, geometry))
    .map((path) => hasNonArtifactForegroundPath && isLikelyOuterStrokeArtifact(path, geometry)
      ? { ...path, paintType: 'stroke' as const, detailMode: EMBROIDERY_DETAIL_MODE.line }
      : path)
    .map(({ attrs: _attrs, ...path }) => path)));
}

interface SvgPaintContext {
  fill?: string;
  stroke?: string;
  fillRule?: 'evenodd' | 'nonzero';
  fillOpacity?: string;
  strokeOpacity?: string;
  opacity?: string;
  transform?: SvgTransformMatrix;
}

function mergePaintContext(parent: SvgPaintContext | undefined, attrs: string): SvgPaintContext {
  const child = readPaintContext(attrs);
  return {
    ...parent,
    transform: multiplyTransforms(
      parent?.transform ?? IDENTITY_TRANSFORM,
      parseSvgTransform(readAttribute(attrs, 'transform')),
    ),
    ...(child.fill !== undefined ? { fill: child.fill } : {}),
    ...(child.stroke !== undefined ? { stroke: child.stroke } : {}),
    ...(child.fillRule !== undefined ? { fillRule: child.fillRule } : {}),
    ...(child.fillOpacity !== undefined ? { fillOpacity: child.fillOpacity } : {}),
    ...(child.strokeOpacity !== undefined ? { strokeOpacity: child.strokeOpacity } : {}),
    ...(child.opacity !== undefined ? { opacity: child.opacity } : {}),
  };
}

function parseSvgTransform(value: string | null): SvgTransformMatrix {
  if (!value) return IDENTITY_TRANSFORM;

  let result = IDENTITY_TRANSFORM;
  const transformPattern = /([a-z]+)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = transformPattern.exec(value)) !== null) {
    const values = (match[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [])
      .map(Number);
    let next: SvgTransformMatrix | null = null;

    switch (match[1].toLowerCase()) {
      case 'matrix':
        if (values.length === 6) {
          next = { a: values[0], b: values[1], c: values[2], d: values[3], e: values[4], f: values[5] };
        }
        break;
      case 'translate':
        if (values.length >= 1) {
          next = { ...IDENTITY_TRANSFORM, e: values[0], f: values[1] ?? 0 };
        }
        break;
      case 'scale':
        if (values.length >= 1) {
          next = { ...IDENTITY_TRANSFORM, a: values[0], d: values[1] ?? values[0] };
        }
        break;
      case 'rotate':
        if (values.length >= 1) {
          const radians = values[0] * Math.PI / 180;
          const cosine = Math.cos(radians);
          const sine = Math.sin(radians);
          const rotation = { a: cosine, b: sine, c: -sine, d: cosine, e: 0, f: 0 };
          const centerX = values[1] ?? 0;
          const centerY = values[2] ?? 0;
          next = values.length >= 3
            ? multiplyTransforms(
              multiplyTransforms(
                { ...IDENTITY_TRANSFORM, e: centerX, f: centerY },
                rotation,
              ),
              { ...IDENTITY_TRANSFORM, e: -centerX, f: -centerY },
            )
            : rotation;
        }
        break;
      case 'skewx':
        if (values.length === 1) {
          next = { ...IDENTITY_TRANSFORM, c: Math.tan(values[0] * Math.PI / 180) };
        }
        break;
      case 'skewy':
        if (values.length === 1) {
          next = { ...IDENTITY_TRANSFORM, b: Math.tan(values[0] * Math.PI / 180) };
        }
        break;
    }

    if (next && Object.values(next).every(Number.isFinite)) {
      result = multiplyTransforms(result, next);
    }
  }

  return result;
}

function multiplyTransforms(left: SvgTransformMatrix, right: SvgTransformMatrix): SvgTransformMatrix {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function readPaintContext(attrs: string): SvgPaintContext {
  const style = readAttribute(attrs, 'style') ?? '';
  const fillRuleValue = (readAttribute(attrs, 'fill-rule') ?? readStyleProperty(style, 'fill-rule'))
    ?.trim()
    .toLowerCase();
  return {
    fill: readAttribute(attrs, 'fill') ?? readStyleProperty(style, 'fill') ?? undefined,
    stroke: readAttribute(attrs, 'stroke') ?? readStyleProperty(style, 'stroke') ?? undefined,
    fillRule: fillRuleValue === 'evenodd' || fillRuleValue === 'nonzero' ? fillRuleValue : undefined,
    fillOpacity: readAttribute(attrs, 'fill-opacity') ?? readStyleProperty(style, 'fill-opacity') ?? undefined,
    strokeOpacity: readAttribute(attrs, 'stroke-opacity') ?? readStyleProperty(style, 'stroke-opacity') ?? undefined,
    opacity: readAttribute(attrs, 'opacity') ?? readStyleProperty(style, 'opacity') ?? undefined,
  };
}

function resolvePathPaint(parent: SvgPaintContext | undefined, attrs: string, pathData: string): { color: string; paintType: SvgPathData['paintType'] } | null {
  const pathContext = readPaintContext(attrs);
  const context = mergePaintContext(parent, attrs);
  const fill = context.fill?.trim();
  const stroke = context.stroke?.trim();

  if (isPaintVisible(fill, context.fillOpacity, context.opacity)) {
    return { color: fill ?? '#000000', paintType: 'fill' };
  }
  if (isPaintVisible(stroke, context.strokeOpacity, context.opacity)) {
    const color = compositePaintOverWhite(stroke ?? '#000000', parseOpacity(context.strokeOpacity) * parseOpacity(context.opacity));
    return { color, paintType: shouldFillClosedStrokePath(pathData, color) ? 'fill' : 'stroke' };
  }
  if (context.fill === undefined && context.stroke === undefined && isPaintVisible('#000000', context.fillOpacity, context.opacity)) {
    return { color: '#000000', paintType: 'fill' };
  }

  return null;
}

function compositePaintOverWhite(color: string, opacity: number): string {
  const normalized = normalizeColor(color).trim().toLowerCase();
  const hex = /^#([0-9a-f]{6})$/i.exec(normalized)?.[1];
  if (!hex || opacity >= 0.99) return color;
  const alpha = Math.max(0, Math.min(1, opacity));
  const r = Math.round(Number.parseInt(hex.slice(0, 2), 16) * alpha + 255 * (1 - alpha));
  const g = Math.round(Number.parseInt(hex.slice(2, 4), 16) * alpha + 255 * (1 - alpha));
  const b = Math.round(Number.parseInt(hex.slice(4, 6), 16) * alpha + 255 * (1 - alpha));
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function toHexByte(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function shouldFillClosedStrokePath(pathData: string, color: string): boolean {
  if (!/[zZ]\s*$/.test(pathData.trim())) return false;
  if (!isNearBlackColor(color)) return true;

  const bounds = estimatePathBounds(pathData);
  if (!bounds) return false;
  return bounds.width * bounds.height < 20000;
}

function isNearBlackColor(color: string): boolean {
  const normalized = normalizeColor(color).trim().toLowerCase();
  const hex = /^#([0-9a-f]{6})$/i.exec(normalized)?.[1];
  if (!hex) return normalized === 'black';
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return Math.max(r, g, b) <= 45;
}

function isPaintVisible(color: string | undefined, paintOpacity: string | undefined, opacity: string | undefined): boolean {
  const normalized = color?.trim().toLowerCase();
  if (!normalized || normalized === 'none') return false;
  return parseOpacity(opacity) > 0 && parseOpacity(paintOpacity) > 0;
}

function parseOpacity(value: string | undefined): number {
  if (value == null || value.trim() === '') return 1;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 1;
}

function readAttribute(input: string, name: string): string | null {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return input.match(new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, 'i'))?.[2] ?? null;
}

function readEmbroideryStitchRole(attrs: string): SvgPathData['stitchRole'] {
  const role = readAttribute(attrs, EMBROIDERY_SVG_ATTR.stitchRole)?.replace(/_/g, '-');
  if (!role) return undefined;
  return Object.values(EMBROIDERY_STITCH_ROLE).find(value => value === role);
}

function readEmbroiderySourceRegionRole(attrs: string): SvgPathData['sourceRegionRole'] {
  const role = readAttribute(attrs, EMBROIDERY_SVG_ATTR.sourceRegionRole)?.replace(/_/g, '-');
  if (!role) return undefined;
  return Object.values(EMBROIDERY_SOURCE_REGION_ROLE).find(value => value === role);
}

function readEmbroideryTraceMode(attrs: string): SvgPathData['traceMode'] {
  const traceMode = readAttribute(attrs, EMBROIDERY_SVG_ATTR.traceMode)?.replace(/_/g, '-');
  if (!traceMode) return undefined;
  return Object.values(EMBROIDERY_TRACE_MODE).find(value => value === traceMode);
}

function readStyleProperty(style: string, name: string): string | null {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return style.match(new RegExp(`(?:^|;)\\s*${escapedName}\\s*:\\s*([^;]+)`, 'i'))?.[1]?.trim() ?? null;
}

function isLikelyBackgroundPath(path: SvgPathData, geometry: SvgGeometry): boolean {
  if (path.lineArtSourceInk) return false;
  return isLikelyEdgeBackgroundPath(path, geometry) || isLikelyMutedBackdropPath(path, geometry);
}

function isLikelyOuterStrokeArtifact(path: SvgPathData, geometry: SvgGeometry): boolean {
  if (path.lineArtSourceInk) return false;
  if (path.paintType !== 'stroke' && path.paintType !== 'fill') return false;
  if (!/[zZ]\s*$/.test(path.d.trim())) return false;
  if (!isNearBlackColor(path.color)) return false;

  const bounds = estimatePathBounds(path.d);
  if (!bounds) return false;

  const areaRatio = (bounds.width * bounds.height) / Math.max(1, geometry.viewBoxWidth * geometry.viewBoxHeight);
  const spansDesign = bounds.width >= geometry.viewBoxWidth * 0.55 && bounds.height >= geometry.viewBoxHeight * 0.55;
  const coordinateCount = path.d.match(/-?\d+(?:\.\d+)?/g)?.length ?? 0;
  const isComplexFillWrapper = path.paintType === 'fill' && coordinateCount >= 400;
  return spansDesign && areaRatio >= 0.35 && (path.paintType === 'stroke' || isComplexFillWrapper);
}

function dedupeEquivalentPaths(paths: SvgPathData[]): SvgPathData[] {
  const seen = new Set<string>();
  return paths.filter((path) => {
    const key = `${path.color}|${path.paintType ?? ''}|${path.sourceOutlineWidth ?? ''}|${JSON.stringify(path.transform)}|${path.d.replace(/\s+/g, ' ').trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clusterSimilarPathColors(paths: SvgPathData[]): SvgPathData[] {
  const clusters: string[] = [];
  return paths.map((path) => {
    const normalized = normalizeColor(path.color).trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(normalized)) return path;

    const clusteredColor = clusters.find((color) => (
      colorDistance(normalized, color) <= SIMILAR_THREAD_COLOR_DISTANCE
      && !isDarkOutlineFillPair(normalized, color)
    ));
    if (clusteredColor) return { ...path, color: clusteredColor };

    clusters.push(normalized);
    return { ...path, color: normalized };
  });
}

function isDarkOutlineFillPair(a: string, b: string): boolean {
  const luminance = (color: string) => {
    const red = Number.parseInt(color.slice(1, 3), 16);
    const green = Number.parseInt(color.slice(3, 5), 16);
    const blue = Number.parseInt(color.slice(5, 7), 16);
    return 0.299 * red + 0.587 * green + 0.114 * blue;
  };
  const [darker, lighter] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return darker < 48 && lighter >= 48 && lighter < 80 && lighter - darker >= 8;
}

function colorDistance(a: string, b: string): number {
  const ar = Number.parseInt(a.slice(1, 3), 16);
  const ag = Number.parseInt(a.slice(3, 5), 16);
  const ab = Number.parseInt(a.slice(5, 7), 16);
  const br = Number.parseInt(b.slice(1, 3), 16);
  const bg = Number.parseInt(b.slice(3, 5), 16);
  const bb = Number.parseInt(b.slice(5, 7), 16);
  return Math.hypot(ar - br, ag - bg, ab - bb);
}

function isLikelyEdgeBackgroundPath(path: SvgPathData, geometry: SvgGeometry): boolean {
  if (path.paintType !== 'fill') return false;
  if (!/[zZ]\s*$/.test(path.d.trim())) return false;
  if (!isNeutralBackgroundColor(path.color)) return false;

  const bounds = estimatePathBounds(path.d);
  if (!bounds) return false;

  const tolerance = Math.max(geometry.viewBoxWidth, geometry.viewBoxHeight) * 0.01 + 0.5;
  const left = bounds.minX <= geometry.offsetX + tolerance;
  const top = bounds.minY <= geometry.offsetY + tolerance;
  const right = bounds.maxX >= geometry.offsetX + geometry.viewBoxWidth - tolerance;
  const bottom = bounds.maxY >= geometry.offsetY + geometry.viewBoxHeight - tolerance;
  const touchedEdges = [left, top, right, bottom].filter(Boolean).length;
  if (touchedEdges < 2) return false;

  const areaRatio = (bounds.width * bounds.height) / Math.max(1, geometry.viewBoxWidth * geometry.viewBoxHeight);
  const isEdgeStrip = bounds.width <= geometry.viewBoxWidth * 0.08 || bounds.height <= geometry.viewBoxHeight * 0.08;
  return areaRatio >= (isEdgeStrip ? 0.015 : 0.12);
}

function isLikelyMutedBackdropPath(path: SvgPathData, geometry: SvgGeometry): boolean {
  if (path.paintType !== 'fill') return false;
  if (!/[zZ]\s*$/.test(path.d.trim())) return false;
  if (!isMutedBackdropColor(path.color)) return false;

  const bounds = estimatePathBounds(path.d);
  if (!bounds) return false;

  const tolerance = Math.max(geometry.viewBoxWidth, geometry.viewBoxHeight) * 0.03 + 0.5;
  const left = bounds.minX <= geometry.offsetX + tolerance;
  const top = bounds.minY <= geometry.offsetY + tolerance;
  const right = bounds.maxX >= geometry.offsetX + geometry.viewBoxWidth - tolerance;
  const bottom = bounds.maxY >= geometry.offsetY + geometry.viewBoxHeight - tolerance;
  const touchesCanvasEdge = left || top || right || bottom;
  if (!touchesCanvasEdge) return false;

  const areaRatio = (bounds.width * bounds.height) / Math.max(1, geometry.viewBoxWidth * geometry.viewBoxHeight);
  return areaRatio >= 0.07;
}

function isNeutralBackgroundColor(color: string): boolean {
  const normalized = normalizeColor(color).trim().toLowerCase();
  const hex = /^#([0-9a-f]{6})$/i.exec(normalized)?.[1];
  if (!hex) return normalized === 'black' || normalized === 'white';
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min <= 10 && (max <= 30 || min >= 235);
}

function isMutedBackdropColor(color: string): boolean {
  const normalized = normalizeColor(color).trim().toLowerCase();
  const hex = /^#([0-9a-f]{6})$/i.exec(normalized)?.[1];
  if (!hex) return false;
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min <= 24 && max >= 45 && min <= 210;
}

function estimatePathBounds(pathData: string): { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number } | null {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const ring of flattenPath(pathData, 0.25)) {
    for (const point of ring) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return null;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}
