# Modern Embroidery Migration Readiness Checklist (12C)

Date: 2026-06-19
Status: consolidation-only (decision framework)

## Purpose

Define objective criteria for moving from diagnostics/debug modern paths to user-facing beta and eventually default export behavior.

## Phase Gates

### Gate A: Diagnostic Stability (Current Target)

Required:

1. Family diagnostics and score payload exist for logo, line-art, and patch-family fixtures.
2. `quality` artifact schema is enforced (all score fields + non-empty reasons).
3. Photo-like/manual-review remains intentionally blocked with non-unsafe reason messaging.
4. No behavior coupling from quality scoring into prepare/coordinate/export logic.

### Gate B: Beta Workflow Eligibility

Required:

1. Family-level score semantics are frozen and test-covered.
2. Representative fixture matrix per family passes without cross-family leakage.
3. Safety caps and export-debug behavior remain stable under regression tests.
4. UI communicates modern preview confidence and blocked/manual-review boundaries.

### Gate C: Default Export Candidate

Required:

1. Modern path demonstrates stable output quality across expanded fixture corpus.
2. Failure and fallback behavior are deterministic and user-explainable.
3. Performance and command-budget behavior meet production thresholds.
4. Compare harness shows no major regressions against legacy baselines for promoted families.

### Gate D: Production Hardening

Required:

1. Broad-image fuzz/fixture coverage is in CI.
2. Telemetry and diagnostics support fast triage of new failure patterns.
3. Option surface is reduced to long-lived controls only.
4. Rollback path is documented and tested.

## Current Status (2026-06-19)

- Gate A: in progress, with quality scoring and schema-gated QA artifacts now in place.
- Gate B: partial.
- Gate C: not started.
- Gate D: not started.

## CI Contract Guard

- Recommended local pre-merge command: `npm run test:embroidery-guards`
- Contract command: `npm run test:embroidery-contracts`
- Core contract command: `npm run test:embroidery-core-contracts`
- Gate B policy command: `npm run test:embroidery-gate-b-policy`
- Docs/contracts sync command: `npm run test:embroidery-doc-contracts`
- CI job lanes in `.github/workflows/embroidery-contracts.yml`:
	- `core-contracts` -> `npm run test:embroidery-core-contracts`
	- `gate-b-policy` -> `npm run test:embroidery-gate-b-policy`
	- `docs-contract-sync` -> `npm run test:embroidery-doc-contracts`
- Workflow trigger scope:
	- `pull_request` on `main`
	- `push` on `main`
- Workflow execution invariants:
	- each job checks out repository state (`actions/checkout@v4`)
	- each job sets Node runtime (`actions/setup-node@v4`)
	- contract jobs run on Node 20
	- contract test jobs install dependencies before executing test commands
- Branch protection required checks (match workflow job names exactly):
	- `core-contracts`
	- `gate-b-policy`
	- `docs-contract-sync`
- Safe update procedure for required checks:
	1. Rename or add workflow job ids in `.github/workflows/embroidery-contracts.yml`.
	2. Update required-check lists in `README.md`, `CONTRIBUTING.md`, and `.github/pull_request_template.md`.
	3. Keep this document and `docs/embroidery-modern-pipeline.md` aligned with the new job ids.
	4. Confirm ownership coverage remains in `.github/CODEOWNERS`.
	5. Run `npm run test:embroidery-doc-contracts` and `npm run test:embroidery-guards` before merge.
