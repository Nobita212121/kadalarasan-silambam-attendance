import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { attendanceRecords, classSessions } from '../db/schema.ts';

export interface AttendanceStats {
  presentDays: number;
  absentDays: number;
  totalScheduledDays: number;
  percentage: number;
}

export function computeStats(
  records: Array<{ status: string }>,
): AttendanceStats {
  let presentDays = 0;
  let absentDays = 0;
  for (const r of records) {
    if (r.status === 'PRESENT') presentDays += 1;
    else if (r.status === 'ABSENT') absentDays += 1;
  }
  const totalScheduledDays = presentDays + absentDays;
  const percentage =
    totalScheduledDays > 0
      ? Math.round((presentDays / totalScheduledDays) * 1000) / 10
      : 0;
  return {
    presentDays,
    absentDays,
    totalScheduledDays,
    percentage,
  };
}

export function getCurrentMonthPrefix(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  });
  return formatter.format(new Date()); // YYYY-MM
}

export async function getStudentAttendanceOverview(
  studentId: number,
  targetMonth?: string,
) {
  try {
    const monthPrefix = targetMonth || getCurrentMonthPrefix();
    const rows = await db
      .select({
        id: attendanceRecords.id,
        attendanceDate: attendanceRecords.attendanceDate,
        status: attendanceRecords.status,
        notes: attendanceRecords.notes,
        classId: attendanceRecords.classId,
        className: classSessions.name,
        daysLabel: classSessions.daysLabel,
        startTime: classSessions.startTime,
        endTime: classSessions.endTime,
        markedAt: attendanceRecords.markedAt,
        updatedAt: attendanceRecords.updatedAt,
        correctedByAdminId: attendanceRecords.correctedByAdminId,
      })
      .from(attendanceRecords)
      .innerJoin(classSessions, eq(attendanceRecords.classId, classSessions.id))
      .where(eq(attendanceRecords.studentId, studentId))
      .orderBy(desc(attendanceRecords.attendanceDate));

    const monthRows = rows.filter((r) => r.attendanceDate.startsWith(monthPrefix));
    return {
      month: monthPrefix,
      currentMonth: computeStats(monthRows),
      overall: computeStats(rows),
      history: rows,
    };
  } catch (error) {
    console.error('Failed to calculate student attendance overview:', error);
    throw new Error('Failed to load attendance summary.', { cause: error });
  }
}
