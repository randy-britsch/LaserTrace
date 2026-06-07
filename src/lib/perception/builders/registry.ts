/**
 * Builder registry — mirror of the detector registry.
 * Process-level singleton; tests that need isolation call clearBuilders().
 */

import type { Category } from '../types/category';
import type { SemanticSVGBuilder } from './types';

const builders = new Map<Category, SemanticSVGBuilder>();

export function registerBuilder(builder: SemanticSVGBuilder): void {
  if (builders.has(builder.category)) {
    const existing = builders.get(builder.category)!;
    throw new Error(
      `Builder already registered for category '${builder.category}': ` +
        `existing=${existing.id}, new=${builder.id}`,
    );
  }
  builders.set(builder.category, builder);
}

export function getBuilder(category: Category): SemanticSVGBuilder | undefined {
  return builders.get(category);
}

export function listBuilders(): readonly SemanticSVGBuilder[] {
  return Array.from(builders.values());
}

export function listBuilderCategories(): readonly Category[] {
  return Array.from(builders.keys());
}

export function clearBuilders(): void {
  builders.clear();
}
