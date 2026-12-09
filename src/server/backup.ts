import { asc, eq, desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  admins,
  attendanceRecords,
  auditLogs,
  classSessions,
  databaseBackups,
  studentClassHistory,
  students,
} from '../db/schema.ts';
import { computeSha256 } from './crypto.ts';
import { writeAuditLog } from './audit.ts';
import { sql } from 'drizzle-orm';

export interface BackupSnapshotPayload {
  format: 'kadalarasan-academy-backup-v1';
  exportedAt: string;
  academyName: string;
  tables: {
    admins: Array<{
      id: number;
      slotNumber: number;
      username: string;
      fullName: string;
      email: string | null;
      firebaseUid: string | null;
      passwordHash: string;
      isActive: boolean;
      createdAt: string;
      updatedAt: string;
    }>;
    classSessions: Array<{
      id: number;
      code: string;
      name: string;
      daysLabel: string;
      scheduleDays: string;
      startTime: string;
      endTime: string;
      description: string;
      updatedByAdminId: number | null;
      updatedAt: string;
    }>;
    students: Array<{
      id: number;
      studentCode: string;
      fullName: string;
      dateOfBirth: string;
      mobileNumber: string;
      parentContact: string;
      address: string;
      joiningDate: string;
      classId: number;
      username: string;
      passwordHash: string;
      isActive: boolean;
      deactivatedAt: string | null;
      createdByAdminId: number | null;
      createdAt: string;
      updatedAt: string;
    }>;
    studentClassHistory: Array<{
      id: number;
      studentId: number;
      fromClassId: number | null;
      toClassId: number;
      effectiveDate: string;
      reason: string;
      changedByAdminId: number | null;
      changedAt: string;
    }>;
    attendanceRecords: Array<{
      id: number;
      studentId: number;
      classId: number;
      attendanceDate: string;
      status: string;
      notes: string;
      markedByAdminId: number | null;
      correctedByAdminId: number | null;
      markedAt: string;
      updatedAt: string;
    }>;
    auditLogs: Array<{
      id: number;
      actorType: string;
      actorId: number | null;
      actorUsername: string;
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
      detailsJson: string;
      createdAt: string;
    }>;
  };
}

