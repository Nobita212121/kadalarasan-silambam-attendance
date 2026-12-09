import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const admins = pgTable('admins', {
  id: serial('id').primaryKey(),
  slotNumber: integer('slot_number').notNull().unique(), // Strictly 1 or 2
  username: text('username').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').unique(),
  firebaseUid: text('firebase_uid').unique(),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const classSessions = pgTable('class_sessions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // CLASS_1, CLASS_2, CLASS_3
  name: text('name').notNull(),
  daysLabel: text('days_label').notNull(),
  scheduleDays: text('schedule_days').notNull(), // JSON array of weekday names
  startTime: text('start_time').notNull(), // HH:MM (24-hour)
  endTime: text('end_time').notNull(), // HH:MM (24-hour)
  description: text('description').notNull().default(''),
  updatedByAdminId: integer('updated_by_admin_id'),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const students = pgTable('students', {
  id: serial('id').primaryKey(),
  studentCode: text('student_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  dateOfBirth: text('date_of_birth').notNull(), // YYYY-MM-DD
  mobileNumber: text('mobile_number').notNull(),
  parentContact: text('parent_contact').notNull(),
  address: text('address').notNull(),
  joiningDate: text('joining_date').notNull(), // YYYY-MM-DD
  classId: integer('class_id')
    .notNull()
    .references(() => classSessions.id),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  deactivatedAt: timestamp('deactivated_at'),
  createdByAdminId: integer('created_by_admin_id'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const studentClassHistory = pgTable('student_class_history', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id),
  fromClassId: integer('from_class_id').references(() => classSessions.id),
  toClassId: integer('to_class_id')
    .notNull()
    .references(() => classSessions.id),
  effectiveDate: text('effective_date').notNull(), // YYYY-MM-DD
  reason: text('reason').notNull().default('Initial enrollment'),
  changedByAdminId: integer('changed_by_admin_id').references(() => admins.id),
  changedAt: timestamp('changed_at').notNull().defaultNow(),
});

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id),
    classId: integer('class_id')
      .notNull()
      .references(() => classSessions.id),
    attendanceDate: text('attendance_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull(), // 'PRESENT' | 'ABSENT'
    notes: text('notes').notNull().default(''),
    markedByAdminId: integer('marked_by_admin_id').references(() => admins.id),
    correctedByAdminId: integer('corrected_by_admin_id').references(() => admins.id),
    markedAt: timestamp('marked_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('attendance_student_date_idx').on(table.studentId, table.attendanceDate),
  ],
);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorType: text('actor_type').notNull(), // 'ADMIN' | 'SYSTEM'
  actorId: integer('actor_id'),
  actorUsername: text('actor_username').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  summary: text('summary').notNull(),
  detailsJson: text('details_json').notNull().default('{}'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const databaseBackups = pgTable('database_backups', {
  id: serial('id').primaryKey(),
  backupDate: text('backup_date').notNull(), // YYYY-MM-DD
  triggerType: text('trigger_type').notNull(), // 'SCHEDULED_DAILY' | 'MANUAL' | 'PRE_RESTORE'
  checksumSha256: text('checksum_sha256').notNull(),
  recordCount: integer('record_count').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdByUsername: text('created_by_username').notNull().default('system'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const classSessionsRelations = relations(classSessions, ({ many }) => ({
  students: many(students),
  attendanceRecords: many(attendanceRecords),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  assignedClass: one(classSessions, {
    fields: [students.classId],
    references: [classSessions.id],
  }),
  attendanceRecords: many(attendanceRecords),
  classHistory: many(studentClassHistory),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  student: one(students, {
    fields: [attendanceRecords.studentId],
    references: [students.id],
  }),
  classSession: one(classSessions, {
    fields: [attendanceRecords.classId],
    references: [classSessions.id],
  }),
}));

export const studentClassHistoryRelations = relations(studentClassHistory, ({ one }) => ({
  student: one(students, {
    fields: [studentClassHistory.studentId],
    references: [students.id],
  }),
  fromClass: one(classSessions, {
    fields: [studentClassHistory.fromClassId],
    references: [classSessions.id],
  }),
  toClass: one(classSessions, {
    fields: [studentClassHistory.toClassId],
    references: [classSessions.id],
  }),
}));
