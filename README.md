# FoodShield

**Enterprise Food Safety, Quality Assurance & Recall Management Platform**

FoodShield is designed for food manufacturers, processors, distributors, quality teams and food-safety auditors to coordinate supplier assurance, product traceability, quality inspections, HACCP controls and recall response.

## M1 foundation
- npm workspaces TypeScript monorepo with React + Vite and Express API.
- MongoDB/Mongoose lifecycle and Zod-validated environment configuration.
- Helmet, restricted CORS, bounded JSON parsing, generic centralized API errors and health endpoint.
- Responsive food safety quality-intelligence dashboard with clearly labelled illustrative sample data.
- Dockerfiles, Docker Compose, GitHub Actions CI, architecture/security docs and milestone roadmap.

## Local development
Requirements: Node.js 22+, npm and MongoDB 7+.
1. Copy `.env.example` to `.env`.
2. Start MongoDB locally or run `docker compose up -d mongo`.
3. Run `npm install` and `npm run dev`.

Client: http://localhost:5174 · API: http://localhost:4100/api/v1 · Health: http://localhost:4100/api/v1/health

## Validation
`npm run typecheck` · `npm test` · `npm run build`

## Scope boundaries
M1 is a foundation and dashboard preview, not a validated food-safety management system. All lot counts, supplier statuses, temperatures, inspection scores and recall metrics in the UI are illustrative sample data. Authentication, supplier/lot traceability, HACCP workflows, lab results, temperature monitoring, corrective actions and recall execution are planned for later milestones. No deployment or external regulatory integration is included.

See `docs/architecture.md`, `docs/security.md` and `docs/roadmap.md`.
