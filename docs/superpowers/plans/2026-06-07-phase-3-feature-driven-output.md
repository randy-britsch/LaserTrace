# Phase 3: Feature-Driven Embroidery Output — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `FeatureRecord + InterpretationResult` into a `LayeredSVG` — named `<g>` groups, per-layer thread colors, stitch-order metadata — that the existing stitch pipeline can consume unchanged.

**Architecture:** A new `src/lib/perception/builders/` registry parallel to the detector registry. Adding a category = register one detector + one builder, no pipeline edits. Builders emit SVG XML with group-level fills duplicated onto each child `<path>` so the existing flat-regex SVG parser still picks up per-path colors. The `bridge.ts` entry point routes on `interpretation.semanticCategory` (interpreter is authoritative on category) with a defense-in-depth fallback to the detector category.

**Tech Stack:** TypeScript, Next.js, Jest, `sharp` (PNG decode for thread-color sampling), Node `crypto`. No new dependencies.

**Scope boundary:** Phase 3 ends when builders produce `LayeredSVG` for every category and the bridge integrates with the interpreter. UI for per-layer thread-color overrides (reading `LayeredSVG.metadata`) is a follow-on. The `embroidery-engine.ts:25` throw stays — it's an intentional fence; perception's entry point for image-byte callers is `bridge.ts` directly.

**Source spec:** [docs/superpowers/specs/2026-06-06-embroidery-phase-2-3-design.md](../specs/2026-06-06-embroidery-phase-2-3-design.md)

---

## Pre-flight context

**Phase 2 state on `main` (HEAD `57193ea`):**
- The interpreter is wired into `runPerception` and returns `PerceptionResult` with `interpretation: InterpretationResult`.
- `pipeline.ts` passes a stub `hasBuilder = (c) => c !== 'unknown'` to `interpretCandidates`. Phase 3 Task 13 replaces it.
- 1480 unit tests pass; live-verified on a 23-image corpus from `c:\tmp` (12/12 phantoms caught).

**Existing types you'll reference:**
- `FeatureRecord`, `Feature`, `PolygonWithHoles`, `Vec2`, `Circle`, `NamedPoint`, `LogoMarkFeature`, `SubFeature` — all from `src/lib/perception/types/feature-record.ts`.
- `InterpretationResult`, `FeatureLabel` — from `src/lib/perception/interpreter/types.ts`.
- `Category` — open string union from `src/lib/perception/types/category.ts`.

**Existing stitch-pipeline contract:**
- `src/lib/processing/stitch-pipeline/svg-parser.ts:45` — regex `<path\b([^>]*)\/?\s*>` — does **not** resolve `<g>` attribute inheritance. Every `<path>` must carry its own `fill`/`stroke` to be picked up.

**Test conventions:**
- Files at `src/__tests__/lib/perception-<name>.test.ts` (flat, not nested).
- Tests import via path alias `@/lib/perception`.
- Test runner: `npx jest <path>`. Jest 30.

**Pre-existing tsc baseline:** ~40 errors in unrelated tracked files. Don't touch. Your new code adds zero new interpreter/builder tsc errors.

---

## File structure (created by this plan)

```
src/lib/perception/builders/
  types.ts                       (Task 1)  LayerMetadata, LayeredSVG, SemanticSVGBuilderInput, SemanticSVGBuilder
  registry.ts                    (Task 2)  registerBuilder, getBuilder, listBuilders, clearBuilders
  utils/
    polygon-to-d.ts              (Task 3)  PolygonWithHoles → SVG path "d" string
    sample-thread-color.ts       (Task 4)  Median RGB over 5×5 patch from PNG buffer (decodes with sharp)
    svg-emit.ts                  (Task 5)  Emit <svg> + <g> groups with fill duplication, sorted by stitchOrder
  index.ts                       (Task 6)  installBuiltInBuilders() + barrel
  logo-builder.ts                (Task 7)
  cartoon-builder.ts             (Task 8)
  architecture-builder.ts        (Task 9)
  botanical-builder.ts           (Task 10)
  figure-builder.ts              (Task 11)
src/lib/perception/bridge.ts     (Task 12) buildLayeredSvg + runPerceptionToStitchPlan
src/lib/perception/pipeline.ts   (Task 13) replace stub hasBuilder with registry-backed one

src/__tests__/lib/
  perception-builders-types.test.ts             (Task 1)
  perception-builders-registry.test.ts          (Task 2)
  perception-builders-polygon-to-d.test.ts      (Task 3)
  perception-builders-sample-thread-color.test.ts (Task 4)
  perception-builders-svg-emit.test.ts          (Task 5)
  perception-builder-logo.test.ts               (Task 7)
  perception-builder-cartoon.test.ts            (Task 8)
  perception-builder-architecture.test.ts       (Task 9)
  perception-builder-botanical.test.ts          (Task 10)
  perception-builder-figure.test.ts             (Task 11)
  perception-bridge.test.ts                     (Task 12)
  perception-pipeline-builder-routing.test.ts   (Task 13)
```

---

## Task 1: `builders/types.ts` — LayeredSVG + SemanticSVGBuilder contract

**Files:**
- Create: `src/lib/perception/builders/types.ts`
- Test: `src/__tests__/lib/perception-builders-types.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builders-types.test.ts
import type {
  LayerMetadata,
  LayeredSVG,
  SemanticSVGBuilder,
  SemanticSVGBuilderInput,
} from '@/lib/perception/builders/types';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

describe('builders/types', () => {
  it('compiles a minimal LayeredSVG', () => {
    const v: LayeredSVG = {
      svgXml: '<svg/>',
      metadata: {},
      category: 'botanical',
    };
    expect(v.category).toBe('botanical');
  });

  it('compiles a LayerMetadata', () => {
    const m: LayerMetadata = {
      id: 'petals_outer',
      threadColor: '#c8324f',
      stitchOrder: 10,
      sourceFeatureIds: ['petal-0', 'petal-1'],
    };
    expect(m.stitchOrder).toBe(10);
  });

  it('SemanticSVGBuilder contract has category + id + build', () => {
    const record = {} as FeatureRecord;
    const interp = {} as InterpretationResult;
    const stub: SemanticSVGBuilder = {
      category: 'logo',
      id: 'logo@v0',
      build: async (_input: SemanticSVGBuilderInput) => ({
        svgXml: '<svg/>',
        metadata: {},
        category: 'logo',
      }),
    };
    expect(stub.category).toBe('logo');
    // typecheck the input shape
    const input: SemanticSVGBuilderInput = {
      record,
      interpretation: interp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    };
    expect(input.hoopMm.widthMm).toBe(100);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builders-types.test.ts`
Expected: fails — `Cannot find module '@/lib/perception/builders/types'`.

- [ ] **Step 3: Create `types.ts`**

```ts
// src/lib/perception/builders/types.ts
/**
 * Builder contract — SemanticSVGBuilder takes a FeatureRecord + an LLM
 * verdict and emits a LayeredSVG (named <g> groups, per-layer thread
 * colors, stitch-order metadata).
 *
 * Adding a new category = registerDetector(d) + registerBuilder(b).
 * No pipeline edits.
 */

import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';
import type { InterpretationResult } from '../interpreter/types';

/** Per-layer metadata, keyed by layer id in `LayeredSVG.metadata`. */
export interface LayerMetadata {
  /** Stable group id matching the `<g id="...">` in svgXml. */
  id: string;
  /** Hex thread color, e.g. "#c8324f". */
  threadColor: string;
  /** Stitch order: lower runs first. Builders assign per-category. */
  stitchOrder: number;
  /** featureIds (from interpreter feature-id) that contributed to this layer. */
  sourceFeatureIds: string[];
}

export interface LayeredSVG {
  /** Self-contained SVG XML. Each layer is a `<g id="...">` group with
   *  group fill/stroke AND per-path fill/stroke duplicated, so the
   *  existing stitch-pipeline parser still picks up colors. */
  svgXml: string;
  /** Sidecar metadata keyed by layer id. Same set of keys as the
   *  group ids in svgXml. */
  metadata: Record<string, LayerMetadata>;
  /** Category that produced this output. Matches the builder's `category`. */
  category: Category;
}

export interface SemanticSVGBuilderInput {
  record: FeatureRecord;
  interpretation: InterpretationResult;
  /** Original image bytes. Builders that sample thread colors decode this
   *  themselves (via utils/sample-thread-color.ts). */
  originalImagePng: Buffer;
  /** Hoop size in mm. Used for the SVG `width`/`height` attributes. */
  hoopMm: { widthMm: number; heightMm: number };
}

export interface SemanticSVGBuilder {
  readonly category: Category;
  readonly id: string;
  build(input: SemanticSVGBuilderInput): Promise<LayeredSVG>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builders-types.test.ts`
Expected: PASS, 3 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/builders/types.ts src/__tests__/lib/perception-builders-types.test.ts
git commit -m "M-perc-9 Task 1: LayeredSVG + SemanticSVGBuilder contract types"
```

---

## Task 2: `builders/registry.ts` — register/get/list/clear

**Files:**
- Create: `src/lib/perception/builders/registry.ts`
- Test: `src/__tests__/lib/perception-builders-registry.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builders-registry.test.ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builders-registry.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `registry.ts`**

```ts
// src/lib/perception/builders/registry.ts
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
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builders-registry.test.ts`
Expected: PASS, 6 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/builders/registry.ts src/__tests__/lib/perception-builders-registry.test.ts
git commit -m "M-perc-9 Task 2: SemanticSVGBuilder registry (register/get/list/clear)"
```

---

## Task 3: `utils/polygon-to-d.ts` — PolygonWithHoles → SVG path "d"

**Files:**
- Create: `src/lib/perception/builders/utils/polygon-to-d.ts`
- Test: `src/__tests__/lib/perception-builders-polygon-to-d.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builders-polygon-to-d.test.ts
import { polygonToD, ringToD, circleToD } from '@/lib/perception/builders/utils/polygon-to-d';
import type { PolygonWithHoles } from '@/lib/perception';

