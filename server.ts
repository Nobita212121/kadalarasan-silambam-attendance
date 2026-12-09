import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  admins,
  attendanceRecords,
  auditLogs,
  classSessions,
  databaseBackups,
  studentClassHistory,
  students,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  hashPassword,
  safeEqualStrings,
  signSessionToken,
  verifyPassword,
} from './src/server/crypto.ts';
import { writeAuditLog } from './src/server/audit.ts';
import {
  createDatabaseSnapshot,
  ensureDailyBackupIfNeeded,
  getBackupSnapshotById,
  getTodayIsoDate,
  listBackups,
  restoreFromSnapshot,
  validateBackupPayload,
} from './src/server/backup.ts';
import {
  ensureDefaultClasses,
  startDailyBackupScheduleOnce,
} from './src/server/bootstrap.ts';
import {
  computeStats,
  getCurrentMonthPrefix,
  getStudentAttendanceOverview,
} from './src/server/attendance.ts';
import {
  requireAdmin,
  requireStudent,
  type AuthRequest,
} from './src/server/middleware.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/;

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function getWeekBounds(anchorDateStr: string): { weekStart: string; weekEnd: string } {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun, 1=Mon
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    weekStart: monday.toISOString().slice(0, 10),
    weekEnd: sunday.toISOString().slice(0, 10),
  };
}

