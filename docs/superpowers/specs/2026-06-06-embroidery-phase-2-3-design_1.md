# Embroidery Pipeline — Phases 2 & 3 Design

**Status:** Brainstormed 2026-06-06. Awaiting user review before implementation plan.
**Source prompt:** [embroidery_refactor_prompt.md](../../../embroidery_refactor_prompt.md) + the Phase 2/3 follow-on pasted at session start.

---

## Problem

Two gaps surfaced after Phase 1's detection-registry refactor:

1. **Phantom detection.** Deterministic detectors hit empirical thresholds without semantic grounding. A flower's petals + center pattern-match to "circle + contour" primitives that should only fire on cartoon faces. The user-facing category dropdown is the *primary* path on common real-world fixtures rather than the documented escape hatch.
2. **Unconsumed FeatureRecords.** Detectors emit rich semantic features (petals, spires, silhouettes, skeletons), but the downstream stitch pipeline still consumes a flat polygonal SVG. The spec's promise — "features grouped into named layers organized by thread color" — is unrealized. The bridge from `runPerception` to the stitch pipeline literally throws "not yet wired" at [src/lib/embroidery-engine.ts:25](../../../src/lib/embroidery-engine.ts#L25).

Phase 2 closes gap 1 (a semantic-validation layer between detection and consumption). Phase 3 closes gap 2 (a builder registry that turns a validated `FeatureRecord` into a `LayeredSVG`). Phase 2 lands first because Phase 3's builders need a trustworthy *category routing decision* — the builder for the chosen category is the one that runs. Builders do not broadly consume the validator's per-feature labels (see § "Label consumption scope" below); they consume `semanticCategory`. One narrow carve-out exists: the figure builder substitutes LLM-provided labels into `SubFeature.name` (e.g. `left-extreme` → `trumpet`), exploiting the placeholder naming the detector already documents at [figure/index.ts:22-26](../../../src/lib/perception/detectors/figure/index.ts#L22).

## Non-goals

- Replacing the existing deterministic validation gate (`validation/gate.ts`). It's the spec's QA gate (Stage 7) and stays.
- Touching the stitch pipeline (`src/lib/processing/stitch-pipeline/`). Phase 3 emits SVG the existing pipeline can already consume, by duplicating group-level fill/stroke onto child paths.
- Building an annotated-image renderer (the deferred M-perc-8 task). Gemini 2.0 Flash reasons fine over raw image + FeatureRecord JSON for our use case; the annotator is a future quality lift.

## Locked-in decisions

| # | Decision | Choice |
|---|---|---|
| 1 | Implementation language | TypeScript; extend existing `src/lib/perception/` |
| 2 | Interpreter insertion point | Hybrid: validate winning candidate; on rejection-with-redirect, fall back to next-best (cap 1 redirect total) |
| 3 | LLM provider | Google AI Studio — Gemini 2.0 Flash via `@google/generative-ai` SDK with `responseSchema` structured output |
| 4 | Runtime | Server-only (Vercel API routes + `scripts/`). `GOOGLE_GENERATIVE_AI_API_KEY` env var |
| 5 | Fallback | None (no Anthropic). Missing key / network failure / malformed JSON → fail-open verdict |
| 6 | LLM input | Raw PNG + `FeatureRecord` JSON. No annotated overlay (deferred) |
| 7 | LayeredSVG format | Real SVG XML with `<g id="...">` groups + sidecar JSON metadata; group fill/stroke duplicated onto each child `<path>` |
| 8 | Doc scope | Phase 2 + Phase 3 together (this document) |
| 9 | Existing deterministic gate | Stays; runs alongside the new Interpreter |

## Architecture

```
ingestImage
   │
   ▼
classifyImage  ──────────────────────  (existing; unchanged)
   │  returns ranked candidates [winner, next, ...]
   ▼
┌─────────────────────────────────────┐
│ Interpreter (NEW — Phase 2)         │
│  validate(winner)                    │
│  on reject-with-redirect → next      │
│  cap: 1 redirect total               │
│  fail-open on LLM unreachable        │
└─────────────────────────────────────┘
   │  { accepted, semanticCategory,
   │    featureLabels, confidence,
   │    rationale, suggestedRedirect? }
   ▼
┌─────────────────────────────────────┐
│ SemanticSVGBuilder registry         │
│  (NEW — Phase 3)                    │
│  one builder per category            │
│  emits LayeredSVG (XML + sidecar)    │
└─────────────────────────────────────┘
   │  LayeredSVG.svgXml + LayeredSVG.metadata
   ▼
existing stitch pipeline (unchanged;
group fill/stroke duplicated on
each child <path>)
```

Two registries (`Detector` + `SemanticSVGBuilder`), parallel keys (`Category`). Adding a new category = register one detector + one builder. No pipeline edits.

## Phase 2 — Semantic Validation Layer

### New types (`src/lib/perception/interpreter/types.ts`)

```ts
import type { Category } from '../types/category';
import type { Feature, FeatureRecord } from '../types/feature-record';

export type FeatureId = string;                    // e.g. "eye-0", "petal-3"
export type InterpreterPolicy = 'always' | 'low_confidence_only' | 'off';

export interface FeatureLabel {
  featureId: FeatureId;
  label: string;        // free-text semantic label
  confidence: number;   // 0..1
}

export interface InterpretationResult {
  accepted: boolean;
  semanticCategory: Category;
  featureLabels: FeatureLabel[];
  confidence: number;        // 0..1 overall verdict
  rationale: string;         // audit string; telemetry only
  suggestedRedirect?: Category;
  interpreterId: string;     // e.g. "gemini-flash@v1", "fail-open@v1"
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

The name `InterpretationResult` avoids collision with the existing `ValidationResult` in [validation/types.ts:37](../../../src/lib/perception/validation/types.ts#L37).

### Gemini JSON response schema

Sent with every call via Gemini's `responseSchema` parameter — guarantees parseable JSON without retries.

**Schema is built at runtime from the detector registry** so that adding a new detector + builder is genuinely a two-file change. Hardcoding the enum to today's five built-ins would break the architectural promise that adding a category requires no pipeline edits.

```ts
import { listCategories } from '../registry/registry';

function buildResponseSchema() {
  const allCategories = listCategories();                       // includes 'unknown'
  const redirectTargets = allCategories.filter(c => c !== 'unknown');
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
            label:     { type: 'string' },
            confidence:{ type: 'number' },
          },
        },
      },
      confidence: { type: 'number' },
      rationale:  { type: 'string' },
      suggestedRedirect: { type: 'string', enum: redirectTargets },
    },
  };
}
```

The prompt's category list is similarly built from `listCategories()` so it stays in sync with the schema. `unknown` is allowed as a semantic verdict (validator can declare "this is unclassifiable") but is not a valid redirect target.

### Prompt

```
SYSTEM:
You are a feature-validation auditor for an embroidery image-conversion
pipeline. Deterministic computer vision has detected features in an image
and proposed a category. Your job is NOT to detect features. Validate
that the detected features semantically match the proposed category,
label each one, and either accept, reject, or redirect to a different
category. Reply ONLY with JSON matching the supplied schema.

