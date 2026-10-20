import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_EMBROIDERY_SETTINGS, type EmbroiderySettings } from '../src/lib/types';
import { EMBROIDERY_STITCH_ROLE } from '../src/lib/embroidery-svg-contract';
import { parseSvgGeometry, extractPathsWithColors } from '../src/lib/processing/stitch-pipeline/svg-parser';
import { createElements, normalizePalette } from '../src/lib/processing/stitch-pipeline/element-factory';
import { assemblePlan } from '../src/lib/processing/stitch-pipeline/plan-assembler';
import { fitToHoop } from '../src/lib/processing/stitch-pipeline/hoop-fitter';
import { flattenPath, type Point } from '../src/lib/processing/svg-path';
import { STITCH, JUMP, TRIM, type Stitch, type StitchBlock, type SvgPathData } from '../src/lib/processing/stitch-pipeline/types';

const TRACE_PATH = 'tmp/floyd-final-browser-trace-response.network-response';

const response = JSON.parse(readFileSync(TRACE_PATH, 'utf8')) as {
  svg: string;
  detectedColors?: string[];
};

const settings: EmbroiderySettings = {
  ...DEFAULT_EMBROIDERY_SETTINGS,
  targetFormat: 'pes',
  stitchType: 'auto_fill',
  artworkStyle: 'cartoon_render',
  hoopWidth: 100,
  hoopHeight: 100,
  fillStitchLength: 4,
  rowSpacing: 0.7,
  pullCompensation: 0.1,
  threadColors: response.detectedColors ?? DEFAULT_EMBROIDERY_SETTINGS.threadColors,
};

const geometry = parseSvgGeometry(response.svg);
const paths = extractPathsWithColors(response.svg);
const palette = normalizePalette(settings.threadColors);
const hoopScale = Math.min(settings.hoopWidth / geometry.physicalWidth, settings.hoopHeight / geometry.physicalHeight, 1);
const effectiveSettings: EmbroiderySettings = hoopScale < 1 ? {
  ...settings,
  rowSpacing: settings.rowSpacing / hoopScale,
  fillStitchLength: settings.fillStitchLength / hoopScale,
  runningStitchLength: settings.runningStitchLength / hoopScale,
  pullCompensation: settings.pullCompensation / hoopScale,
  stitchScaleCompensation: 1 / hoopScale,
} : settings;
const polylinesByPath = physicalPolylines(paths, geometry);
const elements = createElements(paths, polylinesByPath, effectiveSettings, palette);
const rawBlocks = assemblePlan(elements, effectiveSettings);
const fitted = fitToHoop(rawBlocks, settings.hoopWidth, settings.hoopHeight, 0);

const colorRegions = paths
  .map((path, index) => ({ path, polylines: polylinesByPath[index] ?? [] }))
  .filter(entry => entry.polylines.length > 0)
  .filter(entry => entry.path.stitchRole === EMBROIDERY_STITCH_ROLE.fillRegion || entry.path.fillMode === 'solid' || entry.path.fillMode === 'sparse');

const regionsByColor = new Map<string, { paths: SvgPathData[]; polylines: Point[][] }>();
for (const entry of colorRegions) {
  const color = normalizedColor(entry.path.color, palette);
  const group = regionsByColor.get(color) ?? { paths: [], polylines: [] };
  group.paths.push(entry.path);
  group.polylines.push(...entry.polylines);
  regionsByColor.set(color, group);
}

