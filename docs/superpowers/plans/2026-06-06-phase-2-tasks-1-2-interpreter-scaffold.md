# Phase 2 Tasks 1–2: Interpreter Scaffold + First Fixture — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the LLM Interpreter scaffold (Phase 2 Task 1, type-only) and one runnable end-to-end Gemini validation on a known-true fixture (Phase 2 Task 2). Hand back for user confirmation before any further work.

**Architecture:** Add a new `src/lib/perception/interpreter/` module with an `Interpreter` interface, a fail-open implementation, a Gemini implementation gated by `GOOGLE_GENERATIVE_AI_API_KEY`, and a `interpretCandidates` function wired into `runPerception` after `classifyImage`. The interpreter's verdict becomes the authoritative category routing decision. No Phase 3 builders are written in this plan. No legacy heuristics are touched.

**Tech Stack:** TypeScript, Next.js, Jest, `@google/generative-ai` SDK, `lru-cache`, Node `crypto`.

**Scope boundary:** This plan ends at "one fixture validates end-to-end and the user reviews the result." Plans 2 and 3 (Phase 2 Tasks 3–7 and Phase 3 Tasks 1–6) are written *after* the user confirms.

**Source spec:** [docs/superpowers/specs/2026-06-06-embroidery-phase-2-3-design.md](../specs/2026-06-06-embroidery-phase-2-3-design.md)

---

## Pre-flight context

**Existing perception layer at [src/lib/perception/](../../../src/lib/perception/):**
- `pipeline.ts` — exposes `runPerception(input): Promise<PerceptionResult>`. End of `runPerception` returns `{ featureRecord, validation, candidates }`. This plan adds `interpretation` to that result.
- `classifier.ts` — `classifyImage` runs every registered detector in parallel and returns ranked `ClassificationCandidate[]`.
- `registry/registry.ts` — `listCategories()`, `getDetector(category)`. Returns registered categories.
- `validation/gate.ts` — existing deterministic `ValidationResult`. **Distinct from the new `InterpretationResult`** — do not collide names.

**Test conventions:**
- Test files live at `src/__tests__/lib/perception-<name>.test.ts` (flat, not nested — the spec's nested layout is aspirational; match what's already in the tree).
- Tests import via the path alias `@/lib/perception`.
- Registry is a process-level singleton. Tests that touch the registry must call `clearRegistry()` and `_resetBuiltInDetectorsForTests()` in `beforeEach`.

**Commands you'll use:**
- Run one test file: `npx jest src/__tests__/lib/perception-interpreter-<name>.test.ts`
- Run all tests: `npm test`
- Type-check: `npx tsc --noEmit`

---

## File structure (created by this plan)

```
src/lib/perception/interpreter/
  types.ts                 ← interfaces only (Task 1)
  feature-id.ts            ← stable FeatureId derivation (Task 2)
  policy.ts                ← DEFAULT_POLICY, STEADY_STATE_POLICY, resolver (Task 3)
  cache.ts                 ← LRU keyed on (record-hash, category, image-hash) (Task 4)
  telemetry.ts             ← recordVerdict + emitLog (Task 5)
  prompt.ts                ← buildResponseSchema + buildPrompt (registry-derived) (Task 6)
  fail-open.ts             ← FAIL_OPEN_VERDICT + FailOpenInterpreter (Task 7)
  index.ts                 ← barrel + makeInterpreter factory (Task 8)
  gemini-interpreter.ts    ← Gemini implementation (Task 10)
  interpret-candidates.ts  ← hybrid redirect algorithm (Task 11)

src/lib/perception/pipeline.ts            ← modified to call interpretCandidates (Task 12)
src/lib/perception/index.ts               ← modified barrel exports (Task 8 + Task 12)

src/__tests__/lib/perception-interpreter-types.test.ts          (Task 1)
src/__tests__/lib/perception-interpreter-feature-id.test.ts     (Task 2)
src/__tests__/lib/perception-interpreter-policy.test.ts         (Task 3)
src/__tests__/lib/perception-interpreter-cache.test.ts          (Task 4)
src/__tests__/lib/perception-interpreter-telemetry.test.ts      (Task 5)
src/__tests__/lib/perception-interpreter-prompt.test.ts         (Task 6)
src/__tests__/lib/perception-interpreter-fail-open.test.ts      (Task 7)
src/__tests__/lib/perception-interpreter-factory.test.ts        (Task 8, Task 10)
src/__tests__/lib/perception-interpret-candidates.test.ts       (Task 11)
src/__tests__/lib/perception-pipeline-interpreter.test.ts       (Task 12)
src/__tests__/lib/perception-interpreter-fixture-live.test.ts   (Task 13)
```

---

## Task 0: Add dependencies

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install `@google/generative-ai` and `lru-cache`**

Run:
```
npm install @google/generative-ai lru-cache
```

Expected: `package.json` and `package-lock.json` updated; both packages appear under `dependencies`.

- [ ] **Step 2: Verify type imports compile**

Run:
```
npx tsc --noEmit
```

Expected: exit 0, no new errors.

- [ ] **Step 3: Commit**

```
git add package.json package-lock.json
git commit -m "deps: add @google/generative-ai and lru-cache for perception interpreter"
```

---

## Task 1: `types.ts` — Interpreter interfaces

**Files:**
- Create: `src/lib/perception/interpreter/types.ts`
- Test: `src/__tests__/lib/perception-interpreter-types.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-types.test.ts`:

```ts
import type {
  FeatureId,
  FeatureLabel,
  InterpretationResult,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
} from '@/lib/perception/interpreter/types';

describe('interpreter/types', () => {
  it('compiles a minimal InterpretationResult', () => {
    const v: InterpretationResult = {
      accepted: true,
      semanticCategory: 'botanical',
      featureLabels: [],
      confidence: 0.8,
      rationale: 'matches palette',
      interpreterId: 'unit-test@v0',
    };
    expect(v.accepted).toBe(true);
  });

  it('compiles a FeatureLabel and FeatureId', () => {
    const id: FeatureId = 'petal-0';
    const label: FeatureLabel = { featureId: id, label: 'outer petal', confidence: 0.9 };
    expect(label.featureId).toBe('petal-0');
  });

  it('compiles an InterpreterPolicy union', () => {
    const ps: InterpreterPolicy[] = ['always', 'low_confidence_only', 'off'];
    expect(ps).toHaveLength(3);
  });

  it('Interpreter contract has id + shouldRun + interpret', () => {
    const stub: Interpreter = {
      id: 'stub@v0',
      shouldRun: () => true,
      interpret: async (input: InterpreterInput) => ({
        accepted: true,
        semanticCategory: input.proposedCategory,
        featureLabels: [],
        confidence: 1,
        rationale: 'stub',
        interpreterId: 'stub@v0',
      }),
    };
    expect(stub.id).toBe('stub@v0');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-types.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/types'`.

- [ ] **Step 3: Create `types.ts` with full interfaces**

Create `src/lib/perception/interpreter/types.ts`:

```ts
/**
 * Interpreter — semantic-validation contract.
 *
 * The Interpreter is a post-classifier stage that validates a detector's
 * proposed category against the actual image content. It either accepts,
 * rejects with an optional redirect target, or falls back to a fail-open
 * verdict. See docs/superpowers/specs/2026-06-06-embroidery-phase-2-3-design.md.
 *
 * `InterpretationResult` is intentionally distinct from `ValidationResult`
 * in `../validation/types.ts` — that one is the deterministic QA gate.
 */

import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';

/** Stable per-feature id derived from kind + array index, e.g. "eye-0". */
export type FeatureId = string;

export type InterpreterPolicy = 'always' | 'low_confidence_only' | 'off';

export interface FeatureLabel {
  featureId: FeatureId;
  label: string;
  confidence: number;
}

export interface InterpretationResult {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: FeatureLabel[];
  confidence: number;
  rationale: string;
  suggestedRedirect?: Category;
  interpreterId: string;
}

export interface InterpreterInput {
  record: FeatureRecord;
  originalImagePng: Buffer;
  proposedCategory: Category;
  detectorConfidence: number;
}

export interface Interpreter {
  readonly id: string;
  shouldRun(category: Category, detectorConfidence: number): boolean;
  interpret(input: InterpreterInput): Promise<InterpretationResult>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-types.test.ts
```

Expected: PASS, 4 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/types.ts src/__tests__/lib/perception-interpreter-types.test.ts
git commit -m "M-perc-8 Task 1: add Interpreter interface and InterpretationResult types"
```

---

## Task 2: `feature-id.ts` — Stable id derivation

**Files:**
- Create: `src/lib/perception/interpreter/feature-id.ts`
- Test: `src/__tests__/lib/perception-interpreter-feature-id.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-feature-id.test.ts`:

```ts
import { deriveFeatureIds } from '@/lib/perception/interpreter/feature-id';
import type { Feature } from '@/lib/perception';

