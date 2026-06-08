/**
 * Figure / statue builder. Thread color from centroid sampling.
 *
 * LLM label substitution: when interpretation.featureLabels contains a
 * label for a SubFeature (by featureId = "sub-feature-<index>") with
 * confidence ≥ 0.6, the SubFeature's name in the layer id is replaced
 * by the LLM label. Lower-confidence labels and unmatched SubFeatures
 * fall back to the detector's SubFeature.name.
 *
 * This is the ONLY place in Phase 3 where interpretation.featureLabels
 * is consumed — see spec § "Label consumption scope".
 */

import type {
  SilhouetteFeature,
  SkeletonFeature,
  SubFeature,
  GeomShape,
  Vec2,
  Ring,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import type { FeatureLabel } from '../interpreter/types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD, ringToD, circleToD } from './utils/polygon-to-d';
import { decodeImageToRgba, sampleMedianRgb, rgbToHex } from './utils/sample-thread-color';

const LABEL_CONFIDENCE_THRESHOLD = 0.6;

function centroidOfRing(r: Ring): Vec2 {
  if (r.length === 0) return { x: 0, y: 0 };
  let sx = 0, sy = 0;
  for (const p of r) { sx += p.x; sy += p.y; }
  return { x: sx / r.length, y: sy / r.length };
}

function geomToD(g: GeomShape): string {
  switch (g.kind) {
    case 'point':    return `M${g.point.x},${g.point.y} L${g.point.x + 1},${g.point.y + 1} Z`;
    case 'bbox': {
      const { x, y, width, height } = g.bbox;
      return ringToD([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]);
    }
    case 'polyline': return ringToD(g.polyline);
    case 'polygon':  return polygonToD(g.polygon);
    case 'circle':   return circleToD(g.circle);
  }
}

function buildLabelMap(featureLabels: FeatureLabel[]): Map<string, FeatureLabel> {
  const m = new Map<string, FeatureLabel>();
  for (const lbl of featureLabels) m.set(lbl.featureId, lbl);
  return m;
}

function sanitizeLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/(^-|-$)/g, '');
}

function geomPoint(g: GeomShape): Vec2 {
  switch (g.kind) {
    case 'point':    return g.point;
    case 'bbox':     return { x: g.bbox.x + g.bbox.width / 2, y: g.bbox.y + g.bbox.height / 2 };
    case 'polyline': return g.polyline[Math.floor(g.polyline.length / 2)] ?? { x: 0, y: 0 };
    case 'polygon':  return centroidOfRing(g.polygon.outer);
    case 'circle':   return { x: g.circle.cx, y: g.circle.cy };
  }
}

export class FigureBuilder implements SemanticSVGBuilder {
  readonly category = 'figure' as const;
  readonly id = 'figure@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record, interpretation } = input;
    const image = await decodeImageToRgba(input.originalImagePng);
    const labels = buildLabelMap(interpretation.featureLabels);
    const layers: LayerDraft[] = [];

    // Color-region fills FIRST so they appear beneath the silhouette/
    // sub-feature line-art. Order 1..N for the regions; silhouette and
    // sub-features start at 10+. The same pattern the cartoon builder
    // uses; consumes record.colorRegions populated by the figure
    // detector's extractColorRegions call.
    const regions = record.colorRegions ?? [];
    regions.forEach((r, i) => {
      const strokeOnly = r.renderAs === 'stroke';
      layers.push({
        id: `region_${r.id}`,
        threadColor: rgbToHex({ r: r.rgb[0], g: r.rgb[1], b: r.rgb[2] }),
        stitchOrder: strokeOnly ? 100 + i : 1 + i,
        sourceFeatureIds: [],
        paths: [{ d: polygonToD(r.polygon), strokeOnly, strokeWidth: 1 }],
      });
    });

    // Pencil-sketch subjects (Saratoga Springs temple as figure) have
    // unsaturated mid-grey centroid colours that render strokes as
    // barely-visible pale lines. For low-saturation samples, fall
    // back to a high-contrast dark grey so the line work reads.
    const inkifyStroke = (sampled: { r: number; g: number; b: number }): string => {
      const sat = Math.max(sampled.r, sampled.g, sampled.b) - Math.min(sampled.r, sampled.g, sampled.b);
      if (sat < 30) {
        const dark = Math.min(60, Math.min(sampled.r, sampled.g, sampled.b));
        return rgbToHex({ r: dark, g: dark, b: dark });
      }
      return rgbToHex(sampled);
    };

    const sils = record.features.filter((f): f is SilhouetteFeature => f.kind === 'silhouette');
    if (sils.length > 0) {
      const c = centroidOfRing(sils[0].polygon.outer);
      const color = inkifyStroke(sampleMedianRgb(image, c, 2));
      layers.push({
        id: 'body_outline',
        threadColor: color,
        stitchOrder: 30,
        sourceFeatureIds: sils.map((_, i) => `silhouette-${i}`),
        paths: sils.map((s) => ({ d: polygonToD(s.polygon), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const skels = record.features.filter((f): f is SkeletonFeature => f.kind === 'skeleton');
    if (skels.length > 0) {
      const samplePoint =
        sils.length > 0
          ? centroidOfRing(sils[0].polygon.outer)
          : skels[0].polylines[0]?.[Math.floor((skels[0].polylines[0]?.length ?? 0) / 2)] ?? { x: 0, y: 0 };
      const color = inkifyStroke(sampleMedianRgb(image, samplePoint, 2));
      layers.push({
        id: 'fill_axis',
        threadColor: color,
        stitchOrder: 10,
        sourceFeatureIds: skels.map((_, i) => `skeleton-${i}`),
        paths: skels.flatMap((s) => s.polylines.map((p) => ({ d: ringToD(p), strokeOnly: true, strokeWidth: 1 }))),
      });
    }

    let subIndex = 0;
    const subs = record.features.filter((f): f is SubFeature => f.kind === 'sub-feature');
    for (const sub of subs) {
      const featureId = `sub-feature-${subIndex}`;
      subIndex += 1;
      const lbl = labels.get(featureId);
      const useLabel = lbl && lbl.confidence >= LABEL_CONFIDENCE_THRESHOLD
        ? sanitizeLabel(lbl.label)
        : sanitizeLabel(sub.name);
      const samplePoint = geomPoint(sub.geom);
      const color = rgbToHex(sampleMedianRgb(image, samplePoint, 2));
      layers.push({
        id: `detail_${useLabel}`,
        threadColor: color,
        stitchOrder: 40,
        sourceFeatureIds: [featureId],
        paths: [{ d: geomToD(sub.geom), strokeOnly: true, strokeWidth: 1 }],
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'figure',
    );
  }
}

let registered = false;
export function registerFigureBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new FigureBuilder());
  registered = true;
}

export function _resetFigureBuilderRegistration(): void {
  registered = false;
}