describe('builders/utils/polygon-to-d', () => {
  it('ringToD emits M ... L ... Z for a closed ring', () => {
    const ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(ringToD(ring)).toBe('M0,0 L10,0 L10,10 Z');
  });

  it('ringToD returns empty string for empty ring', () => {
    expect(ringToD([])).toBe('');
  });

  it('polygonToD emits outer then each hole, each closed', () => {
    const p: PolygonWithHoles = {
      outer: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }],
      holes: [[{ x: 2, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 4 }]],
    };
    expect(polygonToD(p)).toBe('M0,0 L10,0 L10,10 Z M2,2 L4,2 L4,4 Z');
  });

  it('polygonToD with no holes works', () => {
    const p: PolygonWithHoles = {
      outer: [{ x: 0, y: 0 }, { x: 5, y: 5 }],
      holes: [],
    };
    expect(polygonToD(p)).toBe('M0,0 L5,5 Z');
  });

  it('circleToD emits a two-arc approximation', () => {
    // M cx-r,cy a r,r 0 1 0 2r,0 a r,r 0 1 0 -2r,0 Z
    const d = circleToD({ cx: 50, cy: 50, r: 10 });
    expect(d).toContain('M40,50');
    expect(d).toContain('a10,10');
    expect(d.endsWith('Z')).toBe(true);
  });

  it('rounds fractional coordinates to 2 decimals', () => {
    const ring = [{ x: 1.23456, y: 2.34567 }];
    expect(ringToD(ring)).toBe('M1.23,2.35 Z');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builders-polygon-to-d.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `polygon-to-d.ts`**

```ts
// src/lib/perception/builders/utils/polygon-to-d.ts
/**
 * Convert FeatureRecord geometry primitives into SVG path "d" attribute
 * strings. All coordinates are emitted in the geometry's source space
 * (pixel coordinates from FeatureRecord); the SVG viewBox handles
 * mapping to user-space.
 */

import type { PolygonWithHoles, Ring, Circle } from '../../types/feature-record';

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

/** "M x0,y0 L x1,y1 L x2,y2 Z" — empty string for an empty ring. */
export function ringToD(ring: Ring): string {
  if (ring.length === 0) return '';
  const parts: string[] = [`M${fmt(ring[0].x)},${fmt(ring[0].y)}`];
  for (let i = 1; i < ring.length; i++) {
    parts.push(`L${fmt(ring[i].x)},${fmt(ring[i].y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/** Outer ring + holes, each closed; concatenated. */
export function polygonToD(p: PolygonWithHoles): string {
  const outer = ringToD(p.outer);
  const holes = p.holes.map(ringToD).filter((s) => s.length > 0);
  return holes.length > 0 ? `${outer} ${holes.join(' ')}` : outer;
}

/**
 * Two-arc approximation of a circle as an SVG path. Used because the
 * existing flat-regex stitch-pipeline parser only sees <path d="...">,
 * not <circle>.
 */
export function circleToD(c: Circle): string {
  const { cx, cy, r } = c;
  // M cx-r,cy a r,r 0 1 0 2r,0 a r,r 0 1 0 -2r,0 Z
  return (
    `M${fmt(cx - r)},${fmt(cy)} ` +
    `a${fmt(r)},${fmt(r)} 0 1 0 ${fmt(2 * r)},0 ` +
    `a${fmt(r)},${fmt(r)} 0 1 0 ${fmt(-2 * r)},0 Z`
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builders-polygon-to-d.test.ts`
Expected: PASS, 6 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/builders/utils/polygon-to-d.ts src/__tests__/lib/perception-builders-polygon-to-d.test.ts
git commit -m "M-perc-9 Task 3: polygonToD + circleToD geometry→SVG-d helpers"
```

---

## Task 4: `utils/sample-thread-color.ts` — median RGB at point

**Files:**
- Create: `src/lib/perception/builders/utils/sample-thread-color.ts`
- Test: `src/__tests__/lib/perception-builders-sample-thread-color.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builders-sample-thread-color.test.ts
import sharp from 'sharp';
import {
  decodeImageToRgba,
  sampleMedianRgb,
  rgbToHex,
} from '@/lib/perception/builders/utils/sample-thread-color';

async function solidPng(rgb: [number, number, number], w = 20, h = 20): Promise<Buffer> {
  // sharp creates a uniform image from raw RGB
  const channels = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    channels[i * 3] = rgb[0];
    channels[i * 3 + 1] = rgb[1];
    channels[i * 3 + 2] = rgb[2];
  }
  return sharp(Buffer.from(channels), { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

describe('builders/utils/sample-thread-color', () => {
  it('decodeImageToRgba returns rgba + dimensions', async () => {
    const png = await solidPng([255, 0, 0], 8, 6);
    const img = await decodeImageToRgba(png);
    expect(img.width).toBe(8);
    expect(img.height).toBe(6);
    expect(img.rgba.length).toBe(8 * 6 * 4);
    // first pixel red
    expect(img.rgba[0]).toBe(255);
    expect(img.rgba[1]).toBe(0);
    expect(img.rgba[2]).toBe(0);
  });

  it('sampleMedianRgb on a uniform image returns that color', async () => {
    const png = await solidPng([100, 150, 200], 20, 20);
    const img = await decodeImageToRgba(png);
    const { r, g, b } = sampleMedianRgb(img, { x: 10, y: 10 }, 2);
    expect([r, g, b]).toEqual([100, 150, 200]);
  });

  it('sampleMedianRgb clamps the patch to image bounds at edges', async () => {
    const png = await solidPng([50, 50, 50], 10, 10);
    const img = await decodeImageToRgba(png);
    // corner sample — patch would extend outside; should still return solid color
    const { r, g, b } = sampleMedianRgb(img, { x: 0, y: 0 }, 2);
    expect([r, g, b]).toEqual([50, 50, 50]);
  });

  it('rgbToHex formats lowercase 6-digit hex', () => {
    expect(rgbToHex({ r: 200, g: 50, b: 79 })).toBe('#c8324f');
    expect(rgbToHex({ r: 0, g: 0, b: 0 })).toBe('#000000');
    expect(rgbToHex({ r: 255, g: 255, b: 255 })).toBe('#ffffff');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builders-sample-thread-color.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `sample-thread-color.ts`**

```ts
// src/lib/perception/builders/utils/sample-thread-color.ts
/**
 * Pixel sampling helpers for thread-color derivation.
 *
 * Median over a 5×5 patch (patchRadius=2). Single-pixel sampling on
 * antialiased edges gives garbage thread colors; the patch median is
 * the cheapest defense and what the spec specifies.
 */

import sharp from 'sharp';
import type { Vec2 } from '../../types/feature-record';

export interface RgbaImage {
  rgba: Buffer;
  width: number;
  height: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export async function decodeImageToRgba(png: Buffer): Promise<RgbaImage> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: data, width: info.width, height: info.height };
}

/**
 * Median RGB over a (2*patchRadius+1)^2 patch centered on `point`.
 * Patch is clamped to image bounds. Alpha is ignored.
 */
export function sampleMedianRgb(image: RgbaImage, point: Vec2, patchRadius = 2): Rgb {
  const { rgba, width, height } = image;
  const cx = Math.max(0, Math.min(width - 1, Math.round(point.x)));
  const cy = Math.max(0, Math.min(height - 1, Math.round(point.y)));
  const x0 = Math.max(0, cx - patchRadius);
  const x1 = Math.min(width - 1, cx + patchRadius);
  const y0 = Math.max(0, cy - patchRadius);
  const y1 = Math.min(height - 1, cy + patchRadius);

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4;
      rs.push(rgba[i]);
      gs.push(rgba[i + 1]);
      bs.push(rgba[i + 2]);
    }
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const hh = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${hh(r)}${hh(g)}${hh(b)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builders-sample-thread-color.test.ts`
Expected: PASS, 4 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/builders/utils/sample-thread-color.ts src/__tests__/lib/perception-builders-sample-thread-color.test.ts
git commit -m "M-perc-9 Task 4: decodeImageToRgba + sampleMedianRgb (5×5 patch) + rgbToHex"
```

---

## Task 5: `utils/svg-emit.ts` — emit SVG with group fill duplication, stitch-order sort

**Files:**
- Create: `src/lib/perception/builders/utils/svg-emit.ts`
- Test: `src/__tests__/lib/perception-builders-svg-emit.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builders-svg-emit.test.ts
import { emitLayeredSvg, type LayerDraft, type PathDraft } from '@/lib/perception/builders/utils/svg-emit';

describe('builders/utils/svg-emit', () => {
  const hoopMm = { widthMm: 100, heightMm: 100 };
  const imageDims = { widthPx: 200, heightPx: 200 };

  it('emits root <svg> with viewBox in px and width/height in mm', () => {
    const { svgXml } = emitLayeredSvg([], imageDims, hoopMm, 'logo');
    expect(svgXml).toContain('viewBox="0 0 200 200"');
    expect(svgXml).toContain('width="100mm"');
    expect(svgXml).toContain('height="100mm"');
    expect(svgXml).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('emits one <g id="..."> per layer with group fill and data-* metadata', () => {
    const layers: LayerDraft[] = [
      {
        id: 'petals_outer',
        threadColor: '#c8324f',
        stitchOrder: 10,
        sourceFeatureIds: ['petal-0'],
        paths: [{ d: 'M0,0 L10,0 Z' } as PathDraft],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'botanical');
    expect(svgXml).toContain('<g id="petals_outer" fill="#c8324f"');
    expect(svgXml).toContain('data-thread-color="#c8324f"');
    expect(svgXml).toContain('data-stitch-order="10"');
  });

  it('duplicates group fill onto every child <path>', () => {
    const layers: LayerDraft[] = [
      {
        id: 'L1',
        threadColor: '#abc123',
        stitchOrder: 10,
        sourceFeatureIds: [],
        paths: [{ d: 'M0,0' }, { d: 'M1,1' }],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    const pathMatches = svgXml.match(/<path[^>]*fill="#abc123"/g);
    expect(pathMatches?.length).toBe(2);
  });

  it('honors stroke when path opts in via strokeOnly=true', () => {
    const layers: LayerDraft[] = [
      {
        id: 'outline',
        threadColor: '#000000',
        stitchOrder: 20,
        sourceFeatureIds: [],
        paths: [{ d: 'M0,0 L10,10', strokeOnly: true }],
      },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'cartoon');
    expect(svgXml).toMatch(/<path[^>]*stroke="#000000"[^>]*fill="none"/);
  });

  it('emits layers in stitchOrder ascending (lower first in document order)', () => {
    const layers: LayerDraft[] = [
      { id: 'top', threadColor: '#fff', stitchOrder: 30, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'bot', threadColor: '#000', stitchOrder: 10, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'mid', threadColor: '#888', stitchOrder: 20, sourceFeatureIds: [], paths: [{ d: 'M' }] },
    ];
    const { svgXml } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    const botIdx = svgXml.indexOf('id="bot"');
    const midIdx = svgXml.indexOf('id="mid"');
    const topIdx = svgXml.indexOf('id="top"');
    expect(botIdx).toBeLessThan(midIdx);
    expect(midIdx).toBeLessThan(topIdx);
  });

  it('returns metadata keyed by layer id with the input fields', () => {
    const layers: LayerDraft[] = [
      {
        id: 'face_outline',
        threadColor: '#222',
        stitchOrder: 20,
        sourceFeatureIds: ['outline-0'],
        paths: [{ d: 'M0,0' }],
      },
    ];
    const { metadata } = emitLayeredSvg(layers, imageDims, hoopMm, 'cartoon');
    expect(metadata.face_outline).toEqual({
      id: 'face_outline',
      threadColor: '#222',
      stitchOrder: 20,
      sourceFeatureIds: ['outline-0'],
    });
  });

  it('skips empty layers (no paths) without emitting a <g>', () => {
    const layers: LayerDraft[] = [
      { id: 'kept', threadColor: '#111', stitchOrder: 10, sourceFeatureIds: [], paths: [{ d: 'M' }] },
      { id: 'skipped', threadColor: '#222', stitchOrder: 20, sourceFeatureIds: [], paths: [] },
    ];
    const { svgXml, metadata } = emitLayeredSvg(layers, imageDims, hoopMm, 'logo');
    expect(svgXml).toContain('id="kept"');
    expect(svgXml).not.toContain('id="skipped"');
    expect(metadata.skipped).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builders-svg-emit.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `svg-emit.ts`**

```ts
// src/lib/perception/builders/utils/svg-emit.ts
/**
 * Emit a LayeredSVG from per-layer drafts. Two invariants:
 *
 *   1. Group fill duplicated onto every child <path>. The existing
 *      stitch-pipeline parser uses flat regex on <path> and does not
 *      resolve <g> attribute inheritance — duplication is the cheapest
 *      way to keep it working without changing the parser.
 *
 *   2. Groups emitted in stitchOrder ascending (lower first). Because
 *      the parser ignores group attributes, document order is the only
 *      stitch-order signal it sees. Sorting here pins the contract.
 */

import type { Category } from '../../types/category';
import type { LayerMetadata, LayeredSVG } from '../types';

export interface PathDraft {
  /** SVG path "d" attribute value. */
  d: string;
  /** If true, this path uses stroke (no fill). Defaults to fill. */
  strokeOnly?: boolean;
  /** Stroke width in user-space units. Ignored when strokeOnly is false. */
  strokeWidth?: number;
}

export interface LayerDraft {
  id: string;
  threadColor: string;
  stitchOrder: number;
  sourceFeatureIds: string[];
  paths: PathDraft[];
}

export interface ImageDims {
  widthPx: number;
  heightPx: number;
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function emitPath(p: PathDraft, color: string): string {
  if (p.strokeOnly) {
    const sw = p.strokeWidth ?? 1;
    return `<path d="${escapeAttr(p.d)}" stroke="${color}" stroke-width="${sw}" fill="none" />`;
  }
  return `<path d="${escapeAttr(p.d)}" fill="${color}" />`;
}

function emitGroup(layer: LayerDraft): string {
  const attrs = [
    `id="${escapeAttr(layer.id)}"`,
    layer.paths[0]?.strokeOnly
      ? `stroke="${layer.threadColor}" fill="none"`
      : `fill="${layer.threadColor}"`,
    `data-thread-color="${layer.threadColor}"`,
    `data-stitch-order="${layer.stitchOrder}"`,
  ];
  const pathsXml = layer.paths.map((p) => emitPath(p, layer.threadColor)).join('\n  ');
  return `<g ${attrs.join(' ')}>\n  ${pathsXml}\n</g>`;
}

export function emitLayeredSvg(
  layers: readonly LayerDraft[],
  imageDims: ImageDims,
  hoopMm: { widthMm: number; heightMm: number },
  category: Category,
): LayeredSVG {
  const nonEmpty = layers.filter((l) => l.paths.length > 0);
  const sorted = [...nonEmpty].sort((a, b) => a.stitchOrder - b.stitchOrder);

  const groupsXml = sorted.map(emitGroup).join('\n');
  const svgXml =
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${imageDims.widthPx} ${imageDims.heightPx}" ` +
    `width="${hoopMm.widthMm}mm" height="${hoopMm.heightMm}mm">\n` +
    `${groupsXml}\n` +
    `</svg>`;

  const metadata: Record<string, LayerMetadata> = {};
  for (const l of sorted) {
    metadata[l.id] = {
      id: l.id,
      threadColor: l.threadColor,
      stitchOrder: l.stitchOrder,
      sourceFeatureIds: l.sourceFeatureIds,
    };
  }

  return { svgXml, metadata, category };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builders-svg-emit.test.ts`
Expected: PASS, 7 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/builders/utils/svg-emit.ts src/__tests__/lib/perception-builders-svg-emit.test.ts
git commit -m "M-perc-9 Task 5: emitLayeredSvg with group-fill duplication + stitchOrder sort"
```

---

## Task 6: `builders/index.ts` — barrel + installBuiltInBuilders

**Files:**
- Create: `src/lib/perception/builders/index.ts`
- Modify: `src/lib/perception/index.ts` (re-exports)

- [ ] **Step 1: Create `builders/index.ts`**

```ts
// src/lib/perception/builders/index.ts
/**
 * Builders barrel + installBuiltInBuilders().
 *
 * `installBuiltInBuilders()` is idempotent — safe to call from any entry
 * point. Tests that need isolation should call clearBuilders() first.
 *
 * NOTE: Tasks 7–11 each register one builder via their own
 * register-on-import side effect. This barrel imports each, which
 * triggers registration.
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

// Builder imports register themselves. Order doesn't matter.
// (Tasks 7-11 add these imports; this file already has the others when
// each builder lands.)

let installed = false;

/**
 * Idempotent install. Calls into each builder module's register-on-call.
 * Currently a no-op stub — populated as Tasks 7-11 land their builders.
 */
export function installBuiltInBuilders(): void {
  if (installed) return;
  installed = true;
  // Tasks 7-11 add registerXxxBuilder() calls here.
}

/** Test-only reset. */
export function _resetBuiltInBuildersForTests(): void {
  installed = false;
  // The registry itself is cleared via clearBuilders() in test setup.
}
```

- [ ] **Step 2: Add to top-level barrel `src/lib/perception/index.ts`**

Append to the file (just before the existing `// ─── Interpreter (M-perc-8) ─────` block):

```ts

// ─── Builders (M-perc-9) ───────────────────────────────────────────────────
export type {
  LayerMetadata,
  LayeredSVG,
  SemanticSVGBuilder,
  SemanticSVGBuilderInput,
} from './builders';
export {
  registerBuilder,
  getBuilder,
  listBuilders,
  listBuilderCategories,
  clearBuilders,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
} from './builders';
```

- [ ] **Step 3: Verify tsc still clean for builders**

Run: `npx tsc --noEmit 2>&1 | grep -E "perception/builders|perception/index" | head -5`
Expected: no output (no errors related to builders or the barrel).

- [ ] **Step 4: Commit**

```
git add src/lib/perception/builders/index.ts src/lib/perception/index.ts
git commit -m "M-perc-9 Task 6: builders barrel + installBuiltInBuilders (stub; builders land in 7-11)"
```

**Checkpoint: Builder infrastructure is in place. Tasks 7–11 land the five built-in builders.**

---

## Task 7: Logo builder

**Why first:** `LogoMarkFeature` already carries `.rgb` per feature — no centroid sampling needed. Simplest builder.

**Files:**
- Create: `src/lib/perception/builders/logo-builder.ts`
- Modify: `src/lib/perception/builders/index.ts` (register on installBuiltInBuilders)
- Test: `src/__tests__/lib/perception-builder-logo.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builder-logo.test.ts
import { LogoBuilder } from '@/lib/perception/builders/logo-builder';
import type { FeatureRecord, InterpretationResult, LogoMarkFeature } from '@/lib/perception';

function logoRecord(): FeatureRecord {
  const marks: LogoMarkFeature[] = [
    {
      kind: 'logo-mark',
      bbox: { x: 0, y: 0, width: 50, height: 50 },
      polygon: { outer: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], holes: [] },
      rgb: [200, 50, 79],
      areaPx: 1875,
    },
    {
      kind: 'logo-mark',
      bbox: { x: 60, y: 0, width: 30, height: 30 },
      polygon: { outer: [{ x: 60, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 30 }], holes: [] },
      rgb: [0, 0, 0],
      areaPx: 450,
    },
  ];
  return {
    schemaVersion: 1,
    category: 'logo',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: marks,
    provenance: { detectorId: 'logo@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true,
  semanticCategory: 'logo',
  featureLabels: [],
  confidence: 0.95,
  rationale: 'ok',
  interpreterId: 'stub@v0',
};

describe('LogoBuilder', () => {
  const builder = new LogoBuilder();

  it('emits one <g id="logo_mark_N"> per LogoMarkFeature', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.svgXml).toContain('id="logo_mark_0"');
    expect(out.svgXml).toContain('id="logo_mark_1"');
  });

  it('uses LogoMarkFeature.rgb as the thread color', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.logo_mark_0.threadColor).toBe('#c8324f');
    expect(out.metadata.logo_mark_1.threadColor).toBe('#000000');
  });

  it('skips non-logo-mark features without throwing', async () => {
    const record = logoRecord();
    record.features.push({ kind: 'eye', side: 'left', bbox: { x: 0, y: 0, width: 1, height: 1 } } as never);
    const out = await builder.build({
      record,
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(Object.keys(out.metadata)).toEqual(['logo_mark_0', 'logo_mark_1']);
  });

  it('emits stitchOrder ascending by feature order (larger marks earlier?)', async () => {
    const out = await builder.build({
      record: logoRecord(),
      interpretation: fakeInterp,
      originalImagePng: Buffer.from(''),
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.logo_mark_0.stitchOrder).toBeLessThan(out.metadata.logo_mark_1.stitchOrder);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builder-logo.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `logo-builder.ts`**

```ts
// src/lib/perception/builders/logo-builder.ts
/**
 * Logo builder. Each LogoMarkFeature becomes one named layer.
 * Thread color comes from LogoMarkFeature.rgb (already populated by the
 * logo detector). No image sampling required.
 */

import type { Feature, FeatureRecord, LogoMarkFeature } from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD } from './utils/polygon-to-d';
import { rgbToHex } from './utils/sample-thread-color';

function isLogoMark(f: Feature): f is LogoMarkFeature {
  return f.kind === 'logo-mark';
}

export class LogoBuilder implements SemanticSVGBuilder {
  readonly category = 'logo' as const;
  readonly id = 'logo@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const marks = record.features.filter(isLogoMark);
    const layers: LayerDraft[] = marks.map((m, i) => ({
      id: `logo_mark_${i}`,
      threadColor: rgbToHex({ r: m.rgb[0], g: m.rgb[1], b: m.rgb[2] }),
      stitchOrder: 10 + i * 10, // 10, 20, 30, ...
      sourceFeatureIds: [`logo-mark-${i}`],
      paths: [{ d: polygonToD(m.polygon) }],
    }));
    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'logo',
    );
  }
}

let registered = false;
export function registerLogoBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new LogoBuilder());
  registered = true;
}

export function _resetLogoBuilderRegistration(): void {
  registered = false;
}
```

- [ ] **Step 4: Wire registration into `builders/index.ts`**

Update the `installBuiltInBuilders` function:

```ts
import { registerLogoBuilder, _resetLogoBuilderRegistration } from './logo-builder';

export function installBuiltInBuilders(): void {
  if (installed) return;
  installed = true;
  registerLogoBuilder(registerBuilder);
}

export function _resetBuiltInBuildersForTests(): void {
  installed = false;
  _resetLogoBuilderRegistration();
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builder-logo.test.ts`
Expected: PASS, 4 assertions.

- [ ] **Step 6: Commit**

```
git add src/lib/perception/builders/logo-builder.ts src/lib/perception/builders/index.ts src/__tests__/lib/perception-builder-logo.test.ts
git commit -m "M-perc-9 Task 7: LogoBuilder — one layer per LogoMarkFeature.rgb"
```

---

## Task 8: Cartoon builder

**Files:**
- Create: `src/lib/perception/builders/cartoon-builder.ts`
- Modify: `src/lib/perception/builders/index.ts` (register)
- Test: `src/__tests__/lib/perception-builder-cartoon.test.ts`

**Layer mapping (from spec):**
- `face_outline` ← `OutlineFeature` (stroke, black)
- `eye_whites` ← `EyeFeature.sclera` polygons (fill, white)
- `pupils` ← `EyeFeature.pupil` circles (fill, black)
- `eyebrows` ← `EyebrowFeature.polyline` (stroke, black)
- `mouth` ← `MouthFeature.polyline` (stroke, dark red `#8b1a1a`)

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builder-cartoon.test.ts
import { CartoonBuilder } from '@/lib/perception/builders/cartoon-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

function cartoonRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'cartoon',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: [
      { kind: 'outline', polygon: { outer: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 100 }], holes: [] } } as never,
      { kind: 'eye', side: 'left', bbox: { x: 30, y: 40, width: 10, height: 8 }, sclera: { outer: [{ x: 30, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 48 }], holes: [] }, pupil: { cx: 35, cy: 44, r: 2 } } as never,
      { kind: 'eye', side: 'right', bbox: { x: 60, y: 40, width: 10, height: 8 }, sclera: { outer: [{ x: 60, y: 40 }, { x: 70, y: 40 }, { x: 70, y: 48 }], holes: [] }, pupil: { cx: 65, cy: 44, r: 2 } } as never,
      { kind: 'eyebrow', side: 'left', polyline: [{ x: 28, y: 35 }, { x: 42, y: 33 }] } as never,
      { kind: 'mouth', polyline: [{ x: 40, y: 70 }, { x: 60, y: 70 }], expression: 'smile' } as never,
    ],
    provenance: { detectorId: 'cartoon@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'cartoon', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('CartoonBuilder', () => {
  const builder = new CartoonBuilder();
  const input = {
    record: cartoonRecord(),
    interpretation: fakeInterp,
    originalImagePng: Buffer.from(''),
    hoopMm: { widthMm: 100, heightMm: 100 },
  };

  it('emits layers: face_outline, eye_whites, pupils, eyebrows, mouth', async () => {
    const out = await builder.build(input);
    expect(Object.keys(out.metadata).sort()).toEqual(
      ['eye_whites', 'eyebrows', 'face_outline', 'mouth', 'pupils'],
    );
  });

  it('face_outline uses stroke (not fill) with black thread', async () => {
    const out = await builder.build(input);
    expect(out.metadata.face_outline.threadColor).toBe('#000000');
    expect(out.svgXml).toMatch(/<g id="face_outline"[^>]*stroke="#000000"[^>]*fill="none"/);
  });

  it('pupils are emitted as filled circles via circleToD', async () => {
    const out = await builder.build(input);
    expect(out.metadata.pupils.threadColor).toBe('#000000');
    // both pupils
    expect(out.metadata.pupils.sourceFeatureIds.length).toBe(2);
  });

  it('mouth uses dark-red stroke', async () => {
    const out = await builder.build(input);
    expect(out.metadata.mouth.threadColor).toBe('#8b1a1a');
  });

  it('skips a missing layer cleanly (e.g., no eyebrows)', async () => {
    const record = cartoonRecord();
    record.features = record.features.filter((f) => f.kind !== 'eyebrow');
    const out = await builder.build({ ...input, record });
    expect(out.metadata.eyebrows).toBeUndefined();
    expect(out.svgXml).not.toContain('id="eyebrows"');
  });

  it('emits stitchOrder ascending: fills before outlines', async () => {
    const out = await builder.build(input);
    expect(out.metadata.eye_whites.stitchOrder).toBeLessThan(out.metadata.face_outline.stitchOrder);
    expect(out.metadata.pupils.stitchOrder).toBeGreaterThan(out.metadata.eye_whites.stitchOrder);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builder-cartoon.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `cartoon-builder.ts`**

```ts
// src/lib/perception/builders/cartoon-builder.ts
import type {
  Feature,
  FeatureRecord,
  OutlineFeature,
  EyeFeature,
  EyebrowFeature,
  MouthFeature,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft, type PathDraft } from './utils/svg-emit';
import { polygonToD, ringToD, circleToD } from './utils/polygon-to-d';

const COLOR_OUTLINE = '#000000';
const COLOR_WHITE = '#ffffff';
const COLOR_PUPIL = '#000000';
const COLOR_BROW = '#000000';
const COLOR_MOUTH = '#8b1a1a';

export class CartoonBuilder implements SemanticSVGBuilder {
  readonly category = 'cartoon' as const;
  readonly id = 'cartoon@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const layers: LayerDraft[] = [];

    const outlines = record.features.filter((f): f is OutlineFeature => f.kind === 'outline');
    if (outlines.length > 0) {
      layers.push({
        id: 'face_outline',
        threadColor: COLOR_OUTLINE,
        stitchOrder: 50,
        sourceFeatureIds: outlines.map((_, i) => `outline-${i}`),
        paths: outlines.map((o) => ({ d: polygonToD(o.polygon), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const eyes = record.features.filter((f): f is EyeFeature => f.kind === 'eye');
    const eyeWhitesPaths: PathDraft[] = [];
    const pupilPaths: PathDraft[] = [];
    const eyeIds: string[] = [];
    const pupilIds: string[] = [];
    eyes.forEach((e, i) => {
      eyeIds.push(`eye-${i}`);
      if (e.sclera) eyeWhitesPaths.push({ d: polygonToD(e.sclera) });
      if (e.pupil) {
        pupilPaths.push({ d: circleToD(e.pupil) });
        pupilIds.push(`pupil-${i}`);
      }
    });
    if (eyeWhitesPaths.length > 0) {
      layers.push({
        id: 'eye_whites',
        threadColor: COLOR_WHITE,
        stitchOrder: 10,
        sourceFeatureIds: eyeIds,
        paths: eyeWhitesPaths,
      });
    }
    if (pupilPaths.length > 0) {
      layers.push({
        id: 'pupils',
        threadColor: COLOR_PUPIL,
        stitchOrder: 20,
        sourceFeatureIds: pupilIds,
        paths: pupilPaths,
      });
    }

    const brows = record.features.filter((f): f is EyebrowFeature => f.kind === 'eyebrow');
    if (brows.length > 0) {
      layers.push({
        id: 'eyebrows',
        threadColor: COLOR_BROW,
        stitchOrder: 40,
        sourceFeatureIds: brows.map((_, i) => `eyebrow-${i}`),
        paths: brows.map((b) => ({ d: ringToD(b.polyline), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const mouths = record.features.filter((f): f is MouthFeature => f.kind === 'mouth');
    if (mouths.length > 0) {
      layers.push({
        id: 'mouth',
        threadColor: COLOR_MOUTH,
        stitchOrder: 30,
        sourceFeatureIds: mouths.map((_, i) => `mouth-${i}`),
        paths: mouths.map((m) => ({ d: ringToD(m.polyline), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'cartoon',
    );
  }
}

let registered = false;
export function registerCartoonBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new CartoonBuilder());
  registered = true;
}

export function _resetCartoonBuilderRegistration(): void {
  registered = false;
}
```

- [ ] **Step 4: Wire registration into `builders/index.ts`**

Append the import and update the install function:

```ts
import { registerCartoonBuilder, _resetCartoonBuilderRegistration } from './cartoon-builder';

export function installBuiltInBuilders(): void {
  if (installed) return;
  installed = true;
  registerLogoBuilder(registerBuilder);
  registerCartoonBuilder(registerBuilder);
}

export function _resetBuiltInBuildersForTests(): void {
  installed = false;
  _resetLogoBuilderRegistration();
  _resetCartoonBuilderRegistration();
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-builder-cartoon.test.ts`
Expected: PASS, 6 assertions.

- [ ] **Step 6: Commit**

```
git add src/lib/perception/builders/cartoon-builder.ts src/lib/perception/builders/index.ts src/__tests__/lib/perception-builder-cartoon.test.ts
git commit -m "M-perc-9 Task 8: CartoonBuilder — face_outline/eye_whites/pupils/eyebrows/mouth"
```

---

## Task 9: Architecture builder

**Files:**
- Create: `src/lib/perception/builders/architecture-builder.ts`
- Modify: `src/lib/perception/builders/index.ts`
- Test: `src/__tests__/lib/perception-builder-architecture.test.ts`

**Layer mapping:**
- `spires_{n}` ← each `SpireFeature` (stroke, black)
- `base_outline` ← `RooflineFeature` (stroke, black)
- `columns` ← `ColumnFeature` (stroke, black)

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builder-architecture.test.ts
import { ArchitectureBuilder } from '@/lib/perception/builders/architecture-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

function archRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'architecture',
    imageMeta: { widthPx: 400, heightPx: 300 },
    features: [
      { kind: 'spire', baseline: { x: 100, y: 200 }, apex: { x: 100, y: 50 } } as never,
      { kind: 'spire', baseline: { x: 300, y: 200 }, apex: { x: 300, y: 50 } } as never,
      { kind: 'column', bbox: { x: 150, y: 100, width: 10, height: 100 }, verticality: 0.95 } as never,
      { kind: 'roofline', polyline: [{ x: 50, y: 100 }, { x: 200, y: 80 }, { x: 350, y: 100 }] } as never,
    ],
    provenance: { detectorId: 'arch@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'architecture', featureLabels: [],
  confidence: 0.95, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('ArchitectureBuilder', () => {
  const builder = new ArchitectureBuilder();
  const input = {
    record: archRecord(),
    interpretation: fakeInterp,
    originalImagePng: Buffer.from(''),
    hoopMm: { widthMm: 200, heightMm: 150 },
  };

  it('emits one spire layer per SpireFeature', async () => {
    const out = await builder.build(input);
    expect(out.metadata.spires_0).toBeDefined();
    expect(out.metadata.spires_1).toBeDefined();
  });

  it('emits base_outline from RooflineFeature', async () => {
    const out = await builder.build(input);
    expect(out.metadata.base_outline).toBeDefined();
    expect(out.metadata.base_outline.threadColor).toBe('#000000');
  });

  it('emits columns layer from ColumnFeature bboxes', async () => {
    const out = await builder.build(input);
    expect(out.metadata.columns).toBeDefined();
  });

  it('handles missing rooflines/columns/spires cleanly', async () => {
    const record = archRecord();
    record.features = record.features.filter((f) => f.kind === 'spire');
    const out = await builder.build({ ...input, record });
    expect(out.metadata.spires_0).toBeDefined();
    expect(out.metadata.base_outline).toBeUndefined();
    expect(out.metadata.columns).toBeUndefined();
  });

  it('all layers use stroke (architecture is monochrome line art)', async () => {
    const out = await builder.build(input);
    for (const id of Object.keys(out.metadata)) {
      expect(out.svgXml).toMatch(new RegExp(`<g id="${id}"[^>]*fill="none"`));
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builder-architecture.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `architecture-builder.ts`**

```ts
// src/lib/perception/builders/architecture-builder.ts
import type {
  Feature,
  FeatureRecord,
  SpireFeature,
  ColumnFeature,
  RooflineFeature,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { ringToD } from './utils/polygon-to-d';

const COLOR_BLACK = '#000000';

function spireToD(s: SpireFeature): string {
  return ringToD([s.baseline, s.apex]);
}

function columnToD(c: ColumnFeature): string {
  const { x, y, width, height } = c.bbox;
  return ringToD([
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]);
}

export class ArchitectureBuilder implements SemanticSVGBuilder {
  readonly category = 'architecture' as const;
  readonly id = 'architecture@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const layers: LayerDraft[] = [];

    const spires = record.features.filter((f): f is SpireFeature => f.kind === 'spire');
    spires.forEach((s, i) => {
      layers.push({
        id: `spires_${i}`,
        threadColor: COLOR_BLACK,
        stitchOrder: 30 + i,
        sourceFeatureIds: [`spire-${i}`],
        paths: [{ d: spireToD(s), strokeOnly: true, strokeWidth: 1 }],
      });
    });

    const columns = record.features.filter((f): f is ColumnFeature => f.kind === 'column');
    if (columns.length > 0) {
      layers.push({
        id: 'columns',
        threadColor: COLOR_BLACK,
        stitchOrder: 20,
        sourceFeatureIds: columns.map((_, i) => `column-${i}`),
        paths: columns.map((c) => ({ d: columnToD(c), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const rooflines = record.features.filter((f): f is RooflineFeature => f.kind === 'roofline');
    if (rooflines.length > 0) {
      layers.push({
        id: 'base_outline',
        threadColor: COLOR_BLACK,
        stitchOrder: 10,
        sourceFeatureIds: rooflines.map((_, i) => `roofline-${i}`),
        paths: rooflines.map((r) => ({ d: ringToD(r.polyline), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'architecture',
    );
  }
}

let registered = false;
export function registerArchitectureBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new ArchitectureBuilder());
  registered = true;
}

export function _resetArchitectureBuilderRegistration(): void {
  registered = false;
}
```

- [ ] **Step 4: Wire into `builders/index.ts`**

Add to the imports:
```ts
import { registerArchitectureBuilder, _resetArchitectureBuilderRegistration } from './architecture-builder';
```

In `installBuiltInBuilders`, add the registration call (after the existing logo + cartoon ones):
```ts
registerArchitectureBuilder(registerBuilder);
```

In `_resetBuiltInBuildersForTests`, add the reset call:
```ts
_resetArchitectureBuilderRegistration();
```

- [ ] **Step 5: Run test + commit**

```
npx jest src/__tests__/lib/perception-builder-architecture.test.ts
git add src/lib/perception/builders/architecture-builder.ts src/lib/perception/builders/index.ts src/__tests__/lib/perception-builder-architecture.test.ts
git commit -m "M-perc-9 Task 9: ArchitectureBuilder — base_outline + columns + spires_n"
```

Expected: PASS, 5 assertions.

---

## Task 10: Botanical builder (centroid sampling for thread colors)

**Files:**
- Create: `src/lib/perception/builders/botanical-builder.ts`
- Modify: `src/lib/perception/builders/index.ts`
- Test: `src/__tests__/lib/perception-builder-botanical.test.ts`

**Layer mapping:**
- `petals_outer` ← each `PetalFeature` (fill, sampled at polygon centroid)
- `leaves` ← each `LeafFeature` (fill, sampled at polygon centroid)
- `stem` ← `StemFeature` polylines (stroke, sampled at midpoint)
- `center` ← `FlowerCenterFeature` (fill, sampled at circle center)

**Thread color source:** Centroid sampling on `originalImagePng` (5×5 patch median).

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builder-botanical.test.ts
import sharp from 'sharp';
import { BotanicalBuilder } from '@/lib/perception/builders/botanical-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

async function imageWithPetalsAndCenter(): Promise<Buffer> {
  // 200x200 RGB image: pink in upper region, yellow in center, green stem area.
  const w = 200, h = 200;
  const buf = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      // pink petal zone (top): y<80
      // yellow center: 80<=y<120 && 80<=x<120
      // green stem: y>=120 && 95<=x<105
      // else white background
      if (y < 80) {
        buf[i] = 200; buf[i + 1] = 80; buf[i + 2] = 130;     // pink
      } else if (y >= 80 && y < 120 && x >= 80 && x < 120) {
        buf[i] = 250; buf[i + 1] = 220; buf[i + 2] = 50;     // yellow
      } else if (y >= 120 && x >= 95 && x < 105) {
        buf[i] = 50; buf[i + 1] = 160; buf[i + 2] = 60;      // green
      } else {
        buf[i] = 250; buf[i + 1] = 250; buf[i + 2] = 250;    // ~white
      }
    }
  }
  return sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

function botRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'botanical',
    imageMeta: { widthPx: 200, heightPx: 200 },
    features: [
      // petal in pink zone — centroid around (100, 40)
      { kind: 'petal', polygon: { outer: [{ x: 80, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 60 }, { x: 80, y: 60 }], holes: [] } } as never,
      // flower center — circle in yellow zone
      { kind: 'flower-center', circle: { cx: 100, cy: 100, r: 10 } } as never,
      // stem — polyline in green stripe
      { kind: 'stem', polyline: [{ x: 100, y: 130 }, { x: 100, y: 180 }] } as never,
    ],
    provenance: { detectorId: 'botanical@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

const fakeInterp: InterpretationResult = {
  accepted: true, semanticCategory: 'botanical', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('BotanicalBuilder', () => {
  const builder = new BotanicalBuilder();

  it('emits petals_outer, center, stem layers from features present', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.metadata.petals_outer).toBeDefined();
    expect(out.metadata.center).toBeDefined();
    expect(out.metadata.stem).toBeDefined();
  });

  it('samples petal centroid → pink-ish thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    // pink was (200, 80, 130) → #c85082
    expect(out.metadata.petals_outer.threadColor).toBe('#c85082');
  });

  it('samples flower-center → yellow thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    // yellow was (250, 220, 50) → #fadc32
    expect(out.metadata.center.threadColor).toBe('#fadc32');
  });

  it('samples stem midpoint → green thread color', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    // green was (50, 160, 60) → #32a03c
    expect(out.metadata.stem.threadColor).toBe('#32a03c');
  });

  it('stem layer uses stroke, petals layer uses fill', async () => {
    const png = await imageWithPetalsAndCenter();
    const out = await builder.build({
      record: botRecord(),
      interpretation: fakeInterp,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 100 },
    });
    expect(out.svgXml).toMatch(/<g id="stem"[^>]*stroke="#32a03c"[^>]*fill="none"/);
    expect(out.svgXml).toMatch(/<g id="petals_outer"[^>]*fill="#c85082"/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builder-botanical.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `botanical-builder.ts`**

```ts
// src/lib/perception/builders/botanical-builder.ts
/**
 * Botanical builder. Thread colors come from centroid-pixel sampling
 * on the original image (median over 5×5 patch). `record.colorRegions`
 * is NOT populated by the current botanical detector — centroid sampling
 * is the universal fallback and primary source.
 */

import type {
  Feature,
  FeatureRecord,
  PetalFeature,
  LeafFeature,
  StemFeature,
  FlowerCenterFeature,
  Vec2,
  Ring,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import { emitLayeredSvg, type LayerDraft, type PathDraft } from './utils/svg-emit';
import { polygonToD, ringToD, circleToD } from './utils/polygon-to-d';
import { decodeImageToRgba, sampleMedianRgb, rgbToHex, type RgbaImage } from './utils/sample-thread-color';

function centroidOfRing(r: Ring): Vec2 {
  if (r.length === 0) return { x: 0, y: 0 };
  let sx = 0, sy = 0;
  for (const p of r) { sx += p.x; sy += p.y; }
  return { x: sx / r.length, y: sy / r.length };
}

function midpoint(line: Vec2[]): Vec2 {
  if (line.length === 0) return { x: 0, y: 0 };
  if (line.length === 1) return line[0];
  return { x: (line[0].x + line[line.length - 1].x) / 2, y: (line[0].y + line[line.length - 1].y) / 2 };
}

function colorAt(image: RgbaImage, p: Vec2): string {
  return rgbToHex(sampleMedianRgb(image, p, 2));
}

export class BotanicalBuilder implements SemanticSVGBuilder {
  readonly category = 'botanical' as const;
  readonly id = 'botanical@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record } = input;
    const image = await decodeImageToRgba(input.originalImagePng);
    const layers: LayerDraft[] = [];

    const petals = record.features.filter((f): f is PetalFeature => f.kind === 'petal');
    if (petals.length > 0) {
      const sampleColor = colorAt(image, centroidOfRing(petals[0].polygon.outer));
      layers.push({
        id: 'petals_outer',
        threadColor: sampleColor,
        stitchOrder: 10,
        sourceFeatureIds: petals.map((_, i) => `petal-${i}`),
        paths: petals.map((p) => ({ d: polygonToD(p.polygon) })),
      });
    }

    const leaves = record.features.filter((f): f is LeafFeature => f.kind === 'leaf');
    if (leaves.length > 0) {
      const sampleColor = colorAt(image, centroidOfRing(leaves[0].polygon.outer));
      layers.push({
        id: 'leaves',
        threadColor: sampleColor,
        stitchOrder: 15,
        sourceFeatureIds: leaves.map((_, i) => `leaf-${i}`),
        paths: leaves.map((l) => ({ d: polygonToD(l.polygon) })),
      });
    }

    const centers = record.features.filter((f): f is FlowerCenterFeature => f.kind === 'flower-center');
    if (centers.length > 0) {
      const c = centers[0];
      const samplePoint = c.polygon ? centroidOfRing(c.polygon.outer) : { x: c.circle.cx, y: c.circle.cy };
      layers.push({
        id: 'center',
        threadColor: colorAt(image, samplePoint),
        stitchOrder: 20,
        sourceFeatureIds: centers.map((_, i) => `flower-center-${i}`),
        paths: centers.map((cc) => ({
          d: cc.polygon ? polygonToD(cc.polygon) : circleToD(cc.circle),
        })),
      });
    }

    const stems = record.features.filter((f): f is StemFeature => f.kind === 'stem');
    if (stems.length > 0) {
      const sampleColor = colorAt(image, midpoint(stems[0].polyline));
      layers.push({
        id: 'stem',
        threadColor: sampleColor,
        stitchOrder: 5,
        sourceFeatureIds: stems.map((_, i) => `stem-${i}`),
        paths: stems.map((s) => ({ d: ringToD(s.polyline), strokeOnly: true, strokeWidth: 2 })),
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'botanical',
    );
  }
}

let registered = false;
export function registerBotanicalBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new BotanicalBuilder());
  registered = true;
}

export function _resetBotanicalBuilderRegistration(): void {
  registered = false;
}
```

- [ ] **Step 4: Wire into `builders/index.ts`**

Add to the imports:
```ts
import { registerBotanicalBuilder, _resetBotanicalBuilderRegistration } from './botanical-builder';
```

In `installBuiltInBuilders`, add:
```ts
registerBotanicalBuilder(registerBuilder);
```

In `_resetBuiltInBuildersForTests`, add:
```ts
_resetBotanicalBuilderRegistration();
```

- [ ] **Step 5: Run test + commit**

```
npx jest src/__tests__/lib/perception-builder-botanical.test.ts
git add src/lib/perception/builders/botanical-builder.ts src/lib/perception/builders/index.ts src/__tests__/lib/perception-builder-botanical.test.ts
git commit -m "M-perc-9 Task 10: BotanicalBuilder — centroid sampling for petals/leaves/center/stem"
```

Expected: PASS, 5 assertions.

---

## Task 11: Figure builder (with LLM label substitution)

**Files:**
- Create: `src/lib/perception/builders/figure-builder.ts`
- Modify: `src/lib/perception/builders/index.ts`
- Test: `src/__tests__/lib/perception-builder-figure.test.ts`

**Layer mapping:**
- `body_outline` ← `SilhouetteFeature` polygon (stroke, sampled at silhouette centroid)
- `fill_axis` ← `SkeletonFeature` polylines (stroke, sampled at body centroid)
- `detail_{name}` ← each `SubFeature`, where `{name}` is the LLM-substituted label when `interpretation.featureLabels[i].confidence ≥ 0.6`, otherwise the detector's `SubFeature.name`.

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-builder-figure.test.ts
import sharp from 'sharp';
import { FigureBuilder } from '@/lib/perception/builders/figure-builder';
import type { FeatureRecord, InterpretationResult } from '@/lib/perception';

async function goldFigureImage(): Promise<Buffer> {
  const w = 200, h = 300;
  const buf = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    buf[i * 3] = 218; buf[i * 3 + 1] = 165; buf[i * 3 + 2] = 32; // goldenrod-ish
  }
  return sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

function figureRecord(): FeatureRecord {
  return {
    schemaVersion: 1,
    category: 'figure',
    imageMeta: { widthPx: 200, heightPx: 300 },
    features: [
      { kind: 'silhouette', polygon: { outer: [{ x: 80, y: 50 }, { x: 120, y: 50 }, { x: 120, y: 250 }, { x: 80, y: 250 }], holes: [] } } as never,
      { kind: 'skeleton', polylines: [[{ x: 100, y: 60 }, { x: 100, y: 240 }]] } as never,
      { kind: 'sub-feature', name: 'left-extreme', geom: { kind: 'point', point: { x: 80, y: 100 } } } as never,
      { kind: 'sub-feature', name: 'right-extreme', geom: { kind: 'point', point: { x: 120, y: 100 } } } as never,
    ],
    provenance: { detectorId: 'figure@x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.8, warnings: [] },
  };
}

const fakeInterpNoLabels: InterpretationResult = {
  accepted: true, semanticCategory: 'figure', featureLabels: [],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

const fakeInterpWithLabels: InterpretationResult = {
  accepted: true, semanticCategory: 'figure',
  featureLabels: [
    { featureId: 'sub-feature-0', label: 'trumpet', confidence: 0.85 },
    { featureId: 'sub-feature-1', label: 'raised-arm', confidence: 0.40 }, // below threshold
  ],
  confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
};

describe('FigureBuilder', () => {
  const builder = new FigureBuilder();

  it('emits body_outline + fill_axis + detail layers', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata.body_outline).toBeDefined();
    expect(out.metadata.fill_axis).toBeDefined();
    expect(out.metadata['detail_left-extreme']).toBeDefined();
    expect(out.metadata['detail_right-extreme']).toBeDefined();
  });

  it('without labels, uses SubFeature.name verbatim (left-extreme, right-extreme)', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    expect(out.metadata['detail_left-extreme']).toBeDefined();
    expect(out.metadata.detail_trumpet).toBeUndefined();
  });

  it('with high-confidence LLM label, substitutes into SubFeature name', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpWithLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    // sub-feature-0 was labeled 'trumpet' at 0.85 → substituted
    expect(out.metadata.detail_trumpet).toBeDefined();
    // sub-feature-1 was labeled 'raised-arm' at 0.40 → BELOW threshold; falls back to detector name
    expect(out.metadata['detail_right-extreme']).toBeDefined();
    expect(out.metadata['detail_raised-arm']).toBeUndefined();
  });

  it('thread color comes from centroid sampling of the silhouette', async () => {
    const png = await goldFigureImage();
    const out = await builder.build({
      record: figureRecord(),
      interpretation: fakeInterpNoLabels,
      originalImagePng: png,
      hoopMm: { widthMm: 100, heightMm: 150 },
    });
    // image is solid #daa520 (218,165,32)
    expect(out.metadata.body_outline.threadColor).toBe('#daa520');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-builder-figure.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `figure-builder.ts`**

```ts
// src/lib/perception/builders/figure-builder.ts
/**
 * Figure / statue builder. Thread color from centroid sampling.
 *
 * LLM label substitution: when interpretation.featureLabels contains a
 * label for a SubFeature (by featureId = "sub-feature-<index>") with
 * confidence ≥ 0.6, the SubFeature's name in the layer id is replaced
 * by the LLM label. Lower-confidence labels and unmatched SubFeatures
 * fall back to the detector's SubFeature.name.
 *
 * This is the ONLY place in Phase 3 where interpretation.featureLabels
 * is consumed — see spec § "Label consumption scope".
 */

import type {
  Feature,
  FeatureRecord,
  SilhouetteFeature,
  SkeletonFeature,
  SubFeature,
  GeomShape,
  Vec2,
  Ring,
} from '../types/feature-record';
import type { SemanticSVGBuilder, SemanticSVGBuilderInput, LayeredSVG } from './types';
import type { FeatureLabel } from '../interpreter/types';
import { emitLayeredSvg, type LayerDraft } from './utils/svg-emit';
import { polygonToD, ringToD, circleToD } from './utils/polygon-to-d';
import { decodeImageToRgba, sampleMedianRgb, rgbToHex } from './utils/sample-thread-color';

const LABEL_CONFIDENCE_THRESHOLD = 0.6;

function centroidOfRing(r: Ring): Vec2 {
  if (r.length === 0) return { x: 0, y: 0 };
  let sx = 0, sy = 0;
  for (const p of r) { sx += p.x; sy += p.y; }
  return { x: sx / r.length, y: sy / r.length };
}

function geomToD(g: GeomShape): string {
  switch (g.kind) {
    case 'point':    return `M${g.point.x},${g.point.y} L${g.point.x + 1},${g.point.y + 1} Z`;
    case 'bbox': {
      const { x, y, width, height } = g.bbox;
      return ringToD([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]);
    }
    case 'polyline': return ringToD(g.polyline);
    case 'polygon':  return polygonToD(g.polygon);
    case 'circle':   return circleToD(g.circle);
  }
}

/** Build a featureId → label map keyed exactly as deriveFeatureIds emits. */
function buildLabelMap(featureLabels: FeatureLabel[]): Map<string, FeatureLabel> {
  const m = new Map<string, FeatureLabel>();
  for (const lbl of featureLabels) m.set(lbl.featureId, lbl);
  return m;
}

/** Sanitize an LLM-provided label so it's safe to use as an SVG id suffix. */
function sanitizeLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/(^-|-$)/g, '');
}

export class FigureBuilder implements SemanticSVGBuilder {
  readonly category = 'figure' as const;
  readonly id = 'figure@v1';

  async build(input: SemanticSVGBuilderInput): Promise<LayeredSVG> {
    const { record, interpretation } = input;
    const image = await decodeImageToRgba(input.originalImagePng);
    const labels = buildLabelMap(interpretation.featureLabels);
    const layers: LayerDraft[] = [];

    const sils = record.features.filter((f): f is SilhouetteFeature => f.kind === 'silhouette');
    if (sils.length > 0) {
      const c = centroidOfRing(sils[0].polygon.outer);
      const color = rgbToHex(sampleMedianRgb(image, c, 2));
      layers.push({
        id: 'body_outline',
        threadColor: color,
        stitchOrder: 30,
        sourceFeatureIds: sils.map((_, i) => `silhouette-${i}`),
        paths: sils.map((s) => ({ d: polygonToD(s.polygon), strokeOnly: true, strokeWidth: 1 })),
      });
    }

    const skels = record.features.filter((f): f is SkeletonFeature => f.kind === 'skeleton');
    if (skels.length > 0) {
      // Sample at the body centroid if we have one; otherwise at the midpoint of the first polyline.
      const samplePoint =
        sils.length > 0
          ? centroidOfRing(sils[0].polygon.outer)
          : skels[0].polylines[0]?.[Math.floor((skels[0].polylines[0]?.length ?? 0) / 2)] ?? { x: 0, y: 0 };
      const color = rgbToHex(sampleMedianRgb(image, samplePoint, 2));
      layers.push({
        id: 'fill_axis',
        threadColor: color,
        stitchOrder: 10,
        sourceFeatureIds: skels.map((_, i) => `skeleton-${i}`),
        paths: skels.flatMap((s) => s.polylines.map((p) => ({ d: ringToD(p), strokeOnly: true, strokeWidth: 1 }))),
      });
    }

    // SubFeatures — name substitution from LLM labels.
    let subIndex = 0;
    const subs = record.features.filter((f): f is SubFeature => f.kind === 'sub-feature');
    for (const sub of subs) {
      const featureId = `sub-feature-${subIndex}`;
      subIndex += 1;
      const lbl = labels.get(featureId);
      const useLabel = lbl && lbl.confidence >= LABEL_CONFIDENCE_THRESHOLD ? sanitizeLabel(lbl.label) : sanitizeLabel(sub.name);
      // Sample at a representative point of the sub-feature.
      const samplePoint = geomPoint(sub.geom);
      const color = rgbToHex(sampleMedianRgb(image, samplePoint, 2));
      layers.push({
        id: `detail_${useLabel}`,
        threadColor: color,
        stitchOrder: 40,
        sourceFeatureIds: [featureId],
        paths: [{ d: geomToD(sub.geom), strokeOnly: true, strokeWidth: 1 }],
      });
    }

    return emitLayeredSvg(
      layers,
      { widthPx: record.imageMeta.widthPx, heightPx: record.imageMeta.heightPx },
      input.hoopMm,
      'figure',
    );
  }
}

function geomPoint(g: GeomShape): Vec2 {
  switch (g.kind) {
    case 'point':    return g.point;
    case 'bbox':     return { x: g.bbox.x + g.bbox.width / 2, y: g.bbox.y + g.bbox.height / 2 };
    case 'polyline': return g.polyline[Math.floor(g.polyline.length / 2)] ?? { x: 0, y: 0 };
    case 'polygon':  return centroidOfRing(g.polygon.outer);
    case 'circle':   return { x: g.circle.cx, y: g.circle.cy };
  }
}

let registered = false;
export function registerFigureBuilder(register: (b: SemanticSVGBuilder) => void): void {
  if (registered) return;
  register(new FigureBuilder());
  registered = true;
}

export function _resetFigureBuilderRegistration(): void {
  registered = false;
}
```

- [ ] **Step 4: Wire into `builders/index.ts`**

Add to the imports:
```ts
import { registerFigureBuilder, _resetFigureBuilderRegistration } from './figure-builder';
```

In `installBuiltInBuilders`, add:
```ts
registerFigureBuilder(registerBuilder);
```

In `_resetBuiltInBuildersForTests`, add:
```ts
_resetFigureBuilderRegistration();
```

- [ ] **Step 5: Run test + commit**

```
npx jest src/__tests__/lib/perception-builder-figure.test.ts
git add src/lib/perception/builders/figure-builder.ts src/lib/perception/builders/index.ts src/__tests__/lib/perception-builder-figure.test.ts
git commit -m "M-perc-9 Task 11: FigureBuilder — body_outline + fill_axis + detail_{label} (LLM label substitution)"
```

Expected: PASS, 4 assertions.

---

## Task 12: `bridge.ts` — buildLayeredSvg + runPerceptionToStitchPlan

**Files:**
- Create: `src/lib/perception/bridge.ts`
- Modify: `src/lib/perception/index.ts` (re-exports)
- Test: `src/__tests__/lib/perception-bridge.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-bridge.test.ts
import { buildLayeredSvg } from '@/lib/perception/bridge';
import {
  clearBuilders,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
  registerBuilder,
  type FeatureRecord,
  type ValidationResult,
  type ClassificationCandidate,
  type InterpretationResult,
  type SemanticSVGBuilder,
} from '@/lib/perception';

function makeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: `${category}@x`, cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.6, warnings: [] },
  };
}

function makeValidation(category: string): ValidationResult {
  return { category, ok: true, ruleId: `${category}.x`, issues: [] };
}

function makeInterp(semanticCategory: string): InterpretationResult {
  return {
    accepted: true,
    semanticCategory,
    featureLabels: [],
    confidence: 0.9,
    rationale: 'stub',
    interpreterId: 'stub@v0',
  };
}

function fakeBuilder(category: string): SemanticSVGBuilder {
  return {
    category,
    id: `${category}@fake`,
    build: async () => ({
      svgXml: `<svg><g id="${category}_layer" fill="#000"><path d="M" fill="#000"/></g></svg>`,
      metadata: {
        [`${category}_layer`]: {
          id: `${category}_layer`,
          threadColor: '#000',
          stitchOrder: 10,
          sourceFeatureIds: [],
        },
      },
      category,
    }),
  };
}

describe('bridge.buildLayeredSvg', () => {
  beforeEach(() => {
    clearBuilders();
    _resetBuiltInBuildersForTests();
  });

  it('routes on interpretation.semanticCategory (not featureRecord.category)', async () => {
    // detector picked cartoon, but interpreter redirected to botanical.
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    registerBuilder(fakeBuilder('botanical'));

    const result = {
      featureRecord: makeRecord('botanical'), // post-redirect record
      validation: makeValidation('botanical'),
      interpretation: makeInterp('botanical'),
      candidates: [] as ClassificationCandidate[],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('botanical');
    expect(out.svgXml).toContain('id="botanical_layer"');
  });

  it('falls back to featureRecord.category when semanticCategory has no builder (registry drift)', async () => {
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    // No builder for 'wreath' (the interpreter's verdict)
    const result = {
      featureRecord: makeRecord('cartoon'),
      validation: makeValidation('cartoon'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('cartoon');
  });

  it('throws when neither routed nor detector category has a builder', async () => {
    clearBuilders();
    const result = {
      featureRecord: makeRecord('wreath'),
      validation: makeValidation('wreath'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    await expect(
      buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from('')),
    ).rejects.toThrow(/builder.*drift/i);
  });

  it('logs bridge.unroutable-verdict when falling back', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    clearBuilders();
    registerBuilder(fakeBuilder('cartoon'));
    const result = {
      featureRecord: makeRecord('cartoon'),
      validation: makeValidation('cartoon'),
      interpretation: makeInterp('wreath'),
      candidates: [],
    };
    await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    const logged = (spy.mock.calls as unknown as string[][]).map((c) => c[0]).join('\n');
    expect(logged).toContain('bridge.unroutable-verdict');
    spy.mockRestore();
  });

  it('installBuiltInBuilders + buildLayeredSvg integration: logo round-trip', async () => {
    installBuiltInBuilders();
    const result = {
      featureRecord: {
        ...makeRecord('logo'),
        features: [
          {
            kind: 'logo-mark',
            bbox: { x: 0, y: 0, width: 20, height: 20 },
            polygon: { outer: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }], holes: [] },
            rgb: [128, 64, 200],
            areaPx: 200,
          } as never,
        ],
      },
      validation: makeValidation('logo'),
      interpretation: makeInterp('logo'),
      candidates: [],
    };
    const out = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, Buffer.from(''));
    expect(out.category).toBe('logo');
    expect(out.svgXml).toContain('id="logo_mark_0"');
    expect(out.metadata.logo_mark_0.threadColor).toBe('#8040c8');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-bridge.test.ts`
Expected: fails — module not found.

- [ ] **Step 3: Create `bridge.ts`**

```ts
// src/lib/perception/bridge.ts
/**
 * Bridge from PerceptionResult → LayeredSVG.
 *
 * Routes on interpretation.semanticCategory (interpreter is authoritative
 * on category routing — see spec § "Gate vs. interpreter precedence"),
 * with a defense-in-depth fallback to featureRecord.category if no
 * builder exists for the routed category. Hard failure (throw) only
 * when neither category has a builder — that's a registry-drift bug.
 */

import { installBuiltInBuilders, getBuilder } from './builders';
import { emitLog } from './interpreter/telemetry';
import type { PerceptionResult } from './pipeline';
import type { LayeredSVG } from './builders/types';

export async function buildLayeredSvg(
  result: PerceptionResult,
  hoopMm: { widthMm: number; heightMm: number },
  originalImagePng: Buffer,
): Promise<LayeredSVG> {
  installBuiltInBuilders();

  // Route on the authoritative category. interpretation.semanticCategory
  // is the corrected category after a redirect; otherwise equals
  // featureRecord.category.
  const routingCategory = result.interpretation?.semanticCategory
    ?? result.featureRecord.category;

  const builder = getBuilder(routingCategory);
  if (!builder) {
    // Defense in depth — interpretCandidates already refuses to return an
    // accepted verdict whose semanticCategory has no builder. Reaching
    // here means a registry-drift bug.
    const fallback = getBuilder(result.featureRecord.category);
    if (!fallback) {
      throw new Error(
        `No builder for routed category '${routingCategory}' or detector category ` +
          `'${result.featureRecord.category}' — builder/detector registry drift.`,
      );
    }
    emitLog('bridge.unroutable-verdict', {
      routingCategory,
      fellBackTo: result.featureRecord.category,
    });
    return fallback.build({
      record: result.featureRecord,
      interpretation: result.interpretation,
      originalImagePng,
      hoopMm,
    });
  }

  return builder.build({
    record: result.featureRecord,
    interpretation: result.interpretation,
    originalImagePng,
    hoopMm,
  });
}
```

- [ ] **Step 4: Add to top-level barrel `src/lib/perception/index.ts`**

Append at the end:

```ts

// ─── Bridge (M-perc-9) ─────────────────────────────────────────────────────
export { buildLayeredSvg } from './bridge';
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest src/__tests__/lib/perception-bridge.test.ts`
Expected: PASS, 5 assertions.

- [ ] **Step 6: Commit**

```
git add src/lib/perception/bridge.ts src/lib/perception/index.ts src/__tests__/lib/perception-bridge.test.ts
git commit -m "M-perc-9 Task 12: bridge.buildLayeredSvg routes on semanticCategory with drift fallback"
```

---

## Task 13: Wire registry-backed `hasBuilder` into `pipeline.ts`

**Why:** Phase 2's `pipeline.ts` passed `(c) => c !== 'unknown'` as a stub. Now that builders exist, the interpreter must refuse to accept verdicts whose category has no builder — the "accepted-but-unroutable" guard finally has teeth.

**Files:**
- Modify: `src/lib/perception/pipeline.ts` (replace stub `hasBuilder`)
- Test: `src/__tests__/lib/perception-pipeline-builder-routing.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/__tests__/lib/perception-pipeline-builder-routing.test.ts
import {
  runPerception,
  _resetBuiltInDetectorsForTests,
  installBuiltInDetectors,
  installBuiltInBuilders,
  _resetBuiltInBuildersForTests,
  clearBuilders,
} from '@/lib/perception';
import fs from 'node:fs';
import path from 'node:path';

describe('runPerception with builder-backed hasBuilder', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
    _resetBuiltInBuildersForTests();
    clearBuilders();
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('with builders installed, accepted verdicts route to a builder-backed category', async () => {
    installBuiltInDetectors();
    installBuiltInBuilders();
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    if (!fs.existsSync(samplePath)) {
      console.warn('Skipping: public/samples/floyd.png not present.');
      return;
    }
    const bytes = fs.readFileSync(samplePath);
    const result = await runPerception({ imageBytes: bytes });
    // Should route to a category for which we have a builder.
    const builderCategories = ['cartoon', 'architecture', 'botanical', 'figure', 'logo'];
    expect(builderCategories).toContain(result.featureRecord.category);
    expect(result.interpretation.accepted).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/__tests__/lib/perception-pipeline-builder-routing.test.ts`
Expected: PASS today (the stub already excludes 'unknown' and all detectors return one of the built-in categories), but with installBuiltInBuilders required. If it skips for missing fixture, that's acceptable.

The test serves as a regression guard for what happens when we replace the stub. The behavioural change in Task 13 is subtle:
- Before: any category except `'unknown'` is "routable"
- After: only categories with registered builders are "routable"
- For the built-in 5 categories on this branch, the result is the same.

- [ ] **Step 3: Modify `pipeline.ts`**

Open `src/lib/perception/pipeline.ts`. Make these changes:

1. Add an import at the top:
   ```ts
   import { installBuiltInBuilders, getBuilder } from './builders';
   ```

2. Replace the stub `hasBuilder` line in `runPerception`:
   ```ts
   const hasBuilder = (c: string) => c !== 'unknown';
   ```
   With:
   ```ts
   installBuiltInBuilders();
   const hasBuilder = (c: string) => getBuilder(c) !== undefined;
   ```

- [ ] **Step 4: Run test + full suite**

Run:
```
npx jest src/__tests__/lib/perception-pipeline-builder-routing.test.ts
npx jest
```

Expected: both green. Full suite count should grow by ~30+ (Tasks 1–11 added tests).

- [ ] **Step 5: Commit**

```
git add src/lib/perception/pipeline.ts src/__tests__/lib/perception-pipeline-builder-routing.test.ts
git commit -m "M-perc-9 Task 13: pipeline.hasBuilder backed by builder registry (no more stub)"
```

---

## Task 14: End-to-end + final verification

**Goal:** verify the full pipeline produces valid `LayeredSVG` for each category, on at least one real fixture per category from `c:\tmp`.

**Files:**
- Create: `src/__tests__/lib/perception-end-to-end.test.ts` (network-gated; full chain)

- [ ] **Step 1: Write the test**

```ts
// src/__tests__/lib/perception-end-to-end.test.ts
import fs from 'node:fs';
import path from 'node:path';
import {
  runPerception,
  buildLayeredSvg,
  installBuiltInBuilders,
  installBuiltInDetectors,
  _resetBuiltInDetectorsForTests,
  _resetBuiltInBuildersForTests,
  clearBuilders,
} from '@/lib/perception';

/** Live end-to-end test: runPerception → buildLayeredSvg. Network-gated. */
const liveTest = process.env.GOOGLE_GENERATIVE_AI_API_KEY ? test : test.skip;

const SAMPLES_DIR = process.env.LASER_TRACE_FIXTURES_DIR ?? 'c:/tmp';

interface CategoryCase { file: string; expectedCategory: string }

const CASES: CategoryCase[] = [
  { file: 'BYU_Cougars_logo.svg.png', expectedCategory: 'logo' },
  { file: 'Floyd.png', expectedCategory: 'cartoon' },
  { file: 'temple.png', expectedCategory: 'architecture' },
  { file: 'hibiscus.png', expectedCategory: 'botanical' },
];

describe('Phase 3 end-to-end (perception → bridge → LayeredSVG)', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
    _resetBuiltInBuildersForTests();
    clearBuilders();
    installBuiltInDetectors();
    installBuiltInBuilders();
  });

  for (const c of CASES) {
    liveTest(`${c.file} routes to '${c.expectedCategory}' and produces LayeredSVG`, async () => {
      const p = path.join(SAMPLES_DIR, c.file);
      if (!fs.existsSync(p)) {
        console.warn(`Skipping: ${p} not present.`);
        return;
      }
      const bytes = fs.readFileSync(p);
      const result = await runPerception({ imageBytes: bytes });
      expect(result.featureRecord.category).toBe(c.expectedCategory);
      const layered = await buildLayeredSvg(result, { widthMm: 100, heightMm: 100 }, bytes);
      expect(layered.category).toBe(c.expectedCategory);
      expect(layered.svgXml).toMatch(/<svg[^>]*viewBox/);
      expect(Object.keys(layered.metadata).length).toBeGreaterThanOrEqual(1);
      // Each group's fill must be duplicated onto its first child path (the
      // invariant the existing stitch-pipeline parser relies on).
      const gMatch = layered.svgXml.match(/<g[^>]*fill="([^"]+)"[^>]*>\s*<path[^>]*fill="([^"]+)"/);
      if (gMatch) expect(gMatch[1]).toBe(gMatch[2]);
    }, 60_000);
  }
});
```

- [ ] **Step 2: Verify it skips cleanly when API key unset**

Run: `npx jest src/__tests__/lib/perception-end-to-end.test.ts`
Expected: 4 tests skipped, suite passes.

- [ ] **Step 3: Run the full suite + tsc baseline**

```
npx jest
npx tsc --noEmit 2>&1 | grep "error TS" | grep -E "perception/builders|perception/bridge|perception/pipeline|perception-builder|perception-bridge"
```

Expected: full suite green. The grep should return 0 (no new tsc errors in builder/bridge/pipeline code).

- [ ] **Step 4: Commit**

```
git add src/__tests__/lib/perception-end-to-end.test.ts
git commit -m "M-perc-9 Task 14: end-to-end test — runPerception → buildLayeredSvg per category"
```

- [ ] **Step 5: Hand-back: run the live end-to-end against c:\tmp**

After Task 14's commit, the implementer should report:
1. Final commit SHA + full git log of M-perc-9 commits (`git log --oneline | head -20`).
2. Total test count (Jest output).
3. Result of running:
   ```powershell
   $env:GOOGLE_GENERATIVE_AI_API_KEY = "<key>"
   $env:LASER_TRACE_FIXTURES_DIR = "c:/tmp"
   npx jest src/__tests__/lib/perception-end-to-end.test.ts --verbose
   ```
   — expect 4 cases to pass (or skip-with-warning if a fixture is missing).
4. A note on whether any `bridge.unroutable-verdict` events landed (they shouldn't — that'd indicate registry drift).

---

## Spec coverage check

Every Phase 3 acceptance criterion from the spec is wired to a task:

| Spec requirement | Task |
|---|---|
| `LayeredSVG`, `LayerMetadata`, `SemanticSVGBuilder`, `SemanticSVGBuilderInput` types | Task 1 |
| Builder registry parallel to detector registry | Task 2 |
| `<g>` fill duplicated onto child `<path>` (parser compatibility) | Task 5 |
| Document order matches `stitchOrder` ascending | Task 5 |
| Centroid sampling as median over 5×5 patch | Task 4 |
| Cartoon builder: face_outline/eye_whites/pupils/eyebrows/mouth | Task 8 |
| Botanical: petals/leaves/center/stem, centroid sampling (not `colorRegions[]`) | Task 10 |
| Architecture: spires_n/base_outline/columns, monochrome default | Task 9 |
| Figure: body_outline/fill_axis/detail_{label} with LLM label substitution | Task 11 |
| Logo: one layer per `LogoMarkFeature.rgb` | Task 7 |
| Bridge routes on `interpretation.semanticCategory` | Task 12 |
| Bridge fallback to detector category on registry drift (`bridge.unroutable-verdict`) | Task 12 |
| Adding a category = one detector + one builder; no pipeline edits | Tasks 2 + 6 (registry pattern) |
| `pipeline.hasBuilder` backed by registry (not stub) | Task 13 |
| Stitch-order metadata present and configurable | Task 5 |

**Out of scope (deferred):**
- UI for per-layer thread-color overrides reading `LayeredSVG.metadata`.
- Wiring `embroidery-engine.ts` to accept image bytes (the throw at `:25` stays — the documented entry point for image-byte callers is `bridge.buildLayeredSvg`).
- Annotated-image renderer (M-perc-8 sibling).
- `runPerceptionToStitchPlan` convenience function (subset of what `embroidery-engine.ts` would do; build only when there's a concrete caller).