USER (text):
Proposed category: <proposedCategory>
Detector confidence: <detectorConfidence>
FeatureRecord (abbreviated):
<feature-list with featureId, kind, bbox/key-geometry>

Rules:
  - If features match: accepted=true, label each, confidence ≥ 0.6.
  - If features don't match: accepted=false. Set suggestedRedirect to a
    category that fits the image better, or omit if unsure.
  - Never invent features that aren't in the input list.

USER (inline image): <base64 PNG>
```

`temperature: 0`. 10 s timeout.

### Hybrid redirect algorithm

Pseudocode for `interpretCandidates`, called by `runPerception` after `classifyImage`:

```
spent_redirects = 0
for candidate in candidates (sorted desc by score):
  if not interpreter.shouldRun(candidate.category, candidate.confidence):
    return { candidate, interpretation: synthSkipped(candidate) }

  verdict = await interpreter.interpret({ record, originalImagePng, proposedCategory, detectorConfidence })

  if verdict.accepted and hasBuilder(verdict.semanticCategory):
    return { candidate, interpretation: verdict }
  # accepted-but-unroutable (e.g. semanticCategory === 'unknown'): the verdict
  # is schema-legal but no builder can consume it. Do NOT return it — fall
  # through to escalation so it never reaches the bridge as a hard throw.

  if verdict.suggestedRedirect and spent_redirects < 1:
    spent_redirects += 1
    redirect_target = candidates.find(c => c.category == verdict.suggestedRedirect)
    if redirect_target:
      redirect_verdict = await interpreter.interpret({ record: redirect_target.record, ... })
      if redirect_verdict.accepted and hasBuilder(redirect_verdict.semanticCategory):
        return { candidate: redirect_target, interpretation: redirect_verdict }
    continue  # redirect failed or unroutable; fall through

  continue  # rejected (or accepted-but-unroutable) without usable redirect; fall through

