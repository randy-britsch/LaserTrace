import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { POST as analyzePost } from '../src/app/api/embroidery/analyze/route';
import { POST as colorTracePost } from '../src/app/api/color-trace/route';
import { POST as preparePost } from '../src/app/api/embroidery/prepare/route';
import { POST as digitizePost } from '../src/app/api/embroidery/digitize/route';
import { POST as coordinatesPost } from '../src/app/api/embroidery/coordinates/route';
import { POST as exportDebugPost } from '../src/app/api/embroidery/export-debug/route';
import { digitizeWithEngine } from '../src/lib/embroidery-engine';
import {
  type EmbroiderySvgStitchRole,
  EMBROIDERY_STITCH_ROLE,
  EMBROIDERY_SVG_ATTR,
  isEmbroideryFillRegionRole,
  isEmbroiderySourceDetailRole,
  isEmbroiderySourceOutlineRole,
} from '../src/lib/embroidery-svg-contract';
import type { EmbroideryObject, EmbroideryObjectSummary } from '../src/lib/embroidery/object-model';
import type { StitchPlan } from '../src/lib/embroidery/stitch-plan';
import type { StitchCoordinatePlan } from '../src/lib/embroidery/stitch-coordinates';
import { extractPathsWithColors, parseSvgGeometry } from '../src/lib/processing/stitch-pipeline/svg-parser';
import { STITCH, TRIM, type SvgGeometry } from '../src/lib/processing/stitch-pipeline/types';
import { flattenPath } from '../src/lib/processing/svg-path';
import { DEFAULT_EMBROIDERY_SETTINGS, type ArtworkStyle, type EmbroiderySettings, type PerceptionCategoryHint } from '../src/lib/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const fixtureRoot = process.env.REGION_SPIKE_FIXTURE_ROOT ?? '/home/randy-britsch/Projects/examples/tmp';
const outDir = path.resolve(root, '.tmp-validation/generalized-region-ownership-20260723');

interface FixtureConfig {
  id: string;
  fileName: string;
  family: string;
  sourceKind?: 'raster' | 'svg';
  artworkStyle: ArtworkStyle;
  perceptionCategoryHint: PerceptionCategoryHint;
  qualityProbeThreadColors?: string[];
}

type AssignmentDebugStage = {
  stage: string;
  counts: Array<{ index: number; color: string; pixels: number }>;
  backgroundPixels: number;
};

interface PixelBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SourceRegionSummary {
  id: string;
  role: string;
  color: string;
  area: number;
  bounds: PixelBounds;
  touchesEdge: boolean;
}

interface SourceRegionSnapshot {
  palette: string[];
  visiblePixelCount: number;
  transparentPixelCount: number;
  regionCount: number;
  tinyComponentCount: number;
  byRole: Record<string, number>;
  byColor: Record<string, number>;
  componentAttributionPlan: ComponentAttributionPlan;
  regions: SourceRegionSummary[];
  omittedRegionCount: number;
}

interface ComponentAttributionPlan {
  estimatedPerRegionTraceCalls: number;
  estimatedGroupedTraceCalls: number;
  highRiskColors: ComponentAttributionColorPlan[];
  colorPlans: ComponentAttributionColorPlan[];
}

interface ComponentAttributionColorPlan {
  color: string;
  regions: number;
  majorRegions: number;
  smallRegions: number;
  largestArea: number;
  groupedTraceCalls: number;
}

