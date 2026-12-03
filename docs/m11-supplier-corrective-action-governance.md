# M11 — Supplier corrective action request governance

## Purpose
Create accountable supplier corrective action requests (SCARs) from supplier assurance findings and food-safety nonconformances. Track internal acknowledgement, response/evidence intake, independent quality verification, rework and closure.

## API
- `GET /api/v1/supplier-corrective-actions` — tenant-scoped register with optional status/supplier filters and bounded pagination.
- `POST /api/v1/supplier-corrective-actions` — create a request linked to a same-tenant supplier, active internal owner, optional supplier assessment and optional nonconformance.
- `PATCH /api/v1/supplier-corrective-actions/:id/status` — controlled acknowledgement, response submission, rework, independent verification and closeout.
- `GET /api/v1/supplier-corrective-actions/:id/events` — ordered append-only lifecycle events.

## Controls
- Organization scope is derived from the authenticated session. Supplier, assessment, nonconformance/lot and owner references are checked in the same organization.
- Quality leadership creates and reviews requests; assigned owner records supplier response and evidence references; independent quality leadership verifies.
- Requester and assigned owner cannot verify the response.
- A response requires a substantive summary and approved `vault://`, `s3://` or `gs://` evidence pointer. No evidence bytes are uploaded or served.
- Conditional state updates and per-record event sequence protect against stale concurrent transitions; all transitions create immutable events and audit records.

## Boundaries
This is an internal supplier-quality governance register. It does not send supplier email, operate a supplier portal, certify supplier compliance, automatically block purchasing or release lots, or establish regulatory approval. Qualified food-safety leadership retains decision authority.