- Contributor-facing quick reference: `README.md` -> `Embroidery Guardrails`
- Ownership map: `.github/CODEOWNERS`
- Coverage intent:
	- manual QA artifact top-level/result schema
	- manual QA quality score field/reason schema
	- machine-readable manual QA guard summary artifact
	- machine-readable guard-summary trend diff (current vs previous summary)
	- compact human-readable guard trend report derived from the trend diff artifact
	- tiny family trend digest derived from the guard trend artifact/report for fastest checkpoint scans
	- compact family readiness snapshot derived from the guard summary/trend flow for the quickest readiness checkpoint
	- compact family readiness delta view derived from the readiness snapshot/digest flow for the fastest what-changed-since-last-run checkpoint
	- compact family readiness scorecard derived from the readiness snapshot/delta flow for the quickest one-glance operational checkpoint
	- guard summary required fields: family coverage, quality bands, blocked/manual-review exceptions, required-field presence, policy drift warnings
	- trend diff required fields: family-based coverage deltas, quality-band deltas, blocked/manual-review delta, required-field/policy-drift deltas
	- trend report required sections: family deltas, quality-band deltas, blocked/manual-review delta, required-field drift, policy drift warning delta
	- trend digest required sections: family coverage highlights, quality-band highlights, blocked/manual-review highlights, policy drift warning highlight
	- family readiness snapshot required sections: family readiness highlights, overallQuality highlights, blocked/manual-review highlights, required-field presence, policy drift warnings, first-run baseline message
	- family readiness delta required sections: family delta highlights, overallQuality delta highlights, blocked/manual-review delta highlights, required-field drift, policy drift warning delta, first-run baseline message
	- family readiness scorecard required sections: family coverage summary, overallQuality summary, blocked/manual-review summary, required-field presence, policy drift warnings, delta highlights, first-run baseline message
	- family readiness decision matrix required sections: per-family verdict, short reason summary, threshold reference, blocked/manual-review handling, first-run baseline message
	- family-level quality score semantics unit coverage
	- fixture policy metadata and family coverage floor enforcement
	- family coverage floors sourced from fixture-manifest policy constants
	- broader representative family evidence is expanded through the fixture manifest as a governance-only step, not a behavior migration
	- tiny edge-case stress evidence is tracked through manifest stress tiers/floors as a governance-only checkpoint, not a behavior migration
	- measurable Gate B family readiness policy constants
	- explicit family beta-readiness thresholds are defined in the existing policy layer (coverage floor, stress floor, allowed pipeline/bands, required-field maximum missing count, policy-drift maximum) and surfaced in readiness artifacts as governance evidence only
- Manual QA guard artifact path contract:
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
- Quickest readiness checkpoint artifact:
	- `test-results/manual-qa/qa-family-readiness-snapshot-YYYY-MM-DD.txt`
- Fastest what-changed-since-last-run checkpoint artifact:
	- `test-results/manual-qa/qa-family-readiness-delta-YYYY-MM-DD.txt`
- Quickest one-glance operational checkpoint artifact:
	- `test-results/manual-qa/qa-family-readiness-scorecard-YYYY-MM-DD.txt`
- Family-level go/no-go checkpoint artifact:
	- `test-results/manual-qa/qa-family-readiness-decision-matrix-YYYY-MM-DD.txt`
- Canonical family beta gate:
	- the family readiness decision matrix is the canonical family beta gate and the authoritative go/no-go checkpoint per family
	- verdict legend: `beta-ready=go`, `not-yet-ready=hold`, `blocked=no-go`, `manual-review-only=no-go by design`
	- `logo-flat`, `line-art`, and `patch-illustration` are gated on thresholds plus readiness evidence; `photo-like/manual-review` stays blocked by design as `manual-review-only`
	- this is a governance interpretation only and does not change embroidery routing/prepare/coordinate/writer/default-export behavior
- logo-flat family beta path:
	- `test-results/manual-qa/qa-family-beta-workflow-YYYY-MM-DD.txt` is an opt-in diagnostic-first beta workflow for the strongest family (`logo-flat`)
	- it reuses the canonical decision matrix verdicts as the go/no-go checkpoint; `logo-flat` is the active beta candidate only when its verdict is `beta-ready`
	- the opt-in workflow `analyze -> prepare -> digitize -> coordinates -> compare -> export-debug` is diagnostic-first and the default export path is unchanged
	- no other family is promoted and `photo-like/manual-review` stays blocked by design; this is a workflow description, not a behavior change
- UI beta harness for logo-flat conversions:
	- opt-in route `src/app/embroidery-beta/page.tsx` renders the thin `LogoFlatBetaHarness` component for end-to-end browser testing
	- it reuses the modern pipeline (`analyze -> prepare -> compare`) and the canonical decision matrix as the go/no-go checkpoint; it is not a new conversion engine
	- the harness is family-gated to `logo-flat` only and stays opt-in; export is unlocked only when the logo-flat beta gate verdict is `beta-ready`
	- `logo-flat` is the only beta conversion path; `line-art` and `patch-illustration` are compare-only/manual-review evidence and are never beta conversion candidates
	- non-logo examples like Floyd remain stress/compare evidence, not beta candidates; `photo-like/manual-review` stays blocked by design and the default/legacy export path is unchanged and primary
- Workflow: `.github/workflows/embroidery-contracts.yml`

## Promotion Rule

Do not promote any modern path to default export unless all requirements in Gate B and Gate C are met and documented.