export function getTodayIsoDate(): string {
  // Use IST (Asia/Kolkata) so academy daily backups and daily attendance match Tamil Nadu academy date
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export async function createDatabaseSnapshot(
  triggerType: 'SCHEDULED_DAILY' | 'MANUAL' | 'PRE_RESTORE',
  createdByUsername: string,
  actorId?: number | null,
) {
  try {
    const [
      adminRows,
      classRows,
      studentRows,
      classHistoryRows,
      attendanceRows,
      auditRows,
    ] = await Promise.all([
      db.select().from(admins).orderBy(asc(admins.id)),
      db.select().from(classSessions).orderBy(asc(classSessions.id)),
      db.select().from(students).orderBy(asc(students.id)),
      db.select().from(studentClassHistory).orderBy(asc(studentClassHistory.id)),
      db.select().from(attendanceRecords).orderBy(asc(attendanceRecords.id)),
      db.select().from(auditLogs).orderBy(asc(auditLogs.id)),
    ]);

    const payload: BackupSnapshotPayload = {
      format: 'kadalarasan-academy-backup-v1',
      exportedAt: new Date().toISOString(),
      academyName: 'Kadalarasan Silambam Sports & Martial Arts Academy',
      tables: {
        admins: adminRows.map((a) => ({
          id: a.id,
          slotNumber: a.slotNumber,
          username: a.username,
          fullName: a.fullName,
          email: a.email,
          firebaseUid: a.firebaseUid,
          passwordHash: a.passwordHash,
          isActive: a.isActive,
          createdAt: a.createdAt.toISOString(),
          updatedAt: a.updatedAt.toISOString(),
        })),
        classSessions: classRows.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          daysLabel: c.daysLabel,
          scheduleDays: c.scheduleDays,
          startTime: c.startTime,
          endTime: c.endTime,
          description: c.description,
          updatedByAdminId: c.updatedByAdminId,
          updatedAt: c.updatedAt.toISOString(),
        })),
        students: studentRows.map((s) => ({
          id: s.id,
          studentCode: s.studentCode,
          fullName: s.fullName,
          dateOfBirth: s.dateOfBirth,
          mobileNumber: s.mobileNumber,
          parentContact: s.parentContact,
          address: s.address,
          joiningDate: s.joiningDate,
          classId: s.classId,
          username: s.username,
          passwordHash: s.passwordHash,
          isActive: s.isActive,
          deactivatedAt: s.deactivatedAt ? s.deactivatedAt.toISOString() : null,
          createdByAdminId: s.createdByAdminId,
          createdAt: s.createdAt.toISOString(),
          updatedAt: s.updatedAt.toISOString(),
        })),
        studentClassHistory: classHistoryRows.map((h) => ({
          id: h.id,
          studentId: h.studentId,
          fromClassId: h.fromClassId,
          toClassId: h.toClassId,
          effectiveDate: h.effectiveDate,
          reason: h.reason,
          changedByAdminId: h.changedByAdminId,
          changedAt: h.changedAt.toISOString(),
        })),
        attendanceRecords: attendanceRows.map((r) => ({
          id: r.id,
          studentId: r.studentId,
          classId: r.classId,
          attendanceDate: r.attendanceDate,
          status: r.status,
          notes: r.notes,
          markedByAdminId: r.markedByAdminId,
          correctedByAdminId: r.correctedByAdminId,
          markedAt: r.markedAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
        auditLogs: auditRows.map((l) => ({
          id: l.id,
          actorType: l.actorType,
          actorId: l.actorId,
          actorUsername: l.actorUsername,
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          summary: l.summary,
          detailsJson: l.detailsJson,
          createdAt: l.createdAt.toISOString(),
        })),
      },
    };

    const snapshotJson = JSON.stringify(payload);
    const checksumSha256 = computeSha256(snapshotJson);
    const recordCount =
      adminRows.length +
      classRows.length +
      studentRows.length +
      classHistoryRows.length +
      attendanceRows.length;

    const inserted = await db
      .insert(databaseBackups)
      .values({
        backupDate: getTodayIsoDate(),
        triggerType,
        checksumSha256,
        recordCount,
        snapshotJson,
        createdByUsername,
      })
      .returning({
        id: databaseBackups.id,
        backupDate: databaseBackups.backupDate,
        triggerType: databaseBackups.triggerType,
        checksumSha256: databaseBackups.checksumSha256,
        recordCount: databaseBackups.recordCount,
        createdByUsername: databaseBackups.createdByUsername,
        createdAt: databaseBackups.createdAt,
      });

    if (triggerType === 'MANUAL') {
      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: actorId ?? null,
        actorUsername: createdByUsername,
        action: 'BACKUP_CREATED',
        entityType: 'backup',
        entityId: inserted[0]?.id,
        summary: `Manual database backup created (${recordCount} core records)`,
        details: { checksumSha256, triggerType },
      });
    } else if (triggerType === 'SCHEDULED_DAILY') {
      await writeAuditLog({
        actorType: 'SYSTEM',
        actorId: null,
        actorUsername: 'automated-daily-backup',
        action: 'DAILY_BACKUP_COMPLETED',
        entityType: 'backup',
        entityId: inserted[0]?.id,
        summary: `Automated daily backup completed for ${getTodayIsoDate()} (${recordCount} core records)`,
        details: { checksumSha256 },
      });
    }

    return inserted[0];
  } catch (error) {
    console.error('Backup snapshot creation failed:', error);
    throw new Error('Unable to create database backup snapshot.', { cause: error });
  }
}

let dailyBackupPromise: Promise<void> | null = null;