const fixtures: FixtureConfig[] = [
  { id: 'floyd-simple', fileName: 'floyd-simple.png', family: 'transparent-cartoon-stress', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon' },
  { id: 'knuckles', fileName: 'knuckles.png', family: 'opaque-cartoon-character', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon' },
  { id: 'knuckles-quality-palette', fileName: 'knuckles.png', family: 'opaque-cartoon-character-quality-probe', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon', qualityProbeThreadColors: ['#111827', '#ffffff', '#bd3d70', '#e02020', '#ffc080', '#ffc000', '#20a020', '#606060', '#c3c7c9', '#000000'] },
  { id: 'knuckles-bright-palette', fileName: 'knuckles.png', family: 'opaque-cartoon-character-bright-probe', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon', qualityProbeThreadColors: ['#ffffff', '#e02020', '#ffc080', '#ffc000', '#20a020', '#606060', '#c0c0c0', '#111827', '#000000'] },
  { id: 'westlake-logo', fileName: 'westlake-logo.png', family: 'flat-logo-mascot', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'westlake-thunder-logo', fileName: 'westlake_thunder_logo.png', family: 'high-detail-mascot', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'plumeria', fileName: 'plumeria.png', family: 'decorative-patch', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'botanical' },
  { id: 'hibiscus', fileName: 'hibiscus.png', family: 'patch-illustration', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'botanical' },
  { id: 'slc-temple', fileName: 'slc-temple.png', family: 'line-art', artworkStyle: 'line_art', perceptionCategoryHint: 'architecture' },
  { id: 'laie-temple', fileName: 'Laie-Temple.png', family: 'white-on-white-line-art', artworkStyle: 'line_art', perceptionCategoryHint: 'architecture' },
  { id: 'nice-logo', fileName: 'NiCE-logo.png', family: 'compact-wordmark-logo', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'byu-logo', fileName: 'BYU_Cougars_logo.svg.png', family: 'simple-flat-logo', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'byu-logo-svg', fileName: 'byu-logo.svg', family: 'native-svg-simple-logo', sourceKind: 'svg', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'floyd-simple-svg', fileName: 'floyd-simple.svg', family: 'native-svg-transparent-cartoon', sourceKind: 'svg', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon' },
  { id: 'knuckles-svg', fileName: 'knuckles.svg', family: 'native-svg-cartoon-character', sourceKind: 'svg', artworkStyle: 'cartoon_render', perceptionCategoryHint: 'cartoon' },
  { id: 'nice-traced-svg', fileName: 'NiCE-traced.svg', family: 'native-svg-traced-logo', sourceKind: 'svg', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'nice-emb-preview-svg', fileName: 'NiCE-emb-preview.svg', family: 'native-svg-embroidery-preview', sourceKind: 'svg', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
  { id: 'file-svg', fileName: 'file.svg', family: 'native-svg-unspecified', sourceKind: 'svg', artworkStyle: 'logo', perceptionCategoryHint: 'logo' },
];

const threadColors = ['#111827', '#ffffff', '#72a4bd', '#bd3d70', '#992c56', '#000000', '#c3c7c9', '#2563eb'];

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const selected = args.fixtures.length > 0
    ? fixtures.filter((fixture) => args.fixtures.includes(fixture.id))
    : fixtures.filter((fixture) => fixture.id === 'floyd-simple' || fixture.id === 'nice-logo');

  if (selected.length === 0) {
    throw new Error(`No fixtures selected. Known fixtures: ${fixtures.map((fixture) => fixture.id).join(', ')}`);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const summary = [];
  for (const fixture of selected) {
    for (let run = 1; run <= args.runs; run++) {
      const snapshot = await snapshotFixture(fixture, run, { includeRoutePipeline: args.routePipeline, pathAwareFill: args.pathAwareFill, fillSpacingMm: args.fillSpacingMm });
      const snapshotPath = path.join(outDir, `${fixture.id}-run-${run}.json`);
      fs.writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`);
      summary.push({ fixture: fixture.id, run, snapshotHash: snapshot.snapshotHash, traceHash: snapshot.trace.svgHash, planStitchCount: snapshot.stitchPlan.stitchCount });
      console.log(`${fixture.id} run ${run}: snapshot=${snapshot.snapshotHash} trace=${snapshot.trace.svgHash} stitches=${snapshot.stitchPlan.stitchCount}`);
    }
  }

  const mismatches = findRepeatMismatches(summary);
  if (mismatches.length > 0) {
    throw new Error(`Repeat mismatch detected:\n${mismatches.join('\n')}`);
  }

  const summaryPath = path.join(outDir, 'summary.json');
  fs.writeFileSync(summaryPath, `${JSON.stringify({ fixtureRoot, runs: args.runs, summary }, null, 2)}\n`);
  console.log(`Wrote ${summary.length} snapshot(s) to ${path.relative(root, outDir)}`);
}

async function snapshotFixture(fixture: FixtureConfig, run: number, options: { includeRoutePipeline: boolean; pathAwareFill: boolean; fillSpacingMm?: number }) {
  const imagePath = path.join(fixtureRoot, fixture.fileName);
  if (!fs.existsSync(imagePath)) throw new Error(`Fixture not found: ${imagePath}`);
  const sourceBytes = fs.readFileSync(imagePath);
  const source = await loadFixtureSource(fixture, imagePath, sourceBytes);
  const imageData = source.imageData;
  const image = await imageProfile(source.rasterBytes);
  const analysis = await analyze(imageData);
  const activeThreadColors = defaultTraceThreadColors(fixture);
  const trace = source.sourceKind === 'svg'
    ? nativeSvgTrace(source.svgContent)
    : await colorTrace(imageData, fixture, activeThreadColors);
  const sourceRegions = await extractSourceRegions(source.rasterBytes, trace.detectedColors);
  const svgPath = path.join(outDir, `${fixture.id}-run-${run}.svg`);
  fs.writeFileSync(svgPath, trace.svg);
  const paths = summarizeSvgPaths(trace.svg, sourceRegions, image);
  const prepared = await prepareEmbroideryObjects(imageData, trace.svg);
  const preparedObjects = summarizePreparedObjects(prepared.objects, prepared.summary);
  const routePipeline = options.includeRoutePipeline
    ? await summarizeRouteCorrectPipeline(prepared.objects, analysis, trace.svg, fixture, source.rasterBytes, image, { pathAwareFill: options.pathAwareFill, fillSpacingMm: options.fillSpacingMm })
    : null;
  const visualQuality = await summarizeVisualQuality(source.rasterBytes, image, trace.svg);
  const svgReliability = source.sourceKind === 'svg'
    ? summarizeSvgReliability(trace.svg, preparedObjects)
    : null;
  const stitchPlan = summarizeStitchPlan(trace.svg, fixture);
  const acceptance = summarizeAcceptanceGates(fixture, analysis, paths, preparedObjects, routePipeline, visualQuality, svgReliability);
  const snapshotPayload = {
    schemaVersion: 1,
    generatedAt: 'stable-snapshot-v1',
    fixture: {
      id: fixture.id,
      family: fixture.family,
      sourceKind: source.sourceKind,
      qualityProbeThreadColors: fixture.qualityProbeThreadColors ?? null,
      source: imagePath,
      sourceHash: sha256(sourceBytes),
      rasterReferenceHash: sha256(source.rasterBytes),
    },
    image,
    analysis,
    sourceRegions,
    trace: {
      traceMode: trace.traceMode,
      detectedColors: trace.detectedColors,
      svgHash: sha256(trace.svg),
      svgBytes: Buffer.byteLength(trace.svg),
      artifact: path.relative(root, svgPath),
      pathSummary: paths,
      layeringSummary: summarizeSvgLayering(trace.svg, image),
      assignmentDebugStages: trace.assignmentDebugStages ?? null,
    },
    preparedObjects,
    routePipeline,
    visualQuality,
    svgReliability,
    stitchPlan,
    acceptance,
  };

  const hashPayload = {
    ...snapshotPayload,
    trace: {
      ...snapshotPayload.trace,
      artifact: '<run-artifact>',
    },
  };
  return {
    ...snapshotPayload,
    snapshotHash: sha256(stableJson(hashPayload)),
  };
}

function summarizeAcceptanceGates(
  fixture: FixtureConfig,
  analysis: Record<string, unknown>,
  paths: ReturnType<typeof summarizeSvgPaths>,
  preparedObjects: ReturnType<typeof summarizePreparedObjects>,
  routePipeline: Awaited<ReturnType<typeof summarizeRouteCorrectPipeline>> | null,
  visualQuality: Awaited<ReturnType<typeof summarizeVisualQuality>>,
  svgReliability: ReturnType<typeof summarizeSvgReliability> | null,
) {
  const sourceAttributedPaths = paths.rawSourceRegionIdCount + paths.rawSourceRegionGroupCount;
  const preparedAttributedObjects = preparedObjects.sourceRegionIdCount + preparedObjects.sourceRegionGroupCount;
  const pathCoverage = Number((sourceAttributedPaths / Math.max(1, paths.rawPathCount)).toFixed(4));
  const preparedCoverage = Number((preparedAttributedObjects / Math.max(1, preparedObjects.objectCount)).toFixed(4));
  const sourceRegionCommandCoverage = routePipeline
    ? Number((routePipeline.coordinates.sourceRegionCommandCount / Math.max(1, routePipeline.coordinates.commandCount)).toFixed(4))
    : null;
  const isManualReview = analysis.recommendedPipeline === 'manual-review';
  const isLineRunning = analysis.recommendedPipeline === 'line-running';
  const lineArtBudget = routePipeline?.lineArtSourceFaithful?.stitchBudget ?? null;
  const budgetStatus = isLineRunning
    ? lineArtBudget?.status ?? null
    : routePipeline?.export.writerStitchBudget?.status ?? null;
  const manualReviewPolicy = summarizeManualReviewPolicy(analysis, budgetStatus, visualQuality, svgReliability);

  let status: 'pass' | 'blocked-manual-review' | 'needs-route-pipeline' | 'needs-attention';
  const reasons: string[] = [];
  if (isManualReview) {
    status = 'blocked-manual-review';
    reasons.push('Analyzer selected manual-review; automatic machine export should remain blocked unless the user explicitly continues or overrides.');
  } else if (!routePipeline) {
    status = 'needs-route-pipeline';
    reasons.push('Run with --route-pipeline to evaluate route-correct coordinate/export budget.');
  } else {
    if (budgetStatus !== 'pass') reasons.push(`Route-correct writer stitch budget is ${budgetStatus ?? 'unknown'}.`);
    if (fixture.sourceKind !== 'svg' && !isLineRunning && sourceRegionCommandCoverage !== null && sourceRegionCommandCoverage < 0.9) reasons.push('Less than 90% of coordinate commands retain source-region provenance via sourceObjectId.');
    if (visualQuality.sourceToTrace.status !== 'pass') reasons.push(`Converted SVG visual similarity is ${visualQuality.sourceToTrace.status}.`);
    if (fixture.sourceKind === 'svg' && svgReliability?.status !== 'pass') reasons.push(`Native SVG reliability is ${svgReliability?.status ?? 'unknown'}.`);
    status = reasons.length === 0 ? 'pass' : 'needs-attention';
  }

  return {
    status,
    reasons,
    autoExportEligible: !isManualReview,
    manualReviewPolicy,
    recommendedPipeline: analysis.recommendedPipeline ?? null,
    sourceAttributedPaths,
    rawPathCount: paths.rawPathCount,
    pathCoverage,
    preparedAttributedObjects,
    preparedObjectCount: preparedObjects.objectCount,
    preparedCoverage,
    routeWriterBudgetStatus: budgetStatus,
    routeWriterStitchCount: isLineRunning
      ? routePipeline?.lineArtSourceFaithful?.stitchCount ?? null
      : routePipeline?.export.writerStitchCount ?? null,
    routeWriterBudget: isLineRunning
      ? lineArtBudget?.budget ?? null
      : routePipeline?.export.writerStitchBudget?.budget ?? null,
    sourceRegionCommandCoverage,
    visualQualityStatus: visualQuality.sourceToTrace.status,
    nativeSvgReliabilityStatus: svgReliability?.status ?? null,
  };
}


function summarizeManualReviewPolicy(
  analysis: Record<string, unknown>,
  budgetStatus: string | null,
  visualQuality: Awaited<ReturnType<typeof summarizeVisualQuality>>,
  svgReliability: ReturnType<typeof summarizeSvgReliability> | null,
) {
  const isManualReview = analysis.recommendedPipeline === 'manual-review';
  if (!isManualReview) {
    return {
      mode: 'auto-export-allowed',
      requiresExplicitUserAction: false,
      allowedUserActions: [] as string[],
      graduationEligible: true,
      graduationBlockers: [] as string[],
    };
  }

  const graduationBlockers = [];
  if (budgetStatus !== 'pass') graduationBlockers.push(`writer stitch budget is ${budgetStatus ?? 'unknown'}`);
  if (visualQuality.sourceToTrace.status !== 'pass') graduationBlockers.push(`converted SVG visual similarity is ${visualQuality.sourceToTrace.status}`);
  if (svgReliability && svgReliability.status !== 'pass') graduationBlockers.push(`native SVG reliability is ${svgReliability.status}`);

  return {
    mode: 'manual-review-only',
    requiresExplicitUserAction: true,
    allowedUserActions: ['continue-preview', 'override-export'],
    graduationEligible: graduationBlockers.length === 0,
    graduationBlockers,
  };
}
async function loadFixtureSource(fixture: FixtureConfig, filePath: string, sourceBytes: Buffer) {
  const sourceKind = fixture.sourceKind ?? 'raster';
  if (sourceKind !== 'svg') {
    return {
      sourceKind,
      rasterBytes: sourceBytes,
      imageData: imageDataUrl(filePath, sourceBytes),
      svgContent: null,
    };
  }

  const svgContent = sourceBytes.toString('utf8');
  const rasterBytes = await sharp(sourceBytes, { failOn: 'none', density: 144 })
    .png()
    .toBuffer();
  return {
    sourceKind,
    rasterBytes,
    imageData: imageDataUrl(`${filePath}.png`, rasterBytes),
    svgContent,
  };
}

function nativeSvgTrace(svgContent: string): { svg: string; detectedColors: string[]; traceMode: string; assignmentDebugStages?: AssignmentDebugStage[] } {
  const detectedColors = extractSvgColors(svgContent);
  return {
    svg: svgContent,
    detectedColors: detectedColors.length > 0 ? detectedColors : threadColors,
    traceMode: 'svg-native',
  };
}

function extractSvgColors(svgContent: string): string[] {
  const colors = new Set<string>();
  for (const match of svgContent.matchAll(/(?:fill|stroke)\s*=\s*["']([^"']+)["']/gi)) {
    const color = normalizeSvgColor(match[1]);
    if (color) colors.add(color);
  }
  for (const match of svgContent.matchAll(/(?:fill|stroke)\s*:\s*([^;"']+)/gi)) {
    const color = normalizeSvgColor(match[1]);
    if (color) colors.add(color);
  }
  return [...colors].sort();
}

function normalizeSvgColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  if (!color || color === 'none' || color === 'transparent' || color.startsWith('url(')) return null;
  const shortHex = color.match(/^#([0-9a-f]{3})$/i);
  if (shortHex) return `#${shortHex[1].split('').map((digit) => `${digit}${digit}`).join('')}`;
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) return `#${hex[1].toLowerCase()}`;
  const rgb = color.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (!rgb) return null;
  const channels = rgb.slice(1).map((channel) => Math.max(0, Math.min(255, Number.parseInt(channel, 10))));
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

async function analyze(imageData: string) {
  const response = await analyzePost(new NextRequest('http://localhost/api/embroidery/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageData }),
  }));
  const data = await response.json() as { success: boolean; analysis?: Record<string, unknown>; error?: string };
  if (!response.ok || !data.success || !data.analysis) throw new Error(data.error ?? `analyze failed ${response.status}`);
  return stableSubset(data.analysis, [
    'detectedType',
    'recommendedPipeline',
    'classificationMode',
    'classificationReason',
    'stitchabilityScore',
    'qualityBand',
    'manualReviewRecommended',
    'warnings',
  ]);
}

function defaultTraceThreadColors(fixture: FixtureConfig): string[] | undefined {
  if (fixture.qualityProbeThreadColors) return fixture.qualityProbeThreadColors;
  return fixture.artworkStyle === 'logo' ? undefined : threadColors;
}

async function colorTrace(imageData: string, fixture: FixtureConfig, activeThreadColors?: string[]): Promise<{ svg: string; detectedColors: string[]; traceMode?: string; assignmentDebugStages?: AssignmentDebugStage[] }> {
  const response = await colorTracePost(new NextRequest('http://localhost/api/color-trace', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageData,
      hoopWidth: 100,
      hoopHeight: 100,
      artworkStyle: fixture.artworkStyle,
      perceptionCategoryHint: fixture.perceptionCategoryHint,
      ...(activeThreadColors ? { threadColors: activeThreadColors } : {}),
      debugAssignmentStages: true,
    }),
  }));
  const data = await response.json() as { success: boolean; svg?: string; detectedColors?: string[]; traceMode?: string; assignmentDebugStages?: AssignmentDebugStage[]; error?: string };
  if (!response.ok || !data.success || !data.svg) throw new Error(data.error ?? `color trace failed ${response.status}`);
  return { svg: data.svg, detectedColors: data.detectedColors ?? [], traceMode: data.traceMode, assignmentDebugStages: data.assignmentDebugStages };
}

async function prepareEmbroideryObjects(imageData: string, svgContent: string) {
  const response = await preparePost(new NextRequest('http://localhost/api/embroidery/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageData,
      svgContent,
      hoopWidthMm: 100,
      hoopHeightMm: 100,
      includePreviewSvg: false,
    }),
  }));
  const data = await response.json() as { success: boolean; objects?: EmbroideryObject[]; summary?: EmbroideryObjectSummary; error?: string };
  if (!response.ok || !data.success || !data.objects || !data.summary) throw new Error(data.error ?? `prepare failed ${response.status}`);
  return { objects: data.objects, summary: data.summary };
}

async function summarizeRouteCorrectPipeline(objects: EmbroideryObject[], analysis: Record<string, unknown>, svgContent: string, fixture: FixtureConfig, sourceRasterBytes: Buffer, image: { widthPx: number; heightPx: number }, options: { pathAwareFill: boolean; fillSpacingMm?: number }) {
  const digitizeResponse = await digitizePost(new NextRequest('http://localhost/api/embroidery/digitize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      objects,
      options: {
        widthMm: 100,
        heightMm: 100,
        trimDistanceMm: 8,
        groupByColor: true,
      },
    }),
  }));
  const digitizeData = await digitizeResponse.json() as { success: boolean; plan?: StitchPlan; previewSvg?: string; error?: string };
  if (!digitizeResponse.ok || !digitizeData.success || !digitizeData.plan) throw new Error(digitizeData.error ?? `digitize failed ${digitizeResponse.status}`);

  const coordinateOptions = {
    defaultRunningStitchLengthMm: 2.5,
    defaultFillSpacingMm: options.fillSpacingMm ?? defaultRouteFillSpacingMm(analysis, fixture),
    defaultSatinSpacingMm: 0.35,
    pathAwareFill: options.pathAwareFill,
    logoFlatFill: analysis.recommendedPipeline === 'logo-fill',
  };
  const coordinatesResponse = await coordinatesPost(new NextRequest('http://localhost/api/embroidery/coordinates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      plan: digitizeData.plan,
      options: coordinateOptions,
    }),
  }));
  const coordinatesData = await coordinatesResponse.json() as { success: boolean; coordinatePlan?: StitchCoordinatePlan; previewSvg?: string; error?: string };
  if (!coordinatesResponse.ok || !coordinatesData.success || !coordinatesData.coordinatePlan) throw new Error(coordinatesData.error ?? `coordinates failed ${coordinatesResponse.status}`);

  const exportData = coordinatesData.coordinatePlan.commands.length > 0
    ? await exportDebugFile(coordinatesData.coordinatePlan)
    : null;

  const operationSourceObjectIds = new Set(digitizeData.plan.operations.map(operation => operation.objectId).filter(Boolean));
  const coordinateSourceObjectIds = new Set(coordinatesData.coordinatePlan.commands.map(command => command.sourceObjectId).filter(Boolean));
  const sourceRegionObjectIds = new Set(objects
    .filter(object => object.source.sourceRegionId || object.source.sourceRegionIds?.length)
    .map(object => object.id));
  const stitchableObjectIds = new Set(objects
    .filter(object => object.role !== 'ignore' && object.role !== 'review')
    .map(object => object.id));
  const sourceRegionOperationCount = digitizeData.plan.operations.filter(operation => operation.objectId && sourceRegionObjectIds.has(operation.objectId)).length;
  const sourceRegionCommandCount = coordinatesData.coordinatePlan.commands.filter(command => command.sourceObjectId && sourceRegionObjectIds.has(command.sourceObjectId)).length;
  const operationBreakdown = summarizeRouteOperationBreakdown(digitizeData.plan, coordinatesData.coordinatePlan, objects);
  return {
    routeKind: analysis.recommendedPipeline === 'line-running' ? 'object-coordinate-probe' : 'object-coordinate-export',
    lineArtSourceFaithful: analysis.recommendedPipeline === 'line-running'
      ? summarizeSourceFaithfulLineArtRoute(svgContent, fixture)
      : null,
    digitize: {
      planId: digitizeData.plan.id,
      planHash: sha256(stableJson(digitizeData.plan)),
      previewHash: digitizeData.previewSvg ? sha256(digitizeData.previewSvg) : null,
      summary: digitizeData.plan.summary,
      operationCount: digitizeData.plan.operations.length,
      sourceObjectIdCount: operationSourceObjectIds.size,
      operationSourceObjectCoverage: Number((operationSourceObjectIds.size / Math.max(1, objects.length)).toFixed(4)),
      operationSourceObjectCoverageOfStitchable: Number((operationSourceObjectIds.size / Math.max(1, stitchableObjectIds.size)).toFixed(4)),
      stitchableObjectCount: stitchableObjectIds.size,
      stitchableSourceRegionObjectCount: [...sourceRegionObjectIds].filter(id => stitchableObjectIds.has(id)).length,
      sourceRegionOperationCount,
      operationBreakdown,
    },
    coordinates: {
      options: coordinateOptions,
      planId: coordinatesData.coordinatePlan.id,
      planHash: sha256(stableJson(coordinatesData.coordinatePlan)),
      previewHash: coordinatesData.previewSvg ? sha256(coordinatesData.previewSvg) : null,
      previewVisualQuality: coordinatesData.previewSvg
        ? await compareRenderedVisuals(sourceRasterBytes, Buffer.from(coordinatesData.previewSvg), image)
        : null,
      summary: coordinatesData.coordinatePlan.summary,
      commandCount: coordinatesData.coordinatePlan.commands.length,
      sourceObjectCommandCount: coordinatesData.coordinatePlan.commands.filter(command => Boolean(command.sourceObjectId)).length,
      sourceRegionCommandCount,
      sourceObjectIdCount: coordinateSourceObjectIds.size,
      sourceObjectCoverage: Number((coordinateSourceObjectIds.size / Math.max(1, objects.length)).toFixed(4)),
      sourceObjectCoverageOfStitchable: Number((coordinateSourceObjectIds.size / Math.max(1, stitchableObjectIds.size)).toFixed(4)),
    },
    export: {
      format: 'dst',
      skippedReason: exportData ? null : 'coordinate-plan-empty',
      filename: exportData?.filename ?? null,
      mimeType: exportData?.mimeType ?? null,
      fileBytes: exportData?.fileBase64 ? Buffer.from(exportData.fileBase64, 'base64').length : null,
      warningCount: exportData?.warnings?.length ?? 0,
      writerCommandCount: exportData?.writerInput?.commands?.length ?? exportData?.writerInput?.metadata?.commandCount ?? null,
      writerStitchCount: exportData?.writerInput?.metadata?.stitchCount ?? null,
      writerStitchBudget: typeof exportData?.writerInput?.metadata?.stitchCount === 'number'
        ? summarizeStitchBudget(coordinatesData.coordinatePlan.widthMm, coordinatesData.coordinatePlan.heightMm, exportData.writerInput.metadata.stitchCount)
        : null,
      writerPreservesSourceObjectIds: false,
    },
  };
}

