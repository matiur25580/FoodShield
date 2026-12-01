# FoodShield

**Enterprise Food Safety, Quality Assurance & Recall Management Platform**

FoodShield is designed for food manufacturers, processors, distributors, quality teams and food-safety auditors to coordinate supplier assurance, facility operations, product traceability, HACCP controls and recall response.

## Delivered milestones

### M1 — Enterprise foundation
- TypeScript npm-workspaces monorepo with React 19/Vite client and Express API.
- MongoDB/Mongoose connection lifecycle and Zod environment validation.
- Helmet, restricted CORS, bounded JSON parsing, centralized errors and health endpoint.
- Responsive food safety quality-intelligence dashboard, clearly labelled as a foundation preview.
- Dockerfiles, Docker Compose, GitHub Actions CI and architecture/security/roadmap documentation.

### M2 — Identity and food business registry
- Organization registration/login with scrypt password hashing and expiring HMAC access tokens.
- Persisted identity, organization-derived tenant isolation and owner/admin/quality-manager/facility-manager/auditor/viewer roles.
- Owner/admin member administration and role assignment; owner identity is protected.
- Tenant-scoped supplier and facility master records with unique organization-scoped codes.
- Supplier certifications/status and facility type/location/timezone/licence metadata.
- Guarded supplier/facility status transitions, paginated search, dashboard metrics and append-only audit events.
- Authenticated frontend workspace for supplier/facility records and audit-aware operational overview.

## Local development
Requirements: Node.js 22+, npm and MongoDB 7+.
1. Copy `.env.example` to `.env` and set a unique high-entropy `JWT_SECRET` (at least 32 characters).
2. Start MongoDB locally or run `docker compose up -d mongo`.
3. Run `npm install` and `npm run dev`.

Client: http://localhost:5174 · API: http://localhost:4100/api/v1 · Health: http://localhost:4100/api/v1/health

## Validation
`npm run typecheck` · `npm test` · `npm run build`

## Scope boundaries
M1 sample metrics were illustrative, not live food safety evidence. M2 establishes identity and business master data; it does not yet implement product/lot genealogy, HACCP execution, validated temperature monitoring, laboratory integrations, corrective action, recall execution or regulatory certification. No deployment is included. FoodShield does not replace qualified food-safety oversight.

See `docs/architecture.md`, `docs/security.md`, `docs/m2-identity-registry.md` and `docs/roadmap.md`.
