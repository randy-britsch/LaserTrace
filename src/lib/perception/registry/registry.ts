/**
 * Detector registry.
 *
 * Maps Category → Detector. A new category is added by calling
 * `registerDetector(d)` once at module load time; no other file in the
 * perception layer needs to change.
 *
 * The registry is a process-level singleton on purpose: detectors are
 * stateless and registration order is irrelevant to correctness. Tests
 * that need isolation can call `clearRegistry()`.
 *
 * Status: M-perc-0 (no built-in detectors registered yet).
 */

import type { Category } from '../types/category';
import type { Detector } from '../types/detector';

const detectors = new Map<Category, Detector>();

/**
 * Register a detector. Throws if a detector for the same category is
 * already registered — registration must be unambiguous.
 */
export function registerDetector(detector: Detector): void {
  if (detectors.has(detector.category)) {
    const existing = detectors.get(detector.category)!;
    throw new Error(
      `Detector already registered for category '${detector.category}': ` +
        `existing=${existing.id}, new=${detector.id}`,
    );
  }
  detectors.set(detector.category, detector);
}

/** Look up a detector by category. Returns `undefined` when none registered. */
export function getDetector(category: Category): Detector | undefined {
  return detectors.get(category);
}

/** Snapshot of all registered detectors, in insertion order. */
export function listDetectors(): readonly Detector[] {
  return Array.from(detectors.values());
}

/** Snapshot of registered category ids, in insertion order. */
export function listCategories(): readonly Category[] {
  return Array.from(detectors.keys());
}

/** Reset the registry. Intended for tests; do not call from production code. */
export function clearRegistry(): void {
  detectors.clear();
}
