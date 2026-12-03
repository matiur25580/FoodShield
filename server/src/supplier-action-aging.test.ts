import { describe, expect, it } from "vitest";
import { classifySupplierActionDue, summarizeSupplierActionAging } from "./supplier-action-aging.js";

const now = new Date("2026-12-03T12:00:00.000Z");
describe("supplier corrective action ageing intelligence", () => {
  it("classifies due, due-soon and overdue boundaries", () => {
    const createdAt = new Date("2026-12-01T12:00:00.000Z");
    expect(classifySupplierActionDue({ status: "requested", createdAt, dueAt: new Date("2026-12-03T11:59:59Z") }, now).state).toBe("overdue");
    expect(classifySupplierActionDue({ status: "acknowledged", createdAt, dueAt: new Date("2026-12-06T12:00:00Z") }, now).state).toBe("due_soon");
    expect(classifySupplierActionDue({ status: "rework_required", createdAt, dueAt: new Date("2026-12-06T12:00:01Z") }, now).state).toBe("on_track");
  });

  it("keeps verified and closed actions terminal regardless of due date", () => {
    const input = { createdAt: new Date("2026-10-01T00:00:00Z"), dueAt: new Date("2026-10-02T00:00:00Z") };
    expect(classifySupplierActionDue({ ...input, status: "verified" }, now).state).toBe("completed");
    expect(classifySupplierActionDue({ ...input, status: "closed" }, now).state).toBe("completed");
  });

  it("summarizes ageing buckets only for open actions", () => {
    const rows = [
      { status: "requested" as const, createdAt: new Date("2026-08-01T00:00:00Z"), dueAt: new Date("2026-12-01T00:00:00Z") },
      { status: "acknowledged" as const, createdAt: new Date("2026-10-01T00:00:00Z"), dueAt: new Date("2026-12-06T00:00:00Z") },
      { status: "closed" as const, createdAt: new Date("2026-01-01T00:00:00Z"), dueAt: new Date("2026-01-02T00:00:00Z") }
    ];
    expect(summarizeSupplierActionAging(rows, now)).toEqual({
      total: 3, overdue: 1, dueSoon: 1, onTrack: 0, completed: 1,
      olderThan30Days: 0, olderThan60Days: 1, olderThan90Days: 1
    });
  });

  it("rejects invalid dates", () => {
    expect(() => classifySupplierActionDue({
      status: "requested", createdAt: new Date("invalid"), dueAt: new Date()
    }, now)).toThrow("dates must be valid");
  });
});
