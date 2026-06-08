import type {
  SpireFeature,
  ColumnFeature,
  RooflineFeature,
  ColorRegion,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { ringToD, polygonToD } from './utils/polygon-to-d';
import sharp from 'sharp';
import { rgbaToGray } from '../cv/grayscale';
import { edgeSharpnessScore } from '../cv/palette';
import { extractEdgeRegions } from '../cv/extract-edge-regions';

const COLOR_BLACK = '#000000';

/**
 * Photographic-input thresholds for swapping the color-region trace
 * out for the Sobel edge-region trace. Tuned against the corpus:
 *  - illustrated/line-drawn temples (Laie, screenshot silhouettes,
 *    temple.png at low quantization) sit well under 64 distinct
 *    coarse-binned colours and well above 0.35 edge-sharpness.
 *  - photo/painting temples (Saratoga photo & painting, sstemple,
 *    timp-temple, screenshot photo crops) cross either threshold.
 * Either signal triggers the sparse path; both must be unmet for the
 * color-region path to win.
 */
const PHOTO_DISTINCT_COLOR_COUNT = 64;
const PHOTO_EDGE_SHARPNESS_MAX = 0.35;
/**
 * Coarse RGB quantization step for the distinct-colour count.
 * Bucketing each channel into 32-step bins gives 8×8×8 = 512
 * possible buckets — enough headroom to distinguish flat
 * illustration (handful of buckets) from photograph (hundreds).
 */
const DISTINCT_COLOR_BIN = 32;

interface PhotoSignals {
  isPhotographic: boolean;
  distinctColors: number;
  edgeSharpness: number;
  edgeRegions: ColorRegion[];
}

/**
 * Count distinct coarse-binned RGB triples in the image. Cheap
 * O(width·height) pass — no k-means, no allocation per pixel. Returns
 * the number of unique (r>>5, g>>5, b>>5) buckets that contain at
 * least one opaque pixel.
 */
function countDistinctColorBuckets(rgba: Buffer, width: number, height: number, sampleStride = 4): number {
  const seen = new Uint8Array(512); // 8*8*8 buckets
  let n = 0;
  for (let y = 0; y < height; y += sampleStride) {
    for (let x = 0; x < width; x += sampleStride) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] < 16) continue;
      const key =
        ((rgba[i] / DISTINCT_COLOR_BIN) | 0) * 64 +
        ((rgba[i + 1] / DISTINCT_COLOR_BIN) | 0) * 8 +
        ((rgba[i + 2] / DISTINCT_COLOR_BIN) | 0);
      if (!seen[key]) {
        seen[key] = 1;
        n++;
      }
    }
  }
  return n;
}

/**
 * Decode `originalImagePng` once, compute distinct-colour count and
 * edge-sharpness, and — when either indicates a photographic input —
 * extract a sparse stroke region set from Sobel edges. Returns null
 * when decode fails so the builder can quietly fall back to the
 * existing color-region path.
 */
async function computePhotoSignals(
  originalImagePng: Buffer,
): Promise<PhotoSignals | null> {
  try {
    const { data, info } = await sharp(originalImagePng)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const rgba = data as Buffer;
    const w = info.width;
    const h = info.height;
    const distinctColors = countDistinctColorBuckets(rgba, w, h);
    const gray = rgbaToGray(rgba, w, h);
    const edgeSharpness = edgeSharpnessScore(gray);
    const isPhotographic =
      distinctColors > PHOTO_DISTINCT_COLOR_COUNT ||
      edgeSharpness < PHOTO_EDGE_SHARPNESS_MAX;
    const edgeRegions = isPhotographic ? extractEdgeRegions(rgba, w, h) : [];
    return { isPhotographic, distinctColors, edgeSharpness, edgeRegions };
  } catch {
    return null;
  }
}

function spireToD(s: SpireFeature): string {
  return ringToD([s.baseline, s.apex]);
}

function columnToD(c: ColumnFeature): string {
  const { x, y, width, height } = c.bbox;
  return ringToD([
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]);
}

export class ArchitectureBuilder implements SemanticSVGBuilder {
  readonly category = 'architecture' as const;
  readonly id = 'architecture@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const layers: LayerDraft[] = [];

    // Photographic-input heuristic. Swaps `record.colorRegions` (paint
    // patches) for a Sobel edge-region trace when the source is a
    // photo/painting rather than a flat illustration. Sparse path only
    // when palette.colorCount > 64 OR edgeSharpnessScore < 0.35
    // (photographic input); illustrated temples take the color-region
    // path for interior detail. Falls back silently to the existing
    // path on decode failure.
    const photo = await computePhotoSignals(input.originalImagePng);
    const regions: readonly ColorRegion[] =
      photo?.isPhotographic ? photo.edgeRegions : record.colorRegions ?? [];
    // Stroke width scales with image size so the outline reads at
    // any source resolution. Laie temple at 2048x2048 needs a ~5px
    // stroke in SVG-coords to render visibly when displayed at
    // typical viewing sizes; a small 400x400 image needs only ~2px.
    const maxDim = Math.max(record.imageMeta.widthPx, record.imageMeta.heightPx);
    const outlineStrokeWidth = Math.max(2, Math.round(maxDim / 400));
    regions.forEach((r, i) => {
      const strokeOnly = r.renderAs === 'stroke';
      layers.push({
        id: `region_${r.id}`,
        threadColor: `#${r.rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`,
        // Stroke (outline-mesh / line-art trace) renders ON TOP of
        // every other layer so the line work isn't covered by
        // architectural feature strokes.
        stitchOrder: strokeOnly ? 100 + i : 1 + i,
        sourceFeatureIds: [],
        paths: [{
          d: polygonToD(r.polygon),
          strokeOnly,
          strokeWidth: strokeOnly ? outlineStrokeWidth : 1,
        }],
      });
    });

    const spires = record.features.filter((f): f is SpireFeature => f.kind === 'spire');
    spires.forEach((s, i) => {
      layers.push({
        id: `spires_${i}`,
        threadColor: COLOR_BLACK,
        stitchOrder: 30 + i,
        sourceFeatureIds: [`spire-${i}`],
        paths: [{ d: spireToD(s), strokeOnly: true, strokeWidth: outlineStrokeWidth }],
      });
    });

    const columns = record.features.filter((f): f is ColumnFeature => f.kind === 'column');
    if (columns.length > 0) {
      layers.push({
        id: 'columns',
        threadColor: COLOR_BLACK,
        stitchOrder: 20,
        sourceFeatureIds: columns.map((_, i) => `column-${i}`),
        paths: columns.map((c) => ({ d: columnToD(c), strokeOnly: true, strokeWidth: outlineStrokeWidth })),
      });
    }

    const rooflines = record.features.filter((f): f is RooflineFeature => f.kind === 'roofline');
    if (rooflines.length > 0) {
      layers.push({
        id: 'base_outline',
        threadColor: COLOR_BLACK,
        stitchOrder: 10,
        sourceFeatureIds: rooflines.map((_, i) => `roofline-${i}`),
        paths: rooflines.map((r) => ({ d: ringToD(r.polyline), strokeOnly: true, strokeWidth: outlineStrokeWidth })),
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'architecture',
    );
  }
}

let registered = false;
export function registerArchitectureBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new ArchitectureBuilder());
  registered = true;
}

export function _resetArchitectureBuilderRegistration(): void {
  registered = false;
}
