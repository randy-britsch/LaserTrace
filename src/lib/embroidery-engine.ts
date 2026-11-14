/**
 * Engine dispatcher: a single entry point that routes to v1, v2, or the
 * perception pipeline based on settings + env, used by the UI and any
 * future API route. Lives in `src/lib/` (not under embroidery-v2/) because
 * it knows about *all* engines and shouldn't pull v1 implementation
 * imports into the v2 / perception modules.
 */

import { digitize } from './processing/stitch';
import type { DigitizeOptions, StitchPlan } from './processing/stitch';
import type { EmbroiderySettings } from './types';
import { resolveEngine, svgToStitchPlanV2 } from './embroidery-v2';

export type DigitizeWithEngineOptions = DigitizeOptions;

export function digitizeWithEngine(
  svgContent: string,
  settings: EmbroiderySettings,
  options: DigitizeWithEngineOptions = {},
): StitchPlan {
  const engine = settings.automaticSatinConversion ? 'v1' : resolveEngine(settings.engine);
  if (options.experimentalRunningStitch && engine !== 'v1') {
    throw new Error('Experimental running-stitch routing requires the v1 embroidery engine.');
  }
  if (engine === 'perception') {
    // The perception pipeline starts from raw image bytes, not SVG, so it
    // cannot be wired through this SVG-in dispatcher. The route that calls
    // it (M-perc-2+) will skip this function and call `runPerception`
    // directly. Throwing here is intentional: it surfaces accidental
    // selection of the engine via existing UI/env paths instead of
    // silently falling back to v1.
    throw new Error(
      "Embroidery engine 'perception' is selected but not yet wired " +
        '(M-perc-0 scaffold). Use engine v1 or v2, or call runPerception() directly.',
    );
  }
  if (engine === 'v2') {
    return svgToStitchPlanV2(svgContent, {
      svgIngest: {
        hoopMm: { widthMm: settings.hoopWidth, heightMm: settings.hoopHeight },
      },
    });
  }
  return digitize(svgContent, settings, options);
}
