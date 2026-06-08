import type {
  OutlineFeature,
  EyeFeature,
  EyebrowFeature,
  MouthFeature,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft, type PathDraft } from './utils/svg-emit';
import { polygonToD, ringToD, circleToD } from './utils/polygon-to-d';

const COLOR_OUTLINE = '#000000';
const COLOR_WHITE = '#ffffff';
const COLOR_PUPIL = '#000000';
const COLOR_BROW = '#000000';
const COLOR_MOUTH = '#8b1a1a';

// Stitch-order baseline for color-region fills. They go BELOW the
// face-feature layers so the line-art draws on top of the color body.
// Hair / body / etc. start at order=1; face features start at 10.
const COLOR_REGION_BASE_ORDER = 1;

function rgbToHex(rgb: readonly [number, number, number]): string {
  const hh = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${hh(rgb[0])}${hh(rgb[1])}${hh(rgb[2])}`;
}

export class CartoonBuilder implements SemanticSVGBuilder {
  readonly category = 'cartoon' as const;
  readonly id = 'cartoon@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const layers: LayerDraft[] = [];

    // Color-region fills FIRST so they appear beneath the line-art face
    // features in the rendered SVG (stitch order: low = first = behind).
    const regions = record.colorRegions ?? [];
    regions.forEach((r, i) => {
      const strokeOnly = r.renderAs === 'stroke';
      layers.push({
        id: `region_${r.id}`,
        threadColor: rgbToHex(r.rgb),
        stitchOrder: strokeOnly ? 100 + i : COLOR_REGION_BASE_ORDER + i,
        sourceFeatureIds: [],
        paths: [{ d: polygonToD(r.polygon), strokeOnly, strokeWidth: 1 }],
      });
    });

    const outlines = record.features.filter((f): f is OutlineFeature => f.kind === 'outline');
    if (outlines.length > 0) {
      layers.push({
        id: 'face_outline',
        threadColor: COLOR_OUTLINE,
        stitchOrder: 50,
        sourceFeatureIds: outlines.map((_, i) => `outline-${i}`),
        paths: outlines.map((o) => ({ d: polygonToD(o.polygon), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const eyes = record.features.filter((f): f is EyeFeature => f.kind === 'eye');
    const eyeWhitesPaths: PathDraft[] = [];
    const pupilPaths: PathDraft[] = [];
    const eyeIds: string[] = [];
    const pupilIds: string[] = [];
    eyes.forEach((e, i) => {
      eyeIds.push(`eye-${i}`);
      if (e.sclera) eyeWhitesPaths.push({ d: polygonToD(e.sclera) });
      if (e.pupil) {
        pupilPaths.push({ d: circleToD(e.pupil) });
        pupilIds.push(`pupil-${i}`);
      }
    });
    if (eyeWhitesPaths.length > 0) {
      layers.push({
        id: 'eye_whites',
        threadColor: COLOR_WHITE,
        stitchOrder: 10,
        sourceFeatureIds: eyeIds,
        paths: eyeWhitesPaths,
      });
    }
    if (pupilPaths.length > 0) {
      layers.push({
        id: 'pupils',
        threadColor: COLOR_PUPIL,
        stitchOrder: 20,
        sourceFeatureIds: pupilIds,
        paths: pupilPaths,
      });
    }

    const brows = record.features.filter((f): f is EyebrowFeature => f.kind === 'eyebrow');
    if (brows.length > 0) {
      layers.push({
        id: 'eyebrows',
        threadColor: COLOR_BROW,
        stitchOrder: 40,
        sourceFeatureIds: brows.map((_, i) => `eyebrow-${i}`),
        paths: brows.map((b) => ({ d: ringToD(b.polyline), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const mouths = record.features.filter((f): f is MouthFeature => f.kind === 'mouth');
    if (mouths.length > 0) {
      layers.push({
        id: 'mouth',
        threadColor: COLOR_MOUTH,
        stitchOrder: 30,
        sourceFeatureIds: mouths.map((_, i) => `mouth-${i}`),
        paths: mouths.map((m) => ({ d: ringToD(m.polyline), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'cartoon',
    );
  }
}

let registered = false;
export function registerCartoonBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new CartoonBuilder());
  registered = true;
}

export function _resetCartoonBuilderRegistration(): void {
  registered = false;
}
