export type SupplierActionPriority = "low" | "normal" | "high" | "critical";
export type SupplierActionLifecycle = "requested" | "acknowledged" | "response_submitted" | "rework_required" | "verified" | "closed";
export type SupplierActionDueState = "overdue" | "due_soon" | "on_track" | "completed";

const terminal = new Set<SupplierActionLifecycle>(["verified", "closed"]);
const DAY_MS = 24 * 60 * 60 * 1000;

export function classifySupplierActionDue(input: {
  status: SupplierActionLifecycle;
  dueAt: Date;
  createdAt: Date;
}, now = new Date()) {
  if (!Number.isFinite(now.getTime())) throw new Error("Current time must be valid");
  const dueMs = input.dueAt.getTime();
  const createdMs = input.createdAt.getTime();
  if (!Number.isFinite(dueMs) || !Number.isFinite(createdMs)) throw new Error("Supplier action dates must be valid");
  const remainingMs = dueMs - now.getTime();
  const ageDays = Math.max(0, Math.floor((now.getTime() - createdMs) / DAY_MS));
  const daysOverdue = Math.max(0, Math.ceil(-remainingMs / DAY_MS));
  const dueInHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  let state: SupplierActionDueState;
  if (terminal.has(input.status)) state = "completed";
  else if (remainingMs <= 0) state = "overdue";
  else if (remainingMs <= 72 * 60 * 60 * 1000) state = "due_soon";
  else state = "on_track";
  return { state, ageDays, daysOverdue, dueInHours: state === "completed" ? null : dueInHours };
}

export function summarizeSupplierActionAging(rows: Array<{
  status: SupplierActionLifecycle;
  dueAt: Date;
  createdAt: Date;
}>, now = new Date()) {
  const result = { total: rows.length, overdue: 0, dueSoon: 0, onTrack: 0, completed: 0, olderThan30Days: 0, olderThan60Days: 0, olderThan90Days: 0 };
  for (const row of rows) {
    const item = classifySupplierActionDue(row, now);
    if (item.state === "overdue") result.overdue += 1;
    else if (item.state === "due_soon") result.dueSoon += 1;
    else if (item.state === "on_track") result.onTrack += 1;
    else result.completed += 1;
    if (!terminal.has(row.status)) {
      if (item.ageDays >= 90) result.olderThan90Days += 1;
      else if (item.ageDays >= 60) result.olderThan60Days += 1;
      else if (item.ageDays >= 30) result.olderThan30Days += 1;
    }
  }
  return result;
}
