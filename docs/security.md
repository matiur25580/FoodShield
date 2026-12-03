# Security baseline

## M1 controls
- Helmet provides baseline HTTP security headers.
- CORS is restricted to the configured client origin.
- JSON request bodies are capped at 1 MB.
- Environment configuration is validated at startup; secrets must not be committed.
- MongoDB connection errors prevent API startup.
- Unexpected API errors return generic messages; diagnostic details remain server-side.

## M2 identity and tenant controls
- Passwords use scrypt with a random per-user salt; password hashes are never returned by API responses.
- HMAC-SHA256 access tokens expire after eight hours and are verified with timing-safe signature comparison.
- Every protected request reloads the active user and role from MongoDB; role and organization are not trusted from client input.
- Every supplier, facility and audit query is constrained by the authenticated user's organization ID.
- Supplier/facility codes are unique within an organization; lifecycle changes are validated and audited.
- Member administration is limited to owner/admin; the owner cannot be reassigned or modified by the role endpoint.
- Audit event fields are immutable at the Mongoose schema layer; no mutation API is exposed.

## M3/M4 food-safety controls
- All corrective-action, nonconformance, recall, lot, evidence and genealogy reads/writes derive organization scope from the authenticated session.
- Corrective action owners must be active members of the same organization; resolution requires quality-leadership verification.
- Recall impact is a timestamped genealogy snapshot. Approval is required before activation; activation changes only scoped tenant lots and appends lot/recall events.
- Recall evidence packs are generated from organization-scoped records. Evidence references are opaque `vault://`, `s3://` or `gs://` references; the application does not accept raw file uploads.
- Risk scores are deterministic operational prioritization aids, not regulatory risk assessments.
- No external recall notifications, regulator submissions, laboratory integrations or sensor ingestion are performed.

## Production requirements still outstanding
Use a unique high-entropy JWT_SECRET, TLS, rate limiting, structured redacted logs, request correlation, secret rotation, backup/restore validation, MFA, refresh-token rotation, password recovery, security tests and incident response before production. Multi-organization membership/invitations, food-safety domain workflows and external integrations are not part of M2.


## M7/M8 sanitation and allergen controls
- Sanitation and allergen changeover endpoints derive organization scope from the authenticated user record. Facility, product and lot references are checked against that organization.
- Verification records are immutable at the Mongoose schema layer; cycle codes are unique within an organization. Every submission creates an organization-scoped append-only audit event.
- Failed sanitation creates a high-severity nonconformance; failed allergen changeover creates a critical nonconformance. These workflows do not silently release or change lot status.
- Evidence references are restricted to opaque vault/s3/gs metadata references; no raw file upload or evidence-content verification is implemented.
- Allergen comparison uses product master declarations, which may be incomplete or inaccurate. A required passing swab is recorded as an operator-entered result and is not laboratory-integrated or independently verified.


## M9/M10 cold-chain and lot release governance
- Excursion records are created only from organization-scoped existing temperature readings; selected windows are capped at 31 days and mixed units are rejected.
- Excursion reviews are role-gated, tenant-scoped and audited. Dispositions are operator-entered and do not change lot status.
- Release assessments are immutable evidence snapshots. Missing HACCP, temperature, laboratory, supplier approval or sanitation evidence blocks release; unresolved nonconformances, failed controls and open excursions block release.
- Approval requires owner/admin/quality_manager, an eligible snapshot, and a quarantined/on-hold lot. A fresh failed temperature reading prevents approval. The workflow is operational decision support, not regulatory certification or laboratory validation.


## M13 supplier CAPA evidence verification
- Corrective-action plans record required evidence categories; evidence submissions are tenant-scoped metadata linked to the action and active rework cycle.
- Evidence references accept only opaque vault/s3/gs identifiers and reject public URLs and path traversal. No file bytes are uploaded or served.
- Each category is versioned per action and rework cycle; earlier versions remain in history and cannot satisfy current-cycle evidence requirements after supersession.
- Only the assigned owner or quality leadership may submit evidence. Review requires owner/admin/quality_manager and a reviewer distinct from submitter, original requester and assigned owner.
- Review decisions require rationale, use conditional updates, and append immutable evidence events plus audit records. Supplier response submission is blocked until the latest version of every required category is accepted.
- Evidence acceptance is a recorded human workflow decision, not laboratory validation, regulatory certification or proof of food-safety efficacy.
