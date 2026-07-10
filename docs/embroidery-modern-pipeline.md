# Modern Embroidery Pipeline (12A Consolidation)

Date: 2026-06-19
Status: consolidation-only documentation slice (no behavior changes)

## Purpose

This document maps the current modern embroidery pipeline boundaries and ownership so future work can be reviewed against architecture and family expectations rather than fixture-specific behavior.

12C follow-on consolidation docs:
- `docs/embroidery-modern-stage-contracts.md`
- `docs/embroidery-modern-option-ownership.md`
- `docs/embroidery-modern-migration-readiness.md`

## End-to-End Stage Map

1. Analyze (`/api/embroidery/analyze`)
- Input: image data
- Output: detected type, recommended pipeline, stitchability signals
- Boundary: classification only

2. Prepare (`/api/embroidery/prepare`)
- Input: image + traced SVG
- Output: embroidery objects + summary + family diagnostics
- Family modules:
  - logo prep/recovery
  - patch simplification
  - patch regularization
  - patch prep diagnostics
- Boundary: segmentation/object creation and family diagnostics only

3. Digitize (`/api/embroidery/digitize`)
- Input: prepared objects
- Output: stitch plan (operations)
- Boundary: operation planning/order/trim policy only

4. Coordinates (`/api/embroidery/coordinates`)
- Input: stitch plan
- Output: physical coordinate commands + preview SVG
- Boundary: physical stitch generation only

5. Compare (`/api/embroidery/compare`)
- Input: SVG + comparison options
- Output: legacy vs modern metrics/deltas/debug
- Boundary: preview/comparison orchestration and gating only

6. Export Debug (`/api/embroidery/export-debug`)
- Input: coordinate plan
- Output: machine-file payload for debug/preview
- Boundary: debug export path only

## Legacy/Default Export Boundary

- Default export path remains legacy-first.
- Modern paths are gated/opt-in in comparison/debug contexts.
- No default export migration is part of this consolidation.

## Family Expectations Source of Truth

Centralized fixture manifest:
- `src/__tests__/fixtures/embroidery-family-fixtures.ts`

Families currently represented:
- `logo-flat`
- `line-art`
- `patch-illustration`
- `photo-like-manual-review`

Consumers wired to manifest:
- `scripts/manual-qa-pass.mts`
- `src/__tests__/api/manual-qa-patch-family-expansion.test.ts`

## Option Ownership (Current)

Prepare-stage options (segmentation/object creation only):
- `patchSimplification`
- `patchRegularization`
- classification routing inputs

Coordinate-stage options (physical stitch generation only):
- `pathAwareFill`
- fill spacing/angle
- stitch length and command caps

Compare/export-debug options (preview/gating only):
- `enablePatchModernPreview`
- `patchPrep`
- `preparedFillCount`
- `preparedObjects`
- `patchCoordinateSafety`

UI options (user-visible opt-ins only):
- comparison toggles
- modern preview opt-in toggles
- export-debug trigger toggles

## Safety Gates

- Patch preview remains opt-in.
- Coordinate command caps remain active.
- Family leakage checks remain explicit:
  - Westlake/logo: no patchPipelineDebug
  - SLC/line-art: no patchPipelineDebug

## Standard Family QA Commands

0. Run all embroidery guard checks (recommended before merge)

```powershell
npm.cmd run test:embroidery-guards
```

0a. CI contract lanes (workflow job intent)

```text
core-contracts -> npm run test:embroidery-core-contracts
gate-b-policy -> npm run test:embroidery-gate-b-policy
docs-contract-sync -> npm run test:embroidery-doc-contracts
```

0b. Branch protection required checks (exact job names)

```text
core-contracts
gate-b-policy
docs-contract-sync
```

1. Focused family test

```powershell
npm.cmd test -- --runInBand --silent src/__tests__/api/manual-qa-patch-family-expansion.test.ts
```

2. Regenerate manual QA artifact from manifest-backed runner

```powershell
npx.cmd tsx scripts/manual-qa-pass.mts
```

Expected outputs:
- `test-results/manual-qa/qa-pass-YYYY-MM-DD.json`
- `test-results/manual-qa/qa-guard-summary-YYYY-MM-DD.json`
- `test-results/manual-qa/qa-guard-trend-YYYY-MM-DD.json`
- `test-results/manual-qa/qa-guard-trend-report-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-guard-trend-digest-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-family-readiness-snapshot-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-family-readiness-delta-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-family-readiness-scorecard-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-family-readiness-decision-matrix-YYYY-MM-DD.txt`
- `test-results/manual-qa/qa-family-beta-workflow-YYYY-MM-DD.txt`

Quickest readiness checkpoint:
- `test-results/manual-qa/qa-family-readiness-snapshot-YYYY-MM-DD.txt`

Fastest what-changed-since-last-run checkpoint:
- `test-results/manual-qa/qa-family-readiness-delta-YYYY-MM-DD.txt`

Quickest one-glance operational checkpoint:
- `test-results/manual-qa/qa-family-readiness-scorecard-YYYY-MM-DD.txt`

Family-level go/no-go checkpoint:
- `test-results/manual-qa/qa-family-readiness-decision-matrix-YYYY-MM-DD.txt`

