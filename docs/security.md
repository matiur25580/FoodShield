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
