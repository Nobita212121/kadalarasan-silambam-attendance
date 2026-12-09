import { useCallback, useEffect, useState } from 'react';
import { Calendar, LogOut } from 'lucide-react';
import { apiRequest, formatTime12h, getCurrentLocalMonth } from '../lib/api.ts';
import type { AcademyInfo, AttendanceStats } from '../types.ts';
import { AcademyLogo } from './AcademyLogo.tsx';

interface StudentDashboardData {
  student: {
    id: number;
    studentCode: string;
    fullName: string;
    joiningDate: string;
    isActive: boolean;
    classId: number;
    className: string;
    daysLabel: string;
    startTime: string;
    endTime: string;
  };
  month: string;
  currentMonth: AttendanceStats;
  overall: AttendanceStats;
  attendanceHistory: Array<{
    id: number;
    attendanceDate: string;
    status: 'PRESENT' | 'ABSENT';
    notes: string;
    className: string;
    daysLabel: string;
    startTime: string;
    endTime: string;
    correctedByAdminId: number | null;
  }>;
  classHistory: Array<{
    id: number;
    effectiveDate: string;
    reason: string;
    toClassName: string;
    toDaysLabel: string;
    changedAt: string;
  }>;
}

interface StudentDashboardProps {
  token: string;
  academy: AcademyInfo;
  onLogout: () => void;
}

export function StudentDashboard({
  token,
  academy,
  onLogout,
}: StudentDashboardProps) {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentLocalMonth());
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<StudentDashboardData>(
        `/api/student/dashboard?month=${encodeURIComponent(selectedMonth)}`,
        { token },
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance data.');
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, token]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="bg-[#0A192F] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <AcademyLogo size={34} variant="navy" className="shrink-0" />
            <span className="text-sm sm:text-base font-semibold truncate">
              Kadalarasan Silambam · Student Portal
            </span>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
            Loading your attendance records...
          </div>
        ) : data ? (
          <>
            {/* Student Identity Banner */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#0A192F]">
                    {data.student.studentCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Joined {data.student.joiningDate}</span>
                  <span aria-hidden="true">·</span>
                  <span>Read-Only Student Record</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-[#0A192F] mt-1">
                  {data.student.fullName}
                </h1>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label
                  htmlFor="student-month-filter"
                  className="text-xs font-semibold text-slate-600 flex items-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#0A192F]" />
                  <span>Month</span>
                </label>
                <input
                  id="student-month-filter"
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                />
              </div>
            </section>

            {/* 4 Key Attendance Metrics */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">Assigned Class Timing</div>
                <div className="text-lg font-bold text-[#0A192F] mt-1">
                  {data.student.className}
                </div>
                <div className="text-xs text-slate-600 mt-1">{data.student.daysLabel}</div>
                <div className="font-mono tabular-nums text-xs font-semibold text-slate-800 mt-1">
                  {formatTime12h(data.student.startTime)} –{' '}
                  {formatTime12h(data.student.endTime)}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">
                  Monthly Attendance ({data.month})
                </div>
                <div className="font-mono tabular-nums text-3xl font-bold text-[#0A192F] mt-2">
                  {data.currentMonth.percentage.toFixed(1)}%
                </div>
                <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                  {data.currentMonth.presentDays} Present ·{' '}
                  {data.currentMonth.totalScheduledDays} Scheduled Days
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">
                  Overall Attendance Percentage
                </div>
                <div className="font-mono tabular-nums text-3xl font-bold text-[#0A192F] mt-2">
                  {data.overall.percentage.toFixed(1)}%
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  Cumulative across all enrolled classes
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-500">
                  Total Present / Scheduled Days
                </div>
                <div className="font-mono tabular-nums text-3xl font-bold text-emerald-700 mt-2">
                  {data.overall.presentDays}
                  <span className="text-lg font-normal text-slate-400">
                    {' '}
                    / {data.overall.totalScheduledDays}
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                  {data.overall.absentDays} Absent Days Recorded
                </div>
              </div>
            </section>

            {/* Read-Only Attendance History Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0A192F]">
                    Personal Attendance Log
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Complete read-only record including previous class sessions.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {data.attendanceHistory.length} records
                </span>
              </div>

              {data.attendanceHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No attendance entries recorded yet for your account.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-5">Date</th>
                        <th className="py-3 px-5">Class Session</th>
                        <th className="py-3 px-5">Timing</th>
                        <th className="py-3 px-5">Status</th>
                        <th className="py-3 px-5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {data.attendanceHistory.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-5 font-mono tabular-nums text-xs sm:text-sm text-slate-900 whitespace-nowrap">
                            {row.attendanceDate}
                          </td>
                          <td className="py-3 px-5 text-slate-800 whitespace-nowrap">
                            {row.className} ·{' '}
                            <span className="text-slate-500">{row.daysLabel}</span>
                          </td>
                          <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                            {formatTime12h(row.startTime)} – {formatTime12h(row.endTime)}
                          </td>
                          <td className="py-3 px-5 whitespace-nowrap">
                            <span
                              className={`text-xs font-semibold ${
                                row.status === 'PRESENT'
                                  ? 'text-emerald-700'
                                  : 'text-red-700'
                              }`}
                            >
                              {row.status === 'PRESENT' ? 'Present' : 'Absent'}
                            </span>
                            {row.correctedByAdminId && (
                              <span className="text-xs text-slate-400 ml-1.5">
                                (Corrected)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-5 text-xs text-slate-600">
                            {row.notes || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Class Assignment History */}
            {data.classHistory.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-bold text-[#0A192F] mb-3">
                  Class Enrollment History
                </h2>
                <div className="divide-y divide-slate-200">
                  {data.classHistory.map((ch) => (
                    <div
                      key={ch.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">
                          {ch.toClassName}
                        </span>{' '}
                        <span className="text-slate-500">({ch.toDaysLabel})</span>
                        <span className="text-slate-400 mx-2">·</span>
                        <span className="text-slate-600">{ch.reason}</span>
                      </div>
                      <span className="font-mono tabular-nums text-xs text-slate-500">
                        Effective {ch.effectiveDate}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : null}
      </main>

      <footer className="bg-white border-t border-slate-200 py-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {academy.name} · Master {academy.masterName}
          </span>
          <span className="font-mono tabular-nums">Contact: {academy.contact}</span>
        </div>
      </footer>
    </div>
  );
}