async function summarizeVisualQuality(sourceRasterBytes: Buffer, image: { widthPx: number; heightPx: number }, convertedSvg: string) {
  return {
    sourceToTrace: await compareRenderedVisuals(sourceRasterBytes, Buffer.from(convertedSvg), image),
  };
}

async function compareRenderedVisuals(referenceBytes: Buffer, candidateBytes: Buffer, image: { widthPx: number; heightPx: number }) {
  const size = comparisonSize(image);
  const [reference, candidate] = await Promise.all([
    renderForComparison(referenceBytes, size.width, size.height),
    renderForComparison(candidateBytes, size.width, size.height),
  ]);

  let absoluteError = 0;
  let squaredError = 0;
  let changedPixels = 0;
  let alphaWeightedAbsoluteError = 0;
  let alphaWeight = 0;
  const colorErrors = new Map<string, { pixels: number; absoluteError: number; changedPixels: number; candidateColors: Map<string, number> }>();
  const pixelCount = size.width * size.height;
  for (let offset = 0; offset < reference.length; offset += 4) {
    let maxChannelDelta = 0;
    const alpha = Math.max(reference[offset + 3], candidate[offset + 3]) / 255;
    alphaWeight += alpha * 4;
    for (let channel = 0; channel < 4; channel++) {
      const delta = Math.abs(reference[offset + channel] - candidate[offset + channel]);
      absoluteError += delta;
      squaredError += delta * delta;
      alphaWeightedAbsoluteError += delta * alpha;
      maxChannelDelta = Math.max(maxChannelDelta, delta);
    }
    const changed = maxChannelDelta > 32;
    if (changed) changedPixels++;
    const colorKey = quantizedColorKey(reference[offset], reference[offset + 1], reference[offset + 2]);
    const candidateColorKey = quantizedColorKey(candidate[offset], candidate[offset + 1], candidate[offset + 2]);
    const colorError = colorErrors.get(colorKey) ?? { pixels: 0, absoluteError: 0, changedPixels: 0, candidateColors: new Map<string, number>() };
    colorError.pixels++;
    colorError.absoluteError += Math.abs(reference[offset] - candidate[offset])
      + Math.abs(reference[offset + 1] - candidate[offset + 1])
      + Math.abs(reference[offset + 2] - candidate[offset + 2]);
    if (changed) colorError.changedPixels++;
    colorError.candidateColors.set(candidateColorKey, (colorError.candidateColors.get(candidateColorKey) ?? 0) + 1);
    colorErrors.set(colorKey, colorError);
  }

  const meanAbsoluteChannelError = absoluteError / Math.max(1, reference.length) / 255;
  const alphaWeightedMeanAbsoluteError = alphaWeightedAbsoluteError / Math.max(1, alphaWeight) / 255;
  const rmsChannelError = Math.sqrt(squaredError / Math.max(1, reference.length)) / 255;
  const changedPixelRatio = changedPixels / Math.max(1, pixelCount);
  const score = Math.max(0, 1 - (rmsChannelError * 1.8 + changedPixelRatio * 0.6 + alphaWeightedMeanAbsoluteError * 1.2) / 3.6);
  const status = score >= 0.82 ? 'pass' : score >= 0.7 ? 'watch' : 'needs-attention';

  return {
    status,
    score: Number(score.toFixed(4)),
    comparisonWidth: size.width,
    comparisonHeight: size.height,
    meanAbsoluteChannelError: Number(meanAbsoluteChannelError.toFixed(4)),
    alphaWeightedMeanAbsoluteError: Number(alphaWeightedMeanAbsoluteError.toFixed(4)),
    rmsChannelError: Number(rmsChannelError.toFixed(4)),
    changedPixelRatio: Number(changedPixelRatio.toFixed(4)),
    topColorErrorBuckets: [...colorErrors.entries()]
      .map(([sourceColor, bucket]) => ({
        sourceColor,
        pixelRatio: Number((bucket.pixels / Math.max(1, pixelCount)).toFixed(4)),
        meanRgbError: Number((bucket.absoluteError / Math.max(1, bucket.pixels) / 3 / 255).toFixed(4)),
        changedPixelRatio: Number((bucket.changedPixels / Math.max(1, bucket.pixels)).toFixed(4)),
        dominantCandidateColors: [...bucket.candidateColors.entries()]
          .sort((left, right) => right[1] - left[1])
          .slice(0, 5)
          .map(([candidateColor, count]) => ({
            candidateColor,
            pixelRatio: Number((count / Math.max(1, bucket.pixels)).toFixed(4)),
          })),
      }))
      .filter((bucket) => bucket.pixelRatio >= 0.005)
      .sort((left, right) => (right.meanRgbError * right.pixelRatio) - (left.meanRgbError * left.pixelRatio))
      .slice(0, 12),
  };
}