const report = [...regionsByColor.entries()].map(([color, region]) => {
  const block = fitted.blocks.find(candidate => candidate.color.toLowerCase() === color.toLowerCase());
  const regionBounds = polylinesBounds(region.polylines);
  const stitches = block?.stitches ?? [];
  const stitchPoints = stitches.filter(stitch => stitch.cmd === STITCH);
  const jumps = stitches.filter(stitch => stitch.cmd === JUMP).length;
  const trims = stitches.filter(stitch => stitch.cmd === TRIM).length;
  const inside = regionBounds
    ? stitchPoints.filter(stitch => pointInAnyPolyline(unfitPoint(stitch, fitted, geometry), region.polylines)).length
    : 0;
  const roleCounts = countBy(region.paths.map(path => path.stitchRole ?? 'none'));
  const fillCounts = countBy(region.paths.map(path => path.fillMode ?? 'none'));
  return {
    color,
    pathCount: region.paths.length,
    roleCounts,
    fillCounts,
    regionBounds,
    blockStitches: stitchPoints.length,
    jumps,
    trims,
    stitchInsideRegionRatio: stitchPoints.length === 0 ? 0 : round(inside / stitchPoints.length, 4),
    stitchesPerRegionArea: regionBounds && regionBounds.area > 0 ? round(stitchPoints.length / regionBounds.area, 6) : 0,
  };
}).sort((left, right) => (right.regionBounds?.area ?? 0) - (left.regionBounds?.area ?? 0));

const output = {
  geometry,
  hoopScale: round(hoopScale, 4),
  effective: {
    rowSpacing: round(effectiveSettings.rowSpacing, 4),
    fillStitchLength: round(effectiveSettings.fillStitchLength, 4),
    runningStitchLength: round(effectiveSettings.runningStitchLength, 4),
  },
  blockSummary: fitted.blocks.map(block => ({
    color: block.color,
    ...metrics(block),
  })),
  regions: report,
};

writeFileSync('tmp/floyd-region-coverage.json', `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify(output, null, 2));

function physicalPolylines(paths: SvgPathData[], geometry: ReturnType<typeof parseSvgGeometry>): Point[][][] {
  const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
  const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
  return paths.map(path => flattenPath(path.d).map(polyline => polyline.map(point => ({
    x: (point.x - geometry.offsetX) * scaleX,
    y: (point.y - geometry.offsetY) * scaleY,
  }))));
}

function normalizedColor(color: string, palette: readonly string[]): string {
  return palette.find(entry => entry.toLowerCase() === color.toLowerCase()) ?? color;
}

function metrics(block: StitchBlock) {
  let stitch = 0;
  let jump = 0;
  let trim = 0;
  for (const entry of block.stitches) {
    if (entry.cmd === STITCH) stitch++;
    if (entry.cmd === JUMP) jump++;
    if (entry.cmd === TRIM) trim++;
  }
  return { stitch, jump, trim };
}

function countBy(values: readonly string[]) {
  return values.reduce<Record<string, number>>((counts, value) => {
    counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  }, {});
}

function polylinesBounds(polylines: readonly Point[][]): { minX: number; minY: number; maxX: number; maxY: number; area: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polyline of polylines) {
    for (const point of polyline) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY, area: (maxX - minX) * (maxY - minY) };
}

function pointInAnyPolyline(point: Point, polylines: readonly Point[][]): boolean {
  return polylines.some(polyline => pointInPolyline(point, polyline));
}

function pointInPolyline(point: Point, polyline: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polyline.length - 1; i < polyline.length; j = i++) {
    const xi = polyline[i].x;
    const yi = polyline[i].y;
    const xj = polyline[j].x;
    const yj = polyline[j].y;
    if (((yi > point.y) !== (yj > point.y)) && point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function unfitPoint(stitch: Stitch, fitted: ReturnType<typeof fitToHoop>, geometry: ReturnType<typeof parseSvgGeometry>): Point {
  const scale = Math.min(settings.hoopWidth / geometry.physicalWidth, settings.hoopHeight / geometry.physicalHeight, 1);
  const finalW = geometry.physicalWidth * scale;
  const finalH = geometry.physicalHeight * scale;
  const offsetX = (settings.hoopWidth - finalW) / 2;
  const offsetY = (settings.hoopHeight - finalH) / 2;
  const actualScale = fitted.width / geometry.physicalWidth || scale || 1;
  return {
    x: (stitch.x - offsetX) / actualScale,
    y: (stitch.y - offsetY) / actualScale,
  };
}

function round(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
