# Modern Embroidery Stage Contracts (12C)

Date: 2026-06-19
Status: consolidation-only (no behavior changes)

## Contract Intent

This document defines stage-level contracts and invariants for the modern embroidery path. Every future change should state which stage contract it touches and must not couple behavior across unrelated stages.

## Stage Contracts

### 1. Analyze (`/api/embroidery/analyze`)

- Input:
  - Raw image payload (`imageData`)
- Output:
  - Detected type and recommended pipeline (`logo-fill`, `line-running`, `patch-simplified`, `manual-review`)
  - Stitchability score and warnings
- Must do:
  - Classification and stitchability signaling only
- Must not do:
  - Object segmentation, stitch operations, coordinate generation, writer/export decisions

### 2. Prepare (`/api/embroidery/prepare`)

- Input:
  - Image + traced SVG + optional family-specific prepare options
- Output:
  - `EmbroideryObject[]` role assignments (`fill`, `satin`, `running`, `review`, `ignored`)
  - Summary counts/warnings
  - Family diagnostics (`logoPrep`, `patchPrep`) when relevant
- Must do:
  - Family-aware segmentation and object-role preparation
- Must not do:
  - Coordinate command generation or machine writer output

### 3. Digitize (`/api/embroidery/digitize`)

- Input:
  - Prepared objects
- Output:
  - Stitch operations (`StitchPlan`)
- Must do:
  - Stitch operation planning, ordering, and trim policy
- Must not do:
  - Physical coordinates or writer-format encoding

### 4. Coordinates (`/api/embroidery/coordinates`)

- Input:
  - Stitch operations (`StitchPlan`)
- Output:
  - `StitchCoordinatePlan` with physical stitch commands and summary
  - Preview SVG artifacts
- Must do:
  - Physical command generation and coordinate safety constraints
- Must not do:
  - Family routing or writer format encoding

### 5. Compare (`/api/embroidery/compare`)

- Input:
  - Traced SVG + compare options + optional modern preview gating payload
- Output:
  - Legacy vs modern metrics, warnings/errors, and deltas
  - Optional modern debug payloads for QA
- Must do:
  - Comparison orchestration and diagnostics
- Must not do:
  - Redefine prepare/digitize/coordinate logic

### 6. Export Debug (`/api/embroidery/export-debug`)

- Input:
  - `StitchCoordinatePlan`
- Output:
  - Debug machine-file payload and export warnings
- Must do:
  - Debug writer path only
- Must not do:
  - Default export migration or production writer replacement

## Cross-Stage Invariants

- Analyze decides recommendation; downstream stages may consume recommendation but must not mutate classification semantics.
- Prepare emits object-role evidence; quality scoring reads evidence but does not influence prepare behavior.
- Coordinates enforce command safety caps independent of family-specific quality scores.
- Compare and manual QA scoring remain diagnostics-only and must not auto-enable default export.

## Legacy SVG Handoff Contract

The legacy/default image-backed export path is still SVG-first. Its current boundary is:

```text
image/color trace -> canonical embroidery SVG roles -> stitch-pipeline parser -> stitch elements -> plan assembly -> machine writer
```

Shared SVG role names and values live in `src/lib/embroidery-svg-contract.ts`. Producer code should emit these constants, and parser/planner code should consume the same contract instead of matching ad hoc string literals.

Current canonical role attributes:

- `data-trace-mode`: trace provenance such as `cartoon-render` or `source-detail`
- `data-fill-mode`: fill intent such as `solid` or `sparse`
- `data-detail-mode`: detail intent such as `line`
- `data-stitch-role`: explicit stitch roles such as `fill-region`, `underlay-fill`, `detail-line`, `final-outline`, `tiny-detail`, `source-outline`, and `source-detail`; `underlay-fill` is fill-equivalent for stitch planning but identifies base fill geometry that should render below later detail/color passes
- `data-source-region-id`, `data-source-region-ids`, `data-source-region-role`: stable source-region ownership for image-backed paths; singular IDs mean one source region, plural IDs mean merged group provenance, and homogeneous groups may also carry a shared source-region role. This is separate from stitch behavior so a source region can preserve identity while family policy chooses fill, running, outline, review, or suppression
- `data-thread-color`: thread/color-group metadata on generated SVG groups
- `data-line-art-source-ink`, `data-line-art-fill-overlay`, `data-solid-fill`, `data-sparse-fill`: legacy compatibility flags consumed at the SVG parser boundary

Rules for future changes:

- Add or rename SVG role semantics in the contract module first.
- Add a contract test proving emitted attributes parse into `SvgPathData` as intended.
- Keep production references to embroidery SVG contract attributes routed through `src/lib/embroidery-svg-contract.ts`; `npm run test:embroidery-doc-contracts` audits this outside tests.
- Keep PES/DST/JEF writers serialization-only; they must not infer visual roles from source images or SVG attributes.
- Avoid adding sample-specific meaning in both color trace and stitch planning. If a visual role is needed, emit it once in canonical SVG and consume it downstream.

## Review Checklist For Changes

1. Name the single stage contract being changed.
2. State which adjacent stage boundaries remain unchanged.
3. Include at least one family fixture proving no cross-family leakage.
4. If adding diagnostics, verify no behavior coupling into prepare/coordinate/export logic.
