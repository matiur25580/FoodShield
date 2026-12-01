# Architecture

FoodShield is organized as an npm-workspaces monorepo.

- `client/`: React, TypeScript and Vite user interface.
- `server/`: Express API, TypeScript, Mongoose persistence boundary and Zod environment validation.
- `/api/v1`: versioned API prefix.
- `/api/v1/health`: process health endpoint.

The API applies Helmet, explicit CORS origin configuration, bounded JSON request bodies and a centralized JSON 404/error response. Database connection is established before the HTTP listener starts.

Domain capabilities such as supplier qualification, lot traceability, HACCP inspections, laboratory evidence, corrective actions and recall orchestration are planned for subsequent milestones; the foundation dashboard uses illustrative, clearly non-live metrics.