# Architecture

FoodShield is an npm-workspaces monorepo.

- `client/`: React, TypeScript and Vite browser application.
- `server/`: Express API, TypeScript, Mongoose persistence and Zod validation.
- `/api/v1`: versioned API prefix; `/api/v1/health` is the process health endpoint.

## M2 domain boundaries

- Organization: tenant root and unique organization slug.
- User: organization membership, role, status and salted password hash.
- Facility: organization-scoped site code, type, address, timezone and status.
- Supplier: organization-scoped supplier code, legal identity, country, risk tier, approval status and certification expiry.
- AuditEvent: append-only actor/action/entity metadata with immutable event time.

Authenticated tenant identity comes from the signed access token. Facility and supplier queries include that organization ID in every read/write filter; callers cannot select a tenant by supplying an organization ID. Compound unique indexes scope facility and supplier codes to an organization.

## API

- `POST /api/v1/auth/register`: create organization and initial owner.
- `POST /api/v1/auth/login`: authenticate with organization slug, email and password.
- `GET /api/v1/auth/me`: current authenticated member.
- `GET /api/v1/organization`: organization profile.
- `GET /api/v1/organization/members`: owner/admin member directory.
- `POST /api/v1/organization/members`: owner/admin create a member with initial password and role.
- `PATCH /api/v1/organization/members/:id/role`: owner/admin role change.
- `GET|POST /api/v1/facilities`, `PATCH /api/v1/facilities/:id`.
- `GET|POST /api/v1/suppliers`, `PATCH /api/v1/suppliers/:id`.

List endpoints support bounded pagination and basic search. Registry writes create audit events. The UI keeps the bearer token in memory rather than persistent browser storage.

## Security notes

Passwords use per-password random salts with scrypt. Access tokens are HMAC-SHA256 signed and expire after 30 minutes. Configure a unique `JWT_SECRET` of at least 32 characters; production startup rejects the development default. Roles are owner, admin, quality_manager, facility_manager, auditor and viewer. Refresh-token rotation, email invitations, MFA and session revocation are not included in M2.