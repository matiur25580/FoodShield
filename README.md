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

### M3 — Food safety execution
- Tenant-scoped product catalogue, batch/lot registration and supplier/facility linkage.
- Bidirectional lot genealogy with cycle prevention, quantity-balance checks and guarded lot lifecycle.
- Versioned HACCP plans with critical control points, validated limits and scheduled inspections.
- Deterministic inspection scoring, temperature monitoring, laboratory result evaluation and nonconformance generation.
- Secure evidence references only; no unsafe upload mechanism.

### M4 — Corrective action and recall intelligence
- Risk-ranked nonconformance register with deterministic severity, containment and overdue scoring.
- Corrective action plans with root-cause analysis, accountable organization member, due dates, evidence references and quality-leadership verification.
- Guarded nonconformance resolution requiring verified corrective action.
- Recall case lifecycle with tenant-scoped upstream/downstream genealogy impact snapshots and approval before activation.
- Activation places all affected lots into recalled status and records lot/recall events.
- Structured recall evidence pack includes lot genealogy, lot events, HACCP inspections, temperature/lab results, nonconformances, corrective actions and recall history.

### M5 — Supplier assurance intelligence\n- Tenant-scoped, weighted supplier assurance assessments with pass/partial/fail/not-applicable responses.\n- Deterministic 0–100 scoring, explainable counts and low/moderate/high/critical risk bands.\n- Quality-leadership review decisions (accepted/conditional/rejected) with append-only audit events.\n- Assessment history by supplier; evidence references are metadata pointers only.\n\n### M6 — Internal audit and readiness\n- Schedule facility-bound internal audits with unique organization-scoped codes, planned dates and controlled checklists.\n- Track planned/in-progress/completed/cancelled lifecycle and append-only status history.\n- Require every checklist item to be checked and evidence references for failed controls before completion.\n- Completion summaries report passed controls and findings; no regulatory certification is implied.\n\n## Local development
Requirements: Node.js 22+, npm and MongoDB 7+.
1. Copy `.env.example` to `.env` and set a unique high-entropy `JWT_SECRET` (at least 32 characters).
2. Start MongoDB locally or run `docker compose up -d mongo`.
3. Run `npm install` and `npm run dev`.

Client: http://localhost:5174 · API: http://localhost:4100/api/v1 · Health: http://localhost:4100/api/v1/health

## Validation
`npm run typecheck` · `npm test` · `npm run build`

## Scope boundaries
M1 sample metrics were illustrative, not live food safety evidence. M1 dashboard figures are illustrative. M3/M4 workflows are operational records and deterministic decision support, not live sensor feeds, laboratory integrations, regulatory certification or legal advice. Recall activation records internal lot status and does not send external notices or initiate regulator communications. FoodShield does not replace qualified food-safety oversight. No deployment is included. FoodShield does not replace qualified food-safety oversight.

See `docs/m5-m6-supplier-assurance-audits.md`, `docs/architecture.md`, `docs/security.md`, `docs/m2-identity-registry.md`, `docs/m4-corrective-action-recall.md` and `docs/roadmap.md`.


### M7 — Sanitation execution & verification
- Tenant-scoped facility/zone sanitation verification records with unique cycle codes, cleaning method, timestamp, visual inspection, optional chemical concentration bounds and evidence-reference metadata.
- Deterministic pass/fail evaluation; failed verifications automatically create high-severity nonconformance records.
- Immutable verification records and append-only organization audit events. No cleaning schedules, chemical supplier integrations or sensor/device feeds are implied.

### M8 — Allergen changeover verification
- Lot-bound changeover records compare the previous product's allergen declaration with the target lot's product allergen declaration.
- A passing visual inspection and documented cleaning procedure are required; a passing swab is additionally required when allergens present on the previous product are absent from the target product.
- Failed changeovers create critical nonconformance records. Verification does not release, quarantine or otherwise change lot status.
- Product allergen declarations and evidence references are operator-maintained metadata; no laboratory swab analysis, label OCR, cross-contact modelling or regulatory clearance is implemented.


### M9 — Cold-chain excursion investigation
- Group existing lot-linked temperature readings into bounded, timestamped excursion cases with reading counts, failed-reading counts and min/max values.
- Quality review records containment or closure and an explicit product-impact disposition; cases never auto-release lots or claim product safety.
- Duplicate lot/time-window cases are rejected; review actions are audited and tenant-scoped.

### M10 — Evidence-based lot release governance
- Generate immutable release-readiness snapshots across product, supplier approval, completed HACCP inspection, temperature readings, laboratory outcomes, open nonconformances, latest facility sanitation, allergen failures and unresolved excursions.
- Any missing required evidence or failed control blocks eligibility; only owner/admin/quality manager may approve an eligible snapshot.
- Approval changes only the scoped lot from quarantined/on-hold to released and appends a lot event and audit event. A fresh temperature failure blocks approval.
- This deterministic operational gate is not a regulatory release certificate, laboratory validation or substitute for qualified food-safety sign-off.


- **M11 — Supplier corrective action governance:** supplier finding-to-response workflow with accountable owners, secure evidence pointers, independent quality verification, rework and auditable closeout. Internal workflow only; no supplier messaging or certification claims.
