/**
 * Botanical builder. Thread colors come from centroid-pixel sampling
 * on the original image (median over 5×5 patch). The detector also
 * populates `record.colorRegions` via k-means tracing — rendered
 * beneath the petal/leaf line-art so flower colors survive when the
 * pure HSV feature pass produces few or no matched shapes.
 */

import type {
  PetalFeature,
  LeafFeature,
  StemFeature,
  FlowerCenterFeature,
  Vec2,
  Ring,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD, polygonToBezierD, ringToD, circleToD } from './utils/polygon-to-d';
import { decodeImageToRgba, sampleMedianRgb, rgbToHex, type RgbaImage } from './utils/sample-thread-color';

function centroidOfRing(r: Ring): Vec2 {
  if (r.length === 0) return { x: 0, y: 0 };
  let sx = 0, sy = 0;
  for (const p of r) { sx += p.x; sy += p.y; }
  return { x: sx / r.length, y: sy / r.length };
}

function midpoint(line: Vec2[]): Vec2 {
  if (line.length === 0) return { x: 0, y: 0 };
  if (line.length === 1) return line[0];
  return { x: (line[0].x + line[line.length - 1].x) / 2, y: (line[0].y + line[line.length - 1].y) / 2 };
}

function colorAt(image: RgbaImage, p: Vec2): string {
  return rgbToHex(sampleMedianRgb(image, p, 2));
}

export class BotanicalBuilder implements SemanticSVGBuilder {
  readonly category = 'botanical' as const;
  readonly id = 'botanical@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const image = await decodeImageToRgba(input.originalImagePng);
    const layers: LayerDraft[] = [];
    const regions = record.colorRegions ?? [];
    const hasRegions = regions.length > 0;

    // When pixel-accurate color regions are populated, they replace
    // the HSV-heuristic petal / leaf / center features entirely. For
    // a real flower the regions already capture the petals + center
    // cleanly; for any non-flower routed through botanical (Floyd-
    // as-cartoon-without-LLM, etc.) the HSV features are spurious
    // and paint giant rectangles where no flower exists. Stems stay
    // because they're stroke-only thin lines that don't dominate.

    const stems = record.features.filter((f): f is StemFeature => f.kind === 'stem');
    if (stems.length > 0) {
      const sampleColor = colorAt(image, midpoint(stems[0].polyline));
      layers.push({
        id: 'stem',
        threadColor: sampleColor,
        stitchOrder: 5,
        sourceFeatureIds: stems.map((_, i) => `stem-${i}`),
        paths: stems.map((s) => ({ d: ringToD(s.polyline), strokeOnly: true, strokeWidth: 2 })),
      });
    }

    if (!hasRegions) {
      const petals = record.features.filter((f): f is PetalFeature => f.kind === 'petal');
      if (petals.length > 0) {
        const sampleColor = colorAt(image, centroidOfRing(petals[0].polygon.outer));
        layers.push({
          id: 'petals_outer',
          threadColor: sampleColor,
          stitchOrder: 10,
          sourceFeatureIds: petals.map((_, i) => `petal-${i}`),
          paths: petals.map((p) => ({ d: polygonToD(p.polygon) })),
        });
      }
      const leaves = record.features.filter((f): f is LeafFeature => f.kind === 'leaf');
      if (leaves.length > 0) {
        const sampleColor = colorAt(image, centroidOfRing(leaves[0].polygon.outer));
        layers.push({
          id: 'leaves',
          threadColor: sampleColor,
          stitchOrder: 15,
          sourceFeatureIds: leaves.map((_, i) => `leaf-${i}`),
          paths: leaves.map((l) => ({ d: polygonToD(l.polygon) })),
        });
      }
      const centers = record.features.filter((f): f is FlowerCenterFeature => f.kind === 'flower-center');
      if (centers.length > 0) {
        const c = centers[0];
        const samplePoint = c.polygon ? centroidOfRing(c.polygon.outer) : { x: c.circle.cx, y: c.circle.cy };
        layers.push({
          id: 'center',
          threadColor: colorAt(image, samplePoint),
          stitchOrder: 20,
          sourceFeatureIds: centers.map((_, i) => `flower-center-${i}`),
          paths: centers.map((cc) => ({
            d: cc.polygon ? polygonToD(cc.polygon) : circleToD(cc.circle),
          })),
        });
      }
    }

    regions.forEach((r, i) => {
      const strokeOnly = r.renderAs === 'stroke';
      layers.push({
        id: `region_${r.id}`,
        threadColor: rgbToHex({ r: r.rgb[0], g: r.rgb[1], b: r.rgb[2] }),
        stitchOrder: 100 + i,
        sourceFeatureIds: [],
        // Cubic-Bezier-from-polygon so the browser renders true
        // mathematical curves, anti-aliased — no pixel-aligned
        // line-segment artefacts. This is what finally makes the
        // silhouette read as smooth at any zoom.
        paths: [{ d: polygonToBezierD(r.polygon), strokeOnly, strokeWidth: 1 }],
      });
    });

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'botanical',
    );
  }
}

let registered = false;
export function registerBotanicalBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new BotanicalBuilder());
  registered = true;
}

export function _resetBotanicalBuilderRegistration(): void {
  registered = false;
}
