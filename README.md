# FoodShield

**Enterprise Food Safety, Quality Assurance & Recall Management Platform**

FoodShield coordinates supplier qualification, facility quality controls, HACCP inspections, product and lot traceability, laboratory evidence, temperature monitoring, corrective actions and product recalls.

## M1 foundation
- React + TypeScript + Vite client
- Node.js + Express + TypeScript API
- MongoDB + Mongoose connection boundary and Zod environment validation
- Helmet, explicit CORS, bounded JSON payloads and centralized API errors
- Health endpoint, automated tests, GitHub Actions CI and Docker Compose
- Responsive quality operations dashboard (foundation preview with illustrative metrics)

## Local development
1. Copy `.env.example` to `.env` and configure values.
2. Start MongoDB locally.
3. Run `npm install`.
4. Run `npm run dev`.

The API listens on port 4100 and Vite on port 5174 by default.

## Validation
- `npm run typecheck`
- `npm test`
- `npm run build`

See [architecture](docs/architecture.md), [security](docs/security.md) and [roadmap](docs/roadmap.md).

## Scope
This foundation is not a live food-safety control system and does not provide regulatory certification, laboratory integrations, automated temperature ingestion or recall execution. Those capabilities require validated domain workflows and integrations in later milestones.