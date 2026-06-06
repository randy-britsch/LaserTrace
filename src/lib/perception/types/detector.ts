/**
 * Detector interface — every category-specific feature finder implements
 * this single contract. The pipeline owns no per-category logic; adding
 * a new category means writing one Detector and registering it under a
 * new `category` id.
 *
 * Status: M-perc-0 (interface only; no concrete detectors yet).
 */

import type { Category } from './category';
import type { FeatureRecord } from './feature-record';
import type { ThresholdProfile } from '../config/thresholds';

/**
 * Pre-normalized image consumed by detectors. The ingestion stage produces
 * this; detectors must NOT decode images themselves.
 */
export interface NormalizedImage {
  /** Raw 8-bit RGBA pixels, length = widthPx * heightPx * 4. */
  rgba: Buffer;
  widthPx: number;
  heightPx: number;
  /** Optional physical size; when present, geometry is reported in mm. */
  physicalMm?: { w: number; h: number };
}

export interface Detector {
  /** Stable category key this detector handles. Must be unique in the registry. */
  readonly category: Category;
  /** Stable id for logs and provenance (e.g. 'cartoon@v1', 'architecture@hough-v1'). */
  readonly id: string;
  /**
   * Declared CV techniques (free-form strings, e.g. 'canny', 'hough-lines',
   * 'face-cascade', 'watershed'). Recorded on FeatureRecord.provenance.
   */
  readonly cvTechniques: readonly string[];
  /** Default thresholds the detector expects. Pipeline merges with overrides. */
  readonly defaultThresholds: ThresholdProfile;
  /**
   * Run detection. MUST NOT mutate `image`. MUST populate
   * `FeatureRecord.provenance` with `id`, `cvTechniques`, and the
   * effective `thresholds` argument.
   */
  detect(image: NormalizedImage, thresholds: ThresholdProfile): Promise<FeatureRecord>;
}