return { candidate: candidates[0], interpretation: synthEscalation(candidates[0]) }
```

`hasBuilder(category)` is `getBuilder(category) !== undefined` — the same registry the bridge consults. `unknown` is the canonical unroutable verdict (the validator declaring "I can't place this"), but the guard is written against builder presence, not a hardcoded `unknown` check, so it stays correct if the builder and category registries ever drift.

Cap is **total**, not per-candidate ("cap at one redirect to avoid loops").

### Pipeline integration

[pipeline.ts:86](../../../src/lib/perception/pipeline.ts#L86):

```ts
const outcome = await classifyImage(image, override, classifyOpts);

if (outcome.category === 'unknown') {
  return { ...outcome, interpretation: synthSkipped(outcome.candidates[0] ?? null) };
}

const interpreter = makeInterpreter();   // Gemini if key set, else fail-open
const { candidate, interpretation } = await interpretCandidates(
  outcome.candidates, input.imageBytes, interpreter,
);

return {
  featureRecord: candidate.record,
  validation: candidate.validation,
  interpretation,
  candidates: outcome.candidates,
};
```

`classifyImage` itself is unchanged — keeps deterministic classifier testable independent of the LLM.

### Per-category policy (`src/lib/perception/interpreter/policy.ts`)

**Default: `always` for every category. It ships and stays.** `low_confidence_only` and `off` exist as a documented contingency (`STEADY_STATE_POLICY`, below) flipped in *only if* free-tier quota becomes the binding constraint.

```ts
export const DEFAULT_POLICY: Readonly<Record<Category, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',
  figure: 'always',
  botanical: 'always',
  architecture: 'always',
  logo: 'always',
  unknown: 'off',          // guarded before the interpreter runs; never reached
});
```

**Rationale for `always` as the permanent default (not a time-boxed measurement window).** The earlier draft staged this as "measure for N images / 14 days, then dial back." For this project's profile that inverts the right default, on this design's own numbers:

- The policy only diverges from `low_confidence_only` on *high-confidence non-cartoon winners* — everywhere else it's 1 call/image regardless (see § Quota budget). The steady-state saving is therefore ~+1 call per high-confidence botanical/architecture/logo image, which is nowhere near the 1500/day free-tier ceiling at hobby cadence.
- A time-boxed window proves too little. "Zero phantoms over the window ⇒ safe to dial back" is absence-of-evidence, and at this project's image cadence the window is dominated by the 14-day clock over a tiny sample. Dialing back on a handful of observations re-creates the exact blind spot — a high-confidence winner that's actually wrong in a direction the window never sampled — that running `always` was meant to eliminate.
- Keeping `always` permanent removes an operational step (the env flip) and a judgment call (did the window actually prove safety?) that can be forgotten or gotten wrong.

**Contingency — `STEADY_STATE_POLICY`.** Flip to this *only* if telemetry shows the interpreter call volume approaching the quota ceiling. It trades the high-confidence-non-cartoon backstop for ~50% fewer calls:

```ts
export const STEADY_STATE_POLICY: Readonly<Record<Category, InterpreterPolicy>> = Object.freeze({
  cartoon: 'always',          // phantom-detection-prone; never dialed back
  figure: 'always',           // phantom-detection-prone; never dialed back
  botanical: 'low_confidence_only',
  architecture: 'low_confidence_only',
  logo: 'low_confidence_only',
  unknown: 'off',
});
```

Switching is a per-category `INTERPRETER_POLICY_<CATEGORY>` env-var flip; no code change. **If this design moves toward a multi-user product** (call volume scaling with users), revisit: there the steady-state savings become material and a proper measurement window — over a large, fast-accumulating corpus where the safety inference actually holds — is worth running before dialing back.

### Quota budget

Worst case is one Gemini call per candidate that the LLM rejects, plus one redirect call: with 5 registered detectors that's **6 calls per fully-rejected image**. Free-tier Gemini Flash gives 1500 requests/day; worst-case throughput is ~250 fully-rejected images/day. Typical case (winner accepts on the first call) is 1 call/image. With the default `always`-everywhere policy, every conversion makes at least one call, so daily image throughput is bounded below by ~1500 typical-case conversions — far above hobby cadence. If free-tier quota ever becomes the binding constraint, flip the non-phantom-prone categories to `STEADY_STATE_POLICY` (§ Per-category policy); that drops them to `low_confidence_only` and roughly halves call volume. Both are config-only changes.

### Failure ladder and the fail-open verdict

**Explicit fail-open verdict shape.** Every fail-open path emits this exact verdict so the rest of the pipeline has a defined contract:

```ts
const FAIL_OPEN_VERDICT = (input: InterpreterInput, reasonCode: string): InterpretationResult => ({
  accepted: true,                              // do not block conversion
  semanticCategory: input.proposedCategory,    // accept detector's category
  featureLabels: [],                           // no labels available
  confidence: 0,                               // signal "no LLM evidence"
  rationale: `fail-open: ${reasonCode}`,
  interpreterId: 'fail-open@v1',               // tag for telemetry
});
```

**Operational intent.** Fail-open trades latency safety for the phantom-detection backstop. When Gemini is down, behavior reverts to Phase-1 (detector winner stands). This is *visible*: `interpreterId === 'fail-open@v1'` and `confidence === 0` together identify every fail-open verdict in telemetry. The acceptance criteria include a tracked **fail-open rate** to ensure phantom-rate measurements aren't silently invalidated by Gemini outages.

| Failure | Action | Logged code |
|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` unset | Factory returns fail-open at startup | `interpreter.disabled` (once) |
| Network error / timeout (10 s) | `FAIL_OPEN_VERDICT` | `interpreter.network-error` |
| HTTP 429 | `FAIL_OPEN_VERDICT` | `interpreter.rate-limited` |
| HTTP 5xx | `FAIL_OPEN_VERDICT` | `interpreter.upstream-error` |
| Schema-mismatched response | `FAIL_OPEN_VERDICT`; no retry | `interpreter.malformed-response` |
| `suggestedRedirect` unknown to candidate set | Treat as "rejected without redirect"; fall through | `interpreter.unknown-redirect` |