function quantizedColorKey(r: number, g: number, b: number): string {
  const quantize = (value: number) => Math.max(0, Math.min(255, Math.round(value / 32) * 32));
  return `#${[quantize(r), quantize(g), quantize(b)].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function comparisonSize(image: { widthPx: number; heightPx: number }) {
  const width = Math.max(1, image.widthPx);
  const height = Math.max(1, image.heightPx);
  const longest = Math.max(width, height);
  const scale = Math.min(1, 512 / longest);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function renderForComparison(input: Buffer, width: number, height: number) {
  return sharp(input, { failOn: 'none', density: 144 })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

function summarizeSvgReliability(svgContent: string, preparedObjects: ReturnType<typeof summarizePreparedObjects>) {
  const rawPathElements = [...svgContent.matchAll(/<path\b([^>]*?)\/?\s*>/gi)].map((match) => match[1] ?? '');
  const rawPathCount = rawPathElements.length;
  const parsedPathCount = extractPathsWithColors(svgContent).length;
  const unsupportedElementCounts = countBy([...svgContent.matchAll(/<(rect|circle|ellipse|line|polyline|polygon|text|image|use)\b/gi)].map((match) => match[1].toLowerCase()));
  const unsupportedElementCount = Object.values(unsupportedElementCounts).reduce((sum, count) => sum + count, 0);
  const parsedPathCoverage = Number((parsedPathCount / Math.max(1, rawPathCount)).toFixed(4));
  const backgroundFilteredPathCount = countLikelyAdapterBackgroundPaths(svgContent, rawPathElements);
  const expectedPreparedPathCount = Math.max(0, rawPathCount - backgroundFilteredPathCount);
  const preparedPathCoverage = Number((preparedObjects.objectCount / Math.max(1, expectedPreparedPathCount)).toFixed(4));
  const hasPreparedObjects = preparedObjects.objectCount > 0;
  const status = hasPreparedObjects && preparedPathCoverage >= 0.8 && unsupportedElementCount === 0
    ? 'pass'
    : hasPreparedObjects && preparedObjects.objectCount > 0
      ? 'needs-normalization'
      : 'unsupported';
  return {
    status,
    rawPathCount,
    parsedPathCount,
    parsedPathCoverage,
    backgroundFilteredPathCount,
    expectedPreparedPathCount,
    preparedPathCoverage,
    preparedObjectCount: preparedObjects.objectCount,
    unsupportedElementCount,
    unsupportedElementCounts,
  };
}

function countLikelyAdapterBackgroundPaths(svgContent: string, rawPathElements: string[]): number {
  const geometry = parseSvgGeometry(svgContent);
  let count = 0;
  for (const attrs of rawPathElements) {
    const d = readAttribute(attrs, 'd')?.trim();
    if (!d) continue;
    const fill = readAttribute(attrs, 'fill')?.trim();
    const stroke = readAttribute(attrs, 'stroke')?.trim();
    const color = normalizeSvgColor(fill && fill !== 'none' ? fill : stroke ?? '') ?? '#111827';
    if (!isNeutralBackgroundColorForReliability(color)) continue;
    const pathData = fill && fill !== 'none' && !/z\s*$/i.test(d) ? `${d} Z` : d;
    const bounds = estimatePathBoundsForReliability(pathData);
    if (!bounds) continue;
    const tolerance = Math.max(geometry.viewBoxWidth, geometry.viewBoxHeight) * 0.01 + 0.5;
    const touchedEdges = [
      bounds.x <= tolerance,
      bounds.y <= tolerance,
      bounds.x + bounds.width >= geometry.viewBoxWidth - tolerance,
      bounds.y + bounds.height >= geometry.viewBoxHeight - tolerance,
    ].filter(Boolean).length;
    const areaRatio = (bounds.width * bounds.height) / Math.max(1, geometry.viewBoxWidth * geometry.viewBoxHeight);
    if (touchedEdges >= 2 && areaRatio >= 0.12) count++;
  }
  return count;
}

function estimatePathBoundsForReliability(d: string) {
  const points = flattenPath(d, 0.75).flat();
  if (points.length === 0) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function isNeutralBackgroundColorForReliability(color: string): boolean {
  const rgb = parseHex(color);
  if (!rgb) return false;
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  return max - min <= 10 && (max <= 30 || min >= 235);
}

function summarizeSourceFaithfulLineArtRoute(svgContent: string, fixture: FixtureConfig) {
  const exportPlan = digitizeWithEngine(svgContent, {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    stitchType: 'outline_light_fill',
    artworkStyle: fixture.artworkStyle,
    perceptionCategoryHint: fixture.perceptionCategoryHint,
    threadColors,
    runningStitchLength: Math.max(DEFAULT_EMBROIDERY_SETTINGS.runningStitchLength, 2.6),
    outlineOnly: true,
    engine: 'v1',
  });
  const noTrimBlocks = exportPlan.blocks.map((block) => ({
    ...block,
    stitches: block.stitches.filter((stitch) => stitch.cmd !== TRIM),
  }));
  const stitchCount = noTrimBlocks.reduce((sum, block) => sum + block.stitches.filter((stitch) => stitch.cmd === STITCH).length, 0);
  const trimCount = exportPlan.blocks.reduce((sum, block) => sum + block.stitches.filter((stitch) => stitch.cmd === TRIM).length, 0);
  return {
    stitchCount,
    removedTrimCount: trimCount,
    blockCount: noTrimBlocks.length,
    colorCount: new Set(noTrimBlocks.map((block) => block.color.toLowerCase())).size,
    stitchBudget: summarizeStitchBudget(exportPlan.width, exportPlan.height, stitchCount),
  };
}

async function exportDebugFile(coordinatePlan: StitchCoordinatePlan) {
  const exportResponse = await exportDebugPost(new NextRequest('http://localhost/api/embroidery/export-debug', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      coordinatePlan,
      format: 'dst',
    }),
  }));
  const exportData = await exportResponse.json() as {
    success: boolean;
    fileBase64?: string;
    filename?: string;
    mimeType?: string;
    warnings?: string[];
    writerInput?: { commands?: unknown[]; metadata?: { commandCount?: number; stitchCount?: number; colorChangeCount?: number; trimCount?: number } };
    error?: string;
  };
  if (!exportResponse.ok || !exportData.success || !exportData.fileBase64) throw new Error(exportData.error ?? `export-debug failed ${exportResponse.status}`);
  return exportData;
}

function defaultRouteFillSpacingMm(analysis: Record<string, unknown>, fixture: FixtureConfig): number {
  if (fixture.sourceKind === 'svg' && fixture.artworkStyle === 'cartoon_render') return 1.3;
  if (analysis.recommendedPipeline === 'patch-simplified') return 1.0;
  return 0.4;
}

function summarizeRouteOperationBreakdown(plan: StitchPlan, coordinatePlan: StitchCoordinatePlan, objects: EmbroideryObject[]) {
  const objectById = new Map(objects.map((object) => [object.id, object]));
  const commandsByOperation = new Map<string, { stitch: number; jump: number; trim: number; colorChange: number; total: number }>();
  for (const command of coordinatePlan.commands) {
    const operationId = command.sourceOperationId;
    if (!operationId) continue;
    const counts = commandsByOperation.get(operationId) ?? { stitch: 0, jump: 0, trim: 0, colorChange: 0, total: 0 };
    counts.total++;
    if (command.type === 'stitch') counts.stitch++;
    else if (command.type === 'jump') counts.jump++;
    else if (command.type === 'trim') counts.trim++;
    else if (command.type === 'color-change') counts.colorChange++;
    commandsByOperation.set(operationId, counts);
  }

  const operations = plan.operations.map((operation) => {
    const object = operation.objectId ? objectById.get(operation.objectId) : undefined;
    const counts = commandsByOperation.get(operation.id) ?? { stitch: 0, jump: 0, trim: 0, colorChange: 0, total: 0 };
    return {
      id: operation.id,
      type: operation.type,
      objectId: operation.objectId ?? null,
      color: operation.colorHex,
      commandCount: counts.total,
      stitchCount: counts.stitch,
      areaMm2: object?.geometry.areaMm2 ?? null,
      minWidthMm: object?.geometry.minWidthMm ?? null,
      maxWidthMm: object?.geometry.maxWidthMm ?? null,
      bounds: object?.geometry.bounds ?? null,
      role: object?.role ?? null,
      hasSourceRegion: Boolean(object?.source.sourceRegionId || object?.source.sourceRegionIds?.length),
      sourceRegionCount: object?.source.sourceRegionId ? 1 : object?.source.sourceRegionIds?.length ?? 0,
    };
  });

  return {
    stitchCommandsByType: Object.fromEntries([...sumBy(operations, 'type', 'stitchCount').entries()].sort(([left], [right]) => left.localeCompare(right))),
    stitchCommandsByColor: Object.fromEntries([...sumBy(operations, 'color', 'stitchCount').entries()].sort(([left], [right]) => left.localeCompare(right))),
    topStitchOperations: operations
      .filter((operation) => operation.stitchCount > 0)
      .sort((left, right) => right.stitchCount - left.stitchCount)
      .slice(0, 30),
  };
}

function sumBy<T extends Record<string, unknown>>(items: T[], key: keyof T, value: keyof T): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) {
    const group = String(item[key] ?? 'none');
    const amount = typeof item[value] === 'number' ? item[value] as number : 0;
    result.set(group, (result.get(group) ?? 0) + amount);
  }
  return result;
}

function summarizePreparedObjects(objects: EmbroideryObject[], summary: EmbroideryObjectSummary) {
  return {
    objectCount: objects.length,
    summary,
    byRole: countBy(objects.map((object) => object.role)),
    sourceRegionByRole: countBy(objects
      .filter((object) => object.source.sourceRegionId || object.source.sourceRegionIds?.length)
      .map((object) => object.role)),
    sourceRegionWarnings: countBy(objects
      .filter((object) => object.source.sourceRegionId || object.source.sourceRegionIds?.length)
      .flatMap((object) => object.warnings.length > 0 ? object.warnings : ['none'])),
    bySourceKind: countBy(objects.map((object) => object.source.kind)),
    sourceRegionIdCount: objects.filter((object) => Boolean(object.source.sourceRegionId)).length,
    sourceRegionGroupCount: objects.filter((object) => Boolean(object.source.sourceRegionIds?.length)).length,
    sourceRegionRoleCount: objects.filter((object) => Boolean(object.source.sourceRegionRole)).length,
    samples: objects.slice(0, 80).map((object) => ({
      id: object.id,
      role: object.role,
      color: object.color.hex,
      sourceKind: object.source.kind,
      sourceId: object.source.sourceId ?? null,
      sourceRegionId: object.source.sourceRegionId ?? null,
      sourceRegionIds: object.source.sourceRegionIds ?? null,
      sourceRegionRole: object.source.sourceRegionRole ?? null,
      bounds: object.geometry.bounds,
      areaMm2: object.geometry.areaMm2 ?? null,
      minWidthMm: object.geometry.minWidthMm ?? null,
      maxWidthMm: object.geometry.maxWidthMm ?? null,
      warnings: object.warnings,
    })),
    omittedSampleCount: Math.max(0, objects.length - 80),
  };
}

function summarizeSvgPaths(svg: string, sourceRegions: SourceRegionSnapshot, image: { widthPx: number; heightPx: number }) {
  const parsed = extractPathsWithColors(svg);
  const rawPaths = [...svg.matchAll(/<path\b[^>]*>/gi)].map((match) => match[0]);
  const geometry = parseSvgGeometry(svg);
  return {
    parsedPathCount: parsed.length,
    rawPathCount: rawPaths.length,
    byThreadColor: countBy(parsed.map((pathData) => pathData.color)),
    byPaintType: countBy(parsed.map((pathData) => pathData.paintType ?? 'unknown')),
    byTraceMode: countBy(parsed.map((pathData) => pathData.traceMode ?? 'none')),
    byFillMode: countBy(parsed.map((pathData) => pathData.fillMode ?? 'none')),
    byStitchRole: countBy(parsed.map((pathData) => pathData.stitchRole ?? 'none')),
    rawSourceRegionIdCount: rawPaths.filter((pathElement) => readAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionId) !== undefined).length,
    rawSourceRegionGroupCount: rawPaths.filter((pathElement) => readAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionIds) !== undefined).length,
    rawSourceRegionRoleCount: rawPaths.filter((pathElement) => readAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionRole) !== undefined).length,
    rawSourceRegionRoles: countBy(rawPaths.map((pathElement) => readAttribute(pathElement, EMBROIDERY_SVG_ATTR.sourceRegionRole) ?? 'none')),
    parsedUnattributedPathSummary: summarizeUnattributedParsedPaths(parsed, sourceRegions, geometry, image),
    sourceRegionCorrelation: correlateSvgPathsToSourceRegions(svg, sourceRegions, image),
  };
}

function summarizeUnattributedParsedPaths(
  paths: ReturnType<typeof extractPathsWithColors>,
  sourceRegions: SourceRegionSnapshot,
  geometry: SvgGeometry,
  image: { widthPx: number; heightPx: number },
) {
  const unattributed = paths.filter((pathData) => !pathData.sourceRegionId && !pathData.sourceRegionIds?.length);
  const candidates = unattributed.map((pathData, pathIndex) => summarizeUnattributedSourceRegionCandidate(pathData, pathIndex, sourceRegions, geometry, image));
  return {
    count: unattributed.length,
    byThreadColor: countBy(unattributed.map((pathData) => pathData.color)),
    byPaintType: countBy(unattributed.map((pathData) => pathData.paintType ?? 'unknown')),
    byTraceMode: countBy(unattributed.map((pathData) => pathData.traceMode ?? 'none')),
    byFillMode: countBy(unattributed.map((pathData) => pathData.fillMode ?? 'none')),
    byStitchRole: countBy(unattributed.map((pathData) => pathData.stitchRole ?? 'none')),
    byCandidateStatus: countBy(candidates.map((candidate) => candidate.status)),
    byCandidateRelation: countBy(candidates.map((candidate) => candidate.relation)),
    candidateMatchCount: candidates.filter((candidate) => candidate.status === 'matched').length,
    candidateAdjacentCount: candidates.filter((candidate) => candidate.status === 'adjacent').length,
    candidateUnmatchedCount: candidates.filter((candidate) => candidate.status === 'unmatched').length,
    samples: unattributed.slice(0, 24).map((pathData, sampleIndex) => ({
      color: pathData.color,
      paintType: pathData.paintType ?? null,
      traceMode: pathData.traceMode ?? null,
      fillMode: pathData.fillMode ?? null,
      stitchRole: pathData.stitchRole ?? null,
      sourceRegionRole: pathData.sourceRegionRole ?? null,
      dBytes: pathData.d.length,
      bounds: svgPathBoundsToPixels(pathData.d, geometry, image),
      sourceRegionCandidate: candidates[sampleIndex],
    })),
    omittedSampleCount: Math.max(0, unattributed.length - 24),
  };
}

function summarizeUnattributedSourceRegionCandidate(
  pathData: ReturnType<typeof extractPathsWithColors>[number],
  pathIndex: number,
  sourceRegions: SourceRegionSnapshot,
  geometry: SvgGeometry,
  image: { widthPx: number; heightPx: number },
) {
  const bounds = svgPathBoundsToPixels(pathData.d, geometry, image);
  if (!bounds) {
    return {
      pathIndex,
      status: 'no-bounds',
      relation: 'none',
      bestRegionId: null,
      bestRegionRole: null,
      bestOverlapPx: 0,
      bestGapPx: null,
      pathCoverage: 0,
    };
  }

  const sameColorCandidates = sourceRegions.regions
    .filter((region) => region.color === pathData.color.toLowerCase())
    .map((region) => {
      const overlap = overlapArea(bounds, region.bounds);
      return {
        region,
        overlap,
        gap: pixelBoundsGap(bounds, region.bounds),
        relation: summarizeBoundsRelation(bounds, region.bounds, overlap),
      };
    })
    .sort((left, right) => (right.overlap - left.overlap) || (left.gap - right.gap));

  const best = sameColorCandidates[0];
  const pathArea = Math.max(1, bounds.width * bounds.height);
  const coverage = best ? best.overlap / pathArea : 0;
  const isOverlapMatch = Boolean(best && coverage >= 0.45);
  const isAdjacentMatch = Boolean(best && !isOverlapMatch && best.gap <= 2);

  return {
    pathIndex,
    status: isOverlapMatch ? 'matched' : isAdjacentMatch ? 'adjacent' : 'unmatched',
    relation: best?.relation ?? 'none',
    bestRegionId: best?.region.id ?? null,
    bestRegionRole: best?.region.role ?? null,
    bestOverlapPx: best?.overlap ?? 0,
    bestGapPx: best?.gap ?? null,
    pathCoverage: Number(coverage.toFixed(4)),
  };
}

function summarizeBoundsRelation(pathBounds: PixelBounds, regionBounds: PixelBounds, overlap: number): string {
  if (overlap <= 0) return 'none';
  if (containsBounds(regionBounds, pathBounds)) return 'contained-by-source-region';
  if (containsBounds(pathBounds, regionBounds)) return 'contains-source-region';
  return 'overlaps-source-region';
}

function containsBounds(outer: PixelBounds, inner: PixelBounds): boolean {
  return inner.x >= outer.x
    && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height;
}

function pixelBoundsGap(left: PixelBounds, right: PixelBounds): number {
  const horizontalGap = Math.max(0, Math.max(left.x, right.x) - Math.min(left.x + left.width, right.x + right.width));
  const verticalGap = Math.max(0, Math.max(left.y, right.y) - Math.min(left.y + left.height, right.y + right.height));
  return Math.hypot(horizontalGap, verticalGap);
}

function isKnownStitchRole(role: string): role is EmbroiderySvgStitchRole {
  return (Object.values(EMBROIDERY_STITCH_ROLE) as string[]).includes(role);
}

function countMatchingStitchRoles(
  roles: readonly string[],
  predicate: (role: EmbroiderySvgStitchRole | undefined) => boolean,
): number {
  return roles.filter((role) => predicate(isKnownStitchRole(role) ? role : undefined)).length;
}

function countSourceDetailDiagnosticRoles(roles: readonly string[]): number {
  return countMatchingStitchRoles(
    roles,
    (role) => isEmbroiderySourceDetailRole(role) || isEmbroiderySourceOutlineRole(role),
  );
}

function summarizeSvgLayering(svg: string, image: { widthPx: number; heightPx: number }) {
  const geometry = parseSvgGeometry(svg);
  const groupPattern = /<g\b([^>]*)>([\s\S]*?)<\/g>/gi;
  const groups = [...svg.matchAll(groupPattern)].map((match, order) => {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const color = normalizeHexColor(readAttribute(attrs, EMBROIDERY_SVG_ATTR.threadColor) ?? '');
    const stats = color ? colorStatsFromHex(color) : null;
    const pathElements = [...body.matchAll(/<path\b[^>]*>/gi)].map((pathMatch) => pathMatch[0]);
    const pathCount = pathElements.length;
    const dValues = pathElements.map((pathElement) => readAttribute(pathElement, 'd')).filter((value): value is string => !!value);
    const dBytes = dValues.reduce((sum, d) => sum + d.length, 0);
    const bounds = unionPixelBounds(dValues.map((d) => svgPathBoundsToPixels(d, geometry, image)).filter((value): value is PixelBounds => !!value));
    const boundsArea = bounds ? bounds.width * bounds.height : 0;
    const aspectRatio = bounds ? Number((Math.max(bounds.width, bounds.height) / Math.max(1, Math.min(bounds.width, bounds.height))).toFixed(4)) : null;
    const stitchRoleValues = pathElements.map((pathElement) => readAttribute(pathElement, EMBROIDERY_SVG_ATTR.stitchRole) ?? 'none');
    const stitchRoles = countBy(stitchRoleValues);
    const fillRolePathCount = countMatchingStitchRoles(stitchRoleValues, isEmbroideryFillRegionRole);
    const hasFillRegion = fillRolePathCount > 0;
    const sourceDetailPathCount = countSourceDetailDiagnosticRoles(stitchRoleValues);
    const hasSourceDetail = sourceDetailPathCount > 0;
    return {
      order,
      id: readAttribute(attrs, 'id') ?? `group-${order}`,
      color,
      luminance: stats ? Number(stats.luminance.toFixed(2)) : null,
      saturation: stats ? Number(stats.saturation.toFixed(4)) : null,
      isDark: !!stats && stats.luminance < 85,
      isChromatic: !!stats && stats.saturation >= 0.2 && stats.luminance >= 50,
      pathCount,
      dBytes,
      bounds,
      boundsArea,
      aspectRatio,
      stitchRoles,
      fillRolePathCount,
      sourceDetailPathCount,
      hasFillRegion,
      hasSourceDetail,
    };
  });
  const firstChromaticOrder = groups.find((group) => group.isChromatic)?.order ?? null;
  const lateDarkGroups = firstChromaticOrder === null
    ? []
    : groups.filter((group) => group.isDark && group.order > firstChromaticOrder && group.pathCount > 0);
  const chromaticGroups = groups.filter((group) => group.isChromatic && group.bounds);
  const lateDarkGroupsWithOverlap = lateDarkGroups.map((group) => {
    const previousChromaticGroups = chromaticGroups.filter((chromaticGroup) => chromaticGroup.order < group.order);
    const overlaps = group.bounds
      ? previousChromaticGroups
        .map((chromaticGroup) => ({
          group: chromaticGroup,
          overlap: overlapArea(group.bounds as PixelBounds, chromaticGroup.bounds as PixelBounds),
        }))
        .filter((entry) => entry.overlap > 0)
        .sort((left, right) => right.overlap - left.overlap)
      : [];
    const maxOverlap = overlaps[0]?.overlap ?? 0;
    const totalOverlap = overlaps.reduce((sum, entry) => sum + entry.overlap, 0);
    const boundsArea = Math.max(1, group.boundsArea);
    return {
      ...group,
      hasMixedFillAndDetailRoles: group.fillRolePathCount > 0
        && group.sourceDetailPathCount > 0,
      isLargeMixedRoleGroup: group.dBytes >= 100000
        && group.fillRolePathCount > 0
        && group.sourceDetailPathCount > 0,
      previousChromaticGroupCount: previousChromaticGroups.length,
      chromaticOverlapGroupCount: overlaps.length,
      maxChromaticOverlapRatio: Number((maxOverlap / boundsArea).toFixed(4)),
      totalChromaticOverlapRatio: Number((Math.min(boundsArea, totalOverlap) / boundsArea).toFixed(4)),
      topChromaticOverlaps: overlaps.slice(0, 4).map((entry) => ({
        order: entry.group.order,
        id: entry.group.id,
        color: entry.group.color,
        overlapPx: entry.overlap,
        overlapRatio: Number((entry.overlap / boundsArea).toFixed(4)),
      })),
    };
  });
  return {
    groupCount: groups.length,
    firstChromaticOrder,
    lateDarkGroupCount: lateDarkGroupsWithOverlap.length,
    lateDarkPathCount: lateDarkGroupsWithOverlap.reduce((sum, group) => sum + group.pathCount, 0),
    lateDarkDBytes: lateDarkGroupsWithOverlap.reduce((sum, group) => sum + group.dBytes, 0),
    lateDarkFillRegionPathCount: lateDarkGroupsWithOverlap.reduce((sum, group) => sum + group.fillRolePathCount, 0),
    lateDarkSourceDetailPathCount: lateDarkGroupsWithOverlap.reduce((sum, group) => sum + group.sourceDetailPathCount, 0),
    lateDarkMixedFillDetailGroupCount: lateDarkGroupsWithOverlap.filter((group) => group.hasMixedFillAndDetailRoles).length,
    lateDarkLargeMixedRoleGroupCount: lateDarkGroupsWithOverlap.filter((group) => group.isLargeMixedRoleGroup).length,
    maxLateDarkChromaticOverlapRatio: Number(Math.max(0, ...lateDarkGroupsWithOverlap.map((group) => group.maxChromaticOverlapRatio)).toFixed(4)),
    topLateDarkGroups: lateDarkGroupsWithOverlap
      .sort((left, right) => (right.totalChromaticOverlapRatio - left.totalChromaticOverlapRatio) || (right.dBytes - left.dBytes))
      .slice(0, 8),
    groupOrder: groups.slice(0, 40),
    omittedGroupCount: Math.max(0, groups.length - 40),
  };
}

function unionPixelBounds(bounds: PixelBounds[]): PixelBounds | null {
  if (bounds.length === 0) return null;
  const minX = Math.min(...bounds.map((entry) => entry.x));
  const minY = Math.min(...bounds.map((entry) => entry.y));
  const maxX = Math.max(...bounds.map((entry) => entry.x + entry.width - 1));
  const maxY = Math.max(...bounds.map((entry) => entry.y + entry.height - 1));
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function normalizeHexColor(value: string): string | null {
  const match = value.trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? `#${match[1].toLowerCase()}` : null;
}

