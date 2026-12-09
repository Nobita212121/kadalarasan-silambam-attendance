export interface AcademyInfo {
  name: string;
  masterName: string;
  contact: string;
  experience: string;
  achievement: string;
  history: string;
}

export interface ClassSession {
  id: number;
  code: string;
  name: string;
  daysLabel: string;
  scheduleDays: string;
  startTime: string;
  endTime: string;
  description: string;
  activeCount?: number;
  inactiveCount?: number;
}

export interface AdminSetupStatus {
  totalAdmins: number;
  slot1Claimed: boolean;
  slot2Claimed: boolean;
  needsInitialSetup: boolean;
  recoveryConfigured: boolean;
}

export interface AdminUser {
  id: number;
  slotNumber: number;
  username: string;
  fullName: string;
  email: string | null;
}

export interface StudentSessionUser {
  id: number;
  studentCode: string;
  username: string;
  fullName: string;
  classId: number;
}

export interface AttendanceStats {
  presentDays: number;
  absentDays: number;
  totalScheduledDays: number;
  percentage: number;
}

export interface StudentRecord {
  id: number;
  studentCode: string;
  fullName: string;
  dateOfBirth: string;
  mobileNumber: string;
  parentContact: string;
  address: string;
  joiningDate: string;
  classId: number;
  className: string;
  daysLabel: string;
  startTime: string;
  endTime: string;
  username: string;
  isActive: boolean;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  overallStats?: AttendanceStats;
  monthlyStats?: AttendanceStats;
}

export interface AttendanceRosterItem {
  studentId: number;
  studentCode: string;
  fullName: string;
  isActive: boolean;
  assignedClassId: number;
  className: string;
  daysLabel: string;
  startTime: string;
  endTime: string;
  record: {
    id: number;
    studentId: number;
    classId: number;
    attendanceDate: string;
    status: 'PRESENT' | 'ABSENT';
    notes: string;
    markedAt: string;
    updatedAt: string;
    correctedByAdminId: number | null;
  } | null;
}

export interface AuditLogEntry {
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
}

export interface BackupEntry {
  id: number;
  backupDate: string;
  triggerType: string;
  checksumSha256: string;
  recordCount: number;
  createdByUsername: string;
  createdAt: string;
}
