import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { flattenPath, type Point } from '../src/lib/processing/svg-path';

interface FontSource {
  id: string;
  directory: string;
}

interface CompiledElement {
  type: 'running' | 'satin';
  paths: Point[][];
  spacingMm?: number;
  runningStitchLengthMm?: number;
  centerWalkUnderlayStitchLengthMm?: number;
}

interface CompiledGlyph {
  advance: number;
  elements: CompiledElement[];
}

const sources: FontSource[] = [
  { id: 'auberge-small-satin', directory: 'auberge_small' },
  { id: 'pacificlo-tiny-satin', directory: 'pacificlo_tiny' },
  { id: 'pacificlo-satin', directory: 'pacificlo' },
  { id: 'inkstitch-medium-satin', directory: 'medium_font' },
  { id: 'magnolia-kor-satin', directory: 'magnolia_KOR' },
  { id: 'magnolia-small-satin', directory: 'magnolia_small' },
  { id: 'mam-script-satin', directory: 'mam_script' },
  { id: 'amitaclo-satin', directory: 'amitaclo' },
  { id: 'auberge-marif-satin', directory: 'auberge_marif' },
  { id: 'venezia-satin', directory: 'venezia' },
  { id: 'allegria-55-satin', directory: 'allegria55' },
  { id: 'manga-impact-satin', directory: 'manga_impact' },
  { id: 'barstitch-bold-satin', directory: 'barstitch_bold' },
  { id: 'bathaus-fi-satin', directory: 'bathaus_FI' },
];

const xzcat = promisify(execFile);

