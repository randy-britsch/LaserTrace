# Modern Embroidery Option Ownership Matrix (12C)

Date: 2026-06-19
Status: consolidation-only (no behavior changes)

## Purpose

This matrix makes option ownership explicit so toggles are reviewed in the correct stage and can be retired intentionally.

## Prepare-Stage Options (Object Construction Ownership)

- `patchSimplification`
  - Owner: prepare stage
  - Scope: patch/illustration segmentation simplification and cleanup
  - Must not leak into: coordinate writer behavior
- `patchRegularization`
  - Owner: prepare stage
  - Scope: contour closure and fill-candidate regularization
  - Must not leak into: compare/export policy

## Coordinates-Stage Options (Physical Stitch Ownership)

- `pathAwareFill`
  - Owner: coordinates stage
  - Scope: fill command generation strategy
  - Must not leak into: analyze classification
- `defaultFillAngleDeg`
  - Owner: coordinates stage
  - Scope: fill angle geometry
- `defaultFillSpacingMm`, `defaultSatinSpacingMm`, `defaultRunningStitchLengthMm`
  - Owner: coordinates stage
  - Scope: physical stitch spacing/length defaults
- `maxCoordinateCommands` (via safety payload)
  - Owner: coordinate safety policy
  - Scope: hard cap against command explosion

## Compare/Preview Gating Options (Diagnostics Ownership)

- `enablePatchModernPreview`
  - Owner: compare stage
  - Scope: opt-in modern preview lane for patch-family QA
- `patchPrep`, `preparedFillCount`, `preparedObjects`
  - Owner: compare diagnostics wiring
  - Scope: pass-through evidence only
- `patchCoordinateSafety`
  - Owner: compare diagnostic configuration
  - Scope: safety envelope for patch preview experiments

## QA/Scoring Options (Artifact Ownership)

- `scoreEmbroideryQuality(...)` input payloads
  - Owner: manual QA and diagnostics
  - Scope: family-level visual-quality scoring evidence
  - Explicit non-ownership: no pipeline behavior control

## UI Ownership (User Workflow)

- Modern preview toggles and comparison settings
  - Owner: UI workflow layer
  - Scope: explicit opt-in behavior
  - Must not do: silently promote modern debug output to default export

## Retirement / Cleanup Policy

1. Every option must declare owner stage and intended lifetime (`experimental`, `beta`, `default`).
2. Option removal requires:
   - tests proving default-safe behavior,
   - docs update in this matrix,
   - migration-readiness criteria review.
3. No option may have dual ownership across prepare and coordinate stages.