function colorStatsFromHex(color: string): { luminance: number; saturation: number } | null {
  const normalized = normalizeHexColor(color);
  if (!normalized) return null;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return {
    luminance: 0.299 * r + 0.587 * g + 0.114 * b,
    saturation: max > 0 ? (max - min) / max : 0,
  };
}

function correlateSvgPathsToSourceRegions(svg: string, sourceRegions: SourceRegionSnapshot, image: { widthPx: number; heightPx: number }) {
  const geometry = parseSvgGeometry(svg);
  const parsed = extractPathsWithColors(svg);
  let matched = 0;
  let ambiguous = 0;
  let unmatched = 0;
  let noBounds = 0;
  const matches = [];

  for (let index = 0; index < parsed.length; index++) {
    const pathData = parsed[index];
    const bounds = svgPathBoundsToPixels(pathData.d, geometry, image);
    if (!bounds) {
      noBounds++;
      continue;
    }

    const candidates = sourceRegions.regions
      .filter((region) => region.color === pathData.color.toLowerCase())
      .map((region) => ({ region, overlap: overlapArea(bounds, region.bounds) }))
      .filter((candidate) => candidate.overlap > 0)
      .sort((left, right) => right.overlap - left.overlap);

    const best = candidates[0];
    const second = candidates[1];
    const pathArea = Math.max(1, bounds.width * bounds.height);
    const coverage = best ? best.overlap / pathArea : 0;
    const separation = best && second ? best.overlap / Math.max(1, second.overlap) : Number.POSITIVE_INFINITY;
    const unambiguous = Boolean(best && coverage >= 0.45 && separation >= 1.8);

    if (unambiguous) matched++;
    else if (best) ambiguous++;
    else unmatched++;

    matches.push({
      pathIndex: index,
      color: pathData.color,
      stitchRole: pathData.stitchRole ?? null,
      paintType: pathData.paintType ?? null,
      bounds,
      bestRegionId: best?.region.id ?? null,
      bestRegionRole: best?.region.role ?? null,
      bestOverlapPx: best?.overlap ?? 0,
      pathCoverage: Number(coverage.toFixed(4)),
      secondOverlapRatio: Number.isFinite(separation) ? Number(separation.toFixed(4)) : null,
      status: unambiguous ? 'matched' : best ? 'ambiguous' : 'unmatched',
    });
  }

  return {
    matched,
    ambiguous,
    unmatched,
    noBounds,
    matchRate: Number((matched / Math.max(1, parsed.length)).toFixed(4)),
    byStatus: countBy(matches.map((match) => match.status)),
    byMatchedRole: countBy(matches.filter((match) => match.status === 'matched').map((match) => match.bestRegionRole ?? 'none')),
    samples: matches.slice(0, 80),
    omittedSampleCount: Math.max(0, matches.length - 80),
  };
}