export async function ensureDailyBackupIfNeeded(): Promise<void> {
  if (dailyBackupPromise) {
    return dailyBackupPromise;
  }
  dailyBackupPromise = (async () => {
    try {
      const today = getTodayIsoDate();
      const existing = await db
        .select({ id: databaseBackups.id })
        .from(databaseBackups)
        .where(eq(databaseBackups.backupDate, today))
        .limit(1);

      if (existing.length === 0) {
        await createDatabaseSnapshot('SCHEDULED_DAILY', 'system');
      }
    } catch (error) {
      console.error('Daily backup check failed:', error);
    } finally {
      dailyBackupPromise = null;
    }
  })();
  return dailyBackupPromise;
}

export async function listBackups() {
  try {
    return await db
      .select({
        id: databaseBackups.id,
        backupDate: databaseBackups.backupDate,
        triggerType: databaseBackups.triggerType,
        checksumSha256: databaseBackups.checksumSha256,
        recordCount: databaseBackups.recordCount,
        createdByUsername: databaseBackups.createdByUsername,
        createdAt: databaseBackups.createdAt,
      })
      .from(databaseBackups)
      .orderBy(desc(databaseBackups.createdAt))
      .limit(100);
  } catch (error) {
    console.error('Failed to list backups:', error);
    throw new Error('Failed to load backup history.', { cause: error });
  }
}

export async function getBackupSnapshotById(id: number) {
  try {
    const rows = await db
      .select()
      .from(databaseBackups)
      .where(eq(databaseBackups.id, id))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Failed to load backup snapshot:', error);
    throw new Error('Failed to load backup snapshot.', { cause: error });
  }
}

export function validateBackupPayload(raw: unknown): BackupSnapshotPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file must be a valid JSON object.');
  }
  const obj = raw as Partial<BackupSnapshotPayload>;
  if (obj.format !== 'kadalarasan-academy-backup-v1' || !obj.tables) {
    throw new Error('Unsupported backup format. Expected kadalarasan-academy-backup-v1.');
  }
  const t = obj.tables;
  if (
    !Array.isArray(t.classSessions) ||
    !Array.isArray(t.students) ||
    !Array.isArray(t.attendanceRecords) ||
    !Array.isArray(t.studentClassHistory)
  ) {
    throw new Error('Backup file is missing required academy data tables.');
  }
  if (t.admins && (!Array.isArray(t.admins) || t.admins.length > 2)) {
    throw new Error('Backup contains an invalid administrator count (maximum 2 allowed).');
  }
  return obj as BackupSnapshotPayload;
}

