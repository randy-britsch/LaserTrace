/**
 * Built-in detector registration.
 *
 * Importing this module registers every detector that ships with the
 * perception layer. New detectors get one line here and a new file under
 * `src/lib/perception/detectors/<name>/`.
 *
 * Status: M-perc-0 — no detectors implemented yet. Subsequent milestones
 * register cartoon (M-perc-2), botanical (M-perc-4), architecture
 * (M-perc-5), and figure/statue (M-perc-6).
 */

import { registerDetector } from './registry';
import { CartoonDetector } from '../detectors/cartoon/index';
import { BotanicalDetector } from '../detectors/botanical/index';
import { ArchitectureDetector } from '../detectors/architecture/index';
import { FigureDetector } from '../detectors/figure/index';
import { LogoDetector } from '../detectors/logo/index';

let installed = false;

/**
 * Idempotent install of all built-in detectors. Call once at app startup
 * (the perception pipeline does this lazily on first use).
 */
export function installBuiltInDetectors(): void {
  if (installed) return;
  installed = true;

  // ─── Built-in detectors ───────────────────────────────────────────────
  //
  // M-perc-2:   ✅ cartoon (pure-JS Otsu + CC blob triage).
  // M-perc-4:   ✅ botanical (HSV + hue-range mask + CC).
  // M-perc-5:   ✅ architecture (Otsu + CC shape classification + Hough).
  // M-perc-6:   ✅ figure (silhouette + midpoint-spine skeleton + extrema).
  // M-perc-6.5: ✅ logo (k-means palette + per-color CC + sharp-edge gate).
  //
  // ──────────────────────────────────────────────────────────────────────

  registerDetector(new CartoonDetector());
  registerDetector(new BotanicalDetector());
  registerDetector(new ArchitectureDetector());
  registerDetector(new FigureDetector());
  registerDetector(new LogoDetector());
}

/**
 * Reset the built-in installer's idempotency flag.
 * **Test-only** — production code must not call this.
 */
export function _resetBuiltInDetectorsForTests(): void {
  installed = false;
}
