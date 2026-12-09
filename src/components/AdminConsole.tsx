import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArchiveRestore,
  CalendarCheck,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Upload,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  formatTime12h,
  getCurrentLocalMonth,
  getTodayLocalDate,
} from '../lib/api.ts';
import type {
  AcademyInfo,
  AdminUser,
  AttendanceRosterItem,
  AttendanceStats,
  AuditLogEntry,
  BackupEntry,
  ClassSession,
  StudentRecord,
} from '../types.ts';
import { AcademyLogo } from './AcademyLogo.tsx';

type AdminTab =
  | 'overview'
  | 'attendance'
  | 'students'
  | 'classes'
  | 'reports'
  | 'audit'
  | 'backups';

interface DashboardResponse {
  today: string;
  month: string;
  counts: {
    activeStudents: number;
    inactiveStudents: number;
    totalStudents: number;
    todayPresent: number;
    todayAbsent: number;
    todayRecorded: number;
    todayUnmarkedActive: number;
  };
  monthlySummary: AttendanceStats;
  classBreakdown: Array<
    ClassSession & {
      activeCount: number;
      inactiveCount: number;
      totalCount: number;
      todayPresent: number;
      todayAbsent: number;
      monthlyPercentage: number;
      monthlyPresent: number;
      monthlyTotal: number;
    }
  >;
  recentAudits: AuditLogEntry[];
  latestBackup: BackupEntry | null;
}

interface AdminConsoleProps {
  token: string;
  admin: AdminUser;
  academy: AcademyInfo;
  onLogout: () => void;
  onRefreshPublic: () => void;
}

