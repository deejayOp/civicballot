import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Shield,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  Database,
  Sun,
  Moon,
  Vote,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  loginWithEmail,
  registerWithEmail,
  signInWithGoogle,
  supabaseUrl,
  triggerPasswordReset,
} from '../lib/supabase';

interface AuthPortalProps {
  portalMode: 'voter' | 'admin';
  onNavigatePath: (path: '/' | '/admin') => void;
  onAuthenticated: (meta: {
    rememberMe: boolean;
    method: string;
    sessionTimeoutMinutes: number;
  }) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : 'Authentication failed.';
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password, or this account is not registered yet. Switch to Register / First-Time Setup to create it.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Supabase still has "Confirm email" turned ON. Turn OFF "Confirm email" in Supabase Dashboard > Authentication > Providers > Email (or run the updated supabase/schema.sql) so users can log in immediately without Gmail confirmation.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many confirmation emails sent. Turn OFF "Confirm email" in Supabase Dashboard > Authentication > Providers > Email so registration works instantly without sending emails.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email already exists. Switch to Login / Admin Sign In.';
  }
  if (lower.includes('provider is not enabled')) {
    return 'Google OAuth provider is not enabled yet in Supabase Dashboard > Authentication > Providers.';
  }
  return msg;
}

const CivicBallotEmblem: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="13" width="26" height="15" rx="3" stroke="currentColor" strokeWidth="2.2" />
    <path d="M9 13V6.5C9 5.67 9.67 5 10.5 5H21.5C22.33 5 23 5.67 23 6.5V13" stroke="currentColor" strokeWidth="2.2" />
    <path d="M12.5 9.2L15 11.7L19.8 6.9" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    <line x1="10" y1="18" x2="22" y2="18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const AuthPortal: React.FC<AuthPortalProps> = ({
  portalMode,
  onNavigatePath,
  onAuthenticated,
  darkMode,
  onToggleDarkMode,
}) => {
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [adminCreateAccount, setAdminCreateAccount] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [sessionTimeout, setSessionTimeout] = useState(30);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [googleAuthUrl, setGoogleAuthUrl] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const isAdminPortal = portalMode === 'admin';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    if (oauthErr) {
      setError(formatAuthError(new Error(oauthErr.replace(/\+/g, ' '))));
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setGoogleAuthUrl(null);
    setLoading(true);
    try {
      const result = await signInWithGoogle();
      if (result?.inIframe && result.url) {
        setGoogleAuthUrl(result.url);
        setNotice(
          'Google Sign-In cannot open inside an embedded preview frame. Click below to sign in with Google in a new tab.',
        );
        setLoading(false);
        return;
      }
      onAuthenticated({ rememberMe, method: 'Google OAuth', sessionTimeoutMinutes: sessionTimeout });
    } catch (err: unknown) {
      setError(formatAuthError(err));
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isAdminPortal && adminCreateAccount) {
        if (password.length < 8) {
          setError('Password must be at least 8 characters.');
          setLoading(false);
          return;
        }
        const res = await registerWithEmail(
          email.trim(),
          password,
          fullName.trim() || 'Election Administrator',
        );
        if (!res.session) {
          try {
            await loginWithEmail(email.trim(), password);
            onAuthenticated({ rememberMe, method: 'Admin Registration', sessionTimeoutMinutes: sessionTimeout });
            return;
          } catch {
            setNotice(
              'Admin account created, but Supabase still has "Confirm email" turned ON. Turn OFF "Confirm email" in Supabase Dashboard > Authentication > Providers > Email (or run the updated supabase/schema.sql), then sign in.',
            );
            setAdminCreateAccount(false);
            return;
          }
        }
        onAuthenticated({ rememberMe, method: 'Admin Registration', sessionTimeoutMinutes: sessionTimeout });
        return;
      }

      await loginWithEmail(email.trim(), password);
      onAuthenticated({
        rememberMe,
        method: isAdminPortal ? 'Admin Email & Password' : 'Email & Password',
        sessionTimeoutMinutes: sessionTimeout,
      });
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const res = await registerWithEmail(email.trim(), password, fullName.trim());
      if (!res.session) {
        try {
          await loginWithEmail(email.trim(), password);
          onAuthenticated({ rememberMe, method: 'Email Registration', sessionTimeoutMinutes: sessionTimeout });
          return;
        } catch {
          setNotice(
            'Account registered and queued for Admin Approval! If login asks for confirmation, turn OFF "Confirm email" in Supabase > Authentication > Providers > Email (or run the updated supabase/schema.sql).',
          );
          setTab('login');
          return;
        }
      }
      setNotice('Account registered! Your voter registration is queued for Admin approval.');
      onAuthenticated({ rememberMe, method: 'Email Registration', sessionTimeoutMinutes: sessionTimeout });
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await triggerPasswordReset(email.trim());
      setNotice(`Password recovery link sent to ${email.trim()}. Check your inbox.`);
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 items-stretch bg-[#F5F7FB] dark:bg-[#091120]">
      {/* Left Electoral Navy Showcase Panel */}
      <section className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between bg-[#0B1E3B] text-white relative overflow-hidden border-r border-[#163056]">
        {/* Top subtle civic ribbon */}
        <div className="h-1 w-full bg-gradient-to-r from-blue-500 via-blue-400 to-amber-400 shrink-0" />

        <div className="flex-1 flex flex-col justify-between p-10 xl:p-14 gap-8">
          {/* Brand Header */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white">
                <CivicBallotEmblem className="w-6 h-6" />
              </div>
              <div>
                <span className="text-xl font-bold tracking-tight font-display text-white block leading-none">
                  CivicBallot
                </span>
                <span className="text-xs text-blue-200/80 block mt-1">
                  {isAdminPortal ? 'Election Governance Console' : 'Official Online Voting Portal'}
                </span>
              </div>
            </div>

            <span className="text-xs text-blue-200/80 font-medium whitespace-nowrap">
              {isAdminPortal ? 'Admin Access (/admin)' : 'Voter Portal (/)'}
            </span>
          </div>

          {/* Focal Visual + Editorial Statement */}
          <div className="space-y-6 my-auto">
            <div className="space-y-3 max-w-xl">
              <p className="text-xs font-semibold tracking-wide text-amber-300">
                {isAdminPortal ? 'Barangay · SK · Local Elections · Activity Polls' : 'Secure Community & Organization Voting'}
              </p>
              <h2 className="text-3xl xl:text-4xl font-bold font-display leading-tight text-white">
                {isAdminPortal
                  ? 'Manage candidates, verify voters, and canvass every ballot transparently.'
                  : 'Every verified vote truly shapes your barangay, youth council, and community.'}
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
                {isAdminPortal
                  ? 'Configure Barangay, Sangguniang Kabataan, School, Cooperative, or Activity Referendum polls with instant turnout tracking.'
                  : 'Sign in or register as a voter to review candidates, inspect platforms, and cast an anonymous one-time ballot.'}
              </p>
            </div>

            {/* Framed Ballot Photography */}
            <div className="relative rounded-2xl overflow-hidden border border-white/15 bg-[#08152B] aspect-[16/9] max-h-[300px] w-full">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/voting_ballot_hero_1796894161265.jpg"
                  alt="Official CivicBallot polling box and paper ballots"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0F274A] to-[#1D4ED8]/40 flex flex-col items-center justify-center gap-2 p-6 text-center">
                  <Vote className="w-10 h-10 text-amber-300" />
                  <p className="text-sm font-semibold text-white">Official CivicBallot Precinct &amp; Online Polling</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#08152B]/90 via-[#08152B]/25 to-transparent" />
              <div className="absolute bottom-4 left-5 right-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
                <span className="font-medium text-white">Encrypted Ballot Submission · One-Vote Lock</span>
                <span className="text-blue-200 font-mono tabular-nums">PostgreSQL RLS Verified</span>
              </div>
            </div>

            {/* 3 Unboxed Civic Pillars */}
            <div className="grid grid-cols-3 gap-6 pt-4 border-t border-white/10">
              <div>
                <p className="text-xs font-semibold text-amber-300">01. Admin Verification</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Registered voters are reviewed and approved directly in the Voter Registry.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-300">02. Anonymous Ballots</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Ballot choices are stored separately from voter identity with a receipt hash.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-emerald-300">03. Live Canvassing</p>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Real-time position winners, bar &amp; pie charts, and printable canvass sheets.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Portal Switcher */}
          <div className="flex items-center justify-between pt-4 border-t border-white/10 text-xs text-slate-300">
            <span>CivicBallot Election Governance</span>
            <button
              type="button"
              onClick={() => onNavigatePath(isAdminPortal ? '/' : '/admin')}
              className="text-blue-200 hover:text-white font-medium underline underline-offset-4 transition-colors whitespace-nowrap"
            >
              {isAdminPortal ? 'Switch to Voter Portal (/)' : 'Election Staff? Open Admin Console (/admin)'}
            </button>
          </div>
        </div>
      </section>

      {/* Right Ballot-Paper Authentication Surface */}
      <section className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-4 sm:p-8 lg:p-10 bg-[#F5F7FB] dark:bg-[#091120]">
        {/* Top Utility Strip */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="w-9 h-9 rounded-xl bg-[#0B1E3B] text-white flex items-center justify-center">
              <CivicBallotEmblem className="w-5 h-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white font-display block leading-none">
                CivicBallot
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {isAdminPortal ? 'Admin Console' : 'Voter Portal'}
              </span>
            </div>
          </div>
          <div className="hidden lg:block text-xs text-slate-500 dark:text-slate-400">
            {isAdminPortal ? 'Authorized Election Officers & Administrators' : 'Barangay, SK, School & Community Elections'}
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-[#0B1E3B]" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        {/* Center Auth Form Card */}
        <div className="w-full max-w-md mx-auto my-8">
          <div className="bg-white dark:bg-[#111A2E] border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
            <div className={`h-1.5 w-full ${isAdminPortal ? 'bg-[#0B1E3B] dark:bg-blue-600' : 'bg-[#1D4ED8]'}`} />

            <div className="p-6 sm:p-8 space-y-6">
              {!isSupabaseConfigured ? (
                <div className="space-y-3 text-sm">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-semibold">
                    <Database className="w-5 h-5" />
                    <span>Connect Your Supabase Project</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Add <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">VITE_SUPABASE_ANON_KEY</code> to your{' '}
                    <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">.env</code> file (or Vercel Environment Variables), and run{' '}
                    <code className="font-mono bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded">supabase/schema.sql</code> in the Supabase SQL Editor.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                      {isAdminPortal ? 'Election Commission Access' : 'Official Voter Access'}
                    </p>
                    <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight font-display">
                      {isAdminPortal
                        ? 'Administrator Sign In'
                        : tab === 'login'
                          ? 'Sign in to Vote'
                          : tab === 'register'
                            ? 'Create Voter Account'
                            : 'Reset Password'}
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isAdminPortal
                        ? 'Authorized election officers and administrators only.'
                        : 'Sign in or register to check your accreditation and cast your official ballot.'}
                    </p>
                  </div>

                  {isAdminPortal ? (
                    <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => {
                          setAdminCreateAccount(false);
                          setError('');
                          setNotice('');
                        }}
                        className={`py-2 rounded-lg transition-colors whitespace-nowrap ${
                          !adminCreateAccount
                            ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        Admin Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdminCreateAccount(true);
                          setError('');
                          setNotice('');
                        }}
                        className={`py-2 rounded-lg transition-colors whitespace-nowrap ${
                          adminCreateAccount
                            ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        First-Time Setup
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl text-xs font-medium">
                      {(['login', 'register', 'forgot'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setTab(t);
                            setError('');
                            setNotice('');
                          }}
                          className={`py-2 rounded-lg transition-colors whitespace-nowrap ${
                            tab === t
                              ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {t === 'login' ? 'Sign In' : t === 'register' ? 'Register' : 'Reset'}
                        </button>
                      ))}
                    </div>
                  )}

                  {error && (
                    <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl p-3.5 leading-relaxed space-y-2">
                      <p>{error}</p>
                      {error.toLowerCase().includes('google oauth provider is disabled') && supabaseUrl && (
                        <div className="pt-2 border-t border-red-200/70 dark:border-red-900/70 space-y-1.5 text-[11px] text-red-800 dark:text-red-200">
                          <p className="font-semibold">Quick Setup to Enable Google Login:</p>
                          <p>
                            1. Open{' '}
                            <a
                              href={`https://supabase.com/dashboard/project/${supabaseUrl.replace('https://', '').split('.')[0]}/auth/providers`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline font-semibold"
                            >
                              Supabase Authentication → Providers → Google
                            </a>{' '}
                            and switch it ON.
                          </p>
                          <p>
                            2. In Google Cloud Console → Credentials → OAuth Client ID, add Redirect URI:{' '}
                            <code className="font-mono bg-white/80 dark:bg-slate-900 px-1.5 py-0.5 rounded select-all">
                              {supabaseUrl}/auth/v1/callback
                            </code>
                          </p>
                          <p>3. Paste the Client ID &amp; Client Secret into Supabase and save.</p>
                        </div>
                      )}
                    </div>
                  )}
                  {notice && (
                    <div className="text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3.5 space-y-2 leading-relaxed">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                        <span>{notice}</span>
                      </div>
                      {googleAuthUrl && (
                        <a
                          href={googleAuthUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-medium transition-colors"
                        >
                          <span>Open Google Sign-In in New Tab</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}

                  <div key={isAdminPortal ? `admin-${adminCreateAccount}` : tab} className="cb-view-enter space-y-4">
                  {(isAdminPortal || tab === 'login' || tab === 'register') && (
                    <>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleGoogleSignIn()}
                        className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 transition-colors"
                      >
                        <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
                        <span>{isAdminPortal ? 'Continue with Google (Admin)' : 'Continue with Google'}</span>
                      </button>

                      <div className="relative flex items-center py-0.5">
                        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                        <span className="shrink-0 mx-3 text-xs text-slate-400">or continue with email</span>
                        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                      </div>
                    </>
                  )}

                  {(isAdminPortal || tab === 'login') && (
                    <form onSubmit={(e) => void handleEmailLogin(e)} className="space-y-4">
                      {isAdminPortal && adminCreateAccount && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                            Administrator Full Name
                          </label>
                          <input
                            type="text"
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Election Administrator"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder={isAdminPortal ? 'admin@organization.org' : 'voter@organization.org'}
                            className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Password
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Enter password"
                            className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((s) => !s)}
                            className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            aria-label="Toggle password visibility"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="rounded border-slate-300 text-[#1D4ED8]"
                          />
                          <span>Remember Me</span>
                        </label>
                        <select
                          value={sessionTimeout}
                          onChange={(e) => setSessionTimeout(Number(e.target.value))}
                          aria-label="Session timeout"
                          className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                        >
                          <option value={15}>Timeout: 15m</option>
                          <option value={30}>Timeout: 30m</option>
                          <option value={60}>Timeout: 60m</option>
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-sm font-semibold transition-colors ${
                          isAdminPortal
                            ? 'bg-[#0B1E3B] hover:bg-[#122B52] dark:bg-[#1D4ED8] dark:hover:bg-[#1E40AF]'
                            : 'bg-[#1D4ED8] hover:bg-[#1E40AF]'
                        }`}
                      >
                        {isAdminPortal && <Shield className="w-4 h-4" />}
                        <span>
                          {loading
                            ? 'Authenticating…'
                            : isAdminPortal
                              ? adminCreateAccount
                                ? 'Create Admin Account'
                                : 'Sign In to Admin Console'
                              : 'Sign In to Vote'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </form>
                  )}

                  {!isAdminPortal && tab === 'register' && (
                    <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Juan Dela Cruz"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Email Address
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="voter@organization.org"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Password (min. 8 characters)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors"
                      >
                        {loading ? 'Creating Account…' : 'Register Voter Account'}
                      </button>
                    </form>
                  )}

                  {!isAdminPortal && tab === 'forgot' && (
                    <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Registered Email Address
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="voter@organization.org"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 px-4 rounded-xl bg-[#0B1E3B] hover:bg-[#122B52] dark:bg-[#1D4ED8] dark:hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors"
                      >
                        {loading ? 'Sending…' : 'Send Password Reset Email'}
                      </button>
                    </form>
                  )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-center lg:hidden">
                    <button
                      type="button"
                      onClick={() => onNavigatePath(isAdminPortal ? '/' : '/admin')}
                      className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline"
                    >
                      {isAdminPortal ? 'Go to Voter Portal (/)' : 'Election Staff? Open Admin Console (/admin)'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Copyright */}
        <p className="text-xs text-slate-400 text-center">
          CivicBallot Election Governance · Verified Voter &amp; Precinct Registry
        </p>
      </section>
    </div>
  );
};
