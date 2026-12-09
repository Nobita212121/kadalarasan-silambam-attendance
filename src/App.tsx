import { useCallback, useEffect, useState } from 'react';
import { AdminConsole } from './components/AdminConsole.tsx';
import { PortalAuth } from './components/PortalAuth.tsx';
import { StudentDashboard } from './components/StudentDashboard.tsx';
import { apiRequest } from './lib/api.ts';
import { logOutFirebase } from './lib/firebase.ts';
import type {
  AcademyInfo,
  AdminSetupStatus,
  AdminUser,
  ClassSession,
  StudentSessionUser,
} from './types.ts';

interface PublicPayload {
  academy: AcademyInfo;
  classes: ClassSession[];
  adminSetupStatus: AdminSetupStatus;
}

type ActiveSession =
  | { role: 'guest' }
  | { role: 'admin'; token: string; admin: AdminUser }
  | { role: 'student'; token: string; student: StudentSessionUser };

export default function App() {
  const [publicData, setPublicData] = useState<PublicPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [session, setSession] = useState<ActiveSession>({ role: 'guest' });

  const loadPublic = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await apiRequest<PublicPayload>('/api/academy/public');
      setPublicData(res);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to connect to Kadalarasan Silambam Academy server.',
      );
    }
  }, []);

  useEffect(() => {
    void loadPublic();
  }, [loadPublic]);

  const handleLogout = async () => {
    setSession({ role: 'guest' });
    try {
      await logOutFirebase();
    } catch {
      // Ignore if not signed into Firebase
    }
    void loadPublic();
  };

  if (loadError && !publicData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h1 className="text-lg font-bold text-[#0A192F]">
            Kadalarasan Silambam Academy
          </h1>
          <p className="text-sm text-red-700">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadPublic()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0A192F] rounded-lg cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!publicData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">
          Loading Kadalarasan Silambam Academy portal...
        </div>
      </div>
    );
  }

  if (session.role === 'admin') {
    return (
      <AdminConsole
        token={session.token}
        admin={session.admin}
        academy={publicData.academy}
        onLogout={() => void handleLogout()}
        onRefreshPublic={() => void loadPublic()}
      />
    );
  }

  if (session.role === 'student') {
    return (
      <StudentDashboard
        token={session.token}
        academy={publicData.academy}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <PortalAuth
      academy={publicData.academy}
      classes={publicData.classes}
      setupStatus={publicData.adminSetupStatus}
      onAdminLogin={(token, admin) => setSession({ role: 'admin', token, admin })}
      onStudentLogin={(token, student) => setSession({ role: 'student', token, student })}
      onRefreshPublic={() => void loadPublic()}
    />
  );
}
