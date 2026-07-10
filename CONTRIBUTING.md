# Contributing

## Development Workflow

1. Create focused changes with clear scope and test evidence.
2. Keep modern embroidery governance docs and guard commands aligned when touching contract-related files.
3. Prefer small, reviewable commits.

## Embroidery Guardrails

Use these checks when changing modern embroidery contracts, scoring, QA schemas, or guard docs/workflows.

1. Run aggregate guardrails:

```bash
npm run test:embroidery-guards
```

2. Aggregate command includes:

```bash
npm run test:embroidery-doc-contracts
npm run test:embroidery-contracts
```

3. Contract command composition includes:

```bash
npm run test:embroidery-core-contracts
npm run test:embroidery-gate-b-policy
```

4. Branch protection should require CI checks with exact job names:

```text
core-contracts
gate-b-policy
docs-contract-sync
```

5. Keep workflow trigger scope aligned with CI contract expectations:

```text
pull_request on main
push on main
```

6. Keep CI workflow execution invariants intact:

```text
every job uses actions/checkout@v4
every job uses actions/setup-node@v4
contract jobs run on Node 20
contract test jobs run npm ci before test commands
```

7. Safe required-check update order:

```text
1) Update job ids in .github/workflows/embroidery-contracts.yml
2) Update required-check lists in README.md, CONTRIBUTING.md, and .github/pull_request_template.md
3) Update docs/embroidery-modern-migration-readiness.md and docs/embroidery-modern-pipeline.md
4) Verify .github/CODEOWNERS still covers changed governance files
5) Run npm run test:embroidery-doc-contracts and npm run test:embroidery-guards
```

8. Keep references aligned across:
- `README.md` (`Embroidery Guardrails`)
- `docs/embroidery-modern-migration-readiness.md` (`CI Contract Guard`)
- `.github/workflows/embroidery-contracts.yml`
- `.github/pull_request_template.md`
- `.github/CODEOWNERS`
- `src/__tests__/fixtures/embroidery-family-fixtures.ts`
- `src/__tests__/fixtures/embroidery-fixture-policy.test.ts`
- `src/__tests__/fixtures/embroidery-fixture-policy-runtime.test.ts`
- `src/__tests__/fixtures/embroidery-beta-readiness-policy.ts`
- `src/__tests__/fixtures/embroidery-beta-readiness-policy.test.ts`

## Pull Requests

- Fill out `.github/pull_request_template.md`.
- Include test evidence for changed behavior and guardrails.
- Call out risk level and rollback plan.