The Interpreter never throws.

### Redirect-target invariant

`interpretCandidates` searches for the redirect target in the already-computed `candidates[]` array. This is currently always sufficient because [classifier.ts:147](../../../src/lib/perception/classifier.ts#L147) runs every registered detector — `candidates[]` is the full registry on every call. **Invariant:** any redirect target the LLM names must be in `candidates[]`. If `classifyImage` is ever optimized to short-circuit (e.g. accept early on a high-confidence winner), the redirect logic must be amended to re-run the redirect target's detector before passing its record to the interpreter; otherwise redirects become no-ops outside the original candidate set.

### Gate vs. interpreter precedence

The deterministic gate ([validation/gate.ts](../../../src/lib/perception/validation/gate.ts)) and the new Interpreter are orthogonal. The gate checks structural completeness ("does this cartoon record have ≥2 eyes + a smile?"). The Interpreter checks semantic correctness ("do those eyes mean it's actually a face vs. lens flares on a flower?"). Precedence rules:

- **Interpreter is authoritative on category routing.** If it accepts, the pipeline routes to that category's builder regardless of gate result.
- **Gate failures become UI warnings, never blocks**, when the Interpreter accepts. The gate's `issues[]` survive on `PerceptionResult.validation.issues` for surfacing in the UI; pipeline does not stop.
- **Gate result on a redirect target** is the gate result for the redirected category, computed against the redirect target's record (not the original winner's).

