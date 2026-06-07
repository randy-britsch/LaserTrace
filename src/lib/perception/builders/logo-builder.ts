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
    const marks = record.features.filter(isLogoMark);
    const layers: LayerDraft[] = marks.map((m, i) => ({
      id: `logo_mark_${i}`,
      threadColor: rgbToHex({ r: m.rgb[0], g: m.rgb[1], b: m.rgb[2] }),
      stitchOrder: 10 + i * 10,
      sourceFeatureIds: [`logo-mark-${i}`],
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
