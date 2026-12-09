import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

export interface AuditInput {
  actorType: 'ADMIN' | 'SYSTEM';
  actorId?: number | null;
  actorUsername: string;
  action: string;
  entityType: string;
  entityId?: string | number;
  summary: string;
  details?: Record<string, unknown>;
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      actorUsername: input.actorUsername,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId !== undefined ? String(input.entityId) : '',
      summary: input.summary,
      detailsJson: JSON.stringify(input.details ?? {}),
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
    throw new Error('Failed to record audit entry.', { cause: error });
  }
}
