/**
 * Logo builder. Each LogoMarkFeature becomes one named layer.
 * Thread color comes from LogoMarkFeature.rgb (already populated by the
 * logo detector). No image sampling required.
 */

import type { Feature, LogoMarkFeature } from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD } from './utils/polygon-to-d';
import { rgbToHex } from './utils/sample-thread-color';

function isLogoMark(f: Feature): f is LogoMarkFeature {
  return f.kind === 'logo-mark';
}

export class LogoBuilder implements SemanticSVGBuilder {
  readonly category = 'logo' as const;
  readonly id = 'logo@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const allMarks = record.features.filter(isLogoMark);

    // Drop "halo" marks: near-black CCs whose bbox spans essentially
    // the entire image. These are anti-alias artifacts — semi-
    // transparent edge pixels around a transparent PNG canvas glue
    // every black design element into one CC via thin near-black
    // bridges, so the scanline polygon ends up covering the full
    // image bbox. When filled, that polygon paints over every real
    // mark. The signature is: very dark color + bbox covers ≥95% of
    // the image. A legitimate dark mark (Westlake's navy #0d223e,
    // sum=109) fills a more compact bbox and clears either test.
    const imgArea = record.imageMeta.widthPx * record.imageMeta.heightPx;
    const marks = allMarks.filter((m) => {
      const bboxArea = m.bbox.width * m.bbox.height;
      if (bboxArea === 0) return false;
      const bboxCoverage = bboxArea / imgArea;
      const darkness = m.rgb[0] + m.rgb[1] + m.rgb[2];
      const isHalo = bboxCoverage >= 0.95 && darkness < 60;
      return !isHalo;
    });

    // Z-order by area descending: largest marks paint FIRST (back),
    // smallest paint LAST (front). The detector groups marks by color
    // cluster, so without sorting a small background-coloured smear
    // can paint over the actual wordmark / Y that sits on top of it
    // in the source. Original detection index is preserved in the
    // layer id so feature ids stay debuggable.
    const ranked = marks
      .map((m, originalIndex) => ({ m, originalIndex }))
      .sort((a, b) => b.m.areaPx - a.m.areaPx);
    const layers: LayerDraft[] = ranked.map(({ m, originalIndex }, renderedIndex) => ({
      id: `logo_mark_${originalIndex}`,
      threadColor: rgbToHex({ r: m.rgb[0], g: m.rgb[1], b: m.rgb[2] }),
      stitchOrder: 10 + renderedIndex * 10,
      sourceFeatureIds: [`logo-mark-${originalIndex}`],
      paths: [{ d: polygonToD(m.polygon) }],
    }));
    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'logo',
    );
  }
}

let registered = false;
export function registerLogoBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new LogoBuilder());
  registered = true;
}

export function _resetLogoBuilderRegistration(): void {
  registered = false;
}
