# Security baseline

- Keep secrets in environment variables; never commit production credentials.
- Production must use a unique random `JWT_SECRET` (minimum 32 characters); the development default is rejected in production.
- Passwords use per-password random salts with scrypt; raw passwords are never persisted or returned.
- Access tokens use HMAC-SHA256 signatures, constant-time signature comparison and a 30-minute expiry.
- Tenant identity is derived exclusively from verified token claims. Organization IDs supplied in request bodies or query strings are ignored.
- Every facility and supplier read/write query is constrained by the authenticated organization ID.
- Compound unique indexes scope facility codes and supplier codes per tenant.
- Role middleware protects write and membership-management operations; viewer and auditor roles are read-only.
- Registry writes and membership changes create append-only audit events.
- Helmet, explicit CORS, bounded JSON parsing and generic internal error responses are enabled.
- The browser keeps access tokens in memory rather than localStorage/sessionStorage.
- Configure the exact trusted `CLIENT_ORIGIN`; do not use wildcard CORS in production.
- Evidence uploads are not implemented. Future evidence workflows require private object storage, authorization, content validation and auditable metadata.

## Remaining production hardening

M2 does not implement refresh-token rotation/revocation, MFA, invitation email delivery, rate limiting, CSRF-protected cookie sessions, external secrets management, or a formal security assessment. Access tokens can remain valid until their 30-minute expiry after a role change. Add these controls before production use.