Canonical family beta gate:
- the family readiness decision matrix is the canonical family beta gate and the authoritative go/no-go checkpoint per family
- verdict legend: `beta-ready=go`, `not-yet-ready=hold`, `blocked=no-go`, `manual-review-only=no-go by design`
- `logo-flat`, `line-art`, and `patch-illustration` are gated on thresholds plus readiness evidence; `photo-like/manual-review` stays blocked by design as `manual-review-only`
- governance interpretation only; no routing/prepare/coordinate/writer/default-export behavior change

logo-flat family beta path:
- `test-results/manual-qa/qa-family-beta-workflow-YYYY-MM-DD.txt` is an opt-in diagnostic-first beta workflow for the strongest family (`logo-flat`)
- it reuses the canonical decision matrix verdicts as the go/no-go checkpoint; `logo-flat` is the active beta candidate only when its verdict is `beta-ready`
- the opt-in workflow `analyze -> prepare -> digitize -> coordinates -> compare -> export-debug` is diagnostic-first and the default export path is unchanged
- no other family is promoted and `photo-like/manual-review` stays blocked by design; this is a workflow description, not a behavior change

UI beta harness for logo-flat conversions:
- opt-in route `src/app/embroidery-beta/page.tsx` renders the thin `LogoFlatBetaHarness` component for end-to-end browser testing
- it reuses the modern pipeline (`analyze -> prepare -> compare`) and the canonical decision matrix as the go/no-go checkpoint; it is not a new conversion engine
- the harness is family-gated to `logo-flat` only and stays opt-in; export is unlocked only when the logo-flat beta gate verdict is `beta-ready`
- `logo-flat` is the only beta conversion path; `line-art` and `patch-illustration` are compare-only/manual-review evidence and are never beta conversion candidates
- non-logo examples like Floyd remain stress/compare evidence, not beta candidates; `photo-like/manual-review` stays blocked by design and the default/legacy export path is unchanged and primary

logo-flat wordmark classification (analyzer family detection):
- `src/lib/embroidery/analyze.ts` adds a strict `isFlatWordmarkLogo` heuristic to `classifyEmbroideryMetrics` so flat, high-contrast wordmarks and simple brand marks (filled letterforms, minimal real colors, large flat regions, no gradients) are recommended as `logo-fill` even when they are monochrome on an opaque background and anti-aliasing inflates the raw color count (e.g. the NiCE wordmark)
- the heuristic only relaxes the existing monochrome/opaque gate for the logo path; line-art still routes to `line-running` (caught earlier), and photo-like/illustration inputs are kept out via gradient, tiny-detail, component-count and dominant-color guards (e.g. detailed monochrome photos like Laie-Temple stay `manual-review`)
- a diagnostic-only `classificationReason` (`flat-wordmark-logo` | `logo-signals` | `line-art-signals` | `complex-source` | `logo-fallback`) is surfaced on `EmbroideryAnalysis`; it never changes routing, prepare, coordinate, writer, or default-export behavior and the canonical decision matrix remains the go/no-go checkpoint
- no other family is promoted and `photo-like/manual-review` stays blocked by design

logo-flat wordmark preservation:
- `src/lib/embroidery/logo-object-prep.ts` adds an opt-in (default-on) wordmark heuristic that only runs inside the `logo-fill` (logo-flat) prep path; no other family calls it
- `detectWordmarkContext` recognizes a horizontal row of letter-like closed regions sharing a baseline band and excludes background-sized blocks via a height cap
- when a wordmark is detected, the tiny-region floor is relaxed (`wordmarkMinLetterAreaMm2`) so solid letterforms are kept as fill/satin instead of collapsing into ignored outline fragments, and thin wordmark stroke detail is routed to review instead of dropped
- background-like large regions stay protected as review through the existing fill-safety check; non-logo families and the default export path are unchanged

logo-flat stage-by-stage diagnostics (wordmark collapse investigation):
- `src/lib/embroidery/logo-stage-trace.ts` builds a read-only `LogoStageTrace` that is attached to `pipelineDebug.logoStageTrace` only for the `logo-fill` (logo-flat) classification mode
- it is diagnostic-only: it reuses values the modern pipeline already computed and never changes routing, prepare, coordinate, writer, or default-export behavior
- it reports compact per-stage evidence for `prepare` (surviving/fill/satin/running/review/ignored counts and preserved wordmark letters), `stitch plan` (ops + skipped review), `coordinates` (stitch/command/thread-change counts), and `preview/export` (success, bytes, preview present)
- `fidelityLossStage` names the first stage where the wordmark shape appears to lose fidelity (`prepare`/`stitch-plan`/`coordinates`/`preview`/`none`) to localize the NiCE wordmark collapse
- the trace is never emitted for line-art, patch-illustration, or photo-like/manual-review runs; `photo-like/manual-review` stays blocked by design

3. Validate patch debug scope quickly

```powershell
(Select-String -Path "test-results/manual-qa/qa-pass-$(Get-Date -Format yyyy-MM-dd).json" -Pattern '"patchPipelineDebug"').Count
```

## Dirty Worktree Inventory

See:
- `docs/embroidery-modern-worktree-inventory-2026-06-19.md`

This inventory is a prerequisite checkpoint before additional behavior slices.
