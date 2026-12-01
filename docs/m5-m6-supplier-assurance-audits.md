# M5/M6 — Supplier assurance and audit readiness

## M5: Supplier assurance assessments
- `POST /api/v1/supplier-assessments` creates an organization-scoped assessment for an existing supplier.
- Each answer has a unique question key, a weight from 0.1 to 10, a result (`pass`, `partial`, `fail` or `not_applicable`) and an optional secure evidence reference.
- Scoring is deterministic: pass earns full weight, partial earns half weight, fail earns zero; not-applicable questions are excluded. The response includes score, risk band and answer counts.
- `GET /api/v1/supplier-assessments` supports supplier and status filters.
- Owner/admin/quality-manager review can accept, conditionally accept or reject a submitted assessment with mandatory notes. Reviewed assessments are immutable through this workflow.
- Submission and review produce append-only organization audit events.

## M6: Internal audit programme
- `POST /api/v1/internal-audits` schedules an audit against an active facility in the current organization. Audit codes are unique per organization.
- `GET /api/v1/internal-audits` lists audits and supports status filtering.
- The checklist is fixed when the audit is scheduled. Audits move planned → in_progress → completed, or planned → cancelled.
- Completion requires every scheduled checklist item to have a result. Failed items require an evidence reference. Completion stores passed/finding counts and status history.
- Completed and cancelled audits are terminal. Audit creation and changes produce append-only audit events.

## Security and evidence boundaries
Every read/write is scoped from the authenticated organization; client-supplied organization identifiers are not accepted. Supplier assessments and audits use role-gated writes. Evidence references are metadata pointers only; no upload/storage mechanism is added. Scores are deterministic operational decision support, not certification or legal/regulatory conclusions.

## Validation
Run `npm run typecheck`, `npm test` and `npm run build` from the repository root.
