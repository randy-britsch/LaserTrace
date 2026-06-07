import {
  registerBuilder,
  getBuilder,
  listBuilders,
  listBuilderCategories,
  clearBuilders,
} from '@/lib/perception/builders/registry';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from '@/lib/perception/builders/types';

function fakeBuilder(category: string): SemanticSVGBuilder {
  return {
    category,
    id: `${category}@test`,
    build: async (_input: SemanticSVGBuilderInput): Promise<LayeredSVG> => ({
      svgXml: '<svg/>',
      metadata: {},
      category,
    }),
  };
}

describe('builders/registry', () => {
  beforeEach(() => clearBuilders());

  it('registers and retrieves a builder by category', () => {
    const b = fakeBuilder('botanical');
    registerBuilder(b);
    expect(getBuilder('botanical')?.id).toBe('botanical@test');
  });

  it('returns undefined for unknown category', () => {
    expect(getBuilder('botanical')).toBeUndefined();
  });

  it('refuses duplicate registration', () => {
    registerBuilder(fakeBuilder('logo'));
    expect(() => registerBuilder(fakeBuilder('logo'))).toThrow(/already registered/);
  });

  it('listBuilders snapshots all registered builders', () => {
    registerBuilder(fakeBuilder('logo'));
    registerBuilder(fakeBuilder('botanical'));
    expect(listBuilders().map((b) => b.category).sort()).toEqual(['botanical', 'logo']);
  });

  it('listBuilderCategories returns the keys', () => {
    registerBuilder(fakeBuilder('cartoon'));
    expect(listBuilderCategories()).toEqual(['cartoon']);
  });

  it('clearBuilders empties the registry', () => {
    registerBuilder(fakeBuilder('logo'));
    clearBuilders();
    expect(getBuilder('logo')).toBeUndefined();
    expect(listBuilders()).toEqual([]);
  });
});