export function AdminConsole({
  token,
  admin,
  academy,
  onLogout,
  onRefreshPublic,
}: AdminConsoleProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Overview state
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [classes, setClasses] = useState<ClassSession[]>([]);

  // Attendance state
  const [attDate, setAttDate] = useState(getTodayLocalDate());
  const [attClassId, setAttClassId] = useState<string>('all');
  const [roster, setRoster] = useState<AttendanceRosterItem[]>([]);
  const [attLoading, setAttLoading] = useState(false);
  const [correctingRecord, setCorrectingRecord] = useState<{
    recordId: number;
    studentName: string;
    status: 'PRESENT' | 'ABSENT';
    notes: string;
  } | null>(null);

  // Students state
  const [studentsList, setStudentsList] = useState<StudentRecord[]>([]);
  const [stuSearch, setStuSearch] = useState('');
  const [stuClassFilter, setStuClassFilter] = useState('all');
  const [stuStatusFilter, setStuStatusFilter] = useState('all');
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [credStudent, setCredStudent] = useState<StudentRecord | null>(null);
  const [detailStudent, setDetailStudent] = useState<{
    student: StudentRecord;
    overview: {
      currentMonth: AttendanceStats;
      overall: AttendanceStats;
      history: Array<{
        id: number;
        attendanceDate: string;
        status: 'PRESENT' | 'ABSENT';
        className: string;
        daysLabel: string;
        notes: string;
      }>;
    };
    classHistory: Array<{
      id: number;
      effectiveDate: string;
      reason: string;
      fromClassName: string | null;
      toClassName: string;
      toDaysLabel: string;
    }>;
  } | null>(null);

  // Register student form
  const [regForm, setRegForm] = useState({
    fullName: '',
    dateOfBirth: '',
    mobileNumber: '',
    parentContact: '',
    address: '',
    joiningDate: getTodayLocalDate(),
    classId: '',
    username: '',
    password: '',
  });

  // Edit student form
  const [editForm, setEditForm] = useState({
    fullName: '',
    dateOfBirth: '',
    mobileNumber: '',
    parentContact: '',
    address: '',
    joiningDate: '',
    classId: '',
    username: '',
    classChangeReason: '',
  });

  // Reset student credentials form
  const [credForm, setCredForm] = useState({
    newUsername: '',
    newPassword: '',
  });

  // Class timing edit state
  const [classEdits, setClassEdits] = useState<
    Record<number, { startTime: string; endTime: string; description: string }>
  >({});

  // Reports state
  const [repPeriod, setRepPeriod] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [repDate, setRepDate] = useState(getTodayLocalDate());
  const [repMonth, setRepMonth] = useState(getCurrentLocalMonth());
  const [repClassId, setRepClassId] = useState('all');
  const [reportData, setReportData] = useState<{
    startDate: string;
    endDate: string;
    summary: AttendanceStats;
    studentSummaries: Array<{
      studentId: number;
      studentCode: string;
      fullName: string;
      isActive: boolean;
      className: string;
      daysLabel: string;
      presentDays: number;
      absentDays: number;
      totalScheduledDays: number;
      percentage: number;
    }>;
    records: Array<{
      id: number;
      attendanceDate: string;
      studentCode: string;
      studentName: string;
      className: string;
      status: string;
      notes: string;
    }>;
  } | null>(null);

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  // Backups & Admin accounts state
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [adminAccounts, setAdminAccounts] = useState<
    Array<{
      id: number;
      slotNumber: number;
      username: string;
      fullName: string;
      email: string | null;
      isActive: boolean;
      lastLoginAt: string | null;
      createdAt: string;
    }>
  >([]);
  const [slot2Form, setSlot2Form] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
  });
  const [myPassForm, setMyPassForm] = useState({
    currentPassword: '',
    newPassword: '',
  });
  const [myProfileForm, setMyProfileForm] = useState({
    fullName: admin.fullName,
    email: admin.email ?? '',
  });
  const [otherAdminReset, setOtherAdminReset] = useState<{
    id: number;
    username: string;
    newPassword: string;
  } | null>(null);

  const notifySuccess = (msg: string) => {
    setBannerError(null);
    setBannerSuccess(msg);
  };

  const notifyError = (err: unknown, fallback: string) => {
    setBannerSuccess(null);
    setBannerError(err instanceof Error ? err.message : fallback);
  };

  const loadOverviewAndClasses = useCallback(async () => {
    try {
      const [dashRes, clsRes] = await Promise.all([
        apiRequest<DashboardResponse>('/api/admin/dashboard', { token }),
        apiRequest<{ classes: ClassSession[] }>('/api/admin/classes', { token }),
      ]);
      setDashboard(dashRes);
      setClasses(clsRes.classes);
      setRegForm((prev) => ({
        ...prev,
        classId: prev.classId || String(clsRes.classes[0]?.id ?? ''),
      }));
      const editMap: Record<
        number,
        { startTime: string; endTime: string; description: string }
      > = {};
      for (const c of clsRes.classes) {
        editMap[c.id] = {
          startTime: c.startTime,
          endTime: c.endTime,
          description: c.description,
        };
      }
      setClassEdits(editMap);
    } catch (err) {
      notifyError(err, 'Unable to load academy dashboard.');
    }
  }, [token]);

  const loadRoster = useCallback(async () => {
    setAttLoading(true);
    try {
      const res = await apiRequest<{ date: string; roster: AttendanceRosterItem[] }>(
        `/api/admin/attendance?date=${encodeURIComponent(attDate)}&classId=${encodeURIComponent(attClassId)}`,
        { token },
      );
      setRoster(res.roster);
    } catch (err) {
      notifyError(err, 'Unable to load attendance roster.');
    } finally {
      setAttLoading(false);
    }
  }, [attClassId, attDate, token]);

  const loadStudents = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        search: stuSearch,
        classId: stuClassFilter,
        status: stuStatusFilter,
      });
      const res = await apiRequest<{ students: StudentRecord[] }>(
        `/api/admin/students?${params.toString()}`,
        { token },
      );
      setStudentsList(res.students);
    } catch (err) {
      notifyError(err, 'Unable to load students.');
    }
  }, [stuClassFilter, stuSearch, stuStatusFilter, token]);

  const loadReports = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        period: repPeriod,
        date: repDate,
        month: repMonth,
        classId: repClassId,
      });
      const res = await apiRequest<NonNullable<typeof reportData>>(
        `/api/admin/attendance/reports?${params.toString()}`,
        { token },
      );
      setReportData(res);
    } catch (err) {
      notifyError(err, 'Unable to load attendance reports.');
    }
  }, [repClassId, repDate, repMonth, repPeriod, token]);

  const loadAuditLogs = useCallback(async () => {
    try {
      const res = await apiRequest<{ logs: AuditLogEntry[] }>(
        '/api/admin/audit-logs?limit=150',
        { token },
      );
      setAuditLogs(res.logs);
    } catch (err) {
      notifyError(err, 'Unable to load audit logs.');
    }
  }, [token]);

  const loadBackupsAndAdmins = useCallback(async () => {
    try {
      const [bRes, aRes] = await Promise.all([
        apiRequest<{ backups: BackupEntry[] }>('/api/admin/backups', { token }),
        apiRequest<{ admins: typeof adminAccounts }>('/api/admin/admins', { token }),
      ]);
      setBackups(bRes.backups);
      setAdminAccounts(aRes.admins);
    } catch (err) {
      notifyError(err, 'Unable to load backups and administrator accounts.');
    }
  }, [token]);

  useEffect(() => {
    void loadOverviewAndClasses();
  }, [loadOverviewAndClasses]);

  useEffect(() => {
    if (activeTab === 'attendance') void loadRoster();
    if (activeTab === 'students') void loadStudents();
    if (activeTab === 'reports') void loadReports();
    if (activeTab === 'audit') void loadAuditLogs();
    if (activeTab === 'backups') void loadBackupsAndAdmins();
  }, [
    activeTab,
    loadAuditLogs,
    loadBackupsAndAdmins,
    loadReports,
    loadRoster,
    loadStudents,
  ]);

  // Handlers
  const handleMarkSingle = async (
    studentId: number,
    status: 'PRESENT' | 'ABSENT',
  ) => {
    try {
      await apiRequest('/api/admin/attendance', {
        method: 'POST',
        token,
        body: { studentId, attendanceDate: attDate, status },
      });
      await Promise.all([loadRoster(), loadOverviewAndClasses()]);
      notifySuccess(`Recorded ${status.toLowerCase()} for ${attDate}.`);
    } catch (err) {
      notifyError(err, 'Failed to record attendance.');
    }
  };

  const handleMarkRemainingPresent = async () => {
    const unmarked = roster.filter((r) => !r.record && r.isActive);
    if (unmarked.length === 0) {
      notifySuccess('All active students in this view already have attendance marked.');
      return;
    }
    try {
      const res = await apiRequest<{ insertedCount: number; skippedDuplicates: number }>(
        '/api/admin/attendance/bulk',
        {
          method: 'POST',
          token,
          body: {
            attendanceDate: attDate,
            entries: unmarked.map((u) => ({
              studentId: u.studentId,
              status: 'PRESENT',
            })),
          },
        },
      );
      await Promise.all([loadRoster(), loadOverviewAndClasses()]);
      notifySuccess(`Marked ${res.insertedCount} unmarked student(s) as Present for ${attDate}.`);
    } catch (err) {
      notifyError(err, 'Bulk attendance marking failed.');
    }
  };

  const handleSaveCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!correctingRecord) return;
    try {
      await apiRequest(`/api/admin/attendance/${correctingRecord.recordId}`, {
        method: 'PATCH',
        token,
        body: {
          status: correctingRecord.status,
          notes: correctingRecord.notes,
        },
      });
      setCorrectingRecord(null);
      await Promise.all([loadRoster(), loadOverviewAndClasses()]);
      notifySuccess('Attendance correction saved and logged in audit trail.');
    } catch (err) {
      notifyError(err, 'Failed to correct attendance.');
    }
  };

  const handleRegisterStudent = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ student: StudentRecord }>('/api/admin/students', {
        method: 'POST',
        token,
        body: {
          ...regForm,
          classId: Number(regForm.classId),
        },
      });
      setShowRegisterModal(false);
      setRegForm({
        fullName: '',
        dateOfBirth: '',
        mobileNumber: '',
        parentContact: '',
        address: '',
        joiningDate: getTodayLocalDate(),
        classId: String(classes[0]?.id ?? ''),
        username: '',
        password: '',
      });
      await Promise.all([loadStudents(), loadOverviewAndClasses()]);
      notifySuccess(
        `Registered ${res.student.fullName} with Student ID ${res.student.studentCode}.`,
      );
    } catch (err) {
      notifyError(err, 'Student registration failed.');
    }
  };

  const openEditStudent = (s: StudentRecord) => {
    setEditingStudent(s);
    setEditForm({
      fullName: s.fullName,
      dateOfBirth: s.dateOfBirth,
      mobileNumber: s.mobileNumber,
      parentContact: s.parentContact,
      address: s.address,
      joiningDate: s.joiningDate,
      classId: String(s.classId),
      username: s.username,
      classChangeReason: '',
    });
  };

  const handleUpdateStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    try {
      await apiRequest(`/api/admin/students/${editingStudent.id}`, {
        method: 'PATCH',
        token,
        body: {
          ...editForm,
          classId: Number(editForm.classId),
        },
      });
      setEditingStudent(null);
      await Promise.all([loadStudents(), loadOverviewAndClasses()]);
      notifySuccess('Student record updated (all historical attendance preserved).');
    } catch (err) {
      notifyError(err, 'Failed to update student.');
    }
  };

  const handleToggleStudentStatus = async (s: StudentRecord) => {
    try {
      await apiRequest(`/api/admin/students/${s.id}/status`, {
        method: 'PATCH',
        token,
        body: { isActive: !s.isActive },
      });
      await Promise.all([loadStudents(), loadOverviewAndClasses()]);
      notifySuccess(
        `${s.fullName} marked ${!s.isActive ? 'Active' : 'Inactive'} with all records preserved.`,
      );
    } catch (err) {
      notifyError(err, 'Failed to change account status.');
    }
  };

  const handleResetStudentCreds = async (e: FormEvent) => {
    e.preventDefault();
    if (!credStudent) return;
    try {
      await apiRequest(`/api/admin/students/${credStudent.id}/password`, {
        method: 'PATCH',
        token,
        body: credForm,
      });
      setCredStudent(null);
      setCredForm({ newUsername: '', newPassword: '' });
      await loadStudents();
      notifySuccess('Student username and password updated.');
    } catch (err) {
      notifyError(err, 'Failed to update student credentials.');
    }
  };

  const handleOpenStudentDetail = async (id: number) => {
    try {
      const res = await apiRequest<NonNullable<typeof detailStudent>>(
        `/api/admin/students/${id}`,
        { token },
      );
      setDetailStudent(res);
    } catch (err) {
      notifyError(err, 'Unable to load student history.');
    }
  };

  const handleSaveClassTiming = async (classId: number) => {
    const draft = classEdits[classId];
    if (!draft) return;
    try {
      await apiRequest(`/api/admin/classes/${classId}`, {
        method: 'PATCH',
        token,
        body: draft,
      });
      await loadOverviewAndClasses();
      onRefreshPublic();
      notifySuccess('Class session timing updated.');
    } catch (err) {
      notifyError(err, 'Failed to update class timing.');
    }
  };

  const handleDownloadCsvReport = () => {
    if (!reportData) return;
    const headers = [
      'Student ID',
      'Full Name',
      'Class',
      'Status',
      'Present Days',
      'Absent Days',
      'Total Scheduled Days',
      'Attendance Percentage',
    ];
    const lines = [
      headers.join(','),
      ...reportData.studentSummaries.map((r) =>
        [
          `"${r.studentCode}"`,
          `"${r.fullName.replaceAll('"', '""')}"`,
          `"${r.className} (${r.daysLabel})"`,
          r.isActive ? 'Active' : 'Inactive',
          r.presentDays,
          r.absentDays,
          r.totalScheduledDays,
          `${r.percentage.toFixed(1)}%`,
        ].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kadalarasan-attendance-${repPeriod}-${reportData.startDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateBackup = async () => {
    try {
      await apiRequest('/api/admin/backups', { method: 'POST', token });
      await Promise.all([loadBackupsAndAdmins(), loadOverviewAndClasses()]);
      notifySuccess('Manual database backup snapshot created and stored.');
    } catch (err) {
      notifyError(err, 'Backup creation failed.');
    }
  };

  const handleDownloadBackup = async (backup: BackupEntry) => {
    try {
      const response = await fetch(`/api/admin/backups/${backup.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw new Error('Unable to download backup file.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `kadalarasan-silambam-backup-${backup.backupDate}-id${backup.id}.json`;
      link.click();
      URL.revokeObjectURL(url);
      notifySuccess(`Downloaded backup #${backup.id} (${backup.backupDate}).`);
    } catch (err) {
      notifyError(err, 'Backup download failed.');
    }
  };

  const handleRestoreSnapshotId = async (backupId: number) => {
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/backups/restore', {
        method: 'POST',
        token,
        body: { backupId },
      });
      await Promise.all([loadBackupsAndAdmins(), loadOverviewAndClasses()]);
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err, 'Restore failed.');
    }
  };

  const handleRestoreFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await apiRequest<{ message: string }>('/api/admin/backups/restore', {
        method: 'POST',
        token,
        body: { snapshotJson: text },
      });
      await Promise.all([loadBackupsAndAdmins(), loadOverviewAndClasses()]);
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err, 'Invalid backup file or restore error.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateSlot2 = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/admins/slot2', {
        method: 'POST',
        token,
        body: slot2Form,
      });
      setSlot2Form({ fullName: '', username: '', email: '', password: '' });
      await loadBackupsAndAdmins();
      onRefreshPublic();
      notifySuccess('Second authorized administrator account created.');
    } catch (err) {
      notifyError(err, 'Failed to create second administrator.');
    }
  };

  const handleChangeMyPassword = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/admins/me/password', {
        method: 'PATCH',
        token,
        body: myPassForm,
      });
      setMyPassForm({ currentPassword: '', newPassword: '' });
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err, 'Password change failed.');
    }
  };

  const handleUpdateMyProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/admins/me/profile', {
        method: 'PATCH',
        token,
        body: myProfileForm,
      });
      await loadBackupsAndAdmins();
      notifySuccess('Administrator profile updated.');
    } catch (err) {
      notifyError(err, 'Profile update failed.');
    }
  };

  const handleResetOtherAdminPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!otherAdminReset) return;
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/admins/${otherAdminReset.id}/reset-password`,
        {
          method: 'PATCH',
          token,
          body: { newPassword: otherAdminReset.newPassword },
        },
      );
      setOtherAdminReset(null);
      notifySuccess(res.message);
    } catch (err) {
      notifyError(err, 'Failed to reset administrator password.');
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'attendance', label: 'Daily Attendance', icon: CalendarCheck },
    { id: 'students', label: 'Students', icon: Users },
    { id: 'classes', label: 'Class Timings', icon: Clock },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
    { id: 'audit', label: 'Audit History', icon: History },
    { id: 'backups', label: 'Backups & Admins', icon: ArchiveRestore },
  ];

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    setBannerError(null);
    setBannerSuccess(null);
  };

  const filteredAudits = auditLogs.filter((log) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      log.summary.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.actorUsername.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#0A192F] text-white border-r border-white/10">
        <div className="p-5 border-b border-white/10 flex items-center gap-3">
          <AcademyLogo size={38} variant="navy" className="shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">Kadalarasan Silambam</div>
            <div className="text-xs text-slate-300 truncate">Admin Console</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-[#0A192F] font-semibold'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{admin.fullName}</div>
            <div className="text-slate-300 truncate">
              Slot {admin.slotNumber} · @{admin.username}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0A192F] text-white flex flex-col z-10">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AcademyLogo size={32} variant="navy" />
                <span className="text-sm font-bold">Admin Console</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1.5 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-white text-[#0A192F] font-semibold'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10">
              <button
                type="button"
                onClick={onLogout}
                className="w-full py-2 px-3 text-xs font-semibold bg-white/10 text-white rounded-lg"
              >
                Sign Out ({admin.username})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Contextual Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm text-slate-500 truncate">
              <span className="font-semibold text-[#0A192F]">{academy.name}</span>
              <span className="mx-2">/</span>
              <span className="text-slate-700 font-medium">
                {navItems.find((i) => i.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => selectTab('attendance')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg whitespace-nowrap cursor-pointer"
            >
              Mark Today
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {bannerError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-4"
            >
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="text-xs font-semibold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {bannerSuccess && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-4"
            >
              <span>{bannerSuccess}</span>
              <button
                type="button"
                onClick={() => setBannerSuccess(null)}
                className="text-xs font-semibold underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 1: OVERVIEW */}
          {/* ============================================================== */}
          {activeTab === 'overview' && dashboard && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Active Students</div>
                  <div className="font-mono tabular-nums text-3xl font-bold text-[#0A192F] mt-2">
                    {dashboard.counts.activeStudents}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Enrolled across 3 batches
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Inactive Students</div>
                  <div className="font-mono tabular-nums text-3xl font-bold text-slate-700 mt-2">
                    {dashboard.counts.inactiveStudents}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Historical records retained
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Today&apos;s Attendance ({dashboard.today})
                  </div>
                  <div className="font-mono tabular-nums text-3xl font-bold text-emerald-700 mt-2">
                    {dashboard.counts.todayPresent}
                    <span className="text-base font-normal text-slate-400">
                      {' '}
                      / {dashboard.counts.todayRecorded} marked
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {dashboard.counts.todayAbsent} Absent ·{' '}
                    {dashboard.counts.todayUnmarkedActive} Unmarked
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Monthly Attendance ({dashboard.month})
                  </div>
                  <div className="font-mono tabular-nums text-3xl font-bold text-[#0A192F] mt-2">
                    {dashboard.monthlySummary.percentage.toFixed(1)}%
                  </div>
                  <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {dashboard.monthlySummary.presentDays} Present of{' '}
                    {dashboard.monthlySummary.totalScheduledDays} marks
                  </div>
                </div>
              </div>

              {/* Class-wise Summary Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#0A192F]">
                    Class-Wise Enrollment & Monthly Attendance
                  </h2>
                  <button
                    type="button"
                    onClick={() => selectTab('classes')}
                    className="text-xs font-semibold text-[#0A192F] hover:underline cursor-pointer"
                  >
                    Configure Timings
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-5">Class</th>
                        <th className="py-3 px-5">Days</th>
                        <th className="py-3 px-5">Timing</th>
                        <th className="py-3 px-5 text-right">Active</th>
                        <th className="py-3 px-5 text-right">Inactive</th>
                        <th className="py-3 px-5 text-right">Today (P / A)</th>
                        <th className="py-3 px-5 text-right">Month %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {dashboard.classBreakdown.map((cls) => (
                        <tr key={cls.id} className="hover:bg-slate-50">
                          <td className="py-3 px-5 font-semibold text-[#0A192F]">
                            {cls.name}
                          </td>
                          <td className="py-3 px-5 text-slate-700">{cls.daysLabel}</td>
                          <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-600">
                            {formatTime12h(cls.startTime)} – {formatTime12h(cls.endTime)}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {cls.activeCount}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-500">
                            {cls.inactiveCount}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-xs">
                            <span className="text-emerald-700 font-semibold">
                              {cls.todayPresent}
                            </span>{' '}
                            / <span className="text-red-700">{cls.todayAbsent}</span>
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-[#0A192F]">
                            {cls.monthlyPercentage.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Recent Audit & Backup Status */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                    <h2 className="text-base font-bold text-[#0A192F]">
                      Recent Administrative Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => selectTab('audit')}
                      className="text-xs font-semibold text-[#0A192F] hover:underline cursor-pointer"
                    >
                      View Full Log
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 mt-2">
                    {dashboard.recentAudits.length === 0 ? (
                      <p className="py-4 text-sm text-slate-500">No activity recorded yet.</p>
                    ) : (
                      dashboard.recentAudits.map((log) => (
                        <div key={log.id} className="py-3 flex flex-col gap-0.5">
                          <div className="text-sm text-slate-800">{log.summary}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            @{log.actorUsername} · {new Date(log.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <h2 className="text-base font-bold text-[#0A192F]">
                      Long-Term Backup Status
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Automated daily snapshots stored in Cloud SQL PostgreSQL.
                    </p>
                    {dashboard.latestBackup ? (
                      <div className="mt-4 space-y-2 text-xs">
                        <div className="flex justify-between py-1.5 border-b border-slate-100">
                          <span className="text-slate-500">Latest Date</span>
                          <span className="font-mono font-semibold text-slate-900">
                            {dashboard.latestBackup.backupDate}
                          </span>
                        </div>
                        <div className="flex justify-between py-1.5 border-b border-slate-100">
                          <span className="text-slate-500">Trigger</span>
                          <span className="font-medium text-slate-800">
                            {dashboard.latestBackup.triggerType}
                          </span>
                        </div>
                        <div className="flex justify-between py-1.5">
                          <span className="text-slate-500">Core Records</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900">
                            {dashboard.latestBackup.recordCount}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-4 text-xs text-slate-500">
                        Daily backup will initialize automatically.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => selectTab('backups')}
                    className="mt-6 w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                  >
                    Manage Backups & Admins
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: DAILY ATTENDANCE */}
          {/* ============================================================== */}
          {activeTab === 'attendance' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Session Date
                    </label>
                    <input
                      type="date"
                      value={attDate}
                      onChange={(e) => setAttDate(e.target.value)}
                      className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Filter by Class Session
                    </label>
                    <select
                      value={attClassId}
                      onChange={(e) => setAttClassId(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                    >
                      <option value="all">All Classes</option>
                      {classes.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.daysLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleMarkRemainingPresent}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Mark All Unmarked Present
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-[#0A192F]">
                      Class Roll Call · {attDate}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Duplicate entries are prevented automatically. Use Correct to update an
                      existing mark.
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {roster.length} students
                  </span>
                </div>

                {attLoading ? (
                  <div className="p-8 text-sm text-slate-500">Loading class roster...</div>
                ) : roster.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No active students found in this class. Register students under the Students
                    tab first.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                          <th className="py-3 px-5">Student ID</th>
                          <th className="py-3 px-5">Student Name</th>
                          <th className="py-3 px-5">Class Timing</th>
                          <th className="py-3 px-5">Status</th>
                          <th className="py-3 px-5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {roster.map((item) => (
                          <tr key={item.studentId} className="hover:bg-slate-50">
                            <td className="py-3 px-5 font-mono tabular-nums text-xs font-semibold text-[#0A192F] whitespace-nowrap">
                              {item.studentCode}
                            </td>
                            <td className="py-3 px-5 font-medium text-slate-900">
                              {item.fullName}
                              {!item.isActive && (
                                <span className="ml-2 text-xs text-slate-400">(Inactive)</span>
                              )}
                            </td>
                            <td className="py-3 px-5 text-xs text-slate-600 whitespace-nowrap">
                              {item.className} · {item.daysLabel}
                            </td>
                            <td className="py-3 px-5 whitespace-nowrap">
                              {item.record ? (
                                <span
                                  className={`text-xs font-semibold ${
                                    item.record.status === 'PRESENT'
                                      ? 'text-emerald-700'
                                      : 'text-red-700'
                                  }`}
                                >
                                  {item.record.status === 'PRESENT' ? 'Present' : 'Absent'}
                                  {item.record.correctedByAdminId && (
                                    <span className="text-slate-400 font-normal ml-1">
                                      (Corrected)
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">Unmarked</span>
                              )}
                            </td>
                            <td className="py-3 px-5 text-right whitespace-nowrap">
                              {!item.record ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleMarkSingle(item.studentId, 'PRESENT')
                                    }
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                                  >
                                    Present
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleMarkSingle(item.studentId, 'ABSENT')
                                    }
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                                  >
                                    Absent
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCorrectingRecord({
                                      recordId: item.record!.id,
                                      studentName: item.fullName,
                                      status: item.record!.status,
                                      notes: item.record!.notes,
                                    })
                                  }
                                  className="px-3 py-1.5 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
                                >
                                  Correct Entry
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: STUDENTS MANAGEMENT */}
          {/* ============================================================== */}
          {activeTab === 'students' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3 flex-1">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={stuSearch}
                      onChange={(e) => setStuSearch(e.target.value)}
                      placeholder="Search by student name, ID (KSA-...), or class..."
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                    />
                  </div>

                  <select
                    value={stuClassFilter}
                    onChange={(e) => setStuClassFilter(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={stuStatusFilter}
                    onChange={(e) => setStuStatusFilter(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active Only</option>
                    <option value="inactive">Inactive Only</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowRegisterModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Register Student</span>
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Student ID</th>
                        <th className="py-3 px-4">Full Name</th>
                        <th className="py-3 px-4">Class</th>
                        <th className="py-3 px-4">Contacts</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Overall %</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {studentsList.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-slate-500">
                            No students match your filters. Click Register Student to add a new
                            student.
                          </td>
                        </tr>
                      ) : (
                        studentsList.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono tabular-nums text-xs font-semibold text-[#0A192F] whitespace-nowrap">
                              {s.studentCode}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{s.fullName}</div>
                              <div className="text-xs text-slate-500 font-mono">
                                @{s.username} · Joined {s.joiningDate}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                              <div className="font-semibold">{s.className}</div>
                              <div className="text-slate-500">{s.daysLabel}</div>
                            </td>
                            <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              <div>{s.mobileNumber}</div>
                              <div className="text-slate-400">Parent: {s.parentContact}</div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold ${
                                  s.isActive ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {s.isActive ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0A192F]">
                              {(s.overallStats?.percentage ?? 0).toFixed(1)}%
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenStudentDetail(s.id)}
                                  className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                                >
                                  History
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditStudent(s)}
                                  aria-label={`Edit ${s.fullName}`}
                                  className="p-1.5 text-slate-700 border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCredStudent(s);
                                    setCredForm({ newUsername: s.username, newPassword: '' });
                                  }}
                                  aria-label={`Reset credentials for ${s.fullName}`}
                                  className="p-1.5 text-slate-700 border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStudentStatus(s)}
                                  aria-label={
                                    s.isActive
                                      ? `Deactivate ${s.fullName}`
                                      : `Activate ${s.fullName}`
                                  }
                                  className={`p-1.5 border rounded cursor-pointer ${
                                    s.isActive
                                      ? 'text-red-700 border-red-200 hover:bg-red-50'
                                      : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                  }`}
                                >
                                  {s.isActive ? (
                                    <UserMinus className="w-3.5 h-3.5" />
                                  ) : (
                                    <UserCheck className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: CLASS TIMINGS */}
          {/* ============================================================== */}
          {activeTab === 'classes' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {classes.map((cls) => {
                const draft = classEdits[cls.id] ?? {
                  startTime: cls.startTime,
                  endTime: cls.endTime,
                  description: cls.description,
                };
                return (
                  <div
                    key={cls.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                  >
                    <div className="pb-3 border-b border-slate-200">
                      <div className="text-xs font-medium text-slate-500">
                        {cls.daysLabel}
                      </div>
                      <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">{cls.name}</h2>
                      <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                        {cls.activeCount ?? 0} active · {cls.inactiveCount ?? 0} inactive
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Start Time
                        </label>
                        <input
                          type="time"
                          value={draft.startTime}
                          onChange={(e) =>
                            setClassEdits((prev) => ({
                              ...prev,
                              [cls.id]: { ...draft, startTime: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          End Time
                        </label>
                        <input
                          type="time"
                          value={draft.endTime}
                          onChange={(e) =>
                            setClassEdits((prev) => ({
                              ...prev,
                              [cls.id]: { ...draft, endTime: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Session Notes
                      </label>
                      <input
                        type="text"
                        value={draft.description}
                        onChange={(e) =>
                          setClassEdits((prev) => ({
                            ...prev,
                            [cls.id]: { ...draft, description: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSaveClassTiming(cls.id)}
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                    >
                      Save {cls.name} Timing
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: ATTENDANCE REPORTS (DAILY, WEEKLY, MONTHLY) */}
          {/* ============================================================== */}
          {activeTab === 'reports' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Report Period
                    </label>
                    <div className="inline-flex p-1 bg-slate-100 rounded-lg">
                      {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setRepPeriod(p)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                            repPeriod === p
                              ? 'bg-[#0A192F] text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  {repPeriod === 'monthly' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Month
                      </label>
                      <input
                        type="month"
                        value={repMonth}
                        onChange={(e) => setRepMonth(e.target.value)}
                        className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {repPeriod === 'daily' ? 'Date' : 'Any Date in Week'}
                      </label>
                      <input
                        type="date"
                        value={repDate}
                        onChange={(e) => setRepDate(e.target.value)}
                        className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Class Filter
                    </label>
                    <select
                      value={repClassId}
                      onChange={(e) => setRepClassId(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="all">All Classes</option>
                      {classes.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.daysLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadCsvReport}
                  disabled={!reportData}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Export CSV Report</span>
                </button>
              </div>

              {reportData && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs text-slate-500">Date Range</div>
                      <div className="font-mono tabular-nums text-sm font-bold text-[#0A192F] mt-2">
                        {reportData.startDate} → {reportData.endDate}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs text-slate-500">Attendance Percentage</div>
                      <div className="font-mono tabular-nums text-2xl font-bold text-[#0A192F] mt-1">
                        {reportData.summary.percentage.toFixed(1)}%
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs text-slate-500">Present Entries</div>
                      <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
                        {reportData.summary.presentDays}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs text-slate-500">Absent Entries</div>
                      <div className="font-mono tabular-nums text-2xl font-bold text-red-700 mt-1">
                        {reportData.summary.absentDays}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-200">
                      <h2 className="text-base font-bold text-[#0A192F]">
                        Student Attendance Summary ({repPeriod})
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                            <th className="py-3 px-5">Student ID</th>
                            <th className="py-3 px-5">Name</th>
                            <th className="py-3 px-5">Class</th>
                            <th className="py-3 px-5 text-right">Present</th>
                            <th className="py-3 px-5 text-right">Absent</th>
                            <th className="py-3 px-5 text-right">Total Days</th>
                            <th className="py-3 px-5 text-right">Attendance %</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-sm">
                          {reportData.studentSummaries.map((row) => (
                            <tr key={row.studentId} className="hover:bg-slate-50">
                              <td className="py-3 px-5 font-mono tabular-nums text-xs font-semibold text-[#0A192F]">
                                {row.studentCode}
                              </td>
                              <td className="py-3 px-5 font-medium text-slate-900">
                                {row.fullName}
                                {!row.isActive && (
                                  <span className="ml-2 text-xs text-slate-400">(Inactive)</span>
                                )}
                              </td>
                              <td className="py-3 px-5 text-xs text-slate-600">
                                {row.className} · {row.daysLabel}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                {row.presentDays}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums text-red-700">
                                {row.absentDays}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-800">
                                {row.totalScheduledDays}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums font-bold text-[#0A192F]">
                                {row.percentage.toFixed(1)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 6: AUDIT HISTORY */}
          {/* ============================================================== */}
          {activeTab === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0A192F]">
                    Administrative Audit Trail
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Permanent log of administrator logins, registrations, corrections, and
                    backups.
                  </p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter audit history..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-5">Timestamp</th>
                      <th className="py-3 px-5">Actor</th>
                      <th className="py-3 px-5">Action</th>
                      <th className="py-3 px-5">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {filteredAudits.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-[#0A192F] whitespace-nowrap">
                          @{log.actorUsername}
                        </td>
                        <td className="py-3 px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-3 px-5 text-slate-800">{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 7: BACKUPS, RESTORE & 2 ADMINISTRATORS */}
          {/* ============================================================== */}
          {activeTab === 'backups' && (
            <div className="space-y-8">
              {/* Database Backups & Restore */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-6 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#0A192F]">
                      Database Backup & 10-Year Recovery
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Automated daily snapshots plus manual JSON export and full restoration.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Restore from JSON File</span>
                      <input
                        type="file"
                        accept="application/json,.json"
                        onChange={handleRestoreFileUpload}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleCreateBackup}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                    >
                      <ArchiveRestore className="w-3.5 h-3.5" />
                      <span>Create Backup Now</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-5">Backup Date</th>
                        <th className="py-3 px-5">Trigger</th>
                        <th className="py-3 px-5 text-right">Core Records</th>
                        <th className="py-3 px-5">SHA-256 Checksum</th>
                        <th className="py-3 px-5">Created By</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                      {backups.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50">
                          <td className="py-3 px-5 font-mono tabular-nums font-semibold text-[#0A192F] whitespace-nowrap">
                            {b.backupDate}
                          </td>
                          <td className="py-3 px-5 text-slate-700 whitespace-nowrap">
                            {b.triggerType}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-800">
                            {b.recordCount}
                          </td>
                          <td className="py-3 px-5 font-mono text-xs text-slate-500">
                            {b.checksumSha256.slice(0, 16)}...
                          </td>
                          <td className="py-3 px-5 font-mono text-xs text-slate-600">
                            @{b.createdByUsername}
                          </td>
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDownloadBackup(b)}
                                className="px-2.5 py-1 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                Export JSON
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRestoreSnapshotId(b.id)}
                                className="px-2.5 py-1 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded cursor-pointer"
                              >
                                Restore
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Two Authorized Administrators Management */}
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-200">
                    <ShieldCheck className="w-5 h-5 text-[#0A192F]" />
                    <h2 className="text-base font-bold text-[#0A192F]">
                      Authorized Administrators (Maximum 2)
                    </h2>
                  </div>

                  <div className="divide-y divide-slate-200">
                    {adminAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Slot {acc.slotNumber}: {acc.fullName}
                            {acc.id === admin.id && (
                              <span className="ml-2 text-xs font-normal text-slate-500">
                                (You)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 font-mono">
                            @{acc.username}
                            {acc.email ? ` · ${acc.email}` : ''}
                          </div>
                        </div>
                        {acc.id !== admin.id && (
                          <button
                            type="button"
                            onClick={() =>
                              setOtherAdminReset({
                                id: acc.id,
                                username: acc.username,
                                newPassword: '',
                              })
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer self-start"
                          >
                            Reset Password
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {adminAccounts.length < 2 && (
                    <form
                      onSubmit={handleCreateSlot2}
                      className="pt-4 border-t border-slate-200 space-y-3"
                    >
                      <h3 className="text-xs font-bold text-[#0A192F]">
                        Configure Administrator Slot 2
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={slot2Form.fullName}
                          onChange={(e) =>
                            setSlot2Form((p) => ({ ...p, fullName: e.target.value }))
                          }
                          placeholder="Full Name"
                          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                        <input
                          type="text"
                          required
                          value={slot2Form.username}
                          onChange={(e) =>
                            setSlot2Form((p) => ({ ...p, username: e.target.value }))
                          }
                          placeholder="Username"
                          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="email"
                          value={slot2Form.email}
                          onChange={(e) =>
                            setSlot2Form((p) => ({ ...p, email: e.target.value }))
                          }
                          placeholder="Google email (optional)"
                          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={slot2Form.password}
                          onChange={(e) =>
                            setSlot2Form((p) => ({ ...p, password: e.target.value }))
                          }
                          placeholder="Password (min 8 chars)"
                          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                      >
                        Create Second Administrator
                      </button>
                    </form>
                  )}
                </div>

                {/* Change Own Password & Recovery Profile */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                  <form onSubmit={handleChangeMyPassword} className="space-y-3">
                    <h2 className="text-base font-bold text-[#0A192F]">
                      Change My Password
                    </h2>
                    <input
                      type="password"
                      required
                      value={myPassForm.currentPassword}
                      onChange={(e) =>
                        setMyPassForm((p) => ({ ...p, currentPassword: e.target.value }))
                      }
                      placeholder="Current password"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={myPassForm.newPassword}
                      onChange={(e) =>
                        setMyPassForm((p) => ({ ...p, newPassword: e.target.value }))
                      }
                      placeholder="New password (minimum 8 characters)"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                    >
                      Update My Password
                    </button>
                  </form>

                  <form
                    onSubmit={handleUpdateMyProfile}
                    className="pt-5 border-t border-slate-200 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-[#0A192F]">
                      Profile & Google Recovery Email
                    </h3>
                    <input
                      type="text"
                      required
                      value={myProfileForm.fullName}
                      onChange={(e) =>
                        setMyProfileForm((p) => ({ ...p, fullName: e.target.value }))
                      }
                      placeholder="Full Name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="email"
                      value={myProfileForm.email}
                      onChange={(e) =>
                        setMyProfileForm((p) => ({ ...p, email: e.target.value }))
                      }
                      placeholder="Linked Google email for SSO / recovery"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="w-full py-2.5 px-4 text-xs font-semibold text-[#0A192F] border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      Save Profile
                    </button>
                  </form>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* MODALS */}
      {/* =================================================================== */}

      {/* Register Student Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-lg font-bold text-[#0A192F]">Register New Student</h3>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRegisterStudent} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.fullName}
                    onChange={(e) => setRegForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    required
                    value={regForm.dateOfBirth}
                    onChange={(e) =>
                      setRegForm((p) => ({ ...p, dateOfBirth: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={regForm.mobileNumber}
                    onChange={(e) =>
                      setRegForm((p) => ({ ...p, mobileNumber: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent Contact
                  </label>
                  <input
                    type="tel"
                    required
                    value={regForm.parentContact}
                    onChange={(e) =>
                      setRegForm((p) => ({ ...p, parentContact: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Residential Address
                </label>
                <input
                  type="text"
                  required
                  value={regForm.address}
                  onChange={(e) => setRegForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Joining Date
                  </label>
                  <input
                    type="date"
                    required
                    value={regForm.joiningDate}
                    onChange={(e) =>
                      setRegForm((p) => ({ ...p, joiningDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Class
                  </label>
                  <select
                    required
                    value={regForm.classId}
                    onChange={(e) => setRegForm((p) => ({ ...p, classId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name} ({c.daysLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Portal Username
                  </label>
                  <input
                    type="text"
                    required
                    value={regForm.username}
                    onChange={(e) => setRegForm((p) => ({ ...p, username: e.target.value }))}
                    placeholder="e.g. arjun.silambam"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Initial Password (min 6 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regForm.password}
                    onChange={(e) => setRegForm((p) => ({ ...p, password: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                >
                  Register Student
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-lg font-bold text-[#0A192F]">
                Edit Student · {editingStudent.studentCode}
              </h3>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateStudent} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.fullName}
                    onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Portal Username
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.username}
                    onChange={(e) => setEditForm((p) => ({ ...p, username: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    required
                    value={editForm.mobileNumber}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, mobileNumber: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent Contact
                  </label>
                  <input
                    type="tel"
                    required
                    value={editForm.parentContact}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, parentContact: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Address
                </label>
                <input
                  type="text"
                  required
                  value={editForm.address}
                  onChange={(e) => setEditForm((p) => ({ ...p, address: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    required
                    value={editForm.dateOfBirth}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, dateOfBirth: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Class (preserves prior attendance)
                  </label>
                  <select
                    required
                    value={editForm.classId}
                    onChange={(e) => setEditForm((p) => ({ ...p, classId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name} ({c.daysLabel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {Number(editForm.classId) !== editingStudent.classId && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reason for Class Transfer
                  </label>
                  <input
                    type="text"
                    value={editForm.classChangeReason}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, classChangeReason: e.target.value }))
                    }
                    placeholder="e.g. Student schedule adjustment"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Credentials Reset Modal */}
      {credStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0A192F]">
                Reset Credentials · {credStudent.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setCredStudent(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleResetStudentCreds} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={credForm.newUsername}
                  onChange={(e) =>
                    setCredForm((p) => ({ ...p, newUsername: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password (min 6 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={credForm.newPassword}
                  onChange={(e) =>
                    setCredForm((p) => ({ ...p, newPassword: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCredStudent(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-lg cursor-pointer"
                >
                  Update Credentials
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attendance Correction Modal */}
      {correctingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0A192F]">
                Correct Attendance · {correctingRecord.studentName}
              </h3>
              <button
                type="button"
                onClick={() => setCorrectingRecord(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCorrection} className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(['PRESENT', 'ABSENT'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() =>
                      setCorrectingRecord((p) => (p ? { ...p, status: st } : null))
                    }
                    className={`py-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      correctingRecord.status === st
                        ? st === 'PRESENT'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-red-700 text-white border-red-700'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {st === 'PRESENT' ? 'Present' : 'Absent'}
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Correction Note
                </label>
                <input
                  type="text"
                  value={correctingRecord.notes}
                  onChange={(e) =>
                    setCorrectingRecord((p) =>
                      p ? { ...p, notes: e.target.value } : null,
                    )
                  }
                  placeholder="Optional reason for correction"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setCorrectingRecord(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-lg cursor-pointer"
                >
                  Save Correction
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Full History Modal */}
      {detailStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  {detailStudent.student.studentCode} · Joined{' '}
                  {detailStudent.student.joiningDate}
                </div>
                <h3 className="text-lg font-bold text-[#0A192F]">
                  {detailStudent.student.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailStudent(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Monthly %</div>
                <div className="font-mono tabular-nums text-xl font-bold text-[#0A192F] mt-1">
                  {detailStudent.overview.currentMonth.percentage.toFixed(1)}%
                </div>
              </div>
              <div className="p-3 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Overall %</div>
                <div className="font-mono tabular-nums text-xl font-bold text-[#0A192F] mt-1">
                  {detailStudent.overview.overall.percentage.toFixed(1)}%
                </div>
              </div>
              <div className="p-3 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Present / Total</div>
                <div className="font-mono tabular-nums text-xl font-bold text-emerald-700 mt-1">
                  {detailStudent.overview.overall.presentDays} /{' '}
                  {detailStudent.overview.overall.totalScheduledDays}
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-[#0A192F] mb-2">
                Class Registration & Transfer History
              </h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                {detailStudent.classHistory.map((ch) => (
                  <div key={ch.id} className="p-3 flex justify-between gap-2">
                    <span>
                      {ch.fromClassName ? `${ch.fromClassName} → ` : ''}
                      <strong>{ch.toClassName}</strong> ({ch.toDaysLabel}) · {ch.reason}
                    </span>
                    <span className="font-mono text-slate-500">{ch.effectiveDate}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold text-[#0A192F] mb-2">
                Complete Attendance History ({detailStudent.overview.history.length})
              </h4>
              <div className="border border-slate-200 rounded-lg max-h-60 overflow-y-auto divide-y divide-slate-200 text-xs">
                {detailStudent.overview.history.length === 0 ? (
                  <div className="p-4 text-slate-500">No attendance recorded yet.</div>
                ) : (
                  detailStudent.overview.history.map((h) => (
                    <div key={h.id} className="p-3 flex items-center justify-between gap-3">
                      <div>
                        <span className="font-mono font-semibold text-slate-900">
                          {h.attendanceDate}
                        </span>
                        <span className="text-slate-500 ml-2">
                          {h.className} ({h.daysLabel})
                        </span>
                      </div>
                      <span
                        className={`font-semibold ${
                          h.status === 'PRESENT' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {h.status === 'PRESENT' ? 'Present' : 'Absent'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Other Admin Password Reset Modal */}
      {otherAdminReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0A192F]">
                Reset Password · @{otherAdminReset.username}
              </h3>
              <button
                type="button"
                onClick={() => setOtherAdminReset(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleResetOtherAdminPassword} className="space-y-3">
              <input
                type="password"
                required
                minLength={8}
                value={otherAdminReset.newPassword}
                onChange={(e) =>
                  setOtherAdminReset((p) =>
                    p ? { ...p, newPassword: e.target.value } : null,
                  )
                }
                placeholder="New password (minimum 8 characters)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOtherAdminReset(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-lg cursor-pointer"
                >
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
