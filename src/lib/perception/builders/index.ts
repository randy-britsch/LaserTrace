/**
 * Builders barrel + installBuiltInBuilders().
 *
 * `installBuiltInBuilders()` is idempotent — safe to call from any entry
 * point. Tests that need isolation should call clearBuilders() first.
 *
 * Tasks 7–11 each register one builder via their own
 * register-on-call side effect.
 */

export type {
  LayerMetadata,
  LayeredSVG,
  SemanticSVGBuilder,
  SemanticSVGBuilderInput,
} from './types';

export {
  registerBuilder,
  getBuilder,
  listBuilders,
  listBuilderCategories,
  clearBuilders,
} from './registry';

let installed = false;

/**
 * Idempotent install. Calls each builder module's register-on-call.
 * Currently a no-op stub — populated as Tasks 7-11 land their builders.
 */
export function installBuiltInBuilders(): void {
  if (installed) return;
  installed = true;
  // Tasks 7-11 add registerXxxBuilder(registerBuilder) calls here.
}

/** Test-only reset. */
export function _resetBuiltInBuildersForTests(): void {
  installed = false;
  // Individual builder reset functions land via Tasks 7-11.
}