export async function restoreFromSnapshot(
  payload: BackupSnapshotPayload,
  admin: { id: number; username: string },
) {
  // Always capture a pre-restore safety snapshot before applying restoration
  await createDatabaseSnapshot('PRE_RESTORE', admin.username, admin.id);

  try {
    await db.transaction(async (tx) => {
      // Clear operational tables in reverse FK dependency order (keep database_backups intact!)
      await tx.delete(attendanceRecords);
      await tx.delete(studentClassHistory);
      await tx.delete(students);
      await tx.delete(classSessions);

      if (payload.tables.admins && payload.tables.admins.length > 0) {
        // Upsert admins safely while preserving slot integrity (max 2)
        for (const adm of payload.tables.admins.slice(0, 2)) {
          await tx
            .insert(admins)
            .values({
              id: adm.id,
              slotNumber: adm.slotNumber,
              username: adm.username,
              fullName: adm.fullName,
              email: adm.email ?? null,
              firebaseUid: adm.firebaseUid ?? null,
              passwordHash: adm.passwordHash,
              isActive: adm.isActive,
              createdAt: new Date(adm.createdAt),
              updatedAt: new Date(adm.updatedAt),
            })
            .onConflictDoUpdate({
              target: admins.slotNumber,
              set: {
                username: adm.username,
                fullName: adm.fullName,
                email: adm.email ?? null,
                firebaseUid: adm.firebaseUid ?? null,
                passwordHash: adm.passwordHash,
                isActive: adm.isActive,
                updatedAt: new Date(),
              },
            });
        }
      }

      if (payload.tables.classSessions.length > 0) {
        await tx.insert(classSessions).values(
          payload.tables.classSessions.map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            daysLabel: c.daysLabel,
            scheduleDays: c.scheduleDays,
            startTime: c.startTime,
            endTime: c.endTime,
            description: c.description ?? '',
            updatedByAdminId: c.updatedByAdminId ?? null,
            updatedAt: new Date(c.updatedAt),
          })),
        );
      }

      if (payload.tables.students.length > 0) {
        await tx.insert(students).values(
          payload.tables.students.map((s) => ({
            id: s.id,
            studentCode: s.studentCode,
            fullName: s.fullName,
            dateOfBirth: s.dateOfBirth,
            mobileNumber: s.mobileNumber,
            parentContact: s.parentContact,
            address: s.address,
            joiningDate: s.joiningDate,
            classId: s.classId,
            username: s.username,
            passwordHash: s.passwordHash,
            isActive: s.isActive,
            deactivatedAt: s.deactivatedAt ? new Date(s.deactivatedAt) : null,
            createdByAdminId: s.createdByAdminId ?? null,
            createdAt: new Date(s.createdAt),
            updatedAt: new Date(s.updatedAt),
          })),
        );
      }

      if (payload.tables.studentClassHistory.length > 0) {
        await tx.insert(studentClassHistory).values(
          payload.tables.studentClassHistory.map((h) => ({
            id: h.id,
            studentId: h.studentId,
            fromClassId: h.fromClassId ?? null,
            toClassId: h.toClassId,
            effectiveDate: h.effectiveDate,
            reason: h.reason,
            changedByAdminId: h.changedByAdminId ?? null,
            changedAt: new Date(h.changedAt),
          })),
        );
      }

      if (payload.tables.attendanceRecords.length > 0) {
        await tx.insert(attendanceRecords).values(
          payload.tables.attendanceRecords.map((r) => ({
            id: r.id,
            studentId: r.studentId,
            classId: r.classId,
            attendanceDate: r.attendanceDate,
            status: r.status,
            notes: r.notes ?? '',
            markedByAdminId: r.markedByAdminId ?? null,
            correctedByAdminId: r.correctedByAdminId ?? null,
            markedAt: new Date(r.markedAt),
            updatedAt: new Date(r.updatedAt),
          })),
        );
      }

      // Synchronize PostgreSQL serial sequences after explicit ID inserts
      await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('admins', 'id'), COALESCE((SELECT MAX(id) FROM admins), 1), true)`,
      );
      await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('class_sessions', 'id'), COALESCE((SELECT MAX(id) FROM class_sessions), 1), true)`,
      );
      await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('students', 'id'), COALESCE((SELECT MAX(id) FROM students), 1), true)`,
      );
      await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('student_class_history', 'id'), COALESCE((SELECT MAX(id) FROM student_class_history), 1), true)`,
      );
      await tx.execute(
        sql`SELECT setval(pg_get_serial_sequence('attendance_records', 'id'), COALESCE((SELECT MAX(id) FROM attendance_records), 1), true)`,
      );
    });

    await writeAuditLog({
      actorType: 'ADMIN',
      actorId: admin.id,
      actorUsername: admin.username,
      action: 'DATABASE_RESTORED',
      entityType: 'backup',
      summary: `Database restored from snapshot (${payload.tables.students.length} students, ${payload.tables.attendanceRecords.length} attendance records)`,
      details: {
        exportedAt: payload.exportedAt,
        studentCount: payload.tables.students.length,
        attendanceCount: payload.tables.attendanceRecords.length,
      },
    });
  } catch (error) {
    console.error('Database restoration failed:', error);
    throw new Error('Database restoration failed. Pre-restore backup has been preserved.', {
      cause: error,
    });
  }
}
