# FoodShield

**Enterprise Food Safety, Quality Assurance & Recall Management Platform**

FoodShield supports food manufacturers, processors, distributors and quality teams coordinating supplier assurance, site registries, product traceability, HACCP controls and recall response.

## M1 — Enterprise foundation
- TypeScript npm-workspaces monorepo with React + Vite and Express API.
- MongoDB/Mongoose lifecycle and Zod-validated environment configuration.
- Helmet, restricted CORS, bounded JSON parsing, generic API errors and health endpoint.
- Responsive quality operations dashboard preview.
- Dockerfiles, Docker Compose, GitHub Actions CI, architecture and security docs.

## M2 — Organization identity & business registry
- Organization registration/login and 30-minute signed access tokens.
- Salted scrypt password hashes; owner/admin and quality/facility/auditor/viewer roles.
- Organization-scoped facility and supplier master data with compound unique indexes.
- Tenant-bound list/search/pagination and validated create/update endpoints.
- Organization membership management and append-only audit events.
- Authenticated registry console for facilities and suppliers.

## Local development
Requirements: Node.js 22+, npm and MongoDB 7+.
1. Copy `.env.example` to `.env` and set a unique `JWT_SECRET` (at least 32 characters).
2. Start MongoDB locally or run `docker compose up -d mongo`.
3. Run `npm install` and `npm run dev`.

Client: http://localhost:5174 · API: http://localhost:4100/api/v1 · Health: http://localhost:4100/api/v1/health

## Validation
`npm run typecheck` · `npm test` · `npm run build`

## Security and scope boundaries
Tenant IDs are derived from verified bearer tokens, not client-supplied organization identifiers. Passwords are salted and hashed. Access tokens remain valid for up to 30 minutes. Refresh-token rotation/revocation, MFA, invitation email, rate limiting, and production secrets management are not included in M2. Use this repository as an engineering foundation, not as a certified food-safety control system; operational regulatory workflows and integrations are planned for later milestones.

See `docs/architecture.md`, `docs/security.md` and `docs/roadmap.md`.