# M13 — Supplier Corrective Action Evidence Verification

## Outcome
Strengthen supplier corrective-action closure by validating submitted evidence against the approved action plan and preserving independent quality review.

## Acceptance criteria
- Link each evidence submission to a tenant-scoped supplier corrective action and current response/rework cycle.
- Capture evidence metadata, category, submitter, timestamp, version, and secure external reference; never accept arbitrary public URLs or store file bytes.
- Validate required evidence categories against the corrective-action plan and identify missing/superseded evidence deterministically.
- Require an independent quality reviewer to accept, reject, or request additional evidence with rationale.
- Prevent closure while mandatory evidence is missing or rejected; preserve all evidence versions and decisions.
- Use conditional transitions and append-only evidence/review events.
- Add bounded APIs, CAPA evidence workspace, deterministic policy tests, tenant-isolation tests, and security documentation.

## Boundaries
Evidence metadata does not prove laboratory efficacy or regulatory compliance. No file upload/download, certification, or automatic lot release.