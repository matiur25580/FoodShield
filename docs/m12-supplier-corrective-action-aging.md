# M12 — Supplier corrective action ageing intelligence

## Purpose
Provide a read-only, tenant-scoped operational view of supplier corrective action due dates and open-item ageing.

## API
`GET /api/v1/supplier-corrective-actions/aging`
Optional filters: `status`, `supplierId`, and `priority`.

The endpoint returns a summary and a bounded list of at most 1,000 matching records. It returns HTTP 422 when more records match, asking the caller to narrow the filters.

## Classification
- Overdue: an open request whose recorded `dueAt` is at or before the report time.
- Due soon: an open request due within 72 hours.
- On track: an open request due more than 72 hours away.
- Completed: verified or closed requests.
- Ageing buckets count open requests at least 30, 60 or 90 days after creation.

## Boundaries
This is a workflow visibility indicator based on recorded request dates and statuses. It does not infer supplier performance, food-safety risk, regulatory compliance or certification; it does not automatically block suppliers, purchasing or lot release, and it sends no notifications.