function svgPathBoundsToPixels(
  d: string,
  geometry: { viewBoxWidth: number; viewBoxHeight: number; offsetX: number; offsetY: number },
  image: { widthPx: number; heightPx: number },
): PixelBounds | null {
  const points = flattenPath(d, 0.75).flat();
  if (points.length === 0) return null;
  const xs = points.map((point) => ((point.x - geometry.offsetX) / geometry.viewBoxWidth) * image.widthPx);
  const ys = points.map((point) => ((point.y - geometry.offsetY) / geometry.viewBoxHeight) * image.heightPx);
  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxX = Math.min(image.widthPx - 1, Math.ceil(Math.max(...xs)));
  const maxY = Math.min(image.heightPx - 1, Math.ceil(Math.max(...ys)));
  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function overlapArea(left: PixelBounds, right: PixelBounds): number {
  const x1 = Math.max(left.x, right.x);
  const y1 = Math.max(left.y, right.y);
  const x2 = Math.min(left.x + left.width, right.x + right.width);
  const y2 = Math.min(left.y + left.height, right.y + right.height);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

function summarizeStitchPlan(svg: string, fixture: FixtureConfig) {
  const isDirectSvgCartoon = fixture.sourceKind === 'svg' && fixture.artworkStyle === 'cartoon_render';
  const settings: EmbroiderySettings = {
    ...DEFAULT_EMBROIDERY_SETTINGS,
    stitchType: 'auto_fill',
    artworkStyle: fixture.artworkStyle,
    perceptionCategoryHint: fixture.perceptionCategoryHint,
    threadColors,
    rowSpacing: isDirectSvgCartoon ? 0.55 : DEFAULT_EMBROIDERY_SETTINGS.rowSpacing,
    fillStitchLength: Math.max(DEFAULT_EMBROIDERY_SETTINGS.fillStitchLength, 4.0),
    directSvgSparseFill: isDirectSvgCartoon,
    engine: 'v1',
  };
  const plan = digitizeWithEngine(svg, settings);
  return {
    width: plan.width,
    height: plan.height,
    stitchCount: plan.stitchCount,
    stitchBudget: summarizeStitchBudget(plan.width, plan.height, plan.stitchCount),
    colorChanges: plan.colorChanges,
    blockCount: plan.blocks.length,
    blocks: plan.blocks.map((block, index) => ({
      index,
      color: block.color,
      stitches: block.stitches.length,
      renderLayer: block.renderLayer ?? null,
    })),
  };
}

function summarizeStitchBudget(widthMm: number, heightMm: number, stitchCount: number) {
  const longestSideMm = Math.max(widthMm, heightMm);
  const areaMm2 = Math.max(1, widthMm * heightMm);
  const normalizedArea = Math.max(0.35, Math.min(1.6, areaMm2 / 10_000));
  const budget = Math.round(30_000 * normalizedArea);
  const stitchesPerMm2 = stitchCount / areaMm2;
  const overBudgetBy = Math.max(0, stitchCount - budget);
  return {
    budget,
    status: stitchCount <= budget ? 'pass' : 'over-budget',
    overBudgetBy,
    longestSideMm: Number(longestSideMm.toFixed(2)),
    areaMm2: Number(areaMm2.toFixed(2)),
    stitchesPerMm2: Number(stitchesPerMm2.toFixed(4)),
  };
}

async function imageProfile(imageBytes: Buffer) {
  const image = sharp(imageBytes, { failOn: 'none' }).rotate().ensureAlpha();
  const metadata = await image.metadata();
  const raw = await image.raw().toBuffer();
  let transparent = 0;
  let translucent = 0;
  let opaque = 0;
  for (let offset = 3; offset < raw.length; offset += 4) {
    const alpha = raw[offset];
    if (alpha === 0) transparent++;
    else if (alpha === 255) opaque++;
    else translucent++;
  }
  return {
    widthPx: metadata.width ?? 0,
    heightPx: metadata.height ?? 0,
    alpha: { transparent, translucent, opaque },
  };
}

async function extractSourceRegions(imageBytes: Buffer, palette: string[]): Promise<SourceRegionSnapshot> {
  const image = sharp(imageBytes, { failOn: 'none' }).rotate().ensureAlpha();
  const metadata = await image.metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const raw = await image.raw().toBuffer();
  const colors = [...new Set(palette.map((color) => color.toLowerCase()))]
    .map((hex) => ({ hex, rgb: parseHex(hex) }))
    .filter((entry): entry is { hex: string; rgb: [number, number, number] } => entry.rgb !== null);
  const pixelCount = width * height;
  const assignments = new Int16Array(pixelCount);
  assignments.fill(-1);

  let transparentPixelCount = 0;
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    const offset = pixel * 4;
    const alpha = raw[offset + 3];
    if (alpha < 128 || colors.length === 0) {
      transparentPixelCount++;
      continue;
    }
    assignments[pixel] = nearestColorIndex(raw[offset], raw[offset + 1], raw[offset + 2], colors);
  }

  const visited = new Uint8Array(pixelCount);
  const regions = [];
  let tinyComponentCount = 0;
  for (let start = 0; start < pixelCount; start++) {
    const colorIndex = assignments[start];
    if (colorIndex < 0 || visited[start]) continue;
    const component = collectComponent(start, colorIndex, assignments, visited, width, height);
    if (component.area < 8) {
      tinyComponentCount++;
      continue;
    }
    const color = colors[colorIndex];
    const role = classifySourceRegionRole(component, color.rgb, pixelCount);
    regions.push({
      idSeed: `${role}-${color.hex.slice(1)}-${component.minY}-${component.minX}-${component.area}`,
      role,
      color: color.hex,
      area: component.area,
      bounds: {
        x: component.minX,
        y: component.minY,
        width: component.maxX - component.minX + 1,
        height: component.maxY - component.minY + 1,
      },
      touchesEdge: component.touchesEdge,
    });
  }

  regions.sort((left, right) => left.idSeed.localeCompare(right.idSeed));
  const stableRegions = regions.map((region, index) => {
    const { idSeed: _idSeed, ...rest } = region;
    return { id: `src-${String(index + 1).padStart(4, '0')}`, ...rest };
  });

  return {
    palette: colors.map((color) => color.hex),
    visiblePixelCount: pixelCount - transparentPixelCount,
    transparentPixelCount,
    regionCount: stableRegions.length,
    tinyComponentCount,
    byRole: countBy(stableRegions.map((region) => region.role)),
    byColor: countBy(stableRegions.map((region) => region.color)),
    componentAttributionPlan: summarizeComponentAttributionPlan(stableRegions),
    regions: stableRegions.slice(0, 160),
    omittedRegionCount: Math.max(0, stableRegions.length - 160),
  };
}

function summarizeComponentAttributionPlan(regions: SourceRegionSummary[]) {
  const byColor = new Map<string, SourceRegionSummary[]>();
  for (const region of regions) byColor.set(region.color, [...(byColor.get(region.color) ?? []), region]);

  const colorPlans = [...byColor.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([color, colorRegions]) => {
      const majorRegions = colorRegions.filter(region => region.area >= 128);
      const smallRegions = colorRegions.length - majorRegions.length;
      const groupedTraceCalls = majorRegions.length + (smallRegions > 0 ? 1 : 0);
      return {
        color,
        regions: colorRegions.length,
        majorRegions: majorRegions.length,
        smallRegions,
        largestArea: Math.max(...colorRegions.map(region => region.area)),
        groupedTraceCalls,
      };
    });

  const estimatedPerRegionTraceCalls = regions.length;
  const estimatedGroupedTraceCalls = colorPlans.reduce((sum, plan) => sum + plan.groupedTraceCalls, 0);
  return {
    estimatedPerRegionTraceCalls,
    estimatedGroupedTraceCalls,
    highRiskColors: colorPlans.filter(plan => plan.groupedTraceCalls > 12 || plan.regions > 40),
    colorPlans,
  };
}

interface SourceRegionComponent {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  touchesEdge: boolean;
}

function collectComponent(
  start: number,
  colorIndex: number,
  assignments: Int16Array,
  visited: Uint8Array,
  width: number,
  height: number,
): SourceRegionComponent {
  const queue = [start];
  visited[start] = 1;
  let area = 0;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let touchesEdge = false;

  for (let cursor = 0; cursor < queue.length; cursor++) {
    const pixel = queue[cursor];
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    area++;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
    touchesEdge ||= x === 0 || y === 0 || x === width - 1 || y === height - 1;

    const left = x > 0 ? pixel - 1 : -1;
    const right = x < width - 1 ? pixel + 1 : -1;
    const up = y > 0 ? pixel - width : -1;
    const down = y < height - 1 ? pixel + width : -1;
    for (const next of [left, right, up, down]) {
      if (next < 0 || visited[next] || assignments[next] !== colorIndex) continue;
      visited[next] = 1;
      queue.push(next);
    }
  }

  return { area, minX, minY, maxX, maxY, touchesEdge };
}

function classifySourceRegionRole(component: SourceRegionComponent, rgb: [number, number, number], totalPixels: number): string {
  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const large = component.area > totalPixels * 0.08;
  if (component.touchesEdge && large && luminance > 210) return 'background';
  if (component.area < Math.max(128, totalPixels * 0.0005)) return 'detail';
  if (luminance < 70) return 'outline';
  if (luminance > 220) return 'highlight';
  return 'fill';
}

function nearestColorIndex(r: number, g: number, b: number, colors: Array<{ rgb: [number, number, number] }>): number {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < colors.length; index++) {
    const [cr, cg, cb] = colors[index].rgb;
    const distance = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function parseHex(hex: string): [number, number, number] | null {
  const match = hex.match(/^#([0-9a-f]{6})$/i);
  if (!match) return null;
  return [
    Number.parseInt(match[1].slice(0, 2), 16),
    Number.parseInt(match[1].slice(2, 4), 16),
    Number.parseInt(match[1].slice(4, 6), 16),
  ];
}

function imageDataUrl(filePath: string, bytes: Buffer): string {
  const extension = path.extname(filePath).toLowerCase();
  const mime = extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function parseArgs(args: string[]): { fixtures: string[]; runs: number; routePipeline: boolean; pathAwareFill: boolean; fillSpacingMm?: number } {
  const selected: string[] = [];
  let runs = 1;
  let routePipeline = false;
  let pathAwareFill = false;
  let fillSpacingMm: number | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--fixture') selected.push(args[++index]);
    else if (arg === '--runs') runs = Number.parseInt(args[++index], 10);
    else if (arg === '--route-pipeline') routePipeline = true;
    else if (arg === '--path-aware-fill') pathAwareFill = true;
    else if (arg === '--fill-spacing') fillSpacingMm = Number.parseFloat(args[++index]);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
  if (fillSpacingMm !== undefined && (!Number.isFinite(fillSpacingMm) || fillSpacingMm <= 0)) throw new Error('--fill-spacing must be a positive number');
  return { fixtures: selected, runs, routePipeline, pathAwareFill, fillSpacingMm };
}

function stableSubset(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
}

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

function findRepeatMismatches(summary: Array<{ fixture: string; run: number; snapshotHash: string; traceHash: string; planStitchCount: number }>): string[] {
  const byFixture = new Map<string, typeof summary>();
  for (const entry of summary) byFixture.set(entry.fixture, [...(byFixture.get(entry.fixture) ?? []), entry]);

  const mismatches: string[] = [];
  for (const [fixture, entries] of byFixture) {
    const [first] = entries;
    for (const entry of entries.slice(1)) {
      if (entry.snapshotHash !== first.snapshotHash) mismatches.push(`${fixture} run ${entry.run}: snapshot ${entry.snapshotHash} != ${first.snapshotHash}`);
      if (entry.traceHash !== first.traceHash) mismatches.push(`${fixture} run ${entry.run}: trace ${entry.traceHash} != ${first.traceHash}`);
      if (entry.planStitchCount !== first.planStitchCount) mismatches.push(`${fixture} run ${entry.run}: stitches ${entry.planStitchCount} != ${first.planStitchCount}`);
    }
  }
  return mismatches;
}

function readAttribute(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`${escapeRegExp(name)}\\s*=\\s*"([^"]*)"`, 'i'))?.[1];
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => [key, sortJson(entry)]));
}

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});