### Caching

LRU keyed on `sha256(canonicalize(record) + '|' + proposedCategory + '|' + sha256(image))`. Default capacity 256, TTL 1 hour, both env-tunable. In-memory per Vercel instance; cold starts wipe — acceptable.

### Telemetry

`recordVerdict(verdict, candidate, durationMs)` emits one JSON log line per call. On Vercel: function logs. Offline: a sidecar `scripts/replay-perception-corpus.mts` (already exists in tree) replays a labeled fixture set into the same shape and aggregates phantom rate, redirect frequency, agreement scores. No user-identifying content (no image bytes, filenames, URLs).

### Legacy-heuristic migration

The spec's Task 6 calls for migrating `sourceLooksLineArt`, `sourceLooksSoftRendered`, `likelyFlatGraphic`. **Choice: downgrade to advisory priors** fed into the Gemini user message ("detector advisory: this looks line-art / soft-rendered / flat-graphic"). The Interpreter sees the prior but isn't bound by it. Removing them outright is a follow-up once telemetry confirms the LLM verdict consistently agrees.

## Phase 3 — Feature-Driven Embroidery Output

### New types (`src/lib/perception/builders/types.ts`)

```ts
export interface LayerMetadata {
  id: string;                  // e.g. "petals_outer"
  threadColor: string;         // hex
  stitchOrder: number;
  sourceFeatureIds: string[];
}

export interface LayeredSVG {
  svgXml: string;
  metadata: Record<string, LayerMetadata>;
  category: Category;
}

export interface SemanticSVGBuilderInput {
  record: FeatureRecord;
  interpretation: InterpretationResult;
  originalImagePng: Buffer;
  hoopMm: { widthMm: number; heightMm: number };
}

export interface SemanticSVGBuilder {
  readonly category: Category;
  readonly id: string;
  build(input: SemanticSVGBuilderInput): Promise<LayeredSVG>;
}
```

### The `<g>` fill-duplication detail

