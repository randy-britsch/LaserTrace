## Summary

- Describe what changed.
- Include why this change is needed.

## Validation

- [ ] I ran the relevant local tests for this change.
- [ ] I included test evidence in this PR description.

## Embroidery Guardrails (if touching modern embroidery)

- [ ] I ran `npm run test:embroidery-guards`.
- [ ] I validated split contract lanes where relevant:
  - `npm run test:embroidery-core-contracts`
  - `npm run test:embroidery-gate-b-policy`
- [ ] I verified required CI checks are configured by exact job name:
  - `core-contracts`
  - `gate-b-policy`
  - `docs-contract-sync`
- [ ] I confirmed docs/contracts references remain aligned:
  - `README.md` -> `Embroidery Guardrails`
  - `docs/embroidery-modern-migration-readiness.md` -> `CI Contract Guard`
  - `.github/workflows/embroidery-contracts.yml`

## Risk

- Describe risk level (low/medium/high) and rollback approach.
