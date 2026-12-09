import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, formatTime12h } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import type {
  AcademyInfo,
  AdminSetupStatus,
  AdminUser,
  ClassSession,
  StudentSessionUser,
} from '../types.ts';
import { AcademyLogo } from './AcademyLogo.tsx';

interface PortalAuthProps {
  academy: AcademyInfo;
  classes: ClassSession[];
  setupStatus: AdminSetupStatus;
  onAdminLogin: (token: string, admin: AdminUser) => void;
  onStudentLogin: (token: string, student: StudentSessionUser) => void;
  onRefreshPublic: () => void;
}

export function PortalAuth({
  academy,
  classes,
  setupStatus,
  onAdminLogin,
  onStudentLogin,
  onRefreshPublic,
}: PortalAuthProps) {
  const [portalMode, setPortalMode] = useState<'student' | 'admin'>(
    setupStatus.needsInitialSetup ? 'admin' : 'student',
  );
  const [heroImgError, setHeroImgError] = useState(false);

  // Student Login state
  const [stuUsername, setStuUsername] = useState('');
  const [stuPassword, setStuPassword] = useState('');
  const [showStuPass, setShowStuPass] = useState(false);

  // Admin Login state
  const [admUsername, setAdmUsername] = useState('');
  const [admPassword, setAdmPassword] = useState('');
  const [showAdmPass, setShowAdmPass] = useState(false);

  // Initial Setup state (when 0 admins exist in database)
  const [pFullName, setPFullName] = useState('Master Moorthi');
  const [pUsername, setPUsername] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pPassword, setPPassword] = useState('');
  const [includeSecondAdmin, setIncludeSecondAdmin] = useState(true);
  const [sFullName, setSFullName] = useState('');
  const [sUsername, setSUsername] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPassword, setSPassword] = useState('');

  // Recovery state
  const [showRecovery, setShowRecovery] = useState(false);
  const [recUsername, setRecUsername] = useState('');
  const [recKey, setRecKey] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchPortal = (mode: 'student' | 'admin') => {
    setPortalMode(mode);
    setError(null);
    setNotice(null);
    setShowRecovery(false);
  };

  const handleStudentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; student: StudentSessionUser }>(
        '/api/auth/student/login',
        {
          method: 'POST',
          body: { username: stuUsername, password: stuPassword },
        },
      );
      onStudentLogin(res.token, res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>(
        '/api/auth/admin/login',
        {
          method: 'POST',
          body: { username: admUsername, password: admPassword },
        },
      );
      onAdminLogin(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const credential = await signInWithGoogle();
      const idToken = await credential.user.getIdToken();
      const res = await apiRequest<{ token: string; admin: AdminUser }>(
        '/api/auth/admin/google',
        {
          method: 'POST',
          body: { idToken },
        },
      );
      onAdminLogin(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleInitialSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>(
        '/api/auth/admin/setup',
        {
          method: 'POST',
          body: {
            primary: {
              fullName: pFullName,
              username: pUsername,
              email: pEmail || undefined,
              password: pPassword,
            },
            secondary: includeSecondAdmin
              ? {
                  fullName: sFullName,
                  username: sUsername,
                  email: sEmail || undefined,
                  password: sPassword,
                }
              : null,
          },
        },
      );
      onRefreshPublic();
      onAdminLogin(res.token, res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Initial setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/admin/recover', {
        method: 'POST',
        body: {
          username: recUsername,
          recoveryKey: recKey,
          newPassword: recNewPassword,
        },
      });
      setNotice(res.message);
      setShowRecovery(false);
      setRecKey('');
      setRecNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-[#0A192F] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-3 text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <AcademyLogo size={34} variant="navy" />
            <span>Kadalarasan Silambam</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-200">
            <a
              href="#classes"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Class Timings
            </a>
            <a
              href="#heritage"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Master Moorthi
            </a>
            <button
              type="button"
              onClick={() => switchPortal('student')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Student Portal
            </button>
            <button
              type="button"
              onClick={() => switchPortal('admin')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin Portal
            </button>
          </nav>

          <div className="shrink-0">
            <a
              href="#portal-access"
              className="px-4 py-2 text-xs font-semibold bg-white text-[#0A192F] rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Portal Sign In
            </a>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero & Dual Login Portal Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-8 py-8 lg:py-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left Editorial Showcase (7 columns) */}
            <div className="lg:col-span-7 flex flex-col md:flex-row items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="flex-1 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                    <span>Chennai Silambam Lineage</span>
                    <span aria-hidden="true">·</span>
                    <span>5 Years of Academy Excellence</span>
                    <span aria-hidden="true">·</span>
                    <span>Contact {academy.contact}</span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl xl:text-4xl font-bold tracking-tight text-[#0A192F] leading-tight [text-wrap:balance]">
                    {academy.name}
                  </h1>

                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    Official attendance and student record portal guided by{' '}
                    <strong className="font-semibold text-slate-900">
                      Master {academy.masterName}
                    </strong>
                    —{academy.achievement} with{' '}
                    <span className="lowercase">{academy.experience}</span>.
                  </p>
                </div>

                <div className="pt-5 border-t border-slate-200 grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">Chief Master</div>
                    <div className="font-semibold text-[#0A192F] mt-0.5">
                      Master {academy.masterName}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Direct Contact</div>
                    <div className="font-mono tabular-nums font-semibold text-[#0A192F] mt-0.5">
                      {academy.contact}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Experience</div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      Nearly 30 Years
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Honors</div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      3× International Champion
                    </div>
                  </div>
                </div>
              </div>

              <div className="relative md:w-[46%] shrink-0 min-h-[380px] md:min-h-full bg-[#0A192F] border-t md:border-t-0 md:border-l border-slate-200 overflow-hidden">
                {!heroImgError ? (
                  <img
                    src="/assets/aistudio/WhatsApp_Image_2026-11-09_at_4.29.38_PM_a13c258c.jpeg"
                    alt="Master Moorthi performing traditional Silambam bamboo staff balance"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-full object-cover object-[50%_42%]"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-white bg-[#0A192F]">
                    <AcademyLogo size={72} variant="navy" />
                    <p className="mt-4 text-sm font-medium text-slate-200 text-center">
                      Traditional Silambam Sports & Martial Arts Training
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0A192F]/90 via-[#0A192F]/45 to-transparent p-4 sm:p-5">
                  <div className="text-xs sm:text-sm text-white font-semibold">
                    Master {academy.masterName}
                  </div>
                  <div className="text-xs text-slate-200 mt-0.5">
                    3× International Silambam Champion
                  </div>
                </div>
              </div>
            </div>

            {/* Right Separate Login Portals (5 columns) */}
            <div
              id="portal-access"
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <h2 className="text-xl font-bold text-[#0A192F]">
                      {portalMode === 'student'
                        ? 'Student Login Portal'
                        : setupStatus.needsInitialSetup
                          ? 'Initial Admin Setup'
                          : 'Administrator Portal'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {portalMode === 'student'
                        ? 'Read-only access to your personal attendance record'
                        : setupStatus.needsInitialSetup
                          ? 'Configure the two authorized administrator accounts'
                          : 'Authorized academy management (2 administrators)'}
                    </p>
                  </div>
                  <AcademyLogo size={40} variant="light" />
                </div>

                {/* Portal Segmented Control */}
                <div
                  className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mt-5"
                  role="tablist"
                  aria-label="Select login portal"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portalMode === 'student'}
                    onClick={() => switchPortal('student')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      portalMode === 'student'
                        ? 'bg-[#0A192F] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>Student Login</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portalMode === 'admin'}
                    onClick={() => switchPortal('admin')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      portalMode === 'admin'
                        ? 'bg-[#0A192F] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Admin Login</span>
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div
                    role="status"
                    className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800"
                  >
                    {notice}
                  </div>
                )}

                {/* STUDENT LOGIN FORM */}
                {portalMode === 'student' && (
                  <form onSubmit={handleStudentSubmit} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="student-username"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Student Username
                      </label>
                      <input
                        id="student-username"
                        type="text"
                        required
                        autoComplete="username"
                        value={stuUsername}
                        onChange={(e) => setStuUsername(e.target.value)}
                        placeholder="Enter your academy username"
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F] focus:border-[#0A192F]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="student-password"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="student-password"
                          type={showStuPass ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={stuPassword}
                          onChange={(e) => setStuPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F] focus:border-[#0A192F]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowStuPass((v) => !v)}
                          aria-label={showStuPass ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showStuPass ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {loading ? 'Signing In...' : 'View My Attendance'}
                    </button>

                    <p className="text-xs text-slate-500 leading-relaxed pt-1">
                      Need your login username or password reset? Contact Master Moorthi or the
                      academy administrator at{' '}
                      <span className="font-mono font-medium text-slate-700">
                        {academy.contact}
                      </span>
                      .
                    </p>
                  </form>
                )}

                {/* ADMIN INITIAL SETUP (ONLY WHEN 0 ADMINS EXIST) */}
                {portalMode === 'admin' && setupStatus.needsInitialSetup && (
                  <form onSubmit={handleInitialSetupSubmit} className="mt-5 space-y-4">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                      First-time database setup: register Administrator 1 (and optionally
                      Administrator 2). Credentials are encrypted with scrypt and stored permanently.
                    </div>

                    <div className="space-y-3">
                      <p className="text-xs font-bold text-[#0A192F]">
                        Administrator 1 (Primary)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={pFullName}
                          onChange={(e) => setPFullName(e.target.value)}
                          placeholder="Full Name (e.g. Master Moorthi)"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                        />
                        <input
                          type="text"
                          required
                          value={pUsername}
                          onChange={(e) => setPUsername(e.target.value)}
                          placeholder="Username (e.g. moorthi)"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="email"
                          value={pEmail}
                          onChange={(e) => setPEmail(e.target.value)}
                          placeholder="Google email (optional)"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={pPassword}
                          onChange={(e) => setPPassword(e.target.value)}
                          placeholder="Password (min 8 chars)"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={includeSecondAdmin}
                        onChange={(e) => setIncludeSecondAdmin(e.target.checked)}
                        className="rounded border-slate-300 text-[#0A192F]"
                      />
                      <span>Also configure Administrator 2 now (maximum 2 total)</span>
                    </label>

                    {includeSecondAdmin && (
                      <div className="space-y-3 pt-2 border-t border-slate-200">
                        <p className="text-xs font-bold text-[#0A192F]">
                          Administrator 2 (Co-Administrator)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            required={includeSecondAdmin}
                            value={sFullName}
                            onChange={(e) => setSFullName(e.target.value)}
                            placeholder="Full Name"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                          />
                          <input
                            type="text"
                            required={includeSecondAdmin}
                            value={sUsername}
                            onChange={(e) => setSUsername(e.target.value)}
                            placeholder="Username"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="email"
                            value={sEmail}
                            onChange={(e) => setSEmail(e.target.value)}
                            placeholder="Google email (optional)"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                          />
                          <input
                            type="password"
                            required={includeSecondAdmin}
                            minLength={8}
                            value={sPassword}
                            onChange={(e) => setSPassword(e.target.value)}
                            placeholder="Password (min 8 chars)"
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                    >
                      {loading ? 'Creating Accounts...' : 'Complete Administrator Setup'}
                    </button>
                  </form>
                )}

                {/* ADMIN STANDARD LOGIN & RECOVERY */}
                {portalMode === 'admin' && !setupStatus.needsInitialSetup && !showRecovery && (
                  <div className="mt-5 space-y-4">
                    <form onSubmit={handleAdminSubmit} className="space-y-4">
                      <div>
                        <label
                          htmlFor="admin-username"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Administrator Username
                        </label>
                        <input
                          id="admin-username"
                          type="text"
                          required
                          autoComplete="username"
                          value={admUsername}
                          onChange={(e) => setAdmUsername(e.target.value)}
                          placeholder="Enter administrator username"
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="admin-password"
                          className="block text-xs font-semibold text-slate-700 mb-1.5"
                        >
                          Password
                        </label>
                        <div className="relative">
                          <input
                            id="admin-password"
                            type={showAdmPass ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={admPassword}
                            onChange={(e) => setAdmPassword(e.target.value)}
                            placeholder="Enter administrator password"
                            className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0A192F]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowAdmPass((v) => !v)}
                            aria-label={showAdmPass ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            {showAdmPass ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                      >
                        {loading ? 'Verifying...' : 'Sign In to Management Console'}
                      </button>
                    </form>

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-200" />
                      </div>
                      <div className="relative flex justify-center text-xs">
                        <span className="bg-white px-2.5 text-slate-500">or</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleAdminLogin}
                      className="w-full py-2.5 px-4 text-xs sm:text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Lock className="w-4 h-4 text-[#0A192F]" />
                      <span>Sign In with Linked Google Account</span>
                    </button>

                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="text-slate-500">
                        {setupStatus.totalAdmins} of 2 administrator slots active
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowRecovery(true);
                          setError(null);
                        }}
                        className="font-semibold text-[#0A192F] hover:underline cursor-pointer"
                      >
                        Account Recovery
                      </button>
                    </div>
                  </div>
                )}

                {/* ADMIN RECOVERY PANEL */}
                {portalMode === 'admin' && !setupStatus.needsInitialSetup && showRecovery && (
                  <form onSubmit={handleRecoverySubmit} className="mt-5 space-y-4">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                      {setupStatus.recoveryConfigured
                        ? 'Enter your administrator username and the server recovery secret to reset your password.'
                        : 'You can recover access using your linked Google Sign-In button, ask the co-administrator to reset your password, or configure ADMIN_RECOVERY_SECRET in server environment variables.'}
                    </div>

                    {setupStatus.recoveryConfigured && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Administrator Username
                          </label>
                          <input
                            type="text"
                            required
                            value={recUsername}
                            onChange={(e) => setRecUsername(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Server Recovery Key
                          </label>
                          <input
                            type="password"
                            required
                            value={recKey}
                            onChange={(e) => setRecKey(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            New Password (min 8 chars)
                          </label>
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={recNewPassword}
                            onChange={(e) => setRecNewPassword(e.target.value)}
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0A192F] hover:bg-[#132C50] rounded-lg cursor-pointer"
                        >
                          <KeyRound className="w-4 h-4 inline mr-1.5" />
                          Reset Administrator Password
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowRecovery(false)}
                      className="w-full py-2 px-4 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Back to Administrator Login
                    </button>
                  </form>
                )}
              </div>

              <div className="pt-5 mt-6 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>Encrypted scrypt & PostgreSQL storage</span>
                <span className="font-mono tabular-nums">10-Year Retention</span>
              </div>
            </div>
          </div>
        </section>

        {/* Three Independent Class Timings Section */}
        <section id="classes" className="max-w-7xl mx-auto px-4 sm:px-8 pb-10">
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-[#0A192F]">
                  Training Class Sessions
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Three dedicated Silambam batches with administrator-managed session timings.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                Master {academy.masterName} · {academy.contact}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 mt-6">
              {classes.map((cls, idx) => (
                <div
                  key={cls.id}
                  className={`py-4 md:py-2 ${idx === 0 ? 'md:pr-6' : idx === 1 ? 'md:px-6' : 'md:pl-6'}`}
                >
                  <div className="text-xs font-medium text-slate-500">
                    Session {idx + 1} · {cls.daysLabel}
                  </div>
                  <h3 className="text-lg font-bold text-[#0A192F] mt-1">{cls.name}</h3>
                  <p className="font-mono tabular-nums text-base font-semibold text-slate-800 mt-2">
                    {formatTime12h(cls.startTime)} – {formatTime12h(cls.endTime)}
                  </p>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    {cls.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Master Moorthi & Academy Heritage */}
        <section id="heritage" className="max-w-7xl mx-auto px-4 sm:px-8 pb-12">
          <div className="bg-[#0A192F] text-white rounded-xl p-6 sm:p-8">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="md:col-span-2">
                <div className="flex items-center gap-3">
                  <AcademyLogo size={42} variant="navy" />
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold">Master {academy.masterName}</h2>
                    <p className="text-xs text-slate-300">
                      Founder & Chief Silambam Instructor
                    </p>
                  </div>
                </div>
                <p className="text-sm text-slate-200 mt-4 leading-relaxed">
                  {academy.name} preserves traditional Tamil Silambam discipline, footwork, and
                  competitive martial sports excellence under direct mentorship.
                </p>
              </div>

              <div className="border-t md:border-t-0 md:border-l border-white/15 pt-4 md:pt-0 md:pl-6">
                <div className="text-xs text-slate-300">Training Experience</div>
                <div className="text-base font-semibold text-white mt-1">
                  {academy.experience}
                </div>
                <div className="text-xs text-slate-300 mt-4">Academy Milestone</div>
                <div className="text-sm font-medium text-slate-100 mt-1">
                  {academy.history}
                </div>
              </div>

              <div className="border-t md:border-t-0 md:border-l border-white/15 pt-4 md:pt-0 md:pl-6">
                <div className="text-xs text-slate-300">International Honors</div>
                <div className="text-base font-semibold text-white mt-1">
                  {academy.achievement}
                </div>
                <div className="text-xs text-slate-300 mt-4">Direct Academy Contact</div>
                <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
                  {academy.contact}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200 py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {academy.name} · Master {academy.masterName} ({academy.contact})
          </span>
          <span>Permanent Attendance & Student Record System</span>
        </div>
      </footer>
    </div>
  );
}
