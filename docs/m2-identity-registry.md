# FoodShield M2 — Identity and food business registry

## Delivered
- Organization registration and sign-in using per-user random salts with scrypt password hashes and expiring HMAC-signed access tokens.
- Every protected request resolves the active user and role from persisted identity; organization scope is derived from that user, never from request payloads or query parameters.
- Roles: owner, admin, quality manager, facility manager, auditor and viewer. Owner/admin can add organization members and assign non-owner roles; self-role changes and owner reassignment are blocked. Registry write endpoints require owner/admin/quality-manager; audit history is restricted to owner/admin/auditor.
- Tenant-scoped supplier master with unique supplier codes, category, contact details, country, certification references and pending/approved/on-hold/blocked states.
- Tenant-scoped facility master with unique facility codes, type, address, timezone, licence reference and active/suspended/closed lifecycle.
- Paginated and searchable supplier/facility lists, status transitions, dashboard counts and append-only audit events.
- Authenticated frontend workspace for sign-in, organization registration, supplier and facility creation, status updates and audit-aware operations summary.

## API outline
- POST /api/v1/auth/register · POST /api/v1/auth/login · GET /api/v1/auth/me
- GET/POST /api/v1/members · PATCH /api/v1/members/:id/role
- GET/POST /api/v1/suppliers · PATCH /api/v1/suppliers/:id/status
- GET/POST /api/v1/facilities · PATCH /api/v1/facilities/:id/status
- GET /api/v1/dashboard · GET /api/v1/audit

## Security boundaries
Passwords use scrypt with random per-user salts. Access tokens expire after eight hours; configure a unique high-entropy JWT_SECRET for shared environments. Tenant IDs are always resolved from the active database user. Supplier and facility codes are unique within each organization. Audit records are append-only at the application/schema layer. Multi-organization membership, invitations, refresh-token rotation, MFA, password recovery, product/lot genealogy, HACCP execution, laboratory integrations and regulatory certification remain future work.

## Validation
CI runs TypeScript checks, unit tests and production builds on Node.js 22. Domain tests cover code validation and supplier/facility lifecycle guards. A production deployment and live food-business integrations are not included.
