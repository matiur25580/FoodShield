# API reference — supplier corrective action governance (M11)

All endpoints require a bearer access token. Organization scope is derived from the authenticated user session.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/v1/supplier-corrective-actions` | Bounded paginated register; optional status and supplier filters |
| POST | `/api/v1/supplier-corrective-actions` | Create a request linked to a same-tenant supplier and at least one supplier assessment or supplier-attributed nonconformance |
| PATCH | `/api/v1/supplier-corrective-actions/:id/status` | Acknowledge, submit response, verify, request rework or close |
| GET | `/api/v1/supplier-corrective-actions/:id/events` | Read append-only ordered lifecycle events |

The response submission requires a substantive summary and approved `vault://`, `s3://` or `gs://` evidence reference. Requester and assigned owner cannot verify. See `m11-supplier-corrective-action-governance.md` for the complete security and scope boundary.