async function main(): Promise<void> {
  const sourceRoot = process.argv[2];
  const outputRoot = process.argv[3] ?? path.resolve('public/fonts/embroidery');

  if (!sourceRoot) {
    throw new Error('Usage: compile-embroidery-fonts.mts <inkstitch-fonts-src> [output-directory]');
  }

  await mkdir(outputRoot, { recursive: true });

  for (const source of sources) {
    const directory = path.join(sourceRoot, source.directory);
    const [svg, metadata, license] = await Promise.all([
      readTextMaybeCompressed(path.join(directory, 'ltr.svg')),
      readTextMaybeCompressed(path.join(directory, 'font.json')).then(JSON.parse),
      readFile(path.join(directory, 'LICENSE'), 'utf8'),
    ]);
    const glyphs = compileGlyphs(svg, metadata);
    const catalog = {
      id: source.id,
      name: metadata.name,
      description: metadata.description,
      license: metadata.font_license,
      unitsPerEm: metadata.units_per_em,
      nativeSizeMm: metadata.size,
      minScale: metadata.min_scale,
      maxScale: metadata.max_scale,
      spaceAdvance: metadata.horiz_adv_x_space,
      defaultAdvance: metadata.horiz_adv_x_default,
      glyphs,
    };

    await writeFile(path.join(outputRoot, `${source.id}.json`), `${JSON.stringify(catalog)}\n`);
    await writeFile(path.join(outputRoot, `${source.id}-LICENSE.txt`), license);
    console.log(`${source.id}: ${Object.keys(glyphs).length} glyphs`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

async function readTextMaybeCompressed(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw error;
  }

  const compressedPath = `${filePath}.xz`;
  const { stdout } = await xzcat('xzcat', [compressedPath], { maxBuffer: 50 * 1024 * 1024 });
  return stdout;
}

function compileGlyphs(svg: string, metadata: Record<string, unknown>): Record<string, CompiledGlyph> {
  const glyphs: Record<string, CompiledGlyph> = {};
  const flattenTolerance = Math.max(0.25, Number(metadata.units_per_em ?? 100) / 350);

  for (const group of extractGlyphGroups(svg)) {
    const label = readAttribute(group.attrs, 'inkscape:label');
    const encodedCharacter = label?.slice('GlyphLayer-'.length);
    if (!encodedCharacter) continue;
    const character = decodeXml(encodedCharacter).normalize('NFC');
    const transform = parseTranslate(readAttribute(group.attrs, 'transform'));
    const elements = compileElements(group.content, transform, flattenTolerance);
    if (elements.length === 0) continue;

    const advances = metadata.horiz_adv_x as Record<string, number> | undefined;
    const configuredAdvance = advances?.[character] ?? metadata.horiz_adv_x_default;
    glyphs[character] = {
      advance: Number(configuredAdvance) > 0
        ? Number(configuredAdvance)
        : deriveAdvance(elements, Number(metadata.units_per_em ?? 100)),
      elements,
    };
  }

  return glyphs;
}

function deriveAdvance(elements: CompiledElement[], unitsPerEm: number): number {
  const points = elements.flatMap(element => element.paths.flat());
  const xs = points.map(point => point.x);
  const width = Math.max(...xs) - Math.min(...xs);
  return Math.round((width + Math.max(4, unitsPerEm * 0.08)) * 1000) / 1000;
}

function extractGlyphGroups(svg: string): Array<{ attrs: string; content: string }> {
  const groups: Array<{ attrs: string; content: string }> = [];
  const groupTagPattern = /<\/?g\b[^>]*>/g;
  let active: { attrs: string; contentStart: number; depth: number } | null = null;
  let tagMatch: RegExpExecArray | null;

  while ((tagMatch = groupTagPattern.exec(svg)) !== null) {
    const tag = tagMatch[0];
    const closing = tag.startsWith('</');
    if (!active) {
      if (closing) continue;
      const attrs = tag.slice(2, -1);
      if (readAttribute(attrs, 'inkscape:label')?.startsWith('GlyphLayer-')) {
        active = { attrs, contentStart: groupTagPattern.lastIndex, depth: 1 };
      }
      continue;
    }

    active.depth += closing ? -1 : 1;
    if (active.depth === 0) {
      groups.push({ attrs: active.attrs, content: svg.slice(active.contentStart, tagMatch.index) });
      active = null;
    }
  }

  return groups;
}

function compileElements(content: string, transform: Point, flattenTolerance: number): CompiledElement[] {
  const elements: CompiledElement[] = [];
  const pathPattern = /<path\b([^>]*?)\/?\s*>/g;
  let pathMatch: RegExpExecArray | null;

  while ((pathMatch = pathPattern.exec(content)) !== null) {
    const attrs = pathMatch[1];
    const id = readAttribute(attrs, 'id');
    if (id?.startsWith('command_')) continue;
    if (isNonSewingRouteGuide(readAttribute(attrs, 'style'))) continue;
    const d = readAttribute(attrs, 'd');
    if (!d) continue;
    const pathTransform = parseTranslate(readAttribute(attrs, 'transform'));
    const satin = readAttribute(attrs, 'inkstitch:satin_column')?.toLowerCase() === 'true';
    const runningStitchLengthMm = positiveNumber(readAttribute(attrs, 'inkstitch:running_stitch_length_mm'));
    const centerWalkUnderlay = readAttribute(attrs, 'inkstitch:center_walk_underlay')?.toLowerCase() === 'true';
    const centerWalkUnderlayStitchLengthMm = centerWalkUnderlay
      ? positiveNumber(readAttribute(attrs, 'inkstitch:center_walk_underlay_stitch_length_mm')) ?? 2.5
      : undefined;
    const paths = flattenPath(decodeXml(d), flattenTolerance)
      .map(points => points.map(point => roundPoint({
        x: point.x + transform.x + pathTransform.x,
        y: point.y + transform.y + pathTransform.y,
      })))
      .filter(points => (
        points.length >= 2
        && points.every(isFinitePoint)
        && points.slice(1).some((point, index) => Math.hypot(
          point.x - points[index].x,
          point.y - points[index].y,
        ) > 1e-6)
      ));
    if (paths.length === 0 || (satin && paths.length < 2)) continue;

    elements.push({
      type: satin ? 'satin' : 'running',
      paths: satin ? orderSatinPaths(paths) : paths,
      ...(satin ? {
        spacingMm: Number(readAttribute(attrs, 'inkstitch:zigzag_spacing_mm') ?? 0.3),
      } : {}),
      ...(!satin && runningStitchLengthMm ? { runningStitchLengthMm } : {}),
      ...(centerWalkUnderlayStitchLengthMm ? { centerWalkUnderlayStitchLengthMm } : {}),
    });
  }

  return elements;
}

function isNonSewingRouteGuide(style: string | null): boolean {
  return /(?:^|;)\s*stroke-dasharray\s*:\s*3\.02362\s*,\s*0\.377953(?:\s*;|$)/i.test(style ?? '');
}

function positiveNumber(value: string | null): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function orderSatinPaths(paths: Point[][]): Point[][] {
  if (paths.length <= 2) return paths;

  const intersectionCounts = paths.map((path, index) => (
    paths.reduce((count, other, otherIndex) => (
      count + (index !== otherIndex && polylinesIntersect(path, other) ? 1 : 0)
    ), 0)
  ));
  const possibleRails = paths
    .map((path, index) => ({ index, length: polylineLength(path) }))
    .filter(({ index, length }) => (
      length > 0.1
      && (paths.length === 3 ? intersectionCounts[index] === 1 : intersectionCounts[index] > 2)
    ))
    .map(({ index }) => index);
  const railIndices = possibleRails.length === 2
    ? possibleRails
    : paths
      .map((path, index) => ({ index, length: polylineLength(path) }))
      .sort((left, right) => right.length - left.length)
      .slice(0, 2)
      .map(({ index }) => index);

  return [
    ...railIndices.map(index => paths[index]),
    ...paths.filter((_, index) => !railIndices.includes(index)),
  ];
}

function polylineLength(points: Point[]): number {
  return points.slice(1).reduce((length, point, index) => (
    length + Math.hypot(point.x - points[index].x, point.y - points[index].y)
  ), 0);
}

function polylinesIntersect(left: Point[], right: Point[]): boolean {
  for (let leftIndex = 1; leftIndex < left.length; leftIndex++) {
    for (let rightIndex = 1; rightIndex < right.length; rightIndex++) {
      if (segmentsIntersect(
        left[leftIndex - 1],
        left[leftIndex],
        right[rightIndex - 1],
        right[rightIndex],
      )) return true;
    }
  }
  return false;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const epsilon = 1e-6;
  const cross = (start: Point, end: Point, point: Point) => (
    (end.x - start.x) * (point.y - start.y) - (end.y - start.y) * (point.x - start.x)
  );
  const abC = cross(a, b, c);
  const abD = cross(a, b, d);
  const cdA = cross(c, d, a);
  const cdB = cross(c, d, b);
  if (
    ((abC > epsilon && abD < -epsilon) || (abC < -epsilon && abD > epsilon))
    && ((cdA > epsilon && cdB < -epsilon) || (cdA < -epsilon && cdB > epsilon))
  ) return true;

  const onSegment = (start: Point, end: Point, point: Point, area: number) => (
    Math.abs(area) <= epsilon
    && point.x >= Math.min(start.x, end.x) - epsilon
    && point.x <= Math.max(start.x, end.x) + epsilon
    && point.y >= Math.min(start.y, end.y) - epsilon
    && point.y <= Math.max(start.y, end.y) + epsilon
  );
  return onSegment(a, b, c, abC)
    || onSegment(a, b, d, abD)
    || onSegment(c, d, a, cdA)
    || onSegment(c, d, b, cdB);
}

function parseTranslate(value: string | null): Point {
  const match = value?.match(/translate\(\s*([+-]?[\d.]+)(?:[ ,]+([+-]?[\d.]+))?\s*\)/i);
  return {
    x: Number(match?.[1] ?? 0),
    y: Number(match?.[2] ?? 0),
  };
}

function readAttribute(attrs: string, name: string): string | null {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return attrs.match(new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, 'i'))?.[2] ?? null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function roundPoint(point: Point): Point {
  return {
    x: Math.round(point.x * 1000) / 1000,
    y: Math.round(point.y * 1000) / 1000,
  };
}

function isFinitePoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}
