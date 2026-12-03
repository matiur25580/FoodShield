# API reference — M13 supplier CAPA evidence verification

All endpoints require a bearer access token and derive organization scope from the authenticated active user.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/supplier-corrective-actions/:id/evidence` | Read required categories, cycle, version history and current review decisions |
| POST | `/api/v1/supplier-corrective-actions/:id/evidence` | Submit a versioned evidence reference for a required category |
| PATCH | `/api/v1/supplier-capa-evidence/:id/review` | Independently accept, reject or request more information |
| GET | `/api/v1/supplier-capa-evidence/:id/events` | Read append-only evidence event history |

A response submission through the existing supplier corrective action status endpoint is blocked until the latest evidence version for every required category in the active cycle is accepted. Rework starts a new evidence cycle. See `m13-supplier-capa-evidence-verification.md` for lifecycle and security invariants.
