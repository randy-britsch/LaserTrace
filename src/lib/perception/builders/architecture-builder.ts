import type {
  SpireFeature,
  ColumnFeature,
  RooflineFeature,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { ringToD, polygonToD } from './utils/polygon-to-d';

const COLOR_BLACK = '#000000';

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

    // Color-region fills first (beneath the architectural line-art).
    // For monochrome line drawings this typically yields zero or one
    // region — harmless. For painted/photo buildings it yields the sky,
    // walls, roof, etc.
    const regions = record.colorRegions ?? [];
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
