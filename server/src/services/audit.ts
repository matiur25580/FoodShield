import { AuditEvent } from "../models/AuditEvent.js";
export async function recordAudit(input: { organizationId: string; actorUserId: string; action: string; entityType: string; entityId: string; metadata?: Record<string, unknown> }): Promise<void> {
  await AuditEvent.create(input);
}