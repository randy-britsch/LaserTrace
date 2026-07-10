# Modern Embroidery Dirty Worktree Inventory

Date: 2026-06-19
Snapshot source: `git status --porcelain`

## Summary Counts

- Modern embroidery + QA-manifest related: 15 entries
- Generated artifacts/diagnostic outputs: 4 entries
- Unrelated/pre-existing entries outside modern embroidery focus: 115 entries

Notes:
- This workspace is heavily dirty and includes many unrelated in-flight files.
- The 12A slice should remain documentation-only in this state.

## Narrow 11C-8 Subset (Manifest Organization Slice)

Observed in status snapshot:
- `scripts/manual-qa-pass.mts`
- `src/__tests__/api/manual-qa-patch-family-expansion.test.ts`
- `src/__tests__/fixtures/embroidery-family-fixtures.ts`

Artifact note:
- `test-results/manual-qa/qa-pass-2026-06-19.json` may be untracked/ignored depending on local git ignore rules.

## Modern Embroidery + QA Related Paths (Grouped)

Runner + fixture manifest:
- `scripts/manual-qa-pass.mts`
- `src/__tests__/fixtures/`

Family/manual QA tests:
- `src/__tests__/api/manual-qa-*`

API routes:
- `src/app/api/embroidery/`

Modern embroidery implementation:
- `src/lib/embroidery/`

## Generated Artifacts / Diagnostics (Examples)

- `smoke-output.log`
- `floyd-diagnostic.svg`
- `scripts/floyd-trace.svg`
- `scripts/floyd-trace-cartoon.svg`

## Unrelated or Broader Pre-Existing Areas (Examples)

- `src/lib/processing/**`
- `src/components/**` (non-embroidery-wide UI areas)
- `src/lib/perception/**`
- `scripts/diagnose-*`, `scripts/render-*`, and other broad diagnostics
- assorted docs/specs outside this consolidation target

## Repro Commands

1. Raw snapshot

```powershell
git status --porcelain
```

2. Focused modern embroidery filter

```powershell
$s = git status --porcelain
$s | Where-Object { $_ -match 'src/lib/embroidery|src/app/api/embroidery|scripts/manual-qa-pass.mts|src/__tests__/fixtures/embroidery-family-fixtures.ts|src/__tests__/api/manual-qa' }
```

3. Narrow 11C-8 subset check

```powershell
git status --porcelain -- scripts/manual-qa-pass.mts src/__tests__/api/manual-qa-patch-family-expansion.test.ts src/__tests__/fixtures/embroidery-family-fixtures.ts test-results/manual-qa/qa-pass-2026-06-19.json
```
