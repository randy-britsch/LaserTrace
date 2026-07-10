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

## Review Checklist For Changes

1. Name the single stage contract being changed.
2. State which adjacent stage boundaries remain unchanged.
3. Include at least one family fixture proving no cross-family leakage.
4. If adding diagnostics, verify no behavior coupling into prepare/coordinate/export logic.
