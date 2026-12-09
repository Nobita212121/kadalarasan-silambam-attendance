import { asc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { classSessions } from '../db/schema.ts';

const DEFAULT_CLASSES = [
  {
    code: 'CLASS_1',
    name: 'Class 1',
    daysLabel: 'Saturday - Sunday',
    scheduleDays: JSON.stringify(['Saturday', 'Sunday']),
    startTime: '06:00',
    endTime: '07:30',
    description: 'Weekend Morning Silambam Training Session',
  },
  {
    code: 'CLASS_2',
    name: 'Class 2',
    daysLabel: 'Wednesday - Friday',
    scheduleDays: JSON.stringify(['Wednesday', 'Friday']),
    startTime: '17:30',
    endTime: '19:00',
    description: 'Midweek Evening Silambam Training Session',
  },
  {
    code: 'CLASS_3',
    name: 'Class 3',
    daysLabel: 'Thursday - Sunday',
    scheduleDays: JSON.stringify(['Thursday', 'Sunday']),
    startTime: '18:00',
    endTime: '19:30',
    description: 'Late-Week & Sunday Silambam Training Session',
  },
];

let classSeedPromise: Promise<void> | null = null;
let backupTimerStarted = false;

export async function ensureDefaultClasses(): Promise<void> {
  if (!classSeedPromise) {
    classSeedPromise = (async () => {
      try {
        const existing = await db
          .select({ id: classSessions.id })
          .from(classSessions)
          .orderBy(asc(classSessions.id))
          .limit(3);

        if (existing.length === 0) {
          await db
            .insert(classSessions)
            .values(DEFAULT_CLASSES)
            .onConflictDoNothing({ target: classSessions.code });
        }
      } catch (error) {
        classSeedPromise = null;
        console.error('Failed to ensure default class sessions:', error);
        throw new Error('Failed to initialize class sessions.', { cause: error });
      }
    })();
  }
  return classSeedPromise;
}

export function startDailyBackupScheduleOnce(checkFn: () => Promise<void>) {
  if (backupTimerStarted) return;
  backupTimerStarted = true;
  // Check once every 6 hours in long-lived server processes (never on boot)
  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  const timer = setInterval(() => {
    void checkFn();
  }, SIX_HOURS_MS);
  timer.unref();
}
