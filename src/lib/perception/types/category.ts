/**
 * Perception layer — image categories.
 *
 * `Category` is intentionally an open string union: the four built-in
 * categories get autocomplete, but the registry accepts any string key so
 * a new category can be added by registering one new detector under a new
 * id, with no edits to this file or the pipeline.
 *
 * Status: M-perc-0 (contracts only). No runtime users yet.
 */

/** Built-in categories that ship with the perception layer. */
export type BuiltInCategory =
  | 'cartoon'      // faces, characters: eyes, pupils, brows, smile
  | 'architecture' // temples, buildings: spires, columns, rooflines
  | 'botanical'    // flowers, leaves: petals, stems, center
  | 'figure'       // statues, robed figures: silhouette + sub-features
  | 'logo'         // brand marks: small palette, sharp edges, color regions
  | 'unknown';     // classifier could not decide; pipeline runs no detector

/**
 * Open string union: any registered detector contributes a new category id.
 * The `& {}` trick preserves autocomplete for built-ins while still allowing
 * arbitrary strings.
 */
// eslint-disable-next-line @typescript-eslint/ban-types
export type Category = BuiltInCategory | (string & {});

/**
 * User-supplied override of automatic classification.
 *
 *   - `kind: 'auto'`    — run the heuristic classifier (default).
 *   - `kind: 'force'`   — bypass classifier, use the named category.
 *   - `kind: 'reject'`  — abort the pipeline if classifier picks any of the
 *     listed categories (used by tests / CI to assert classification stays
 *     stable across refactors).
 */
export type CategoryOverride =
  | { kind: 'auto' }
  | { kind: 'force'; category: Category }
  | { kind: 'reject'; categories: Category[] };

export const DEFAULT_OVERRIDE: CategoryOverride = { kind: 'auto' };
