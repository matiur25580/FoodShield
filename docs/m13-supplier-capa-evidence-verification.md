# M13 — Supplier corrective action evidence verification

## Outcome
Add versioned, category-based evidence submissions to the existing tenant-scoped supplier corrective action workflow. Each corrective action captures its required evidence categories as part of the action plan. The assigned owner submits opaque storage references; independent quality leadership reviews each version and records a rationale.

## API
All routes require a bearer token. Organization scope is derived from the active authenticated user.
- `GET /api/v1/supplier-corrective-actions/:id/evidence` — list immutable submissions, current/superseded state, review decisions and required categories.
- `POST /api/v1/supplier-corrective-actions/:id/evidence` — submit a new version for a required category during acknowledgement or rework.
- `PATCH /api/v1/supplier-capa-evidence/:id/review` — independent quality review: accept, reject or request more information with rationale.
- `GET /api/v1/supplier-capa-evidence/:id/events` — append-only submission/review event history.

## Evidence categories and versioning
A corrective action defines one or more required categories: corrective action plan, root cause analysis, implementation record, training record, effectiveness check, inspection record, laboratory report or other. A submission contains exactly one category, a secure evidence reference, authenticated submitter, cycle, version and timestamp. New submissions increment the version for that category in the current rework cycle; older versions remain queryable and are marked superseded.

## Verification controls
- Only the assigned action owner or quality leadership may submit evidence.
- Only owner/admin/quality_manager may review. The reviewer must differ from the evidence submitter, original request creator and assigned owner.
- A review decision is conditional on the evidence still being pending, current and in the active rework cycle. Stale writes return HTTP 409.
- A response cannot advance to submitted until the response summary is substantive and the latest version of every required category is accepted.
- A rework decision advances the evidence cycle; earlier evidence remains in history but cannot satisfy the new cycle.
- Every submission and review creates an immutable evidence event and an audit record. Evidence versions are not overwritten.

## Security and operational boundaries
Evidence references are restricted to opaque `vault://`, `s3://` or `gs://` identifiers; public URLs and path traversal are rejected. The application stores metadata only and does not upload, download or inspect evidence bytes. Evidence acceptance records a human review decision; it does not prove laboratory efficacy, supplier compliance or regulatory certification. The workflow does not send supplier communications or automatically release product lots.
