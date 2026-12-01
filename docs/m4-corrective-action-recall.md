# M4 — Corrective action and recall intelligence

## Nonconformance risk register
The risk register is organization-scoped and computes a deterministic score from severity, current containment state and overdue corrective-action due date. Scores are prioritization aids; they are not regulatory risk determinations.

## Corrective action lifecycle
1. Create a corrective action against an open/contained nonconformance with root cause, action plan, active organization member owner, due date and optional secure evidence reference.
2. Move planned work to in progress.
3. Submit evidence for pending verification.
4. Owner/admin/quality manager verifies or rejects the action.
5. A nonconformance may move from open to contained and then resolved; resolution requires at least one verified corrective action.

## Recall lifecycle
- Draft: record the initiating lot, reason and severity; the system snapshots all upstream/downstream lots connected by tenant-scoped genealogy.
- Assessing: quality team reviews the scope and impact.
- Approved: quality leadership records approval.
- Active: the application marks all snapshot lots as recalled and appends lot events.
- Closed: internal case close-out after the response work is complete.
- Withdrawn: draft or assessment is withdrawn before activation.

The scope is a timestamped snapshot. It does not automatically expand when later genealogy links are added. Reassess by creating a new case if scope changes materially.

## Evidence pack
`GET /api/v1/recalls/:id/evidence-pack` returns structured JSON containing the recall, scoped lots, genealogy links, lot events, HACCP inspections, temperature readings, laboratory results, nonconformances, corrective actions and recall lifecycle events.

## API surface
- `GET /api/v1/quality/risk-register`
- `GET /api/v1/corrective-actions`
- `POST /api/v1/nonconformances/:id/corrective-actions`
- `PATCH /api/v1/corrective-actions/:id`
- `PATCH /api/v1/nonconformances/:id/status`
- `GET|POST /api/v1/recalls`
- `GET /api/v1/recalls/:id/impact`
- `PATCH /api/v1/recalls/:id/status`
- `GET /api/v1/recalls/:id/evidence-pack`

## Operational boundaries
Recall activation updates internal lot status and audit records only. It does not send customer, supplier, regulator, SMS, email or public notices. Evidence references are metadata pointers only; this milestone does not implement file storage or upload. FoodShield does not certify compliance or replace qualified food-safety professionals.
