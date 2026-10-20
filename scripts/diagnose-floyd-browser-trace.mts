import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DEFAULT_EMBROIDERY_SETTINGS, type EmbroiderySettings } from '../src/lib/types';
import { parseSvgGeometry, extractPathsWithColors } from '../src/lib/processing/stitch-pipeline/svg-parser';
import { createElements, normalizePalette } from '../src/lib/processing/stitch-pipeline/element-factory';
import { assemblePlan } from '../src/lib/processing/stitch-pipeline/plan-assembler';
import { fitToHoop } from '../src/lib/processing/stitch-pipeline/hoop-fitter';
import { digitize } from '../src/lib/processing/stitch-pipeline';
import { JUMP, STITCH, TRIM, type Stitch, type StitchBlock } from '../src/lib/processing/stitch-pipeline/types';
import { flattenPath } from '../src/lib/processing/svg-path';
import { encode } from '../src/lib/processing/stitch-encoder';
import { writePesV6 } from '../src/lib/processing/pes-writer';
import { readPes } from '../src/lib/processing/embroidery-reader';

const TRACE_PATH = 'tmp/floyd-final-browser-trace-response.network-response';
const OUT_PES = 'tmp/floyd-browser-trace-diagnostic.pes';
const PES_NATIVE_LIKE_MAX_JUMP_MM = 120;
const CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM = 6;

const response = JSON.parse(readFileSync(TRACE_PATH, 'utf8')) as {
  svg: string;
  detectedColors?: string[];
  recommendedStitchType?: string;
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

const svg = response.svg;
const geometry = parseSvgGeometry(svg);
const paths = extractPathsWithColors(svg);
const palette = normalizePalette(settings.threadColors);
const designW = geometry.physicalWidth;
const designH = geometry.physicalHeight;
const hoopScale = Math.min(settings.hoopWidth / designW, settings.hoopHeight / designH, 1);
const effectiveSettings: EmbroiderySettings = hoopScale < 1 ? {
  ...settings,
  rowSpacing: settings.rowSpacing / hoopScale,
  fillStitchLength: settings.fillStitchLength / hoopScale,
  runningStitchLength: settings.runningStitchLength / hoopScale,
  pullCompensation: settings.pullCompensation / hoopScale,
  stitchScaleCompensation: 1 / hoopScale,
} : settings;
const scaleX = geometry.physicalWidth / geometry.viewBoxWidth;
const scaleY = geometry.physicalHeight / geometry.viewBoxHeight;
const polylinesByPath = paths.map(path => flattenPath(path.d).map(polyline => polyline.map(point => ({
  x: (point.x - geometry.offsetX) * scaleX,
  y: (point.y - geometry.offsetY) * scaleY,
}))));

const elements = createElements(paths, polylinesByPath, effectiveSettings, palette);
const blocks = assemblePlan(elements, effectiveSettings);
const fitted = fitToHoop(blocks, settings.hoopWidth, settings.hoopHeight, 0);
const plan = digitize(svg, settings);
const encoded = encode(plan, {
  maxJumpLength: PES_NATIVE_LIKE_MAX_JUMP_MM,
  trimJumpDistance: CARTOON_RENDER_TRIM_JUMP_DISTANCE_MM,
});
const pes = writePesV6(encoded, { designName: 'floyd-simple-exact' });
writeFileSync(OUT_PES, pes);
const decoded = readPes(pes);

console.log('trace');
console.log(JSON.stringify({
  recommendedStitchType: response.recommendedStitchType,
  detectedColors: response.detectedColors,
  svgChars: svg.length,
  pathCount: paths.length,
  elementCount: elements.length,
  hoopScale: round(hoopScale),
  effectiveRowSpacing: round(effectiveSettings.rowSpacing),
  effectiveFillStitchLength: round(effectiveSettings.fillStitchLength),
}, null, 2));

console.log('paths');
paths.forEach((path, index) => {
  const polylines = polylinesByPath[index] ?? [];
  const points = polylines.reduce((sum, polyline) => sum + polyline.length, 0);
  const bounds = boundsOf(polylines.flat());
  console.log(JSON.stringify({
    index,
    color: path.color,
    role: path.stitchRole,
    traceMode: path.traceMode,
    sourceRegionId: path.sourceRegionId,
    sourceRegionIds: path.sourceRegionIds,
    contours: polylines.length,
    points,
    bbox: bounds,
  }));
});

console.log('elements');
elements.forEach((element, index) => {
  const stitches = element.digitize(effectiveSettings);
  const metrics = metricsForStitches(stitches);
  console.log(JSON.stringify({
    index,
    type: element.type,
    color: element.color,
    contours: element.polylines.length,
    renderLayer: element.renderLayer,
    routeRunsIndependently: element.routeRunsIndependently === true,
    routeGroupKey: element.routeGroupKey,
    stitch: metrics.stitch,
    jump: metrics.jump,
    trim: metrics.trim,
    jumpGt3: metrics.jumpGt3,
    jumpGt7: metrics.jumpGt7,
    jumpGt15: metrics.jumpGt15,
    maxJump: round(metrics.maxJump),
    bbox: boundsOf(element.polylines.flat()),
  }));
});

console.log('candidate');
console.log(JSON.stringify({
  pesBytes: pes.length,
  sha256: createHash('sha256').update(pes).digest('hex'),
  blocks: decoded.blocks.length,
  decoded: metricsForStitches(decoded.blocks.flatMap(block => block.stitches)),
  rawPlan: metricsForStitches(plan.blocks.flatMap(block => block.stitches)),
  outPes: OUT_PES,
}, null, 2));

function countCommands(stitches: readonly Stitch[]) {
  return stitches.reduce((counts, stitch) => {
    if (stitch.cmd === STITCH) counts.stitch++;
    if (stitch.cmd === JUMP) counts.jump++;
    if (stitch.cmd === TRIM) counts.trim++;
    return counts;
  }, { stitch: 0, jump: 0, trim: 0 });
}

function metricsForStitches(stitches: readonly Stitch[]) {
  const counts = countCommands(stitches);
  let previous: Stitch | null = null;
  let maxJump = 0;
  let jumpGt3 = 0;
  let jumpGt7 = 0;
  let jumpGt15 = 0;
  let untrimmedJumpGt12 = 0;
  let untrimmedJumpGt15 = 0;
  for (let index = 0; index < stitches.length; index++) {
    const stitch = stitches[index];
    if (stitch.cmd === JUMP && previous) {
      const gap = Math.hypot(stitch.x - previous.x, stitch.y - previous.y);
      maxJump = Math.max(maxJump, gap);
      if (gap > 3) jumpGt3++;
      if (gap > 7) jumpGt7++;
      if (gap > 15) jumpGt15++;
      if (stitches[index - 1]?.cmd !== TRIM) {
        if (gap > 12) untrimmedJumpGt12++;
        if (gap > 15) untrimmedJumpGt15++;
      }
    }
    if (stitch.cmd === STITCH || stitch.cmd === JUMP) previous = stitch;
  }
  return { ...counts, jumpGt3, jumpGt7, jumpGt15, untrimmedJumpGt12, untrimmedJumpGt15, maxJump: round(maxJump) };
}

function boundsOf(points: readonly { x: number; y: number }[]) {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX: round(minX), minY: round(minY), maxX: round(maxX), maxY: round(maxY) };
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}
