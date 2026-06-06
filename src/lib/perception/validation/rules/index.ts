/**
 * Validation rule registry.
 *
 * Mirrors the detector registry: one rule per category, registration is
 * the only file that needs editing to add a new category, and duplicate
 * registration throws.
 *
 * Importing this module registers all built-in rules (cartoon,
 * architecture, botanical, figure). Tests that need isolation can call
 * `clearRules()`.
 */

import type { Category } from '../../types/category';
import type { ValidationRule } from '../types';
import { architectureValidationRule } from './architecture';
import { botanicalValidationRule } from './botanical';
import { cartoonValidationRule } from './cartoon';
import { figureValidationRule } from './figure';
import { logoValidationRule } from './logo';

const rules = new Map<Category, ValidationRule>();

export function registerRule(rule: ValidationRule): void {
  if (rules.has(rule.category)) {
    const existing = rules.get(rule.category)!;
    throw new Error(
      `Validation rule already registered for category '${rule.category}': ` +
        `existing=${existing.id}, new=${rule.id}`,
    );
  }
  rules.set(rule.category, rule);
}

export function getRule(category: Category): ValidationRule | undefined {
  return rules.get(category);
}

export function listRules(): readonly ValidationRule[] {
  return Array.from(rules.values());
}

export function clearRules(): void {
  rules.clear();
  installBuiltInRules.installed = false;
}

interface InstallFlag {
  (): void;
  installed: boolean;
}

/**
 * Idempotent install of all built-in validation rules.
 *
 * Tolerant of pre-registered categories — if a caller has already
 * registered a custom rule for one of the built-in categories (a test,
 * a downstream extension) we skip installing the built-in for that
 * category. Explicit `registerRule()` calls still throw on duplicate.
 */
export const installBuiltInRules: InstallFlag = Object.assign(
  function installBuiltInRulesImpl(): void {
    if (installBuiltInRules.installed) return;
    installBuiltInRules.installed = true;
    for (const rule of [
      cartoonValidationRule,
      architectureValidationRule,
      botanicalValidationRule,
      figureValidationRule,
      logoValidationRule,
    ]) {
      if (!rules.has(rule.category)) registerRule(rule);
    }
  },
  { installed: false },
);