The existing SVG parser at [svg-parser.ts:45](../../../src/lib/processing/stitch-pipeline/svg-parser.ts#L45) extracts paths via flat regex; it does not resolve `<g>` attribute inheritance. Builders must emit:

```xml
<g id="petals_outer" fill="#c8324f" data-thread-color="#c8324f" data-stitch-order="3">
  <path d="..." fill="#c8324f" />     <!-- duplicated on every child -->
</g>
```

Group-level attributes carry semantic intent; the per-path duplicates keep the existing stitch pipeline working. Shared helper `svg-emit.ts` does the duplication so individual builders don't have to remember.

### Per-category feature → layer mapping

| Category | Layers | Thread-color source |
|---|---|---|
| Cartoon | `face_outline`, `eye_whites`, `pupils`, `eyebrows`, `mouth` | Default skin/black palette |
| Botanical | `petals_outer`, `petals_inner`, `leaves`, `stem`, `center` (one per detected feature) | Centroid pixel sampling on original image (`record.colorRegions` is not populated by the botanical detector today; corrected from earlier draft) |
| Architecture | `spires_{n}`, `base_outline`, `ornament_{n}` | Monochrome default; UI-overridable |
| Figure | `body_outline`, `fill_axis`, `detail_{name}` where `{name}` comes from `SubFeature.name` (LLM-substituted when available; see "Label consumption scope" below) | Centroid pixel sampling on original image |
| Logo | One layer per `LogoMarkFeature` | `LogoMarkFeature.rgb` (the only thread-color source that already exists on a feature) |

Stitch-order defaults: fills (10) → outlines (20) → small details (30). Builders leave gaps for user reordering.

**Centroid sampling.** `utils/sample-thread-color.ts` returns the **median RGB over a 5×5 patch** centered on the sample point, not a single pixel. Antialiased edges produce garbage thread colors from single-pixel reads; the patch median is the cheapest defense.

**Document order mirrors `stitchOrder`.** Because the existing stitch parser ignores `<g>` attributes, document order is the only stitch-order signal the parser sees. `utils/svg-emit.ts` sorts groups by `stitchOrder` ascending before emit, so the existing parser's per-path output order matches the metadata.

### Label consumption scope

Phase 3 builders consume `interpretation.semanticCategory` (for routing) but do **not** broadly consume `interpretation.featureLabels`. The only label-consumption today is one narrow case:

- **Figure builder** substitutes LLM-provided labels into `SubFeature.name` when `featureLabels[i].confidence ≥ 0.6`. The figure detector explicitly anticipates this at [figure/index.ts:22-26](../../../src/lib/perception/detectors/figure/index.ts#L22): "A future model-driven step can rename them ('trumpet', 'raised-arm', 'sword') without touching this detector." The substitution turns `detail_left-extreme` into `detail_trumpet` in the LayeredSVG output.

Broader label consumption (e.g. naming cartoon eye-whites by LLM label rather than by side) is **coupled to the annotator deferral** — VLMs reason holistically about images and ground coordinates weakly, so a label like "this bbox is the left eye" is unreliable without a feature-overlay PNG to ground it. The narrow figure case escapes this because it labels by `featureId` (the LLM picks from a finite list of sub-features), not by coordinate.

If future work wants to enable broader label-driven layer naming, the annotator (M-perc-8) must land first.

### Pipeline integration

New file `src/lib/perception/bridge.ts`:

```ts
export async function buildLayeredSvg(
  result: PerceptionResult,
  hoopMm: { widthMm: number; heightMm: number },
  originalImagePng: Buffer,
): Promise<LayeredSVG> {
  installBuiltInBuilders();

  // Route on the authoritative category. Per § "Gate vs. interpreter precedence"
  // the interpreter's semanticCategory wins when present; it equals the detector
  // category on accept and on fail-open (FAIL_OPEN_VERDICT carries proposedCategory),
  // so this is detector category in the common case and the *corrected* category
  // after a redirect.
  const routingCategory = result.interpretation?.semanticCategory
    ?? result.featureRecord.category;

  const builder = getBuilder(routingCategory);
  if (!builder) {
    // Defense in depth. interpretCandidates already refuses to *return* an accepted
    // verdict whose semanticCategory has no builder (it falls through to
    // synthEscalation, whose category is candidates[0] — always a real,
    // builder-backed detector category). Reaching here means a registry drift bug,
    // not a user-facing condition. Fail open to the highest-scoring detector
    // category rather than throwing mid-conversion.
    const fallback = getBuilder(result.featureRecord.category);
    if (!fallback) {
      throw new Error(
        `No builder for routed category '${routingCategory}' or detector category ` +
        `'${result.featureRecord.category}' — builder/detector registry drift.`,
      );
    }
    emitLog('bridge.unroutable-verdict', { routingCategory, fellBackTo: result.featureRecord.category });
    return fallback.build({ record: result.featureRecord, interpretation: result.interpretation, originalImagePng, hoopMm });
  }

  return builder.build({ record: result.featureRecord, interpretation: result.interpretation, originalImagePng, hoopMm });
}
```

`emitLog(code, fields)` is the same coded structured-logger that backs the failure-ladder codes (`interpreter.network-error`, `interpreter.rate-limited`, …); `bridge.unroutable-verdict` joins that namespace. It is distinct from `recordVerdict(...)` in § Telemetry, which logs per-call *verdicts*; this is an operational warning, not a verdict. Both write JSON log lines and carry no user-identifying content.

Routing on `semanticCategory` (not `featureRecord.category`) is what makes the interpreter "authoritative on category routing" actually true at the bridge — the earlier draft routed on the detector category, which would have ignored a redirect that corrected the category. The two agree except after a redirect or a relabel-on-accept; in those cases the interpreter's decision is the one that should pick the builder.

[embroidery-engine.ts:25](../../../src/lib/embroidery-engine.ts#L25):

```ts
if (engine === 'perception') {
  const result = await runPerception({ imageBytes, ... });
  const layered = await buildLayeredSvg(result, hoopMm, imageBytes);
  return digitize(layered.svgXml, settings);  // existing v1 digitizer
}
```

`LayeredSVG.metadata` is exported but not yet consumed by the stitch pipeline — a follow-on increment will wire it into per-layer UI overrides.

## File layout

```
src/lib/perception/
  interpreter/                       ← Phase 2
    types.ts
    feature-id.ts
    policy.ts
    cache.ts
    telemetry.ts
    gemini-interpreter.ts
    fail-open.ts
    index.ts                          ← factory
  builders/                          ← Phase 3
    types.ts
    registry.ts
    index.ts                          ← installBuiltInBuilders()
    cartoon-builder.ts
    botanical-builder.ts
    architecture-builder.ts
    figure-builder.ts
    logo-builder.ts
    utils/
      sample-thread-color.ts
      svg-emit.ts
      polygon-to-d.ts
  bridge.ts                          ← buildLayeredSvg

src/__tests__/lib/perception/
  interpreter-types.test.ts
  interpreter-policy.test.ts
  interpreter-cache.test.ts
  interpreter-gemini-parse.test.ts
  bridge-redirect.test.ts
  builder-cartoon.test.ts
  builder-botanical.test.ts
  builder-architecture.test.ts
  builder-figure.test.ts
  interpreter-fixture-live.test.ts   ← network-gated by GOOGLE_GENERATIVE_AI_API_KEY
```

## Environment variables

| Var | Default | Purpose |
|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` | unset (fail-open) | Gemini auth |
| `INTERPRETER_MODEL` | `gemini-2.0-flash` | Model override (use `gemini-2.5-flash` if quota permits) |
| `INTERPRETER_TIMEOUT_MS` | `10000` | Per-call timeout |
| `INTERPRETER_POLICY_<CATEGORY>` | per-category default | `always` / `low_confidence_only` / `off` |
| `INTERPRETER_LOW_CONFIDENCE_THRESHOLD` | `0.65` | `low_confidence_only` threshold |
| `INTERPRETER_CACHE_TTL_SEC` | `3600` | LRU TTL |

## Testing strategy

**Unit (no network):** `interpreter-types`, `interpreter-policy`, `interpreter-cache`, `interpreter-gemini-parse`, `bridge-redirect`, one `builder-*` per category. Branch coverage ≥ 80% per [memory: feedback_test_coverage.md].

`bridge-redirect.test.ts` must cover the routing/guard cases the redirect + bridge reconciliation introduced (all with a stubbed `Interpreter`, no network):

| Case | Setup | Expected |
|---|---|---|
| Accept on winner | interpreter accepts winner, `semanticCategory` has a builder | returns winner; bridge routes to winner's builder |
| **Redirect routes to corrected category** | cartoon winner; interpreter rejects → `suggestedRedirect: 'botanical'`; re-interpret accepts botanical | returns botanical candidate; **bridge builds the *botanical* layer, not cartoon** (guards the latent redirect-ignored bug) |
| **Accepted-but-unroutable** | interpreter returns `accepted: true, semanticCategory: 'unknown'` | `interpretCandidates` does **not** return it; falls through to `synthEscalation(candidates[0])`; bridge builds a real category |
| Redirect cap | every candidate rejected with a redirect | exactly one redirect attempted; terminates at escalation |
| Unknown redirect target | `suggestedRedirect` names a category absent from `candidates[]` | treated as reject-without-redirect; `interpreter.unknown-redirect` logged |
| Bridge drift fallback | `result.interpretation.semanticCategory` has no builder but `featureRecord.category` does | bridge logs `bridge.unroutable-verdict`, builds via detector-category fallback, does not throw |
| Bridge hard failure | neither routed nor detector category has a builder | throws the registry-drift error (the only path that throws) |

The redirect-routes-to-corrected-category and accepted-but-unroutable rows are the two that ship the guard with coverage; the rest pin the surrounding behavior so the reconciliation can't silently regress.

**Integration (network-gated):** one fixture (`public/samples/flower.png` or `floyd.png`). Skipped when API key unset. This is **Phase 2 Task 2's deliverable** — the "one working validation on a known-true fixture" the user asked for before continuing.

**Acceptance-metric corpus:** start with existing `public/samples/`. Build a labeled manifest at `scripts/fixtures/manifest.json` during Phase 2 when measuring acceptance criteria becomes blocking.

## Acceptance criteria

**Phase 2**
- [ ] Phantom-detection rate < 5% on the bug-class fixture set, **measured on Gemini-path verdicts only** (`interpreterId === 'gemini-flash@v1'`). Fail-open verdicts are excluded — they cannot make a phantom claim.
- [ ] Fail-open rate < 10% under steady production load (`interpreterId === 'fail-open@v1'` / total verdicts). Above this, the phantom-rate criterion is unreliable; treat as an availability bug, not a phantom-detection bug.
- [ ] Dropdown-override rate < 10% on real-world fixtures.
- [ ] Final-routed category agrees with human-labeled ground truth on > 80% of the manifest's logo / soft-rendered / line-art subset (the previously vague "cross-detector agreement" metric, made falsifiable).
- [ ] Legacy heuristics (`sourceLooksLineArt`, `sourceLooksSoftRendered`, `likelyFlatGraphic`) downgraded to advisory priors fed into the prompt; remove outright only after the Gemini-path agreement criterion holds without them.
- [ ] All failure modes degrade gracefully (return `FAIL_OPEN_VERDICT`) and emit telemetry.
- [ ] Per-call telemetry records exist with `interpreterId`, `proposedCategory`, `semanticCategory`, `accepted`, `confidence`, `redirectedTo`, `rationale`, `durationMs`.

**Phase 3**
- [ ] Each category has a registered `SemanticSVGBuilder` producing a `LayeredSVG`
- [ ] E2E run per category produces SVG with named `<g>` layers matching detected features
- [ ] Thread colors assigned per layer (sampled or default), UI-overridable
- [ ] Stitch-order metadata present and configurable
- [ ] Adding a new category = one detector + one builder; no pipeline edits

## Sequencing (matches the prompt's "Start Here")

1. **Phase 2 Task 1** — interfaces, policy, cache, prompt, schema. Type-only PR.
2. **Phase 2 Task 2** — `gemini-interpreter.ts`, wire into `runPerception`, one known-true fixture. **Hand back for confirmation.**
3. **Phase 2 Tasks 3–7** — full wiring, legacy migration, fixture corpus, telemetry, acceptance-metric measurement.
4. **Phase 3 Tasks 1–6** — `SemanticSVGBuilder` types, one builder per category, bridge into stitch pipeline.

## Open follow-ups (not in scope of P2/P3)

- **Annotated-image renderer (M-perc-8).** Quality lift on Interpreter accuracy. **Becomes a prerequisite** if Phase 3 broadens label consumption beyond the narrow figure-`SubFeature.name` carve-out — VLM coordinate grounding is too weak to land label-driven layers without it.
- UI for per-layer thread-color overrides reading `LayeredSVG.metadata`. Useful once builders ship.
- Stable cross-run `FeatureId`s (adding explicit `id` field to `Feature` union). Required only if cache keys need to survive detector reruns; out of scope now.
- Re-running a redirect target's detector inside `interpretCandidates` when (and if) `classifyImage` is optimized to short-circuit. Today's all-detectors-race policy makes this unnecessary.
