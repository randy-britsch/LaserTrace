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

import { registerBuilder as _registerBuilder } from './registry';
import { registerLogoBuilder, _resetLogoBuilderRegistration } from './logo-builder';
import { registerCartoonBuilder, _resetCartoonBuilderRegistration } from './cartoon-builder';
import { registerArchitectureBuilder, _resetArchitectureBuilderRegistration } from './architecture-builder';
import { registerBotanicalBuilder, _resetBotanicalBuilderRegistration } from './botanical-builder';
import { registerFigureBuilder, _resetFigureBuilderRegistration } from './figure-builder';
import { registerUnknownBuilder, _resetUnknownBuilderRegistration } from './unknown-builder';

let installed = false;

/** Idempotent install. */
export function installBuiltInBuilders(): void {
  if (installed) return;
  installed = true;
  registerLogoBuilder(_registerBuilder);
  registerCartoonBuilder(_registerBuilder);
  registerArchitectureBuilder(_registerBuilder);
  registerBotanicalBuilder(_registerBuilder);
  registerFigureBuilder(_registerBuilder);
  registerUnknownBuilder(_registerBuilder);
}

/** Test-only reset. */
export function _resetBuiltInBuildersForTests(): void {
  installed = false;
  _resetLogoBuilderRegistration();
  _resetCartoonBuilderRegistration();
  _resetArchitectureBuilderRegistration();
  _resetBotanicalBuilderRegistration();
  _resetFigureBuilderRegistration();
  _resetUnknownBuilderRegistration();
}