async function generateUniqueStudentCode(): Promise<string> {
  const year = getTodayIsoDate().slice(0, 4);
  const prefix = `KSA-${year}-`;
  const existing = await db
    .select({ studentCode: students.studentCode })
    .from(students);

  let maxSeq = 0;
  for (const row of existing) {
    if (row.studentCode.startsWith(prefix)) {
      const seqPart = Number.parseInt(row.studentCode.slice(prefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxSeq) {
        maxSeq = seqPart;
      }
    }
  }
  const nextSeq = String(maxSeq + 1).padStart(4, '0');
  return `${prefix}${nextSeq}`;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // =========================================================================
  // PUBLIC ACADEMY METADATA & SETUP STATUS
  // =========================================================================
  app.get('/api/academy/public', async (_req, res) => {
    try {
      await ensureDefaultClasses();
      const [classes, adminRows] = await Promise.all([
        db
          .select({
            id: classSessions.id,
            code: classSessions.code,
            name: classSessions.name,
            daysLabel: classSessions.daysLabel,
            scheduleDays: classSessions.scheduleDays,
            startTime: classSessions.startTime,
            endTime: classSessions.endTime,
            description: classSessions.description,
          })
          .from(classSessions)
          .orderBy(asc(classSessions.id)),
        db
          .select({
            slotNumber: admins.slotNumber,
            isActive: admins.isActive,
          })
          .from(admins),
      ]);

      startDailyBackupScheduleOnce(ensureDailyBackupIfNeeded);

      const slot1Claimed = adminRows.some((a) => a.slotNumber === 1);
      const slot2Claimed = adminRows.some((a) => a.slotNumber === 2);

      res.json({
        academy: {
          name: 'Kadalarasan Silambam Sports & Martial Arts Academy',
          masterName: 'Moorthi',
          contact: '9840161381',
          experience: 'Nearly 30 years of Silambam training',
          achievement: 'Three-time International Silambam Champion',
          history: 'Successfully operating for five years',
        },
        classes,
        adminSetupStatus: {
          totalAdmins: adminRows.length,
          slot1Claimed,
          slot2Claimed,
          needsInitialSetup: adminRows.length === 0,
          recoveryConfigured: Boolean(process.env['ADMIN_RECOVERY_SECRET']?.trim()),
        },
      });
    } catch (error) {
      console.error('Failed to load public academy info:', error);
      res.status(500).json({ error: 'Unable to load academy details.' });
    }
  });

  // =========================================================================
  // ADMIN AUTHENTICATION & INITIAL SETUP (MAX 2 ADMINISTRATORS)
  // =========================================================================
  app.post('/api/auth/admin/setup', async (req, res) => {
    try {
      await ensureDefaultClasses();
      const existingAdmins = await db
        .select({ id: admins.id, slotNumber: admins.slotNumber })
        .from(admins);

      if (existingAdmins.length > 0) {
        res.status(409).json({
          error:
            'Initial administrator setup is already completed. Sign in as Administrator 1 to manage the second account.',
        });
        return;
      }

      const { primary, secondary } = req.body as {
        primary?: {
          username?: string;
          fullName?: string;
          email?: string;
          password?: string;
        };
        secondary?: {
          username?: string;
          fullName?: string;
          email?: string;
          password?: string;
        } | null;
      };

      if (
        !primary ||
        !isNonEmptyString(primary.username) ||
        !isNonEmptyString(primary.fullName) ||
        !isNonEmptyString(primary.password)
      ) {
        res.status(400).json({ error: 'Primary administrator username, full name, and password are required.' });
        return;
      }

      const pUsername = primary.username.trim().toLowerCase();
      if (!USERNAME_RE.test(pUsername)) {
        res.status(400).json({
          error: 'Username must be 3–40 characters (letters, numbers, dots, underscores, or hyphens).',
        });
        return;
      }
      if (primary.password.length < 8) {
        res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
        return;
      }

      const pEmail = isNonEmptyString(primary.email) ? primary.email.trim().toLowerCase() : null;

      let sUsername: string | null = null;
      let sFullName: string | null = null;
      let sPassword: string | null = null;
      let sEmail: string | null = null;

      if (secondary && isNonEmptyString(secondary.username)) {
        if (!isNonEmptyString(secondary.fullName) || !isNonEmptyString(secondary.password)) {
          res.status(400).json({
            error: 'If configuring the second administrator now, full name and password are required.',
          });
          return;
        }
        sUsername = secondary.username.trim().toLowerCase();
        if (!USERNAME_RE.test(sUsername)) {
          res.status(400).json({
            error: 'Second administrator username must be 3–40 valid characters.',
          });
          return;
        }
        if (sUsername === pUsername) {
          res.status(400).json({ error: 'Both administrators must have distinct usernames.' });
          return;
        }
        if (secondary.password.length < 8) {
          res.status(400).json({
            error: 'Second administrator password must be at least 8 characters.',
          });
          return;
        }
        sFullName = secondary.fullName.trim();
        sPassword = secondary.password;
        sEmail = isNonEmptyString(secondary.email) ? secondary.email.trim().toLowerCase() : null;
        if (sEmail && pEmail && sEmail === pEmail) {
          res.status(400).json({ error: 'Both administrators must have distinct recovery emails.' });
          return;
        }
      }

      const createdPrimary = await db.transaction(async (tx) => {
        const current = await tx.select({ id: admins.id }).from(admins);
        if (current.length > 0) {
          throw new Error('ALREADY_INITIALIZED');
        }
        const [adm1] = await tx
          .insert(admins)
          .values({
            slotNumber: 1,
            username: pUsername,
            fullName: primary.fullName!.trim(),
            email: pEmail,
            passwordHash: hashPassword(primary.password!),
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning();

        if (sUsername && sFullName && sPassword) {
          await tx.insert(admins).values({
            slotNumber: 2,
            username: sUsername,
            fullName: sFullName,
            email: sEmail,
            passwordHash: hashPassword(sPassword),
            isActive: true,
          });
        }
        return adm1;
      });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: createdPrimary.id,
        actorUsername: createdPrimary.username,
        action: 'ADMIN_INITIALIZED',
        entityType: 'admin',
        entityId: createdPrimary.id,
        summary: sUsername
          ? `Initialized both authorized administrator accounts (${createdPrimary.username}, ${sUsername})`
          : `Initialized primary administrator account (${createdPrimary.username})`,
      });

      await ensureDailyBackupIfNeeded();

      const token = signSessionToken({
        role: 'admin',
        id: createdPrimary.id,
        slotNumber: createdPrimary.slotNumber,
        username: createdPrimary.username,
        fullName: createdPrimary.fullName,
      });

      res.status(201).json({
        token,
        admin: {
          id: createdPrimary.id,
          slotNumber: createdPrimary.slotNumber,
          username: createdPrimary.username,
          fullName: createdPrimary.fullName,
          email: createdPrimary.email,
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'ALREADY_INITIALIZED') {
        res.status(409).json({ error: 'Administrator accounts already initialized.' });
        return;
      }
      console.error('Admin initial setup failed:', error);
      res.status(500).json({ error: 'Failed to initialize administrator account.' });
    }
  });

  app.post('/api/auth/admin/login', async (req, res) => {
    try {
      await ensureDefaultClasses();
      const { username, password } = req.body as { username?: string; password?: string };
      if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
        res.status(400).json({ error: 'Username and password are required.' });
        return;
      }

      const normalized = username.trim().toLowerCase();
      const rows = await db
        .select()
        .from(admins)
        .where(eq(admins.username, normalized))
        .limit(1);

      const admin = rows[0];
      if (!admin || !verifyPassword(password, admin.passwordHash)) {
        res.status(401).json({ error: 'Invalid administrator username or password.' });
        return;
      }
      if (!admin.isActive) {
        res.status(403).json({ error: 'This administrator account is currently inactive.' });
        return;
      }

      await db
        .update(admins)
        .set({ lastLoginAt: new Date() })
        .where(eq(admins.id, admin.id));

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: admin.id,
        actorUsername: admin.username,
        action: 'ADMIN_LOGIN',
        entityType: 'admin',
        entityId: admin.id,
        summary: `Administrator ${admin.fullName} (${admin.username}) signed in`,
      });

      await ensureDailyBackupIfNeeded();

      const token = signSessionToken({
        role: 'admin',
        id: admin.id,
        slotNumber: admin.slotNumber,
        username: admin.username,
        fullName: admin.fullName,
      });

      res.json({
        token,
        admin: {
          id: admin.id,
          slotNumber: admin.slotNumber,
          username: admin.username,
          fullName: admin.fullName,
          email: admin.email,
        },
      });
    } catch (error) {
      console.error('Admin login failed:', error);
      res.status(500).json({ error: 'Authentication failed. Please try again.' });
    }
  });

  app.post('/api/auth/admin/google', async (req, res) => {
    try {
      await ensureDefaultClasses();
      const { idToken } = req.body as { idToken?: string };
      if (!isNonEmptyString(idToken)) {
        res.status(400).json({ error: 'Google ID token is required.' });
        return;
      }

      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = decoded.email?.trim().toLowerCase();
      if (!email) {
        res.status(403).json({ error: 'Google account has no verified email address.' });
        return;
      }

      const existing = await db
        .select()
        .from(admins)
        .where(eq(admins.email, email))
        .limit(1);

      const admin = existing[0];
      if (!admin) {
        res.status(403).json({
          error:
            'This Google email is not linked to either of the two authorized administrator accounts.',
        });
        return;
      }
      if (!admin.isActive) {
        res.status(403).json({ error: 'This administrator account is inactive.' });
        return;
      }

      await db
        .update(admins)
        .set({ firebaseUid: decoded.uid, lastLoginAt: new Date() })
        .where(eq(admins.id, admin.id));

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: admin.id,
        actorUsername: admin.username,
        action: 'ADMIN_GOOGLE_LOGIN',
        entityType: 'admin',
        entityId: admin.id,
        summary: `Administrator ${admin.fullName} signed in via linked Google account`,
      });

      await ensureDailyBackupIfNeeded();

      const token = signSessionToken({
        role: 'admin',
        id: admin.id,
        slotNumber: admin.slotNumber,
        username: admin.username,
        fullName: admin.fullName,
      });

      res.json({
        token,
        admin: {
          id: admin.id,
          slotNumber: admin.slotNumber,
          username: admin.username,
          fullName: admin.fullName,
          email: admin.email,
        },
      });
    } catch (error) {
      console.error('Google admin sign-in failed:', error);
      res.status(401).json({ error: 'Unable to verify Google Sign-In credentials.' });
    }
  });

  app.post('/api/auth/admin/recover', async (req, res) => {
    try {
      const recoverySecret = process.env['ADMIN_RECOVERY_SECRET']?.trim();
      if (!recoverySecret) {
        res.status(403).json({
          error:
            'Emergency recovery secret is not configured. Please use your linked Google account or contact the co-administrator.',
        });
        return;
      }

      const { username, recoveryKey, newPassword } = req.body as {
        username?: string;
        recoveryKey?: string;
        newPassword?: string;
      };

      if (
        !isNonEmptyString(username) ||
        !isNonEmptyString(recoveryKey) ||
        !isNonEmptyString(newPassword)
      ) {
        res.status(400).json({ error: 'Username, recovery key, and new password are required.' });
        return;
      }

      if (!safeEqualStrings(recoveryKey.trim(), recoverySecret)) {
        res.status(403).json({ error: 'Invalid administrator recovery key.' });
        return;
      }

      if (newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }

      const normalized = username.trim().toLowerCase();
      const rows = await db
        .select()
        .from(admins)
        .where(eq(admins.username, normalized))
        .limit(1);

      const admin = rows[0];
      if (!admin) {
        res.status(404).json({ error: 'Administrator account not found.' });
        return;
      }

      await db
        .update(admins)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(admins.id, admin.id));

      await writeAuditLog({
        actorType: 'SYSTEM',
        actorId: admin.id,
        actorUsername: admin.username,
        action: 'ADMIN_PASSWORD_RECOVERED',
        entityType: 'admin',
        entityId: admin.id,
        summary: `Administrator password recovered for ${admin.username} using server recovery key`,
      });

      res.json({ message: 'Administrator password updated. You may now sign in.' });
    } catch (error) {
      console.error('Admin recovery failed:', error);
      res.status(500).json({ error: 'Unable to recover administrator account.' });
    }
  });

  // =========================================================================
  // STUDENT AUTHENTICATION (SEPARATE PORTAL)
  // =========================================================================
  app.post('/api/auth/student/login', async (req, res) => {
    try {
      await ensureDefaultClasses();
      const { username, password } = req.body as { username?: string; password?: string };
      if (!isNonEmptyString(username) || !isNonEmptyString(password)) {
        res.status(400).json({ error: 'Student username and password are required.' });
        return;
      }

      const normalized = username.trim().toLowerCase();
      const rows = await db
        .select()
        .from(students)
        .where(eq(students.username, normalized))
        .limit(1);

      const student = rows[0];
      if (!student || !verifyPassword(password, student.passwordHash)) {
        res.status(401).json({ error: 'Invalid student username or password.' });
        return;
      }

      if (!student.isActive) {
        res.status(403).json({
          error:
            'Your student account is currently inactive. Please contact Master Moorthi (9840161381) to reactivate it.',
        });
        return;
      }

      const token = signSessionToken({
        role: 'student',
        id: student.id,
        username: student.username,
        fullName: student.fullName,
      });

      res.json({
        token,
        student: {
          id: student.id,
          studentCode: student.studentCode,
          username: student.username,
          fullName: student.fullName,
          classId: student.classId,
        },
      });
    } catch (error) {
      console.error('Student login failed:', error);
      res.status(500).json({ error: 'Student sign-in failed. Please try again.' });
    }
  });

  // =========================================================================
  // STUDENT READ-ONLY DASHBOARD (STRICTLY SCOPED TO AUTHENTICATED STUDENT)
  // =========================================================================
  app.get('/api/student/dashboard', requireStudent, async (req: AuthRequest, res) => {
    try {
      const studentId = req.studentUser!.id;
      const monthParam =
        typeof req.query.month === 'string' && MONTH_RE.test(req.query.month)
          ? req.query.month
          : getCurrentMonthPrefix();

      const studentRows = await db
        .select({
          id: students.id,
          studentCode: students.studentCode,
          fullName: students.fullName,
          joiningDate: students.joiningDate,
          isActive: students.isActive,
          classId: students.classId,
          className: classSessions.name,
          classCode: classSessions.code,
          daysLabel: classSessions.daysLabel,
          startTime: classSessions.startTime,
          endTime: classSessions.endTime,
        })
        .from(students)
        .innerJoin(classSessions, eq(students.classId, classSessions.id))
        .where(eq(students.id, studentId))
        .limit(1);

      const profile = studentRows[0];
      if (!profile) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }

      const [overview, classHistoryRows] = await Promise.all([
        getStudentAttendanceOverview(studentId, monthParam),
        db
          .select({
            id: studentClassHistory.id,
            effectiveDate: studentClassHistory.effectiveDate,
            reason: studentClassHistory.reason,
            toClassName: classSessions.name,
            toDaysLabel: classSessions.daysLabel,
            changedAt: studentClassHistory.changedAt,
          })
          .from(studentClassHistory)
          .innerJoin(classSessions, eq(studentClassHistory.toClassId, classSessions.id))
          .where(eq(studentClassHistory.studentId, studentId))
          .orderBy(desc(studentClassHistory.changedAt)),
      ]);

      res.json({
        student: profile,
        month: overview.month,
        currentMonth: overview.currentMonth,
        overall: overview.overall,
        attendanceHistory: overview.history,
        classHistory: classHistoryRows,
      });
    } catch (error) {
      console.error('Failed to load student dashboard:', error);
      res.status(500).json({ error: 'Unable to load student attendance dashboard.' });
    }
  });

  // =========================================================================
  // ADMIN DASHBOARD OVERVIEW
  // =========================================================================
  app.get('/api/admin/dashboard', requireAdmin, async (_req: AuthRequest, res) => {
    try {
      await ensureDefaultClasses();
      await ensureDailyBackupIfNeeded();

      const today = getTodayIsoDate();
      const monthPrefix = getCurrentMonthPrefix();

      const [allStudents, allClasses, allAttendance, recentAudits, latestBackup] =
        await Promise.all([
          db
            .select({
              id: students.id,
              classId: students.classId,
              isActive: students.isActive,
            })
            .from(students),
          db.select().from(classSessions).orderBy(asc(classSessions.id)),
          db
            .select({
              studentId: attendanceRecords.studentId,
              classId: attendanceRecords.classId,
              attendanceDate: attendanceRecords.attendanceDate,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords),
          db
            .select({
              id: auditLogs.id,
              actorUsername: auditLogs.actorUsername,
              action: auditLogs.action,
              entityType: auditLogs.entityType,
              summary: auditLogs.summary,
              createdAt: auditLogs.createdAt,
            })
            .from(auditLogs)
            .orderBy(desc(auditLogs.createdAt))
            .limit(8),
          db
            .select({
              id: databaseBackups.id,
              backupDate: databaseBackups.backupDate,
              triggerType: databaseBackups.triggerType,
              recordCount: databaseBackups.recordCount,
              createdAt: databaseBackups.createdAt,
            })
            .from(databaseBackups)
            .orderBy(desc(databaseBackups.createdAt))
            .limit(1),
        ]);

      const activeStudents = allStudents.filter((s) => s.isActive);
      const inactiveStudents = allStudents.filter((s) => !s.isActive);

      const todayRecords = allAttendance.filter((r) => r.attendanceDate === today);
      const todayPresent = todayRecords.filter((r) => r.status === 'PRESENT').length;
      const todayAbsent = todayRecords.filter((r) => r.status === 'ABSENT').length;

      const monthRecords = allAttendance.filter((r) =>
        r.attendanceDate.startsWith(monthPrefix),
      );
      const monthStats = computeStats(monthRecords);

      const classBreakdown = allClasses.map((cls) => {
        const clsActive = activeStudents.filter((s) => s.classId === cls.id).length;
        const clsInactive = inactiveStudents.filter((s) => s.classId === cls.id).length;
        const clsMonthRecs = monthRecords.filter((r) => r.classId === cls.id);
        const clsTodayRecs = todayRecords.filter((r) => r.classId === cls.id);
        const clsMonthStats = computeStats(clsMonthRecs);
        return {
          ...cls,
          activeCount: clsActive,
          inactiveCount: clsInactive,
          totalCount: clsActive + clsInactive,
          todayPresent: clsTodayRecs.filter((r) => r.status === 'PRESENT').length,
          todayAbsent: clsTodayRecs.filter((r) => r.status === 'ABSENT').length,
          monthlyPercentage: clsMonthStats.percentage,
          monthlyPresent: clsMonthStats.presentDays,
          monthlyTotal: clsMonthStats.totalScheduledDays,
        };
      });

      res.json({
        today,
        month: monthPrefix,
        counts: {
          activeStudents: activeStudents.length,
          inactiveStudents: inactiveStudents.length,
          totalStudents: allStudents.length,
          todayPresent,
          todayAbsent,
          todayRecorded: todayRecords.length,
          todayUnmarkedActive: Math.max(0, activeStudents.length - todayRecords.length),
        },
        monthlySummary: monthStats,
        classBreakdown,
        recentAudits,
        latestBackup: latestBackup[0] ?? null,
      });
    } catch (error) {
      console.error('Admin dashboard load failed:', error);
      res.status(500).json({ error: 'Unable to load dashboard summary.' });
    }
  });

  // =========================================================================
  // CLASS SESSIONS MANAGEMENT (3 INDEPENDENT SESSIONS)
  // =========================================================================
  app.get('/api/admin/classes', requireAdmin, async (_req, res) => {
    try {
      await ensureDefaultClasses();
      const [classes, allStudents] = await Promise.all([
        db.select().from(classSessions).orderBy(asc(classSessions.id)),
        db
          .select({ classId: students.classId, isActive: students.isActive })
          .from(students),
      ]);

      const enriched = classes.map((cls) => ({
        ...cls,
        activeCount: allStudents.filter((s) => s.classId === cls.id && s.isActive).length,
        inactiveCount: allStudents.filter((s) => s.classId === cls.id && !s.isActive).length,
      }));

      res.json({ classes: enriched });
    } catch (error) {
      console.error('Failed to load classes:', error);
      res.status(500).json({ error: 'Failed to load class timings.' });
    }
  });

  app.patch('/api/admin/classes/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const classId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(classId)) {
        res.status(400).json({ error: 'Invalid class session ID.' });
        return;
      }

      const { startTime, endTime, description } = req.body as {
        startTime?: string;
        endTime?: string;
        description?: string;
      };

      if (!isNonEmptyString(startTime) || !TIME_RE.test(startTime.trim())) {
        res.status(400).json({ error: 'Valid start time (HH:MM) is required.' });
        return;
      }
      if (!isNonEmptyString(endTime) || !TIME_RE.test(endTime.trim())) {
        res.status(400).json({ error: 'Valid end time (HH:MM) is required.' });
        return;
      }
      if (startTime.trim() >= endTime.trim()) {
        res.status(400).json({ error: 'End time must be later than start time.' });
        return;
      }

      const existing = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, classId))
        .limit(1);

      const currentClass = existing[0];
      if (!currentClass) {
        res.status(404).json({ error: 'Class session not found.' });
        return;
      }

      const [updated] = await db
        .update(classSessions)
        .set({
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          description:
            typeof description === 'string'
              ? description.trim()
              : currentClass.description,
          updatedByAdminId: req.adminUser!.id,
          updatedAt: new Date(),
        })
        .where(eq(classSessions.id, classId))
        .returning();

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'CLASS_TIMING_UPDATED',
        entityType: 'class_session',
        entityId: updated.id,
        summary: `Updated ${updated.name} (${updated.daysLabel}) timing to ${updated.startTime} – ${updated.endTime}`,
        details: {
          previousStartTime: currentClass.startTime,
          previousEndTime: currentClass.endTime,
          newStartTime: updated.startTime,
          newEndTime: updated.endTime,
        },
      });

      res.json({ classSession: updated });
    } catch (error) {
      console.error('Failed to update class session:', error);
      res.status(500).json({ error: 'Failed to update class timing.' });
    }
  });

  // =========================================================================
  // STUDENT MANAGEMENT (CREATE, EDIT, CREDENTIALS, ACTIVATE/DEACTIVATE)
  // =========================================================================
  app.get('/api/admin/students', requireAdmin, async (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const classIdFilter =
        typeof req.query.classId === 'string' && req.query.classId !== 'all'
          ? Number.parseInt(req.query.classId, 10)
          : null;
      const statusFilter =
        typeof req.query.status === 'string' ? req.query.status : 'all';

      const monthPrefix = getCurrentMonthPrefix();

      const [studentRows, allAttendance] = await Promise.all([
        db
          .select({
            id: students.id,
            studentCode: students.studentCode,
            fullName: students.fullName,
            dateOfBirth: students.dateOfBirth,
            mobileNumber: students.mobileNumber,
            parentContact: students.parentContact,
            address: students.address,
            joiningDate: students.joiningDate,
            classId: students.classId,
            className: classSessions.name,
            daysLabel: classSessions.daysLabel,
            startTime: classSessions.startTime,
            endTime: classSessions.endTime,
            username: students.username,
            isActive: students.isActive,
            deactivatedAt: students.deactivatedAt,
            createdAt: students.createdAt,
            updatedAt: students.updatedAt,
          })
          .from(students)
          .innerJoin(classSessions, eq(students.classId, classSessions.id))
          .orderBy(desc(students.createdAt)),
        db
          .select({
            studentId: attendanceRecords.studentId,
            attendanceDate: attendanceRecords.attendanceDate,
            status: attendanceRecords.status,
          })
          .from(attendanceRecords),
      ]);

      const attendanceByStudent = new Map<
        number,
        Array<{ attendanceDate: string; status: string }>
      >();
      for (const rec of allAttendance) {
        const list = attendanceByStudent.get(rec.studentId) ?? [];
        list.push(rec);
        attendanceByStudent.set(rec.studentId, list);
      }

      const filtered = studentRows
        .filter((s) => {
          if (statusFilter === 'active' && !s.isActive) return false;
          if (statusFilter === 'inactive' && s.isActive) return false;
          if (classIdFilter && !Number.isNaN(classIdFilter) && s.classId !== classIdFilter) {
            return false;
          }
          if (search) {
            const matches =
              s.fullName.toLowerCase().includes(search) ||
              s.studentCode.toLowerCase().includes(search) ||
              s.username.toLowerCase().includes(search) ||
              s.className.toLowerCase().includes(search) ||
              s.daysLabel.toLowerCase().includes(search);
            if (!matches) return false;
          }
          return true;
        })
        .map((s) => {
          const recs = attendanceByStudent.get(s.id) ?? [];
          const monthRecs = recs.filter((r) => r.attendanceDate.startsWith(monthPrefix));
          return {
            ...s,
            overallStats: computeStats(recs),
            monthlyStats: computeStats(monthRecs),
          };
        });

      res.json({ students: filtered });
    } catch (error) {
      console.error('Failed to load students:', error);
      res.status(500).json({ error: 'Unable to load student directory.' });
    }
  });

  app.get('/api/admin/students/:id', requireAdmin, async (req, res) => {
    try {
      const studentId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(studentId)) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const rows = await db
        .select({
          id: students.id,
          studentCode: students.studentCode,
          fullName: students.fullName,
          dateOfBirth: students.dateOfBirth,
          mobileNumber: students.mobileNumber,
          parentContact: students.parentContact,
          address: students.address,
          joiningDate: students.joiningDate,
          classId: students.classId,
          className: classSessions.name,
          daysLabel: classSessions.daysLabel,
          startTime: classSessions.startTime,
          endTime: classSessions.endTime,
          username: students.username,
          isActive: students.isActive,
          deactivatedAt: students.deactivatedAt,
          createdAt: students.createdAt,
          updatedAt: students.updatedAt,
        })
        .from(students)
        .innerJoin(classSessions, eq(students.classId, classSessions.id))
        .where(eq(students.id, studentId))
        .limit(1);

      const student = rows[0];
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const [overview, classHistoryRows, allClasses] = await Promise.all([
        getStudentAttendanceOverview(studentId),
        db
          .select({
            id: studentClassHistory.id,
            fromClassId: studentClassHistory.fromClassId,
            toClassId: studentClassHistory.toClassId,
            effectiveDate: studentClassHistory.effectiveDate,
            reason: studentClassHistory.reason,
            changedAt: studentClassHistory.changedAt,
          })
          .from(studentClassHistory)
          .where(eq(studentClassHistory.studentId, studentId))
          .orderBy(desc(studentClassHistory.changedAt)),
        db.select().from(classSessions),
      ]);

      const classMap = new Map(allClasses.map((c) => [c.id, c]));
      const classHistory = classHistoryRows.map((h) => ({
        id: h.id,
        effectiveDate: h.effectiveDate,
        reason: h.reason,
        changedAt: h.changedAt,
        fromClassName: h.fromClassId ? classMap.get(h.fromClassId)?.name ?? null : null,
        toClassName: classMap.get(h.toClassId)?.name ?? 'Unknown',
        toDaysLabel: classMap.get(h.toClassId)?.daysLabel ?? '',
      }));

      res.json({
        student,
        overview,
        classHistory,
      });
    } catch (error) {
      console.error('Failed to fetch student details:', error);
      res.status(500).json({ error: 'Unable to load student details.' });
    }
  });

  app.post('/api/admin/students', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const {
        fullName,
        dateOfBirth,
        mobileNumber,
        parentContact,
        address,
        joiningDate,
        classId,
        username,
        password,
      } = req.body as {
        fullName?: string;
        dateOfBirth?: string;
        mobileNumber?: string;
        parentContact?: string;
        address?: string;
        joiningDate?: string;
        classId?: number | string;
        username?: string;
        password?: string;
      };

      if (
        !isNonEmptyString(fullName) ||
        !isNonEmptyString(dateOfBirth) ||
        !isNonEmptyString(mobileNumber) ||
        !isNonEmptyString(parentContact) ||
        !isNonEmptyString(address) ||
        !isNonEmptyString(joiningDate) ||
        !isNonEmptyString(username) ||
        !isNonEmptyString(password)
      ) {
        res.status(400).json({ error: 'All student registration fields are required.' });
        return;
      }

      if (!DATE_RE.test(dateOfBirth.trim()) || !DATE_RE.test(joiningDate.trim())) {
        res.status(400).json({ error: 'Date of birth and joining date must be YYYY-MM-DD.' });
        return;
      }

      const parsedClassId = Number.parseInt(String(classId), 10);
      if (Number.isNaN(parsedClassId)) {
        res.status(400).json({ error: 'Please select a valid assigned class.' });
        return;
      }

      const normalizedUsername = username.trim().toLowerCase();
      if (!USERNAME_RE.test(normalizedUsername)) {
        res.status(400).json({
          error:
            'Student username must be 3–40 characters (letters, numbers, dots, underscores, or hyphens).',
        });
        return;
      }

      if (password.length < 6) {
        res.status(400).json({ error: 'Student password must be at least 6 characters.' });
        return;
      }

      const [classRow, existingUsername] = await Promise.all([
        db
          .select()
          .from(classSessions)
          .where(eq(classSessions.id, parsedClassId))
          .limit(1),
        db
          .select({ id: students.id })
          .from(students)
          .where(eq(students.username, normalizedUsername))
          .limit(1),
      ]);

      if (classRow.length === 0) {
        res.status(404).json({ error: 'Selected class session does not exist.' });
        return;
      }
      if (existingUsername.length > 0) {
        res.status(409).json({ error: 'Username is already assigned to another student.' });
        return;
      }

      const studentCode = await generateUniqueStudentCode();

      const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(students)
          .values({
            studentCode,
            fullName: fullName.trim(),
            dateOfBirth: dateOfBirth.trim(),
            mobileNumber: mobileNumber.trim(),
            parentContact: parentContact.trim(),
            address: address.trim(),
            joiningDate: joiningDate.trim(),
            classId: parsedClassId,
            username: normalizedUsername,
            passwordHash: hashPassword(password),
            isActive: true,
            createdByAdminId: req.adminUser!.id,
          })
          .returning({
            id: students.id,
            studentCode: students.studentCode,
            fullName: students.fullName,
            dateOfBirth: students.dateOfBirth,
            mobileNumber: students.mobileNumber,
            parentContact: students.parentContact,
            address: students.address,
            joiningDate: students.joiningDate,
            classId: students.classId,
            username: students.username,
            isActive: students.isActive,
            createdAt: students.createdAt,
          });

        await tx.insert(studentClassHistory).values({
          studentId: inserted.id,
          fromClassId: null,
          toClassId: parsedClassId,
          effectiveDate: joiningDate.trim(),
          reason: 'Initial academy enrollment',
          changedByAdminId: req.adminUser!.id,
        });

        return inserted;
      });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'STUDENT_REGISTERED',
        entityType: 'student',
        entityId: created.id,
        summary: `Registered student ${created.fullName} (${created.studentCode}) into ${classRow[0].name}`,
        details: {
          studentCode: created.studentCode,
          classId: parsedClassId,
          className: classRow[0].name,
        },
      });

      res.status(201).json({ student: created });
    } catch (error) {
      console.error('Failed to register student:', error);
      res.status(500).json({ error: 'Failed to register student.' });
    }
  });

  app.patch('/api/admin/students/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const studentId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(studentId)) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const existingRows = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const {
        fullName,
        dateOfBirth,
        mobileNumber,
        parentContact,
        address,
        joiningDate,
        classId,
        username,
        classChangeReason,
      } = req.body as {
        fullName?: string;
        dateOfBirth?: string;
        mobileNumber?: string;
        parentContact?: string;
        address?: string;
        joiningDate?: string;
        classId?: number | string;
        username?: string;
        classChangeReason?: string;
      };

      const nextUsername = isNonEmptyString(username)
        ? username.trim().toLowerCase()
        : existing.username;

      if (!USERNAME_RE.test(nextUsername)) {
        res.status(400).json({ error: 'Invalid username format.' });
        return;
      }

      if (nextUsername !== existing.username) {
        const dupUser = await db
          .select({ id: students.id })
          .from(students)
          .where(eq(students.username, nextUsername))
          .limit(1);
        if (dupUser.length > 0) {
          res.status(409).json({ error: 'Username is already taken by another student.' });
          return;
        }
      }

      const nextDob = isNonEmptyString(dateOfBirth) ? dateOfBirth.trim() : existing.dateOfBirth;
      const nextJoin = isNonEmptyString(joiningDate) ? joiningDate.trim() : existing.joiningDate;
      if (!DATE_RE.test(nextDob) || !DATE_RE.test(nextJoin)) {
        res.status(400).json({ error: 'Dates must be in YYYY-MM-DD format.' });
        return;
      }

      const nextClassId =
        classId !== undefined ? Number.parseInt(String(classId), 10) : existing.classId;
      if (Number.isNaN(nextClassId)) {
        res.status(400).json({ error: 'Invalid class selection.' });
        return;
      }

      const targetClassRows = await db
        .select()
        .from(classSessions)
        .where(eq(classSessions.id, nextClassId))
        .limit(1);

      if (targetClassRows.length === 0) {
        res.status(404).json({ error: 'Selected class session does not exist.' });
        return;
      }

      const classChanged = nextClassId !== existing.classId;

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(students)
          .set({
            fullName: isNonEmptyString(fullName) ? fullName.trim() : existing.fullName,
            dateOfBirth: nextDob,
            mobileNumber: isNonEmptyString(mobileNumber)
              ? mobileNumber.trim()
              : existing.mobileNumber,
            parentContact: isNonEmptyString(parentContact)
              ? parentContact.trim()
              : existing.parentContact,
            address: isNonEmptyString(address) ? address.trim() : existing.address,
            joiningDate: nextJoin,
            classId: nextClassId,
            username: nextUsername,
            updatedAt: new Date(),
          })
          .where(eq(students.id, studentId))
          .returning({
            id: students.id,
            studentCode: students.studentCode,
            fullName: students.fullName,
            dateOfBirth: students.dateOfBirth,
            mobileNumber: students.mobileNumber,
            parentContact: students.parentContact,
            address: students.address,
            joiningDate: students.joiningDate,
            classId: students.classId,
            username: students.username,
            isActive: students.isActive,
          });

        if (classChanged) {
          await tx.insert(studentClassHistory).values({
            studentId,
            fromClassId: existing.classId,
            toClassId: nextClassId,
            effectiveDate: getTodayIsoDate(),
            reason: isNonEmptyString(classChangeReason)
              ? classChangeReason.trim()
              : 'Administrator updated assigned class timing',
            changedByAdminId: req.adminUser!.id,
          });
        }
        return row;
      });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: classChanged ? 'STUDENT_CLASS_CHANGED' : 'STUDENT_UPDATED',
        entityType: 'student',
        entityId: studentId,
        summary: classChanged
          ? `Updated ${updated.fullName} (${updated.studentCode}) and transferred to ${targetClassRows[0].name} (historical attendance preserved)`
          : `Updated profile details for ${updated.fullName} (${updated.studentCode})`,
        details: {
          previousClassId: existing.classId,
          newClassId: nextClassId,
          previousUsername: existing.username,
          newUsername: updated.username,
        },
      });

      res.json({ student: updated });
    } catch (error) {
      console.error('Failed to update student:', error);
      res.status(500).json({ error: 'Failed to update student details.' });
    }
  });

  app.patch('/api/admin/students/:id/status', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const studentId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(studentId)) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const { isActive } = req.body as { isActive?: boolean };
      if (typeof isActive !== 'boolean') {
        res.status(400).json({ error: 'Boolean isActive flag is required.' });
        return;
      }

      const rows = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);

      const student = rows[0];
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const [updated] = await db
        .update(students)
        .set({
          isActive,
          deactivatedAt: isActive ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(eq(students.id, studentId))
        .returning({
          id: students.id,
          studentCode: students.studentCode,
          fullName: students.fullName,
          isActive: students.isActive,
          deactivatedAt: students.deactivatedAt,
        });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: isActive ? 'STUDENT_ACTIVATED' : 'STUDENT_DEACTIVATED',
        entityType: 'student',
        entityId: studentId,
        summary: `${isActive ? 'Activated' : 'Deactivated'} student account for ${updated.fullName} (${updated.studentCode}) — all historical records preserved`,
      });

      res.json({ student: updated });
    } catch (error) {
      console.error('Failed to update student status:', error);
      res.status(500).json({ error: 'Failed to update student status.' });
    }
  });

  app.patch('/api/admin/students/:id/password', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const studentId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(studentId)) {
        res.status(400).json({ error: 'Invalid student ID.' });
        return;
      }

      const { newPassword, newUsername } = req.body as {
        newPassword?: string;
        newUsername?: string;
      };

      if (!isNonEmptyString(newPassword) || newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }

      const existingRows = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);

      const existing = existingRows[0];
      if (!existing) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      let nextUsername = existing.username;
      if (isNonEmptyString(newUsername)) {
        nextUsername = newUsername.trim().toLowerCase();
        if (!USERNAME_RE.test(nextUsername)) {
          res.status(400).json({ error: 'Invalid username format.' });
          return;
        }
        if (nextUsername !== existing.username) {
          const dup = await db
            .select({ id: students.id })
            .from(students)
            .where(eq(students.username, nextUsername))
            .limit(1);
          if (dup.length > 0) {
            res.status(409).json({ error: 'Username is already assigned to another student.' });
            return;
          }
        }
      }

      await db
        .update(students)
        .set({
          username: nextUsername,
          passwordHash: hashPassword(newPassword),
          updatedAt: new Date(),
        })
        .where(eq(students.id, studentId));

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'STUDENT_CREDENTIALS_RESET',
        entityType: 'student',
        entityId: studentId,
        summary: `Reset password${nextUsername !== existing.username ? ` and updated username (${nextUsername})` : ''} for ${existing.fullName} (${existing.studentCode})`,
      });

      res.json({ message: 'Student credentials updated successfully.', username: nextUsername });
    } catch (error) {
      console.error('Failed to reset student password:', error);
      res.status(500).json({ error: 'Failed to update student credentials.' });
    }
  });

  // =========================================================================
  // ATTENDANCE MANAGEMENT (CLASS-FILTERED, DUPLICATE-SAFE, AUDITABLE)
  // =========================================================================
  app.get('/api/admin/attendance', requireAdmin, async (req, res) => {
    try {
      const dateStr =
        typeof req.query.date === 'string' && DATE_RE.test(req.query.date)
          ? req.query.date
          : getTodayIsoDate();
      const classIdFilter =
        typeof req.query.classId === 'string' && req.query.classId !== 'all'
          ? Number.parseInt(req.query.classId, 10)
          : null;

      const [studentRows, dateRecords, classes] = await Promise.all([
        db
          .select({
            id: students.id,
            studentCode: students.studentCode,
            fullName: students.fullName,
            classId: students.classId,
            isActive: students.isActive,
            joiningDate: students.joiningDate,
          })
          .from(students)
          .orderBy(asc(students.fullName)),
        db
          .select({
            id: attendanceRecords.id,
            studentId: attendanceRecords.studentId,
            classId: attendanceRecords.classId,
            attendanceDate: attendanceRecords.attendanceDate,
            status: attendanceRecords.status,
            notes: attendanceRecords.notes,
            markedByAdminId: attendanceRecords.markedByAdminId,
            correctedByAdminId: attendanceRecords.correctedByAdminId,
            markedAt: attendanceRecords.markedAt,
            updatedAt: attendanceRecords.updatedAt,
          })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.attendanceDate, dateStr)),
        db.select().from(classSessions).orderBy(asc(classSessions.id)),
      ]);

      const classMap = new Map(classes.map((c) => [c.id, c]));
      const recordByStudent = new Map(dateRecords.map((r) => [r.studentId, r]));

      const roster = studentRows
        .filter((s) => {
          const existingRecord = recordByStudent.get(s.id);
          // Show active students in selected class, plus any student with an existing historical record on that date/class
          if (classIdFilter && !Number.isNaN(classIdFilter)) {
            if (existingRecord) {
              return existingRecord.classId === classIdFilter || s.classId === classIdFilter;
            }
            return s.isActive && s.classId === classIdFilter;
          }
          return s.isActive || Boolean(existingRecord);
        })
        .map((s) => {
          const rec = recordByStudent.get(s.id) ?? null;
          const displayClass = rec
            ? classMap.get(rec.classId) ?? classMap.get(s.classId)
            : classMap.get(s.classId);
          return {
            studentId: s.id,
            studentCode: s.studentCode,
            fullName: s.fullName,
            isActive: s.isActive,
            assignedClassId: s.classId,
            className: displayClass?.name ?? '',
            daysLabel: displayClass?.daysLabel ?? '',
            startTime: displayClass?.startTime ?? '',
            endTime: displayClass?.endTime ?? '',
            record: rec,
          };
        });

      res.json({ date: dateStr, roster });
    } catch (error) {
      console.error('Failed to load attendance roster:', error);
      res.status(500).json({ error: 'Unable to load attendance roster.' });
    }
  });

  app.post('/api/admin/attendance', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { studentId, attendanceDate, status, notes } = req.body as {
        studentId?: number;
        attendanceDate?: string;
        status?: string;
        notes?: string;
      };

      if (
        typeof studentId !== 'number' ||
        !isNonEmptyString(attendanceDate) ||
        !DATE_RE.test(attendanceDate.trim()) ||
        (status !== 'PRESENT' && status !== 'ABSENT')
      ) {
        res.status(400).json({
          error: 'Valid studentId, attendanceDate (YYYY-MM-DD), and status (PRESENT/ABSENT) are required.',
        });
        return;
      }

      const dateVal = attendanceDate.trim();
      const studentRows = await db
        .select()
        .from(students)
        .where(eq(students.id, studentId))
        .limit(1);

      const student = studentRows[0];
      if (!student) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const existing = await db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.studentId, studentId),
            eq(attendanceRecords.attendanceDate, dateVal),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        res.status(409).json({
          error:
            'Duplicate attendance blocked: attendance is already recorded for this student on this date. Use Correction to update.',
          existingRecord: existing[0],
        });
        return;
      }

      const [created] = await db
        .insert(attendanceRecords)
        .values({
          studentId,
          classId: student.classId,
          attendanceDate: dateVal,
          status,
          notes: typeof notes === 'string' ? notes.trim() : '',
          markedByAdminId: req.adminUser!.id,
        })
        .returning();

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ATTENDANCE_MARKED',
        entityType: 'attendance',
        entityId: created.id,
        summary: `Marked ${student.fullName} (${student.studentCode}) ${status} on ${dateVal}`,
        details: { studentId, classId: student.classId, date: dateVal, status },
      });

      res.status(201).json({ record: created });
    } catch (error) {
      console.error('Failed to record attendance:', error);
      res.status(500).json({ error: 'Failed to record attendance.' });
    }
  });

  app.post('/api/admin/attendance/bulk', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { attendanceDate, entries } = req.body as {
        attendanceDate?: string;
        entries?: Array<{ studentId: number; status: 'PRESENT' | 'ABSENT'; notes?: string }>;
      };

      if (
        !isNonEmptyString(attendanceDate) ||
        !DATE_RE.test(attendanceDate.trim()) ||
        !Array.isArray(entries) ||
        entries.length === 0
      ) {
        res.status(400).json({ error: 'Valid attendanceDate and non-empty entries array are required.' });
        return;
      }

      const dateVal = attendanceDate.trim();
      for (const entry of entries) {
        if (
          typeof entry.studentId !== 'number' ||
          (entry.status !== 'PRESENT' && entry.status !== 'ABSENT')
        ) {
          res.status(400).json({ error: 'Each entry must have a valid studentId and PRESENT/ABSENT status.' });
          return;
        }
      }

      const allStudents = await db
        .select({ id: students.id, classId: students.classId })
        .from(students);
      const studentClassMap = new Map(allStudents.map((s) => [s.id, s.classId]));

      const existingRows = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.attendanceDate, dateVal));
      const existingByStudent = new Map(existingRows.map((r) => [r.studentId, r]));

      let insertedCount = 0;
      let skippedDuplicates = 0;

      await db.transaction(async (tx) => {
        for (const entry of entries) {
          if (existingByStudent.has(entry.studentId)) {
            skippedDuplicates += 1;
            continue;
          }
          const classId = studentClassMap.get(entry.studentId);
          if (!classId) continue;

          await tx.insert(attendanceRecords).values({
            studentId: entry.studentId,
            classId,
            attendanceDate: dateVal,
            status: entry.status,
            notes: typeof entry.notes === 'string' ? entry.notes.trim() : '',
            markedByAdminId: req.adminUser!.id,
          });
          insertedCount += 1;
        }
      });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ATTENDANCE_BULK_MARKED',
        entityType: 'attendance',
        summary: `Recorded attendance for ${insertedCount} student(s) on ${dateVal}${skippedDuplicates > 0 ? ` (${skippedDuplicates} already marked skipped to prevent duplicates)` : ''}`,
        details: { date: dateVal, insertedCount, skippedDuplicates },
      });

      res.json({ insertedCount, skippedDuplicates });
    } catch (error) {
      console.error('Bulk attendance marking failed:', error);
      res.status(500).json({ error: 'Failed to save bulk attendance.' });
    }
  });

  app.patch('/api/admin/attendance/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const recordId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(recordId)) {
        res.status(400).json({ error: 'Invalid attendance record ID.' });
        return;
      }

      const { status, notes } = req.body as { status?: string; notes?: string };
      if (status !== 'PRESENT' && status !== 'ABSENT') {
        res.status(400).json({ error: 'Status must be PRESENT or ABSENT.' });
        return;
      }

      const rows = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.id, recordId))
        .limit(1);

      const existing = rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }

      const [updated] = await db
        .update(attendanceRecords)
        .set({
          status,
          notes: typeof notes === 'string' ? notes.trim() : existing.notes,
          correctedByAdminId: req.adminUser!.id,
          updatedAt: new Date(),
        })
        .where(eq(attendanceRecords.id, recordId))
        .returning();

      const studentRow = await db
        .select({ fullName: students.fullName, studentCode: students.studentCode })
        .from(students)
        .where(eq(students.id, existing.studentId))
        .limit(1);

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ATTENDANCE_CORRECTED',
        entityType: 'attendance',
        entityId: recordId,
        summary: `Corrected attendance for ${studentRow[0]?.fullName ?? 'Student'} (${studentRow[0]?.studentCode ?? ''}) on ${existing.attendanceDate}: ${existing.status} → ${status}`,
        details: {
          studentId: existing.studentId,
          date: existing.attendanceDate,
          previousStatus: existing.status,
          newStatus: status,
          notes: updated.notes,
        },
      });

      res.json({ record: updated });
    } catch (error) {
      console.error('Attendance correction failed:', error);
      res.status(500).json({ error: 'Failed to correct attendance record.' });
    }
  });

  // =========================================================================
  // ATTENDANCE REPORTS (DAILY, WEEKLY, MONTHLY)
  // =========================================================================
  app.get('/api/admin/attendance/reports', requireAdmin, async (req, res) => {
    try {
      const period =
        req.query.period === 'daily' ||
        req.query.period === 'weekly' ||
        req.query.period === 'monthly'
          ? req.query.period
          : 'monthly';
      const dateStr =
        typeof req.query.date === 'string' && DATE_RE.test(req.query.date)
          ? req.query.date
          : getTodayIsoDate();
      const monthStr =
        typeof req.query.month === 'string' && MONTH_RE.test(req.query.month)
          ? req.query.month
          : getCurrentMonthPrefix();
      const classIdFilter =
        typeof req.query.classId === 'string' && req.query.classId !== 'all'
          ? Number.parseInt(req.query.classId, 10)
          : null;

      let startDate = `${monthStr}-01`;
      let endDate = `${monthStr}-31`;
      if (period === 'daily') {
        startDate = dateStr;
        endDate = dateStr;
      } else if (period === 'weekly') {
        const bounds = getWeekBounds(dateStr);
        startDate = bounds.weekStart;
        endDate = bounds.weekEnd;
      }

      const [allClasses, allStudents, periodRecords] = await Promise.all([
        db.select().from(classSessions).orderBy(asc(classSessions.id)),
        db
          .select({
            id: students.id,
            studentCode: students.studentCode,
            fullName: students.fullName,
            classId: students.classId,
            isActive: students.isActive,
          })
          .from(students)
          .orderBy(asc(students.fullName)),
        db
          .select({
            id: attendanceRecords.id,
            studentId: attendanceRecords.studentId,
            classId: attendanceRecords.classId,
            attendanceDate: attendanceRecords.attendanceDate,
            status: attendanceRecords.status,
            notes: attendanceRecords.notes,
            correctedByAdminId: attendanceRecords.correctedByAdminId,
          })
          .from(attendanceRecords)
          .where(
            and(
              gte(attendanceRecords.attendanceDate, startDate),
              lte(attendanceRecords.attendanceDate, endDate),
            ),
          )
          .orderBy(desc(attendanceRecords.attendanceDate)),
      ]);

      const classMap = new Map(allClasses.map((c) => [c.id, c]));

      const filteredRecords =
        classIdFilter && !Number.isNaN(classIdFilter)
          ? periodRecords.filter((r) => r.classId === classIdFilter)
          : periodRecords;

      const recordsByStudent = new Map<number, typeof filteredRecords>();
      for (const r of filteredRecords) {
        const list = recordsByStudent.get(r.studentId) ?? [];
        list.push(r);
        recordsByStudent.set(r.studentId, list);
      }

      const studentSummaries = allStudents
        .filter((s) => {
          const hasRecordsInPeriod = recordsByStudent.has(s.id);
          if (classIdFilter && !Number.isNaN(classIdFilter)) {
            return s.classId === classIdFilter || hasRecordsInPeriod;
          }
          return s.isActive || hasRecordsInPeriod;
        })
        .map((s) => {
          const recs = recordsByStudent.get(s.id) ?? [];
          const stats = computeStats(recs);
          const cls = classMap.get(s.classId);
          return {
            studentId: s.id,
            studentCode: s.studentCode,
            fullName: s.fullName,
            isActive: s.isActive,
            classId: s.classId,
            className: cls?.name ?? '',
            daysLabel: cls?.daysLabel ?? '',
            ...stats,
          };
        });

      const studentMap = new Map(allStudents.map((s) => [s.id, s]));
      const detailedRows = filteredRecords.map((r) => {
        const stu = studentMap.get(r.studentId);
        const cls = classMap.get(r.classId);
        return {
          ...r,
          studentCode: stu?.studentCode ?? '',
          studentName: stu?.fullName ?? 'Unknown',
          studentIsActive: stu?.isActive ?? false,
          className: cls?.name ?? '',
          daysLabel: cls?.daysLabel ?? '',
        };
      });

      res.json({
        period,
        startDate,
        endDate,
        summary: computeStats(filteredRecords),
        studentSummaries,
        records: detailedRows,
      });
    } catch (error) {
      console.error('Failed to generate attendance reports:', error);
      res.status(500).json({ error: 'Unable to generate attendance reports.' });
    }
  });

  // =========================================================================
  // ADMINISTRATIVE AUDIT LOGS
  // =========================================================================
  app.get('/api/admin/audit-logs', requireAdmin, async (req, res) => {
    try {
      const limit = Math.min(
        300,
        Math.max(10, Number.parseInt(String(req.query.limit ?? '120'), 10) || 120),
      );
      const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);
      res.json({ logs: rows });
    } catch (error) {
      console.error('Failed to load audit logs:', error);
      res.status(500).json({ error: 'Unable to load administrative audit history.' });
    }
  });

  // =========================================================================
  // ADMINISTRATOR ACCOUNT MANAGEMENT (STRICT 2-ADMIN LIMIT)
  // =========================================================================
  app.get('/api/admin/admins', requireAdmin, async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: admins.id,
          slotNumber: admins.slotNumber,
          username: admins.username,
          fullName: admins.fullName,
          email: admins.email,
          isActive: admins.isActive,
          lastLoginAt: admins.lastLoginAt,
          createdAt: admins.createdAt,
        })
        .from(admins)
        .orderBy(asc(admins.slotNumber));
      res.json({ admins: rows });
    } catch (error) {
      console.error('Failed to load admins:', error);
      res.status(500).json({ error: 'Unable to load administrator accounts.' });
    }
  });

  app.post('/api/admin/admins/slot2', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const existing = await db.select({ id: admins.id, slotNumber: admins.slotNumber }).from(admins);
      if (existing.length >= 2 || existing.some((a) => a.slotNumber === 2)) {
        res.status(409).json({
          error: 'Both authorized administrator slots are already configured (maximum 2 admins).',
        });
        return;
      }

      const { username, fullName, email, password } = req.body as {
        username?: string;
        fullName?: string;
        email?: string;
        password?: string;
      };

      if (!isNonEmptyString(username) || !isNonEmptyString(fullName) || !isNonEmptyString(password)) {
        res.status(400).json({ error: 'Username, full name, and password are required.' });
        return;
      }

      const normalized = username.trim().toLowerCase();
      if (!USERNAME_RE.test(normalized)) {
        res.status(400).json({ error: 'Username must be 3–40 valid characters.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
        return;
      }

      const [created] = await db
        .insert(admins)
        .values({
          slotNumber: 2,
          username: normalized,
          fullName: fullName.trim(),
          email: isNonEmptyString(email) ? email.trim().toLowerCase() : null,
          passwordHash: hashPassword(password),
          isActive: true,
        })
        .returning({
          id: admins.id,
          slotNumber: admins.slotNumber,
          username: admins.username,
          fullName: admins.fullName,
          email: admins.email,
          isActive: admins.isActive,
          createdAt: admins.createdAt,
        });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ADMIN_SLOT2_CREATED',
        entityType: 'admin',
        entityId: created.id,
        summary: `Configured second authorized administrator account (${created.username})`,
      });

      res.status(201).json({ admin: created });
    } catch (error) {
      console.error('Failed to configure slot 2 admin:', error);
      res.status(500).json({ error: 'Failed to create second administrator account.' });
    }
  });

  app.patch('/api/admin/admins/me/password', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };

      if (!isNonEmptyString(currentPassword) || !isNonEmptyString(newPassword)) {
        res.status(400).json({ error: 'Current password and new password are required.' });
        return;
      }
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }

      const rows = await db
        .select()
        .from(admins)
        .where(eq(admins.id, req.adminUser!.id))
        .limit(1);

      const admin = rows[0];
      if (!admin || !verifyPassword(currentPassword, admin.passwordHash)) {
        res.status(403).json({ error: 'Current password is incorrect.' });
        return;
      }

      await db
        .update(admins)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(admins.id, admin.id));

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: admin.id,
        actorUsername: admin.username,
        action: 'ADMIN_PASSWORD_CHANGED',
        entityType: 'admin',
        entityId: admin.id,
        summary: `Administrator ${admin.username} changed their own password`,
      });

      res.json({ message: 'Your administrator password has been updated.' });
    } catch (error) {
      console.error('Failed to change admin password:', error);
      res.status(500).json({ error: 'Unable to update administrator password.' });
    }
  });

  app.patch('/api/admin/admins/me/profile', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { fullName, email } = req.body as { fullName?: string; email?: string };
      if (!isNonEmptyString(fullName)) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }

      const cleanEmail = isNonEmptyString(email) ? email.trim().toLowerCase() : null;

      const [updated] = await db
        .update(admins)
        .set({
          fullName: fullName.trim(),
          email: cleanEmail,
          updatedAt: new Date(),
        })
        .where(eq(admins.id, req.adminUser!.id))
        .returning({
          id: admins.id,
          slotNumber: admins.slotNumber,
          username: admins.username,
          fullName: admins.fullName,
          email: admins.email,
        });

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ADMIN_PROFILE_UPDATED',
        entityType: 'admin',
        entityId: req.adminUser!.id,
        summary: `Updated profile details for administrator ${updated.username}`,
      });

      res.json({ admin: updated });
    } catch (error) {
      console.error('Failed to update admin profile:', error);
      res.status(500).json({ error: 'Unable to update administrator profile.' });
    }
  });

  app.patch('/api/admin/admins/:id/reset-password', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const targetId = Number.parseInt(String(req.params.id), 10);
      const { newPassword } = req.body as { newPassword?: string };

      if (Number.isNaN(targetId)) {
        res.status(400).json({ error: 'Invalid administrator ID.' });
        return;
      }
      if (!isNonEmptyString(newPassword) || newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }

      const rows = await db
        .select()
        .from(admins)
        .where(eq(admins.id, targetId))
        .limit(1);

      const target = rows[0];
      if (!target) {
        res.status(404).json({ error: 'Administrator account not found.' });
        return;
      }

      await db
        .update(admins)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(admins.id, targetId));

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'admin',
        entityId: targetId,
        summary: `Administrator ${req.adminUser!.username} reset password for Slot ${target.slotNumber} (${target.username})`,
      });

      res.json({ message: `Password reset for ${target.username}.` });
    } catch (error) {
      console.error('Admin password reset failed:', error);
      res.status(500).json({ error: 'Unable to reset administrator password.' });
    }
  });

  // =========================================================================
  // LONG-TERM BACKUPS, EXPORT & RESTORE
  // =========================================================================
  app.get('/api/admin/backups', requireAdmin, async (_req, res) => {
    try {
      await ensureDailyBackupIfNeeded();
      const backups = await listBackups();
      res.json({ backups });
    } catch (error) {
      console.error('Failed to list backups:', error);
      res.status(500).json({ error: 'Unable to load backup archives.' });
    }
  });

  app.post('/api/admin/backups', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const backup = await createDatabaseSnapshot(
        'MANUAL',
        req.adminUser!.username,
        req.adminUser!.id,
      );
      res.status(201).json({ backup });
    } catch (error) {
      console.error('Manual backup failed:', error);
      res.status(500).json({ error: 'Failed to create backup snapshot.' });
    }
  });

  app.get('/api/admin/backups/:id/download', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const backupId = Number.parseInt(String(req.params.id), 10);
      if (Number.isNaN(backupId)) {
        res.status(400).json({ error: 'Invalid backup ID.' });
        return;
      }

      const snapshot = await getBackupSnapshotById(backupId);
      if (!snapshot) {
        res.status(404).json({ error: 'Backup snapshot not found.' });
        return;
      }

      await writeAuditLog({
        actorType: 'ADMIN',
        actorId: req.adminUser!.id,
        actorUsername: req.adminUser!.username,
        action: 'BACKUP_EXPORTED',
        entityType: 'backup',
        entityId: snapshot.id,
        summary: `Exported backup snapshot #${snapshot.id} (${snapshot.backupDate})`,
      });

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="kadalarasan-silambam-backup-${snapshot.backupDate}-id${snapshot.id}.json"`,
      );
      res.send(snapshot.snapshotJson);
    } catch (error) {
      console.error('Backup download failed:', error);
      res.status(500).json({ error: 'Failed to export backup file.' });
    }
  });

  app.post('/api/admin/backups/restore', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const { backupId, snapshotJson } = req.body as {
        backupId?: number;
        snapshotJson?: unknown;
      };

      let rawPayload: unknown = snapshotJson;
      if (typeof backupId === 'number') {
        const snapshot = await getBackupSnapshotById(backupId);
        if (!snapshot) {
          res.status(404).json({ error: 'Backup snapshot not found.' });
          return;
        }
        rawPayload = JSON.parse(snapshot.snapshotJson);
      } else if (typeof snapshotJson === 'string') {
        rawPayload = JSON.parse(snapshotJson);
      }

      const validated = validateBackupPayload(rawPayload);
      await restoreFromSnapshot(validated, {
        id: req.adminUser!.id,
        username: req.adminUser!.username,
      });

      res.json({
        message: 'Database restored successfully. A pre-restore safety snapshot was also archived.',
      });
    } catch (error) {
      console.error('Database restore failed:', error);
      const message =
        error instanceof Error ? error.message : 'Database restoration failed.';
      res.status(400).json({ error: message });
    }
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC ASSETS
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    process.env['DISABLE_HMR'] = process.env['DISABLE_HMR'] || 'true';
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port =
    process.env.NODE_ENV === 'production' ? Number(process.env.PORT) || 3000 : 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `Kadalarasan Silambam Academy server listening on http://0.0.0.0:${port}`,
    );
  });
}

createServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