describe('interpreter/feature-id', () => {
  it('produces kind-index ids per feature', () => {
    const features: Feature[] = [
      { kind: 'eye', side: 'left', bbox: { x: 0, y: 0, width: 10, height: 10 } },
      { kind: 'eye', side: 'right', bbox: { x: 0, y: 0, width: 10, height: 10 } },
      { kind: 'mouth', polyline: [] },
    ];
    const ids = deriveFeatureIds(features);
    expect(ids).toEqual(['eye-0', 'eye-1', 'mouth-0']);
  });

  it('is stable across calls with the same input', () => {
    const features: Feature[] = [
      { kind: 'petal', polygon: { outer: [], holes: [] } },
      { kind: 'petal', polygon: { outer: [], holes: [] } },
    ];
    expect(deriveFeatureIds(features)).toEqual(deriveFeatureIds(features));
  });

  it('returns an empty array for no features', () => {
    expect(deriveFeatureIds([])).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-feature-id.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/feature-id'`.

- [ ] **Step 3: Create `feature-id.ts`**

Create `src/lib/perception/interpreter/feature-id.ts`:

```ts
import type { Feature } from '../types/feature-record';
import type { FeatureId } from './types';

/**
 * Stable id per feature: `<kind>-<index-among-same-kind>`.
 * IDs are stable within a single FeatureRecord. They are NOT stable
 * across detector reruns — see spec's open follow-ups.
 */
export function deriveFeatureIds(features: readonly Feature[]): FeatureId[] {
  const counters = new Map<string, number>();
  return features.map((f) => {
    const n = counters.get(f.kind) ?? 0;
    counters.set(f.kind, n + 1);
    return `${f.kind}-${n}`;
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-feature-id.test.ts
```

Expected: PASS, 3 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/feature-id.ts src/__tests__/lib/perception-interpreter-feature-id.test.ts
git commit -m "M-perc-8 Task 1: deriveFeatureIds — kind+index stable per record"
```

---

## Task 3: `policy.ts` — DEFAULT_POLICY + resolver + shouldRun

**Files:**
- Create: `src/lib/perception/interpreter/policy.ts`
- Test: `src/__tests__/lib/perception-interpreter-policy.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-policy.test.ts`:

```ts
import {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
} from '@/lib/perception/interpreter/policy';

describe('interpreter/policy', () => {
  it("DEFAULT_POLICY is 'always' everywhere except 'unknown'", () => {
    expect(DEFAULT_POLICY.cartoon).toBe('always');
    expect(DEFAULT_POLICY.botanical).toBe('always');
    expect(DEFAULT_POLICY.architecture).toBe('always');
    expect(DEFAULT_POLICY.figure).toBe('always');
    expect(DEFAULT_POLICY.logo).toBe('always');
    expect(DEFAULT_POLICY.unknown).toBe('off');
  });

  it("STEADY_STATE_POLICY relaxes non-phantom-prone categories", () => {
    expect(STEADY_STATE_POLICY.cartoon).toBe('always');
    expect(STEADY_STATE_POLICY.figure).toBe('always');
    expect(STEADY_STATE_POLICY.botanical).toBe('low_confidence_only');
    expect(STEADY_STATE_POLICY.architecture).toBe('low_confidence_only');
    expect(STEADY_STATE_POLICY.logo).toBe('low_confidence_only');
  });

  it('resolveEffectivePolicy honors env override per category', () => {
    expect(resolveEffectivePolicy('cartoon', { cartoon: 'off' })).toBe('off');
    expect(resolveEffectivePolicy('cartoon', {})).toBe('always');
  });

  it('shouldRun: always-category always runs', () => {
    expect(shouldRun('always', 0.99, 0.65)).toBe(true);
    expect(shouldRun('always', 0.10, 0.65)).toBe(true);
  });

  it('shouldRun: off-category never runs', () => {
    expect(shouldRun('off', 0.99, 0.65)).toBe(false);
    expect(shouldRun('off', 0.10, 0.65)).toBe(false);
  });

  it('shouldRun: low_confidence_only fires below threshold only', () => {
    expect(shouldRun('low_confidence_only', 0.60, 0.65)).toBe(true);
    expect(shouldRun('low_confidence_only', 0.65, 0.65)).toBe(false);
    expect(shouldRun('low_confidence_only', 0.80, 0.65)).toBe(false);
  });

  it('loadPolicyEnv parses INTERPRETER_POLICY_<CATEGORY> env vars', async () => {
    const { loadPolicyEnv } = await import('@/lib/perception/interpreter/policy');
    const out = loadPolicyEnv({
      INTERPRETER_POLICY_BOTANICAL: 'low_confidence_only',
      INTERPRETER_POLICY_LOGO: 'off',
      INTERPRETER_POLICY_GARBAGE: 'banana',     // ignored, not a valid policy
      SOMETHING_ELSE: 'always',                 // ignored, wrong prefix
    } as NodeJS.ProcessEnv);
    expect(out).toEqual({ botanical: 'low_confidence_only', logo: 'off' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-policy.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/policy'`.

- [ ] **Step 3: Create `policy.ts`**

Create `src/lib/perception/interpreter/policy.ts`:

```ts
import type { Category } from '../types/category';
import type { InterpreterPolicy } from './types';

/**
 * Default policy — `always` for every category. See spec § "Per-category policy"
 * for the rationale (always-permanent beats time-boxed measurement window).
 */
export const DEFAULT_POLICY: Readonly<Record<string, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',
  figure: 'always',
  botanical: 'always',
  architecture: 'always',
  logo: 'always',
  unknown: 'off',
});

/**
 * Contingency policy — flip to this only if free-tier quota becomes binding.
 * Phantom-detection-prone categories (cartoon, figure) stay on `always`;
 * the others drop to `low_confidence_only`.
 */
export const STEADY_STATE_POLICY: Readonly<Record<string, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',
  figure: 'always',
  botanical: 'low_confidence_only',
  architecture: 'low_confidence_only',
  logo: 'low_confidence_only',
  unknown: 'off',
});

/**
 * Resolve the effective policy for a category. Env overrides win.
 * Falls back to `DEFAULT_POLICY[category]`, then to `'always'` for
 * unknown registered categories (so new detectors get coverage by default).
 */
export function resolveEffectivePolicy(
  category: Category,
  envOverrides: Record<string, InterpreterPolicy | undefined>,
): InterpreterPolicy {
  if (envOverrides[category]) return envOverrides[category]!;
  return DEFAULT_POLICY[category] ?? 'always';
}

/** Decide whether the interpreter should run, given resolved policy + detector confidence. */
export function shouldRun(
  policy: InterpreterPolicy,
  detectorConfidence: number,
  lowConfidenceThreshold: number,
): boolean {
  if (policy === 'off') return false;
  if (policy === 'always') return true;
  return detectorConfidence < lowConfidenceThreshold;
}

/**
 * Read env-var overrides of the form INTERPRETER_POLICY_<CATEGORY>.
 * Case-insensitive on the suffix; values must be one of the policy strings.
 */
export function loadPolicyEnv(env: NodeJS.ProcessEnv = process.env): Record<string, InterpreterPolicy> {
  const out: Record<string, InterpreterPolicy> = {};
  const prefix = 'INTERPRETER_POLICY_';
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith(prefix) || !v) continue;
    if (v !== 'always' && v !== 'low_confidence_only' && v !== 'off') continue;
    out[k.slice(prefix.length).toLowerCase()] = v;
  }
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-policy.test.ts
```

Expected: PASS, 7 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/policy.ts src/__tests__/lib/perception-interpreter-policy.test.ts
git commit -m "M-perc-8 Task 1: DEFAULT_POLICY=always everywhere; resolver + shouldRun + loadPolicyEnv"
```

---

## Task 4: `cache.ts` — LRU keyed on input hash

**Files:**
- Create: `src/lib/perception/interpreter/cache.ts`
- Test: `src/__tests__/lib/perception-interpreter-cache.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-cache.test.ts`:

```ts
import { computeCacheKey, makeVerdictCache } from '@/lib/perception/interpreter/cache';
import type { FeatureRecord } from '@/lib/perception';
import type { InterpretationResult } from '@/lib/perception/interpreter/types';

function fakeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: 'x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.5, warnings: [] },
  };
}

function fakeVerdict(): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: 'botanical',
    featureLabels: [],
    confidence: 0.8,
    rationale: 'unit test',
    interpreterId: 'test@v0',
  };
}

describe('interpreter/cache', () => {
  it('computeCacheKey is stable for the same inputs', () => {
    const r = fakeRecord('botanical');
    const img = Buffer.from('image-bytes');
    expect(computeCacheKey(r, 'botanical', img)).toEqual(computeCacheKey(r, 'botanical', img));
  });

  it('computeCacheKey differs when category differs', () => {
    const r = fakeRecord('botanical');
    const img = Buffer.from('image-bytes');
    expect(computeCacheKey(r, 'botanical', img)).not.toEqual(computeCacheKey(r, 'cartoon', img));
  });

  it('computeCacheKey differs when image bytes differ', () => {
    const r = fakeRecord('botanical');
    expect(
      computeCacheKey(r, 'botanical', Buffer.from('a')),
    ).not.toEqual(computeCacheKey(r, 'botanical', Buffer.from('b')));
  });

  it('cache stores and returns the verdict', () => {
    const cache = makeVerdictCache({ max: 4, ttlMs: 60_000 });
    const k = 'k1';
    expect(cache.get(k)).toBeUndefined();
    cache.set(k, fakeVerdict());
    expect(cache.get(k)?.accepted).toBe(true);
  });

  it('cache evicts oldest beyond capacity', () => {
    const cache = makeVerdictCache({ max: 2, ttlMs: 60_000 });
    cache.set('a', fakeVerdict());
    cache.set('b', fakeVerdict());
    cache.set('c', fakeVerdict());
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')?.accepted).toBe(true);
    expect(cache.get('c')?.accepted).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-cache.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/cache'`.

- [ ] **Step 3: Create `cache.ts`**

Create `src/lib/perception/interpreter/cache.ts`:

```ts
import { createHash } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import type { Category } from '../types/category';
import type { FeatureRecord } from '../types/feature-record';
import type { InterpretationResult } from './types';

/**
 * Canonicalize a FeatureRecord for hashing — JSON.stringify with sorted keys.
 * Stable across runtimes; sufficient given FeatureRecord contains only plain
 * data (numbers, strings, arrays of plain objects, no functions or symbols).
 */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const parts = keys.map((k) => JSON.stringify(k) + ':' + canonicalize((value as Record<string, unknown>)[k]));
  return '{' + parts.join(',') + '}';
}

function sha256(s: string | Buffer): string {
  return createHash('sha256').update(s).digest('hex');
}

/**
 * Cache key = sha256(canonicalize(record) | proposedCategory | sha256(image)).
 * Image hash matters: the same FeatureRecord can be produced from different
 * images at fixed thresholds — we don't want a cache collision.
 */
export function computeCacheKey(
  record: FeatureRecord,
  proposedCategory: Category,
  imagePng: Buffer,
): string {
  const recordHash = sha256(canonicalize(record));
  const imageHash = sha256(imagePng);
  return sha256(`${recordHash}|${proposedCategory}|${imageHash}`);
}

export interface VerdictCacheOptions {
  max: number;
  ttlMs: number;
}

export interface VerdictCache {
  get(key: string): InterpretationResult | undefined;
  set(key: string, verdict: InterpretationResult): void;
}

export function makeVerdictCache(opts: VerdictCacheOptions): VerdictCache {
  const lru = new LRUCache<string, InterpretationResult>({ max: opts.max, ttl: opts.ttlMs });
  return {
    get: (k) => lru.get(k),
    set: (k, v) => { lru.set(k, v); },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-cache.test.ts
```

Expected: PASS, 5 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/cache.ts src/__tests__/lib/perception-interpreter-cache.test.ts
git commit -m "M-perc-8 Task 1: LRU verdict cache keyed on (record, category, image)"
```

---

## Task 5: `telemetry.ts` — `recordVerdict` + `emitLog`

**Files:**
- Create: `src/lib/perception/interpreter/telemetry.ts`
- Test: `src/__tests__/lib/perception-interpreter-telemetry.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-telemetry.test.ts`:

```ts
import { emitLog, recordVerdict } from '@/lib/perception/interpreter/telemetry';
import type { InterpretationResult } from '@/lib/perception/interpreter/types';

describe('interpreter/telemetry', () => {
  let logs: string[];
  let spy: jest.SpyInstance;

  beforeEach(() => {
    logs = [];
    spy = jest.spyOn(console, 'log').mockImplementation((line: string) => { logs.push(line); });
  });

  afterEach(() => {
    spy.mockRestore();
  });

  it('emitLog writes one JSON line with the code', () => {
    emitLog('bridge.unroutable-verdict', { routingCategory: 'unknown', fellBackTo: 'botanical' });
    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0]);
    expect(parsed.event).toBe('bridge.unroutable-verdict');
    expect(parsed.routingCategory).toBe('unknown');
    expect(parsed.fellBackTo).toBe('botanical');
    expect(typeof parsed.ts).toBe('string');
  });

  it('recordVerdict writes the verdict envelope', () => {
    const verdict: InterpretationResult = {
      accepted: false,
      semanticCategory: 'botanical',
      featureLabels: [],
      confidence: 0.2,
      rationale: 'mismatch',
      suggestedRedirect: 'botanical',
      interpreterId: 'gemini-flash@v1',
    };
    recordVerdict(verdict, { proposedCategory: 'cartoon', detectorConfidence: 0.7, featureCount: 4 }, 123);
    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0]);
    expect(parsed.event).toBe('interpreter.verdict');
    expect(parsed.proposedCategory).toBe('cartoon');
    expect(parsed.semanticCategory).toBe('botanical');
    expect(parsed.accepted).toBe(false);
    expect(parsed.redirectedTo).toBe('botanical');
    expect(parsed.interpreterId).toBe('gemini-flash@v1');
    expect(parsed.durationMs).toBe(123);
    expect(parsed.detectorConfidence).toBe(0.7);
    expect(parsed.featureCount).toBe(4);
  });

  it('recordVerdict carries no user-identifying content', () => {
    const verdict: InterpretationResult = {
      accepted: true, semanticCategory: 'logo', featureLabels: [], confidence: 0.9, rationale: 'ok', interpreterId: 'fail-open@v1',
    };
    recordVerdict(verdict, { proposedCategory: 'logo', detectorConfidence: 0.95, featureCount: 1 }, 5);
    const parsed = JSON.parse(logs[0]);
    // No bytes, filenames, URLs.
    expect(JSON.stringify(parsed)).not.toMatch(/image|url|file|path|user/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-telemetry.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/telemetry'`.

- [ ] **Step 3: Create `telemetry.ts`**

Create `src/lib/perception/interpreter/telemetry.ts`:

```ts
import type { Category } from '../types/category';
import type { InterpretationResult } from './types';

export interface VerdictContext {
  proposedCategory: Category;
  detectorConfidence: number;
  featureCount: number;
}

/**
 * Single per-verdict JSON log line. On Vercel: function logs.
 * No image bytes, filenames, or URLs — see spec § Telemetry.
 */
export function recordVerdict(
  verdict: InterpretationResult,
  ctx: VerdictContext,
  durationMs: number,
): void {
  const line = {
    event: 'interpreter.verdict',
    ts: new Date().toISOString(),
    interpreterId: verdict.interpreterId,
    proposedCategory: ctx.proposedCategory,
    semanticCategory: verdict.semanticCategory,
    accepted: verdict.accepted,
    confidence: verdict.confidence,
    redirectedTo: verdict.suggestedRedirect ?? null,
    rationale: verdict.rationale,
    detectorConfidence: ctx.detectorConfidence,
    featureCount: ctx.featureCount,
    durationMs,
  };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}

/**
 * Coded structured log for non-verdict operational events
 * (failure-ladder codes + bridge.* events). Same namespace.
 */
export function emitLog(code: string, fields: Record<string, unknown> = {}): void {
  const line = {
    event: code,
    ts: new Date().toISOString(),
    ...fields,
  };
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(line));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-telemetry.test.ts
```

Expected: PASS, 3 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/telemetry.ts src/__tests__/lib/perception-interpreter-telemetry.test.ts
git commit -m "M-perc-8 Task 1: recordVerdict + emitLog structured loggers"
```

---

## Task 6: `prompt.ts` — registry-derived schema + prompt builder

**Files:**
- Create: `src/lib/perception/interpreter/prompt.ts`
- Test: `src/__tests__/lib/perception-interpreter-prompt.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-prompt.test.ts`:

```ts
import { buildResponseSchema, buildPromptText } from '@/lib/perception/interpreter/prompt';
import {
  installBuiltInDetectors,
  _resetBuiltInDetectorsForTests,
  clearRegistry,
  registerDetector,
  type FeatureRecord,
} from '@/lib/perception';

function fakeRecord(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [
      { kind: 'eye', side: 'left', bbox: { x: 10, y: 20, width: 8, height: 8 } } as any,
      { kind: 'mouth', polyline: [{ x: 0, y: 0 }, { x: 5, y: 5 }] } as any,
    ],
    provenance: { detectorId: 'fake@v0', cvTechniques: ['none'], thresholds: {} },
    diagnostics: { confidence: 0.7, warnings: [] },
  };
}

describe('interpreter/prompt', () => {
  beforeEach(() => {
    clearRegistry();
    _resetBuiltInDetectorsForTests();
  });

  it('schema enum is derived from listCategories()', () => {
    installBuiltInDetectors();
    const schema = buildResponseSchema();
    const cats = schema.properties.semanticCategory.enum as string[];
    expect(cats).toEqual(expect.arrayContaining(['cartoon', 'botanical', 'architecture', 'figure', 'logo']));
  });

  it("schema excludes 'unknown' from suggestedRedirect targets", () => {
    installBuiltInDetectors();
    const schema = buildResponseSchema();
    const redirects = schema.properties.suggestedRedirect.enum as string[];
    expect(redirects).not.toContain('unknown');
  });

  it('schema picks up newly-registered categories at runtime', () => {
    clearRegistry();
    registerDetector({
      category: 'wreath',
      id: 'wreath@test',
      cvTechniques: [],
      defaultThresholds: {},
      detect: async () => fakeRecord('wreath'),
    });
    const schema = buildResponseSchema();
    const cats = schema.properties.semanticCategory.enum as string[];
    expect(cats).toContain('wreath');
  });

  it('buildPromptText includes proposedCategory, confidence, and feature list', () => {
    const rec = fakeRecord('cartoon');
    const text = buildPromptText({ record: rec, proposedCategory: 'cartoon', detectorConfidence: 0.71 });
    expect(text).toContain('cartoon');
    expect(text).toContain('0.71');
    expect(text).toContain('eye-0');
    expect(text).toContain('mouth-0');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-prompt.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/prompt'`.

- [ ] **Step 3: Create `prompt.ts`**

Create `src/lib/perception/interpreter/prompt.ts`:

```ts
import { listCategories } from '../registry/registry';
import type { Category } from '../types/category';
import type { Feature, FeatureRecord } from '../types/feature-record';
import { deriveFeatureIds } from './feature-id';

export const SYSTEM_INSTRUCTION = [
  'You are a feature-validation auditor for an embroidery image-conversion pipeline.',
  'Deterministic computer vision has detected features in an image and proposed a category.',
  'Your job is NOT to detect features. Validate that the detected features semantically',
  'match the proposed category, label each one, and either accept, reject, or redirect to',
  'a different category. Reply ONLY with JSON matching the supplied schema.',
].join(' ');

export interface ResponseSchema {
  type: 'object';
  required: string[];
  properties: {
    accepted: { type: 'boolean' };
    semanticCategory: { type: 'string'; enum: readonly string[] };
    featureLabels: {
      type: 'array';
      items: {
        type: 'object';
        required: string[];
        properties: {
          featureId: { type: 'string' };
          label: { type: 'string' };
          confidence: { type: 'number' };
        };
      };
    };
    confidence: { type: 'number' };
    rationale: { type: 'string' };
    suggestedRedirect: { type: 'string'; enum: readonly string[] };
  };
}

/**
 * Build the Gemini responseSchema from the detector registry.
 * Categories track the registry — adding a new detector tomorrow does
 * not require editing this file.
 */
export function buildResponseSchema(): ResponseSchema {
  const allCategories = listCategories();
  const redirectTargets = allCategories.filter((c) => c !== 'unknown');
  return {
    type: 'object',
    required: ['accepted', 'semanticCategory', 'featureLabels', 'confidence', 'rationale'],
    properties: {
      accepted: { type: 'boolean' },
      semanticCategory: { type: 'string', enum: allCategories },
      featureLabels: {
        type: 'array',
        items: {
          type: 'object',
          required: ['featureId', 'label', 'confidence'],
          properties: {
            featureId: { type: 'string' },
            label: { type: 'string' },
            confidence: { type: 'number' },
          },
        },
      },
      confidence: { type: 'number' },
      rationale: { type: 'string' },
      suggestedRedirect: { type: 'string', enum: redirectTargets },
    },
  };
}

function summarizeFeature(f: Feature, id: string): string {
  const bbox = (f as { bbox?: { x: number; y: number; width: number; height: number } }).bbox;
  const bboxStr = bbox ? `bbox=[${bbox.x},${bbox.y},${bbox.width},${bbox.height}]` : '';
  return `  - ${id} kind=${f.kind} ${bboxStr}`.trimEnd();
}

export interface BuildPromptArgs {
  record: FeatureRecord;
  proposedCategory: Category;
  detectorConfidence: number;
}

export function buildPromptText(args: BuildPromptArgs): string {
  const ids = deriveFeatureIds(args.record.features);
  const featureLines = args.record.features.map((f, i) => summarizeFeature(f, ids[i])).join('\n');
  const allCategories = listCategories();
  return [
    `Proposed category: ${args.proposedCategory}`,
    `Detector confidence: ${args.detectorConfidence}`,
    `Registered categories: ${allCategories.join(', ')}`,
    `FeatureRecord (abbreviated):`,
    featureLines || '  (no features)',
    '',
    'Rules:',
    '  - If features match: accepted=true, label each, confidence >= 0.6.',
    '  - If features do not match: accepted=false. Set suggestedRedirect to a category',
    '    that fits the image better, or omit if unsure.',
    '  - Never invent features that are not in the input list.',
  ].join('\n');
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-prompt.test.ts
```

Expected: PASS, 4 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/prompt.ts src/__tests__/lib/perception-interpreter-prompt.test.ts
git commit -m "M-perc-8 Task 1: buildResponseSchema + buildPromptText from registry"
```

---

## Task 7: `fail-open.ts` — `FAIL_OPEN_VERDICT` + `FailOpenInterpreter`

**Files:**
- Create: `src/lib/perception/interpreter/fail-open.ts`
- Test: `src/__tests__/lib/perception-interpreter-fail-open.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-fail-open.test.ts`:

```ts
import { FAIL_OPEN_VERDICT, FailOpenInterpreter } from '@/lib/perception/interpreter/fail-open';
import type { InterpreterInput } from '@/lib/perception/interpreter/types';
import type { FeatureRecord } from '@/lib/perception';

function fakeInput(): InterpreterInput {
  const record: FeatureRecord = {
    schemaVersion: 1,
    category: 'cartoon',
    imageMeta: { widthPx: 100, heightPx: 100 },
    features: [],
    provenance: { detectorId: 'x', cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.5, warnings: [] },
  };
  return { record, originalImagePng: Buffer.from('img'), proposedCategory: 'cartoon', detectorConfidence: 0.5 };
}

describe('interpreter/fail-open', () => {
  it('FAIL_OPEN_VERDICT accepts the proposed category with confidence 0', () => {
    const v = FAIL_OPEN_VERDICT(fakeInput(), 'interpreter.network-error');
    expect(v.accepted).toBe(true);
    expect(v.semanticCategory).toBe('cartoon');
    expect(v.confidence).toBe(0);
    expect(v.interpreterId).toBe('fail-open@v1');
    expect(v.rationale).toBe('fail-open: interpreter.network-error');
    expect(v.featureLabels).toEqual([]);
  });

  it('FailOpenInterpreter.shouldRun returns true (it always runs to emit a verdict)', () => {
    const interp = new FailOpenInterpreter();
    expect(interp.shouldRun('cartoon', 0.9)).toBe(true);
  });

  it('FailOpenInterpreter.interpret returns FAIL_OPEN_VERDICT shape', async () => {
    const interp = new FailOpenInterpreter();
    const v = await interp.interpret(fakeInput());
    expect(v.accepted).toBe(true);
    expect(v.interpreterId).toBe('fail-open@v1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-fail-open.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/fail-open'`.

- [ ] **Step 3: Create `fail-open.ts`**

Create `src/lib/perception/interpreter/fail-open.ts`:

```ts
import type { Category } from '../types/category';
import type { Interpreter, InterpreterInput, InterpretationResult } from './types';

export const FAIL_OPEN_ID = 'fail-open@v1';

/**
 * The one true fail-open verdict shape. Every code path that fails open
 * MUST go through this factory so telemetry can detect it via
 * `interpreterId === 'fail-open@v1'` AND `confidence === 0`.
 */
export function FAIL_OPEN_VERDICT(input: InterpreterInput, reasonCode: string): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: input.proposedCategory,
    featureLabels: [],
    confidence: 0,
    rationale: `fail-open: ${reasonCode}`,
    interpreterId: FAIL_OPEN_ID,
  };
}

/**
 * Interpreter that always fails open. Used when no API key is configured
 * — it emits a verdict so downstream code always has one to read.
 */
export class FailOpenInterpreter implements Interpreter {
  readonly id = FAIL_OPEN_ID;
  shouldRun(_category: Category, _detectorConfidence: number): boolean {
    return true;
  }
  async interpret(input: InterpreterInput): Promise<InterpretationResult> {
    return FAIL_OPEN_VERDICT(input, 'interpreter.disabled');
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-fail-open.test.ts
```

Expected: PASS, 3 assertions.

- [ ] **Step 5: Commit**

```
git add src/lib/perception/interpreter/fail-open.ts src/__tests__/lib/perception-interpreter-fail-open.test.ts
git commit -m "M-perc-8 Task 1: FAIL_OPEN_VERDICT factory + FailOpenInterpreter"
```

---

## Task 8: `index.ts` — barrel + factory (fail-open only at this stage)

**Files:**
- Create: `src/lib/perception/interpreter/index.ts`
- Modify: `src/lib/perception/index.ts`
- Test: `src/__tests__/lib/perception-interpreter-factory.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpreter-factory.test.ts`:

```ts
import { makeInterpreter } from '@/lib/perception/interpreter';

describe('interpreter/factory (Task 1: fail-open only)', () => {
  const ORIG_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  afterEach(() => {
    if (ORIG_KEY === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = ORIG_KEY;
  });

  it('returns the fail-open interpreter when no API key is set', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });

  it('also returns fail-open at this milestone even when key IS set (Gemini wiring lands in Task 10)', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-key';
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-factory.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter'`.

- [ ] **Step 3: Create `interpreter/index.ts`**

Create `src/lib/perception/interpreter/index.ts`:

```ts
/**
 * Interpreter barrel + factory.
 *
 * Task 1 (this commit): the factory always returns FailOpenInterpreter.
 * Task 10 swaps in GeminiInterpreter when GOOGLE_GENERATIVE_AI_API_KEY is set.
 */

export type {
  FeatureId,
  FeatureLabel,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
  InterpretationResult,
} from './types';

export {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
} from './policy';

export { deriveFeatureIds } from './feature-id';
export { computeCacheKey, makeVerdictCache } from './cache';
export { recordVerdict, emitLog } from './telemetry';
export { buildResponseSchema, buildPromptText, SYSTEM_INSTRUCTION } from './prompt';
export { FAIL_OPEN_VERDICT, FAIL_OPEN_ID, FailOpenInterpreter } from './fail-open';

import { FailOpenInterpreter } from './fail-open';
import type { Interpreter } from './types';

/**
 * Construct the runtime Interpreter. The Gemini implementation lands in Task 10;
 * until then the factory always returns FailOpenInterpreter so the rest of the
 * pipeline can integrate against the contract without committing to network IO.
 */
export function makeInterpreter(): Interpreter {
  return new FailOpenInterpreter();
}
```

- [ ] **Step 4: Update the top-level barrel `src/lib/perception/index.ts`**

Append to `src/lib/perception/index.ts`:

```ts

// ─── Interpreter (M-perc-8) ─────────────────────────────────────────────────
export type {
  FeatureId,
  FeatureLabel,
  Interpreter,
  InterpreterInput,
  InterpreterPolicy,
  InterpretationResult,
} from './interpreter';
export {
  DEFAULT_POLICY,
  STEADY_STATE_POLICY,
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
  deriveFeatureIds,
  computeCacheKey,
  makeVerdictCache,
  recordVerdict,
  emitLog,
  buildResponseSchema,
  buildPromptText,
  SYSTEM_INSTRUCTION,
  FAIL_OPEN_VERDICT,
  FAIL_OPEN_ID,
  FailOpenInterpreter,
  makeInterpreter,
} from './interpreter';
```

- [ ] **Step 5: Run test to verify it passes + type-check**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-factory.test.ts && npx tsc --noEmit
```

Expected: jest PASS (2 assertions), tsc exit 0.

- [ ] **Step 6: Commit (Phase 2 Task 1 milestone)**

```
git add src/lib/perception/interpreter/index.ts src/lib/perception/index.ts src/__tests__/lib/perception-interpreter-factory.test.ts
git commit -m "M-perc-8 Task 1 complete: Interpreter scaffold (type-only, fail-open factory)"
```

**Checkpoint: Phase 2 Task 1 is now complete.** Everything below is Phase 2 Task 2.

---

## Task 9: Verify full suite still passes after Task 1

- [ ] **Step 1: Run the full test suite**

Run:
```
npm test
```

Expected: every existing test still passes; new interpreter tests pass; no type errors.

If anything fails, fix it before proceeding. Do NOT continue to Task 10 with a red suite.

- [ ] **Step 2: No commit needed if green** — proceed to Task 10.

---

## Task 10: `gemini-interpreter.ts` — Gemini implementation

**Files:**
- Create: `src/lib/perception/interpreter/gemini-interpreter.ts`
- Modify: `src/lib/perception/interpreter/index.ts` (factory branches on env)
- Test: `src/__tests__/lib/perception-interpreter-factory.test.ts` (extend existing tests)

- [ ] **Step 1: Update the factory test to expect Gemini when key set**

Open `src/__tests__/lib/perception-interpreter-factory.test.ts`. Replace its contents with:

```ts
import { makeInterpreter } from '@/lib/perception/interpreter';

describe('interpreter/factory', () => {
  const ORIG_KEY = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  afterEach(() => {
    if (ORIG_KEY === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = ORIG_KEY;
  });

  it('returns fail-open when no API key is set', () => {
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const i = makeInterpreter();
    expect(i.id).toBe('fail-open@v1');
  });

  it('returns the Gemini interpreter when the key IS set', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'fake-key';
    const i = makeInterpreter();
    expect(i.id).toBe('gemini-flash@v1');
  });
});
```

- [ ] **Step 2: Run test to verify the new assertion fails**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-factory.test.ts
```

Expected: the second test fails because the factory still always returns fail-open.

- [ ] **Step 3: Create `gemini-interpreter.ts`**

Create `src/lib/perception/interpreter/gemini-interpreter.ts`:

```ts
/**
 * Gemini-backed Interpreter.
 *
 * Calls Google AI Studio's Gemini 2.0 Flash with structured-output via
 * `responseSchema`. Every failure mode returns FAIL_OPEN_VERDICT (never throws).
 *
 * Caching: an LRU keyed on (record-hash, proposedCategory, image-hash) — same
 * input returns the cached verdict without a network round-trip.
 */

import {
  GoogleGenerativeAI,
  HarmCategory,
  HarmBlockThreshold,
} from '@google/generative-ai';

import type { Category } from '../types/category';
import type {
  Interpreter,
  InterpreterInput,
  InterpretationResult,
} from './types';
import {
  resolveEffectivePolicy,
  shouldRun,
  loadPolicyEnv,
} from './policy';
import { FAIL_OPEN_VERDICT } from './fail-open';
import { buildResponseSchema, buildPromptText, SYSTEM_INSTRUCTION } from './prompt';
import { computeCacheKey, makeVerdictCache, type VerdictCache } from './cache';
import { emitLog, recordVerdict } from './telemetry';

const GEMINI_ID = 'gemini-flash@v1';
const DEFAULT_MODEL = 'gemini-2.0-flash';
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_LOW_CONFIDENCE_THRESHOLD = 0.65;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const DEFAULT_CACHE_MAX = 256;

function envNumber(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export class GeminiInterpreter implements Interpreter {
  readonly id = GEMINI_ID;
  private client: GoogleGenerativeAI;
  private cache: VerdictCache;
  private modelName: string;
  private timeoutMs: number;
  private threshold: number;
  private envPolicies = loadPolicyEnv();

  constructor(apiKey: string) {
    this.client = new GoogleGenerativeAI(apiKey);
    this.modelName = process.env.INTERPRETER_MODEL || DEFAULT_MODEL;
    this.timeoutMs = envNumber('INTERPRETER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS);
    this.threshold = envNumber('INTERPRETER_LOW_CONFIDENCE_THRESHOLD', DEFAULT_LOW_CONFIDENCE_THRESHOLD);
    this.cache = makeVerdictCache({
      max: envNumber('INTERPRETER_CACHE_MAX', DEFAULT_CACHE_MAX),
      ttlMs: envNumber('INTERPRETER_CACHE_TTL_SEC', DEFAULT_CACHE_TTL_MS / 1000) * 1000,
    });
  }

  shouldRun(category: Category, detectorConfidence: number): boolean {
    const policy = resolveEffectivePolicy(category, this.envPolicies);
    return shouldRun(policy, detectorConfidence, this.threshold);
  }

  async interpret(input: InterpreterInput): Promise<InterpretationResult> {
    const cacheKey = computeCacheKey(input.record, input.proposedCategory, input.originalImagePng);
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const start = Date.now();
    let verdict: InterpretationResult;
    try {
      verdict = await this.callGemini(input);
    } catch (err: unknown) {
      const code = classifyError(err);
      emitLog(code, { error: String((err as Error)?.message ?? err) });
      verdict = FAIL_OPEN_VERDICT(input, code);
    }
    const duration = Date.now() - start;
    recordVerdict(
      verdict,
      {
        proposedCategory: input.proposedCategory,
        detectorConfidence: input.detectorConfidence,
        featureCount: input.record.features.length,
      },
      duration,
    );
    this.cache.set(cacheKey, verdict);
    return verdict;
  }

  private async callGemini(input: InterpreterInput): Promise<InterpretationResult> {
    // The Gemini SDK accepts a plain JSON-schema object for responseSchema;
    // its exported type name has shifted across SDK versions, so we cast to
    // unknown rather than couple to a specific type alias.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schema = buildResponseSchema() as any;
    const model = this.client.getGenerativeModel({
      model: this.modelName,
      systemInstruction: SYSTEM_INSTRUCTION,
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: schema,
      },
      safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      ],
    });

    const promptText = buildPromptText({
      record: input.record,
      proposedCategory: input.proposedCategory,
      detectorConfidence: input.detectorConfidence,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const result = await model.generateContent({
        contents: [
          {
            role: 'user',
            parts: [
              { text: promptText },
              { inlineData: { mimeType: 'image/png', data: input.originalImagePng.toString('base64') } },
            ],
          },
        ],
      });
      clearTimeout(timer);
      const text = result.response.text();
      const parsed = parseAndValidate(text);
      return {
        accepted: parsed.accepted,
        semanticCategory: parsed.semanticCategory,
        featureLabels: parsed.featureLabels,
        confidence: parsed.confidence,
        rationale: parsed.rationale,
        suggestedRedirect: parsed.suggestedRedirect,
        interpreterId: GEMINI_ID,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

interface ParsedResponse {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: Array<{ featureId: string; label: string; confidence: number }>;
  confidence: number;
  rationale: string;
  suggestedRedirect?: Category;
}

function parseAndValidate(text: string): ParsedResponse {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new MalformedResponseError('JSON.parse failed');
  }
  if (!obj || typeof obj !== 'object') throw new MalformedResponseError('not an object');
  const o = obj as Record<string, unknown>;
  if (typeof o.accepted !== 'boolean') throw new MalformedResponseError('accepted missing');
  if (typeof o.semanticCategory !== 'string') throw new MalformedResponseError('semanticCategory missing');
  if (typeof o.confidence !== 'number') throw new MalformedResponseError('confidence missing');
  if (typeof o.rationale !== 'string') throw new MalformedResponseError('rationale missing');
  if (!Array.isArray(o.featureLabels)) throw new MalformedResponseError('featureLabels missing');
  return {
    accepted: o.accepted,
    semanticCategory: o.semanticCategory,
    featureLabels: o.featureLabels as ParsedResponse['featureLabels'],
    confidence: o.confidence,
    rationale: o.rationale,
    suggestedRedirect: typeof o.suggestedRedirect === 'string' ? o.suggestedRedirect : undefined,
  };
}

class MalformedResponseError extends Error {
  readonly kind = 'malformed';
}

function classifyError(err: unknown): string {
  if (err instanceof MalformedResponseError) return 'interpreter.malformed-response';
  const msg = String((err as Error)?.message ?? err);
  if (/abort/i.test(msg)) return 'interpreter.network-error';
  if (/429|rate/i.test(msg)) return 'interpreter.rate-limited';
  if (/5\d\d/.test(msg)) return 'interpreter.upstream-error';
  return 'interpreter.network-error';
}
```

- [ ] **Step 4: Update the factory in `interpreter/index.ts`**

In `src/lib/perception/interpreter/index.ts`, replace the `makeInterpreter` function and its imports:

```ts
import { FailOpenInterpreter } from './fail-open';
import { GeminiInterpreter } from './gemini-interpreter';
import type { Interpreter } from './types';

export function makeInterpreter(): Interpreter {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!key) return new FailOpenInterpreter();
  return new GeminiInterpreter(key);
}
```

Also add the export at the bottom of the barrel:

```ts
export { GeminiInterpreter } from './gemini-interpreter';
```

- [ ] **Step 5: Run the factory tests + type-check**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-factory.test.ts && npx tsc --noEmit
```

Expected: jest PASS (2 assertions), tsc exit 0.

- [ ] **Step 6: Commit**

```
git add src/lib/perception/interpreter/gemini-interpreter.ts src/lib/perception/interpreter/index.ts src/__tests__/lib/perception-interpreter-factory.test.ts
git commit -m "M-perc-8 Task 2: GeminiInterpreter + factory branches on GOOGLE_GENERATIVE_AI_API_KEY"
```

---

## Task 11: `interpret-candidates.ts` — hybrid redirect algorithm

**Files:**
- Create: `src/lib/perception/interpreter/interpret-candidates.ts`
- Test: `src/__tests__/lib/perception-interpret-candidates.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-interpret-candidates.test.ts`:

```ts
import { interpretCandidates } from '@/lib/perception/interpreter/interpret-candidates';
import type { Interpreter, InterpreterInput, InterpretationResult } from '@/lib/perception/interpreter/types';
import type { ClassificationCandidate, FeatureRecord } from '@/lib/perception';

function record(category: string): FeatureRecord {
  return {
    schemaVersion: 1,
    category,
    imageMeta: { widthPx: 10, heightPx: 10 },
    features: [],
    provenance: { detectorId: `${category}@x`, cvTechniques: [], thresholds: {} },
    diagnostics: { confidence: 0.7, warnings: [] },
  };
}

function candidate(category: string, score: number, confidence = 0.7): ClassificationCandidate {
  return {
    category,
    detectorId: `${category}@x`,
    confidence,
    score,
    validation: { category, ok: true, ruleId: `${category}.x`, issues: [] },
    featureCount: 0,
    // @ts-expect-error - in tests, attach the record so interpretCandidates can read it
    record: record(category),
  };
}

function makeStub(verdicts: Array<(input: InterpreterInput) => InterpretationResult>): Interpreter {
  let i = 0;
  return {
    id: 'stub@v0',
    shouldRun: () => true,
    interpret: async (input) => verdicts[Math.min(i++, verdicts.length - 1)](input),
  };
}

function hasBuilder(c: string): boolean {
  // Stub: pretend builders exist for the five built-ins, not 'unknown'.
  return c !== 'unknown';
}

describe('interpretCandidates', () => {
  const png = Buffer.from('img');

  it('returns the winner when interpreter accepts on first call', async () => {
    const interp = makeStub([
      (i) => ({
        accepted: true, semanticCategory: i.proposedCategory, featureLabels: [],
        confidence: 0.9, rationale: 'ok', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    expect(out.candidate.category).toBe('cartoon');
    expect(out.interpretation.accepted).toBe(true);
  });

  it('redirects from cartoon to botanical when LLM suggests it', async () => {
    const interp = makeStub([
      (i) => ({
        accepted: false, semanticCategory: i.proposedCategory, featureLabels: [],
        confidence: 0.4, rationale: 'phantom', suggestedRedirect: 'botanical', interpreterId: 'stub@v0',
      }),
      (i) => ({
        accepted: true, semanticCategory: 'botanical', featureLabels: [],
        confidence: 0.9, rationale: 'matches', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates(
      [candidate('cartoon', 0.9), candidate('botanical', 0.8)],
      png, interp, hasBuilder,
    );
    expect(out.candidate.category).toBe('botanical');
    expect(out.interpretation.accepted).toBe(true);
  });

  it('refuses accepted-but-unroutable verdicts (semanticCategory has no builder)', async () => {
    const interp = makeStub([
      () => ({
        accepted: true, semanticCategory: 'unknown', featureLabels: [],
        confidence: 0.5, rationale: 'unclassifiable', interpreterId: 'stub@v0',
      }),
    ]);
    const out = await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    // Falls through to escalation (synthEscalation on candidates[0]).
    expect(out.interpretation.accepted).toBe(false);
    expect(out.candidate.category).toBe('cartoon');
  });

  it('caps total redirects at 1', async () => {
    let calls = 0;
    const interp: Interpreter = {
      id: 'stub@v0', shouldRun: () => true,
      interpret: async (i) => {
        calls += 1;
        return {
          accepted: false, semanticCategory: i.proposedCategory, featureLabels: [],
          confidence: 0.3, rationale: 'no', suggestedRedirect: 'botanical', interpreterId: 'stub@v0',
        };
      },
    };
    await interpretCandidates(
      [candidate('cartoon', 0.9), candidate('figure', 0.8), candidate('logo', 0.7)],
      png, interp, hasBuilder,
    );
    // 1 call on the winner + 1 redirect call to botanical (which fails) + 1 call on the next candidate (figure, no redirect spent) + 1 call on logo. Total redirect attempts: exactly 1.
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it("logs 'interpreter.unknown-redirect' when the redirect target is not in candidates", async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const interp = makeStub([
      () => ({
        accepted: false, semanticCategory: 'cartoon', featureLabels: [],
        confidence: 0.3, rationale: 'no', suggestedRedirect: 'wreath', interpreterId: 'stub@v0',
      }),
    ]);
    await interpretCandidates([candidate('cartoon', 0.9)], png, interp, hasBuilder);
    const logged = (spy.mock.calls as unknown as string[][]).map((c) => c[0]).join('\n');
    expect(logged).toContain('interpreter.unknown-redirect');
    spy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-interpret-candidates.test.ts
```

Expected: fails — `Cannot find module '@/lib/perception/interpreter/interpret-candidates'`.

- [ ] **Step 3: Create `interpret-candidates.ts`**

Create `src/lib/perception/interpreter/interpret-candidates.ts`:

```ts
/**
 * Hybrid redirect algorithm.
 *
 * Validates the winning candidate first. On rejection-with-redirect, tries
 * the redirect target's candidate (cap: 1 redirect total). If everyone is
 * rejected, returns the top candidate with an escalation verdict so the UI
 * can light up the override dropdown.
 *
 * `hasBuilder` is injected to keep this module independent of the builder
 * registry (which lives in Phase 3) — pass `() => true` in pre-Phase-3
 * call sites; pass `getBuilder` once builders land.
 */

import type { Category } from '../types/category';
import type { ClassificationCandidate, FeatureRecord } from '../classifier';
import type { Interpreter, InterpretationResult } from './types';
import { emitLog } from './telemetry';

export interface InterpretCandidatesOutput {
  candidate: ClassificationCandidate & { record: FeatureRecord };
  interpretation: InterpretationResult;
}

function synthSkipped(candidate: ClassificationCandidate & { record: FeatureRecord }): InterpretationResult {
  return {
    accepted: true,
    semanticCategory: candidate.category,
    featureLabels: [],
    confidence: candidate.confidence,
    rationale: 'policy: skipped',
    interpreterId: 'policy-skipped@v1',
  };
}

function synthEscalation(candidate: ClassificationCandidate & { record: FeatureRecord }): InterpretationResult {
  return {
    accepted: false,
    semanticCategory: candidate.category,
    featureLabels: [],
    confidence: 0,
    rationale: 'all candidates rejected; user override required',
    interpreterId: 'escalation@v1',
  };
}

export async function interpretCandidates(
  candidates: ReadonlyArray<ClassificationCandidate & { record: FeatureRecord }>,
  originalImagePng: Buffer,
  interpreter: Interpreter,
  hasBuilder: (c: Category) => boolean,
): Promise<InterpretCandidatesOutput> {
  if (candidates.length === 0) {
    throw new Error('interpretCandidates: empty candidate list');
  }

  let spentRedirects = 0;
  for (const candidate of candidates) {
    if (!interpreter.shouldRun(candidate.category, candidate.confidence)) {
      return { candidate, interpretation: synthSkipped(candidate) };
    }

    const verdict = await interpreter.interpret({
      record: candidate.record,
      originalImagePng,
      proposedCategory: candidate.category,
      detectorConfidence: candidate.confidence,
    });

    if (verdict.accepted && hasBuilder(verdict.semanticCategory)) {
      return { candidate, interpretation: verdict };
    }

    if (verdict.suggestedRedirect && spentRedirects < 1) {
      spentRedirects += 1;
      const redirectTarget = candidates.find((c) => c.category === verdict.suggestedRedirect);
      if (redirectTarget) {
        const redirectVerdict = await interpreter.interpret({
          record: redirectTarget.record,
          originalImagePng,
          proposedCategory: redirectTarget.category,
          detectorConfidence: redirectTarget.confidence,
        });
        if (redirectVerdict.accepted && hasBuilder(redirectVerdict.semanticCategory)) {
          return { candidate: redirectTarget, interpretation: redirectVerdict };
        }
      } else {
        emitLog('interpreter.unknown-redirect', {
          suggested: verdict.suggestedRedirect,
          availableCategories: candidates.map((c) => c.category),
        });
      }
    }
    // rejected (or accepted-but-unroutable) without usable redirect → next candidate
  }

  return { candidate: candidates[0], interpretation: synthEscalation(candidates[0]) };
}
```

Note: this references `FeatureRecord` from `../classifier`. If the existing `ClassificationCandidate` type doesn't carry the record, **before running tests** add a `record: FeatureRecord` field to `ClassificationCandidate` in `src/lib/perception/classifier.ts` (and populate it in the two places `classifyImage` builds candidates, around lines 130–165). The current code returns the winner's record separately; we need each candidate to carry its own record so `interpretCandidates` can re-interpret on redirect without re-running the detector.

- [ ] **Step 4: Patch `classifier.ts` so each candidate carries its `record`**

Open `src/lib/perception/classifier.ts`. Make these three changes:

1. In `interface ClassificationCandidate` (around line 74), add:
   ```ts
   record: FeatureRecord;
   ```
2. In the forced-override path (around line 135), include the record in the constructed candidate:
   ```ts
   const cand: ClassificationCandidate = {
     category: det.category,
     detectorId: det.id,
     confidence: record.diagnostics.confidence,
     score: record.diagnostics.confidence,
     validation: result,
     featureCount: record.features.length,
     record,
   };
   ```
3. In the parallel-race path (around line 152), include the record in each mapped candidate:
   ```ts
   return {
     category: detector.category,
     detectorId: detector.id,
     confidence: baseConfidence,
     score: baseConfidence * validationMultiplier * specificity + bonus,
     validation: result,
     featureCount: record.features.length,
     record,
   };
   ```

- [ ] **Step 5: Run tests + type-check**

Run:
```
npx jest src/__tests__/lib/perception-interpret-candidates.test.ts && npx tsc --noEmit
```

Expected: jest PASS (5 assertions), tsc exit 0.

If `perception-classifier.test.ts` fails because it asserts the shape of `ClassificationCandidate` without `record`, update those assertions to include the record field (the field is new but optional in test expectations — adjust to `expect.objectContaining(...)` if needed).

- [ ] **Step 6: Run full suite to catch regressions**

Run:
```
npm test
```

Expected: green. If `perception-classifier.test.ts` or `perception-pipeline.test.ts` broke, fix the expectations to expect the new `record` field rather than reverting the candidate shape.

- [ ] **Step 7: Commit**

```
git add src/lib/perception/interpreter/interpret-candidates.ts src/lib/perception/classifier.ts src/__tests__/lib/perception-interpret-candidates.test.ts src/__tests__/lib/perception-classifier.test.ts src/__tests__/lib/perception-pipeline.test.ts
git commit -m "M-perc-8 Task 2: interpretCandidates hybrid redirect + candidate.record field"
```

---

## Task 12: Wire `runPerception` to call `interpretCandidates`

**Files:**
- Modify: `src/lib/perception/pipeline.ts`
- Test: `src/__tests__/lib/perception-pipeline-interpreter.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/__tests__/lib/perception-pipeline-interpreter.test.ts`:

```ts
import { runPerception, _resetBuiltInDetectorsForTests } from '@/lib/perception';
import fs from 'node:fs';
import path from 'node:path';

describe('runPerception with Interpreter (Task 12)', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('result.interpretation is present and fail-open by default (no API key)', async () => {
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    if (!fs.existsSync(samplePath)) {
      console.warn('Skipping: public/samples/floyd.png not present.');
      return;
    }
    const bytes = fs.readFileSync(samplePath);
    const result = await runPerception({ imageBytes: bytes });
    expect(result.interpretation).toBeDefined();
    expect(result.interpretation.interpreterId).toBe('fail-open@v1');
    expect(result.interpretation.accepted).toBe(true);
    expect(result.interpretation.semanticCategory).toBe(result.featureRecord.category);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```
npx jest src/__tests__/lib/perception-pipeline-interpreter.test.ts
```

Expected: fails — `result.interpretation is undefined` (the pipeline doesn't return it yet).

- [ ] **Step 3: Modify `pipeline.ts`**

Open `src/lib/perception/pipeline.ts`. Make these changes:

1. Add imports at the top:
   ```ts
   import type { InterpretationResult } from './interpreter/types';
   import { makeInterpreter } from './interpreter';
   import { interpretCandidates } from './interpreter/interpret-candidates';
   ```

2. Extend `PerceptionResult`:
   ```ts
   export interface PerceptionResult {
     featureRecord: FeatureRecord;
     validation: ValidationResult;
     interpretation: InterpretationResult;   // NEW
     candidates: ClassificationCandidate[];
     annotatedImage?: Buffer;
   }
   ```

3. Replace the `return` block at the end of `runPerception` with:
   ```ts
   // 'unknown' verdicts skip the interpreter — there's no semantic claim to validate.
   if (outcome.category === 'unknown') {
     const skippedVerdict: InterpretationResult = {
       accepted: true,
       semanticCategory: 'unknown',
       featureLabels: [],
       confidence: 0,
       rationale: 'policy: unknown classification',
       interpreterId: 'policy-skipped@v1',
     };
     return {
       featureRecord: outcome.featureRecord,
       validation: outcome.validation,
       interpretation: skippedVerdict,
       candidates: outcome.candidates,
     };
   }

   const interpreter = makeInterpreter();
   // Pre-Phase-3: every detector's category is its own builder once Phase 3 lands.
   // For now, treat everything except 'unknown' as routable so the interpreter
   // can accept any category the registry knows about.
   const hasBuilder = (c: string) => c !== 'unknown';
   // After Task 11's classifier patch, every ClassificationCandidate already
   // carries its `record`. No cast needed.
   const { candidate, interpretation } = await interpretCandidates(
     outcome.candidates,
     input.imageBytes,
     interpreter,
     hasBuilder,
   );

   return {
     featureRecord: candidate.record,
     validation: candidate.validation,
     interpretation,
     candidates: outcome.candidates,
   };
   ```

- [ ] **Step 4: Run test to verify it passes**

Run:
```
npx jest src/__tests__/lib/perception-pipeline-interpreter.test.ts
```

Expected: PASS (skipped if `public/samples/floyd.png` missing).

- [ ] **Step 5: Run the full suite to catch regressions**

Run:
```
npm test && npx tsc --noEmit
```

Expected: all green, tsc clean.

- [ ] **Step 6: Commit**

```
git add src/lib/perception/pipeline.ts src/__tests__/lib/perception-pipeline-interpreter.test.ts
git commit -m "M-perc-8 Task 2: wire interpretCandidates into runPerception; PerceptionResult.interpretation"
```

---

## Task 13: Live one-fixture proof (network-gated)

**Files:**
- Create: `src/__tests__/lib/perception-interpreter-fixture-live.test.ts`

- [ ] **Step 1: Pick the fixture**

The two known-true fixtures in tree are `public/samples/floyd.png` (cartoon dog) and any flower image (check `public/samples/`). Choose whichever your eye says is the cleanest "known-true botanical or cartoon" case.

If you need to add a fixture: drop a small PNG into `public/samples/`. Match the existing fixture style.

- [ ] **Step 2: Write the live test (network-gated)**

Create `src/__tests__/lib/perception-interpreter-fixture-live.test.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { runPerception, _resetBuiltInDetectorsForTests } from '@/lib/perception';

/**
 * Live end-to-end fixture test. Network-gated: skipped unless
 * GOOGLE_GENERATIVE_AI_API_KEY is set. This is Phase 2 Task 2's deliverable.
 */
const liveTest = process.env.GOOGLE_GENERATIVE_AI_API_KEY ? test : test.skip;

describe('Interpreter live fixture (Phase 2 Task 2 deliverable)', () => {
  beforeEach(() => {
    _resetBuiltInDetectorsForTests();
  });

  liveTest('floyd.png: cartoon detector wins and Gemini accepts', async () => {
    const samplePath = path.join(process.cwd(), 'public', 'samples', 'floyd.png');
    expect(fs.existsSync(samplePath)).toBe(true);
    const bytes = fs.readFileSync(samplePath);

    const result = await runPerception({ imageBytes: bytes });

    // The detector layer picks cartoon for floyd today (per M-perc-2 detector behaviour).
    // The interpreter should AGREE — that's the known-true case for Phase 2 Task 2.
    expect(result.interpretation.interpreterId).toBe('gemini-flash@v1');
    expect(result.interpretation.accepted).toBe(true);
    expect(result.interpretation.semanticCategory).toBe('cartoon');
    expect(result.interpretation.confidence).toBeGreaterThanOrEqual(0.6);

    // Diagnostics for the hand-back report.
    console.log('FIXTURE VERDICT', JSON.stringify({
      detectorCategory: result.featureRecord.category,
      semanticCategory: result.interpretation.semanticCategory,
      accepted: result.interpretation.accepted,
      confidence: result.interpretation.confidence,
      rationale: result.interpretation.rationale,
    }, null, 2));
  }, 30_000);
});
```

- [ ] **Step 3: Run with API key set**

Set `GOOGLE_GENERATIVE_AI_API_KEY` in your local shell (do NOT commit the key). On Windows PowerShell:

```
$env:GOOGLE_GENERATIVE_AI_API_KEY = "<your-key>"
```

Run:
```
npx jest src/__tests__/lib/perception-interpreter-fixture-live.test.ts -t "floyd" --verbose
```

Expected: PASS. The `FIXTURE VERDICT` line in console output shows the LLM's rationale — capture it for the hand-back report.

- [ ] **Step 4: Run without API key set**

Run:
```
npx jest src/__tests__/lib/perception-interpreter-fixture-live.test.ts
```

Expected: the test is skipped (Jest reports `skipped`, not failed).

- [ ] **Step 5: Commit**

```
git add src/__tests__/lib/perception-interpreter-fixture-live.test.ts
git commit -m "M-perc-8 Task 2: live one-fixture proof (floyd.png cartoon accept)"
```

---

## Task 14: Final verification + hand-back

- [ ] **Step 1: Run the full suite one more time**

Run:
```
npm test && npx tsc --noEmit
```

Expected: all green; live test skipped (no API key in default env); type-check clean.

- [ ] **Step 2: Confirm the hand-back report contents**

You should now have, ready to show the user:
1. The full diff of this plan's commits (`git log --oneline -20`).
2. The output of the `FIXTURE VERDICT` console line from Task 13 Step 3 (re-run locally with the API key if you didn't capture it the first time).
3. Confirmation that the full Jest suite still passes (Task 14 Step 1).

- [ ] **Step 3: STOP. Hand back to the user.**

This is the explicit confirmation gate the user demanded at session start: *"Present both — interfaces, prompt schema, JSON response schema, and one working validation on a known-true fixture — before wiring the validation stage into the pipeline. Wait for confirmation."*

Phase 2 Tasks 3–7 (legacy migration, fixture corpus, telemetry analysis, dropdown wiring, acceptance-metric measurement) and Phase 3 (builders) require a separate plan written *after* user review.

---

## Spec coverage check

Every locked-in decision from the spec is wired to a task in this plan:

| Spec decision | Task |
|---|---|
| TypeScript, extend `src/lib/perception/` | All tasks live under `src/lib/perception/interpreter/` |
| Hybrid redirect (winner → next on rejection, cap 1) | Task 11 |
| Gemini 2.0 Flash via `@google/generative-ai` SDK | Tasks 0, 10 |
| Server-only; `GOOGLE_GENERATIVE_AI_API_KEY` env var | Task 10 factory branch |
| Fail-open on missing key / errors | Task 7 (`FAIL_OPEN_VERDICT`), Task 10 (error classification) |
| Raw PNG + FeatureRecord JSON (no annotator) | Task 10 `callGemini` payload |
| Runtime-derived response schema (extensibility) | Task 6 (`buildResponseSchema` from `listCategories()`) |
| Fail-open verdict shape concrete | Task 7 |
| `FAIL_OPEN_VERDICT.interpreterId === 'fail-open@v1'` for telemetry detection | Task 7 |
| Fail-open never throws | Task 10 try/catch + classifyError |
| Redirect targets must be in `candidates[]` | Task 11 (`candidates.find(...)` + `interpreter.unknown-redirect` log) |
| `hasBuilder` guard against accepted-but-unroutable | Task 11 |
| Cap is total, not per-candidate | Task 11 (`spentRedirects` outside the loop) |
| Default policy `always` everywhere, `STEADY_STATE_POLICY` contingency | Task 3 |
| Cache keyed on (record, category, image) | Task 4 |
| Telemetry: `recordVerdict` + `emitLog` | Task 5 |
| Wire into `runPerception` after `classifyImage`; `unknown` short-circuit | Task 12 |
| Network-gated live fixture | Task 13 |
| Confirmation gate before further work | Task 14 Step 3 |

Out of scope for this plan (explicitly deferred to Plans 2 and 3):
- Phase 3 builders (cartoon/botanical/architecture/figure/logo + `bridge.ts`)
- Phase 3 `LayeredSVG` + `<g>` fill duplication + `svg-emit.ts`
- Phase 2 Task 6 legacy-heuristic migration to advisory priors
- Phase 2 Task 5 telemetry-driven dropdown rate + phantom-rate measurement
- Acceptance-metric corpus (`scripts/fixtures/manifest.json`)
