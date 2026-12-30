import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  BarChart3,
  Bell,
  Building2,
  FileText,
  Home,
  LogOut,
  Menu,
  Moon,
  Newspaper,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  UserCheck,
  Users,
  Vote,
  X,
  CheckSquare,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  logOut,
  supabase,
  SUPER_ADMIN_EMAIL,
} from './lib/supabase';
import {
  detectDeviceString,
  ensureUserProfile,
  fetchAnnouncements,
  fetchAuditLogs,
  fetchDashboardKpis,
  fetchDebates,
  fetchElectionPositionsAndCandidates,
  fetchLoginHistory,
  fetchNotifications,
  fetchOrganizationActivities,
  fetchOrganizationMembers,
  fetchOrganizations,
  fetchSystemSettings,
  fetchUsers,
  fetchVoters,
  markNotificationRead,
  onElectionDetailsChanged,
  recordLoginHistory,
  saveSystemSettings,
  seedSampleCivicData,
  subscribeToElections,
} from './lib/supabaseService';
import { apiClient } from './lib/api';
import { TRANSLATIONS } from './lib/i18n';
import type {
  Announcement,
  AuditLog,
  DashboardKpis,
  DebateEvent,
  Election,
  LanguageCode,
  LoginHistoryItem,
  NotificationItem,
  Organization,
  OrganizationActivity,
  OrganizationActivityVote,
  OrganizationMember,
  SystemSettings,
  UserPrivateInfo,
  UserProfile,
  VoterRecord,
} from './types/election';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/AuthPortal';
import { DashboardView } from './components/DashboardView';
import { OrganizationsView } from './components/OrganizationsView';
import { ElectionsAdminView } from './components/ElectionsAdminView';
import { OnlineVotingView } from './components/OnlineVotingView';
import { ResultsAnalyticsView } from './components/ResultsAnalyticsView';
import { VotersAndUsersView } from './components/VotersAndUsersView';
import { ReportsHubView } from './components/ReportsHubView';
import { SecuritySettingsProfileView } from './components/SecuritySettingsProfileView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAComponents';
import { RefreshButton } from './components/RefreshButton';

function readPortalPath(): '/' | '/admin' {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname.startsWith('/admin') ? '/admin' : '/';
}

function AppShell() {
  const [portalPath, setPortalPath] = useState<'/' | '/admin'>(readPortalPath);
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<SupabaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [jwtToken, setJwtToken] = useState('');
  const [twoFaPending, setTwoFaPending] = useState(false);
  const [twoFaCodeInput, setTwoFaCodeInput] = useState('');
  const [twoFaError, setTwoFaError] = useState('');
  const [authMeta, setAuthMeta] = useState({
    rememberMe: true,
    method: 'Supabase Auth',
    sessionTimeoutMinutes: 30,
  });
  const [authInitError, setAuthInitError] = useState<string | null>(null);
  const syncingUidRef = useRef<string | null>(null);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('civicballot_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [lang, setLang] = useState<LanguageCode>('en');
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [focusElectionId, setFocusElectionId] = useState<string | undefined>(undefined);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Domain State
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationMembers, setOrganizationMembers] = useState<OrganizationMember[]>([]);
  const [organizationActivities, setOrganizationActivities] = useState<OrganizationActivity[]>([]);
  const [organizationActivityVotes, setOrganizationActivityVotes] = useState<OrganizationActivityVote[]>([]);
  const [orgSchemaNeedsSql, setOrgSchemaNeedsSql] = useState(false);
  const [elections, setElections] = useState<Election[]>([]);
  const [candidatesCount, setCandidatesCount] = useState(0);
  const [dashboardKpis, setDashboardKpis] = useState<DashboardKpis | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [debates, setDebates] = useState<DebateEvent[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings>({
    siteName: 'CivicBallot',
    tagline: 'Transparent Multi-Organization Election Governance',
    maintenanceMode: false,
    accentTheme: 'cobalt',
    sessionTimeoutMinutes: 30,
  });

  const lastActivityRef = useRef<number>(Date.now());
  const authMetaRef = useRef(authMeta);
  useEffect(() => {
    authMetaRef.current = authMeta;
  }, [authMeta]);

  const navigatePath = useCallback((nextPath: '/' | '/admin') => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPortalPath(nextPath);
    setActiveTab('dashboard');
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    const onPopState = () => setPortalPath(readPortalPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4000);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('civicballot_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  const isAdminUrl = portalPath === '/admin';
  const isSuperAdmin = Boolean(
    profile?.role === 'super_admin' ||
      (authUser?.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()),
  );
  const isStaff = Boolean(
    isSuperAdmin ||
      (profile?.status === 'active' &&
        (profile?.role === 'org_admin' || profile?.role === 'election_officer')),
  );

  const loadWorkspaceData = useCallback(async (userObj: SupabaseUser, userProf: UserProfile) => {
    const staff =
      userProf.role === 'super_admin' ||
      (userProf.status === 'active' &&
        (userProf.role === 'org_admin' || userProf.role === 'election_officer')) ||
      (userObj.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();

    const safe = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
      p.catch((err) => {
        console.warn('Non-fatal workspace load warning:', err);
        return fallback;
      });

    const [orgs, usrs, vtrs, debs, anns, notifs, audits, logins, sys, kpis, orgMembersRes, orgActsRes] = await Promise.all([
      safe(fetchOrganizations(), []),
      safe(fetchUsers(staff, userObj.id), [userProf]),
      safe(fetchVoters(staff, userObj.id), []),
      safe(fetchDebates(), []),
      safe(fetchAnnouncements(), []),
      safe(fetchNotifications(staff, userObj.id), []),
      safe(fetchAuditLogs(staff), []),
      safe(fetchLoginHistory(staff, userObj.id), []),
      safe(fetchSystemSettings(), {
        siteName: 'CivicBallot',
        tagline: 'Transparent Multi-Organization Election Governance',
        maintenanceMode: false,
        accentTheme: 'cobalt',
        sessionTimeoutMinutes: 30,
      }),
      safe(fetchDashboardKpis(), null),
      safe(fetchOrganizationMembers(), { items: [], missingTable: false }),
      safe(fetchOrganizationActivities(), { activities: [], votes: [], missingTable: false }),
    ]);

    setOrganizations(orgs);
    setUsers(usrs);
    setVoters(vtrs);
    setDebates(debs);
    setAnnouncements(anns);
    setNotifications(notifs);
    setAuditLogs(audits);
    setLoginHistory(logins);
    setSettings(sys);
    setDashboardKpis(kpis);
    setOrganizationMembers(orgMembersRes.items);
    setOrganizationActivities(orgActsRes.activities);
    setOrganizationActivityVotes(orgActsRes.votes);
    setOrgSchemaNeedsSql(orgMembersRes.missingTable || orgActsRes.missingTable);
  }, []);

  // Supabase Auth listener
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }

    let active = true;

    const syncUser = async (user: SupabaseUser | null) => {
      if (!active) return;
      setAuthUser(user);
      if (!user) {
        syncingUidRef.current = null;
        setProfile(null);
        setPrivateInfo(null);
        setJwtToken('');
        setTwoFaPending(false);
        setAuthInitError(null);
        setAuthReady(true);
        return;
      }

      if (syncingUidRef.current === user.id) return;
      syncingUidRef.current = user.id;
      setAuthInitError(null);

      try {
        const meta = authMetaRef.current;
        const { profile: prof, privateInfo: priv } = await ensureUserProfile(user);
        if (!active) return;
        setProfile(prof);
        setPrivateInfo(priv);
        if (priv.twoFactorEnabled && priv.twoFactorSecret) {
          setTwoFaPending(true);
        }
        detectDeviceString();
        void recordLoginHistory(user.id, user.email || '', meta.method, 'success');
        void apiClient
          .issueJwt(user.id, prof.role, meta.rememberMe, meta.sessionTimeoutMinutes)
          .then((res) => setJwtToken(res.token))
          .catch(() => {});
        await loadWorkspaceData(user, prof);
      } catch (err: unknown) {
        console.error('Failed to initialize workspace:', err);
        syncingUidRef.current = null;
        const msg = err instanceof Error ? err.message : 'Unable to load user profile from Supabase.';
        setAuthInitError(msg);
        showToast(msg);
      } finally {
        if (active) setAuthReady(true);
      }
    };

    void supabase.auth.getSession().then(({ data }) => {
      void syncUser(data.session?.user ?? null);
    });

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        syncingUidRef.current = null;
      }
      const nextUser = session?.user ?? null;
      setTimeout(() => {
        if (active) void syncUser(nextUser);
      }, 0);
    });

    const refreshSession = () => {
      void supabase.auth.getSession().then(({ data }) => {
        if (active) void syncUser(data.session?.user ?? null);
      });
    };

    window.addEventListener('focus', refreshSession);
    window.addEventListener('storage', refreshSession);

    return () => {
      active = false;
      window.removeEventListener('focus', refreshSession);
      window.removeEventListener('storage', refreshSession);
      authSub.subscription.unsubscribe();
    };
  }, [loadWorkspaceData, showToast]);

  // Real-time Elections subscription when signed in
  useEffect(() => {
    if (!authReady || !authUser || !isSupabaseConfigured) {
      setElections([]);
      return;
    }
    return subscribeToElections((items) => {
      setElections(items);
    });
  }, [authReady, authUser]);

  // Keep candidate count synced across elections + local mutations
  useEffect(() => {
    const syncCount = () => {
      if (!elections.length) {
        setCandidatesCount(0);
        return;
      }
      Promise.all(elections.map((e) => fetchElectionPositionsAndCandidates(e.id)))
        .then((res) => setCandidatesCount(res.reduce((acc, r) => acc + r.candidates.length, 0)))
        .catch(() => {});
    };
    syncCount();
    return onElectionDetailsChanged('*', syncCount);
  }, [elections]);

  // Session Timeout idle watcher
  useEffect(() => {
    if (!authUser) return;
    const timeoutMins = settings.sessionTimeoutMinutes || authMeta.sessionTimeoutMinutes || 30;
    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('mousemove', bump);
    window.addEventListener('keydown', bump);
    window.addEventListener('click', bump);

    const interval = setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs > timeoutMins * 60 * 1000) {
        void logOut();
        showToast('Session timed out due to inactivity.');
      }
    }, 30000);

    return () => {
      window.removeEventListener('mousemove', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('click', bump);
      clearInterval(interval);
    };
  }, [authUser, settings.sessionTimeoutMinutes, authMeta.sessionTimeoutMinutes, showToast]);

  const handleRefresh = useCallback(async () => {
    if (!authUser || !profile) return;
    await loadWorkspaceData(authUser, profile);
  }, [authUser, profile, loadWorkspaceData]);

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await seedSampleCivicData();
      await handleRefresh();
      showToast('Sample Barangay, SK, and Cooperative elections loaded.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to initialize sample data.');
    } finally {
      setSeeding(false);
    }
  };

  const handleNavigate = (tab: string, electionId?: string) => {
    setActiveTab(tab);
    if (electionId) setFocusElectionId(electionId);
    setMobileMenuOpen(false);
    setGlobalQuery('');
  };

  const globalResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    const out: { label: string; kind: string; tab: string; id?: string }[] = [];
    organizations
      .filter((o) => o.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((o) => out.push({ label: o.name, kind: 'Organization', tab: 'organizations' }));
    elections
      .filter((e) => e.title.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((e) => out.push({ label: e.title, kind: 'Election', tab: isAdminUrl ? 'elections' : 'voting', id: e.id }));
    voters
      .filter((v) => `${v.fullName} ${v.voterNumber}`.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((v) => out.push({ label: `${v.fullName} (${v.voterNumber})`, kind: 'Voter', tab: 'voters' }));
    return out;
  }, [globalQuery, organizations, elections, voters, isAdminUrl]);

  const t = TRANSLATIONS[lang];
  const unreadCount = notifications.filter((n) => !n.read).length;

  // Separate Voter Portal (/) navigation vs Admin Portal (/admin) navigation
  const navItems = isAdminUrl
    ? [
        { id: 'dashboard', label: t.nav.dashboard, icon: Home, show: isStaff },
        { id: 'elections', label: t.nav.elections, icon: Vote, show: isStaff },
        { id: 'organizations', label: t.nav.organizations, icon: Building2, show: isStaff },
        { id: 'voters', label: t.nav.voters, icon: UserCheck, show: isStaff },
        { id: 'results', label: t.nav.results, icon: BarChart3, show: isStaff },
        { id: 'reports', label: t.nav.reports, icon: FileText, show: isStaff },
        { id: 'hub', label: t.nav.hub, icon: Newspaper, show: isStaff },
        { id: 'users', label: t.nav.users, icon: Users, show: isStaff },
        { id: 'security', label: t.nav.security, icon: Shield, show: isStaff },
        { id: 'settings', label: t.nav.settings, icon: Settings, show: isStaff },
      ].filter((item) => item.show)
    : [
        { id: 'dashboard', label: t.nav.dashboard, icon: Home, show: true },
        { id: 'organizations', label: t.nav.organizations, icon: Building2, show: true },
        { id: 'voting', label: t.nav.voting, icon: CheckSquare, show: true },
        { id: 'results', label: t.nav.results, icon: BarChart3, show: true },
        { id: 'hub', label: t.nav.hub, icon: Newspaper, show: true },
        { id: 'voters', label: 'My Voter ID', icon: UserCheck, show: true },
        { id: 'security', label: t.nav.security, icon: Shield, show: true },
        { id: 'profile', label: t.nav.profile, icon: Settings, show: true },
      ].filter((item) => item.show);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F7FB] dark:bg-[#091120] text-sm text-slate-500">
        Initializing CivicBallot secure environment…
      </div>
    );
  }

  if (authUser && authInitError && (!profile || !privateInfo)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F7FB] dark:bg-[#091120] p-6">
        <div className="w-full max-w-md bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-7 space-y-4 text-center">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Account Profile Sync Error</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{authInitError}</p>
          {authInitError.toLowerCase().includes('permission denied') && (
            <div className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 rounded-xl p-3 text-left space-y-2 leading-relaxed">
              <p>
                In <strong>Supabase Dashboard → SQL Editor → New query</strong>, paste and click <strong>Run</strong>:
              </p>
              <pre className="p-2 rounded bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 font-mono text-[11px] overflow-x-auto select-all whitespace-pre-wrap">
{`GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;`}
              </pre>
              <p>Then click <strong>Retry Connection</strong> below.</p>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-medium"
            >
              Retry Connection
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthInitError(null);
                void logOut();
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!authUser || !profile || !privateInfo) {
    return (
      <>
        <AuthPortal
          portalMode={isAdminUrl ? 'admin' : 'voter'}
          onNavigatePath={navigatePath}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onAuthenticated={(meta) => setAuthMeta(meta)}
        />
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium no-print">
            {toast}
          </div>
        )}
        <OfflineIndicator />
      </>
    );
  }

  // Enforce RBAC on /admin URL
  if (isAdminUrl && !isStaff) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-red-600 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Admin Access Restricted</h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Your account (<strong>{privateInfo.email}</strong>) currently has the{' '}
            <strong className="capitalize">{profile.role.replace('_', ' ')}</strong> role. Only authorized administrators can open{' '}
            <code className="font-mono">/admin</code>.
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => navigatePath('/')}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
            >
              Open Voter Portal (/)
            </button>
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (twoFaPending && privateInfo.twoFactorSecret) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Two-Factor Authentication</h2>
          <p className="text-xs text-slate-500">
            Enter the 6-digit verification code from your authenticator app to continue.
          </p>
          {twoFaError && <p className="text-xs text-red-600">{twoFaError}</p>}
          <input
            type="text"
            value={twoFaCodeInput}
            onChange={(e) => setTwoFaCodeInput(e.target.value)}
            placeholder="000000"
            className="w-full px-3 py-2 text-center font-mono text-lg tracking-widest rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void logOut()}
              className="flex-1 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Sign Out
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await apiClient.verify2fa(privateInfo.twoFactorSecret!, twoFaCodeInput);
                if (res.valid) {
                  setTwoFaPending(false);
                  setTwoFaError('');
                } else {
                  setTwoFaError('Invalid verification code.');
                }
              }}
              className="flex-1 py-2 text-sm rounded-lg bg-blue-700 text-white font-medium"
            >
              Verify
            </button>
          </div>
        </div>
      </div>
    );
  }

  const effectiveUsersCount = dashboardKpis ? Math.max(dashboardKpis.totalUsers, users.length) : users.length;
  const effectiveOrgsCount = dashboardKpis ? Math.max(dashboardKpis.totalOrganizations, organizations.length) : organizations.length;
  const effectiveCandidatesCount = dashboardKpis ? Math.max(dashboardKpis.totalCandidates, candidatesCount) : candidatesCount;

  return (
    <div className="min-h-screen flex cb-canvas-bg text-slate-900 dark:text-slate-100">
      {/* Desktop Electoral Sapphire Navy Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-[#163056] bg-gradient-to-b from-[#08172E] to-[#0E2447] dark:from-[#060E1F] dark:to-[#0A162D] text-slate-100 shrink-0 shadow-lg">
        <div className="h-1 bg-gradient-to-r from-[#1D4ED8] via-[#0284C7] to-[#D97706] shrink-0" />
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <Vote className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <span className="text-base font-bold tracking-tight font-display text-white whitespace-nowrap block leading-none">
                {settings.siteName || t.appName}
              </span>
              <span className="text-[11px] text-blue-200/75 block mt-0.5 whitespace-nowrap">
                {isAdminUrl ? 'Admin Console' : 'Voter Portal'}
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1D4ED8] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-300' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          {isStaff && (
            <button
              type="button"
              onClick={() => navigatePath(isAdminUrl ? '/' : '/admin')}
              className="w-full py-2 px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-blue-100 transition-colors whitespace-nowrap"
            >
              {isAdminUrl ? 'Switch to Voter Portal (/)' : 'Open Admin Portal (/admin)'}
            </button>
          )}
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => handleNavigate('profile')}
            className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left transition-colors"
          >
            <img
              src={profile.avatarUrl || '/src/assets/images/candidate_portrait_2_1796859491165.jpg'}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{profile.displayName}</p>
              <p className="text-xs text-blue-200/75 truncate capitalize">{profile.role.replace('_', ' ')}</p>
            </div>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-gradient-to-b from-[#08172E] to-[#0E2447] dark:from-[#060E1F] dark:to-[#0A162D] text-slate-100 h-full flex flex-col z-10 border-r border-[#163056]">
            <div className="h-1 bg-gradient-to-r from-[#1D4ED8] via-[#0284C7] to-[#D97706] shrink-0" />
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
              <span className="text-base font-bold font-display text-white whitespace-nowrap">
                {settings.siteName || t.appName} {isAdminUrl ? '· Admin' : ''}
              </span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-300 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                      active
                        ? 'bg-[#1D4ED8] text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-2">
              {isStaff && (
                <button
                  type="button"
                  onClick={() => navigatePath(isAdminUrl ? '/' : '/admin')}
                  className="w-full py-2 px-3 rounded-xl border border-white/15 bg-white/5 text-xs font-medium text-blue-100"
                >
                  {isAdminUrl ? 'Switch to Voter Portal (/)' : 'Open Admin Portal (/admin)'}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleNavigate('profile')}
                className="w-full text-left text-sm font-medium text-slate-200 py-2"
              >
                {t.nav.profile} ({profile.displayName})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 bg-white/95 dark:bg-[#0D172B]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
              {settings.siteName} {isAdminUrl ? '· Admin' : '· Voter'} /{' '}
              <strong className="text-slate-900 dark:text-white font-semibold">
                {navItems.find((n) => n.id === activeTab)?.label || t.nav.profile}
              </strong>
            </span>
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md hidden md:block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder={t.labels.searchPlaceholder}
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F5F7FB] dark:bg-[#091120] focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-700"
            />
            {globalResults.length > 0 && (
              <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg divide-y divide-slate-100 dark:divide-slate-800 z-50">
                {globalResults.map((res, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleNavigate(res.tab, res.id)}
                    className="w-full px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between text-xs"
                  >
                    <span className="font-medium text-slate-900 dark:text-white truncate">{res.label}</span>
                    <span className="text-slate-400 shrink-0 ml-2">{res.kind}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <RefreshButton
              compact
              label="Refresh workspace"
              onRefresh={async () => {
                await handleRefresh();
                showToast('Workspace refreshed.');
              }}
            />
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as LanguageCode)}
              className="px-2.5 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E]"
            >
              <option value="en">EN</option>
              <option value="ceb">Cebuano</option>
              <option value="fil">Filipino</option>
            </select>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 relative hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#1D4ED8] text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-3 space-y-2 z-50">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-semibold">Notifications</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications.</p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            if (!n.read) {
                              await markNotificationRead(n.id);
                              await handleRefresh();
                            }
                          }}
                          className="w-full text-left py-2 px-1 hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded"
                        >
                          <p className={`text-xs ${n.read ? 'text-slate-500' : 'font-semibold text-slate-900 dark:text-white'}`}>
                            {n.title}
                          </p>
                          <p className="text-xs text-slate-400 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[#0B1E3B]" />}
            </button>

            <button
              type="button"
              onClick={() => void logOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1E3B] hover:bg-[#122B52] dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-medium whitespace-nowrap transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.actions.signOut}</span>
            </button>
          </div>
        </header>

        {settings.maintenanceMode && (
          <div className="bg-amber-600 text-white px-6 py-2 text-xs font-medium text-center">
            {t.labels.maintenanceBanner}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <div key={`${portalPath}-${activeTab}`} className="cb-view-enter">
          {activeTab === 'dashboard' && (
            <DashboardView
              lang={lang}
              isStaff={isAdminUrl && isStaff}
              currentUid={authUser.id}
              users={users.length > 0 ? users : Array.from({ length: effectiveUsersCount }, (_, i) => ({ id: String(i), uid: String(i), displayName: '', role: 'voter', status: 'active' }))}
              organizations={organizations.length > 0 ? organizations : Array.from({ length: effectiveOrgsCount }, (_, i) => ({ id: String(i), name: '', type: 'Association', status: 'active', createdBy: '' }))}
              elections={elections}
              organizationActivities={organizationActivities}
              organizationMembers={organizationMembers}
              candidatesCount={effectiveCandidatesCount}
              voters={voters}
              debates={debates}
              notifications={notifications}
              auditLogs={auditLogs}
              onNavigate={handleNavigate}
              onSeedSample={handleSeedSample}
              seeding={seeding}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {activeTab === 'organizations' && (
            <OrganizationsView
              organizations={organizations}
              elections={elections}
              voters={voters}
              organizationMembers={organizationMembers}
              organizationActivities={organizationActivities}
              organizationActivityVotes={organizationActivityVotes}
              schemaNeedsSql={orgSchemaNeedsSql}
              currentUid={authUser.id}
              currentUserName={profile.displayName}
              currentUserOrgId={profile.organizationId}
              isStaff={isAdminUrl && isStaff}
              isSuperAdmin={isAdminUrl && isSuperAdmin}
              onNavigate={handleNavigate}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {activeTab === 'elections' && isAdminUrl && (
            <ElectionsAdminView
              elections={elections}
              organizations={organizations}
              isStaff={isStaff}
              onRefresh={handleRefresh}
              onNavigate={handleNavigate}
              onNotify={showToast}
            />
          )}
          {activeTab === 'voting' && (
            <OnlineVotingView
              lang={lang}
              uid={authUser.id}
              currentUserName={profile.displayName}
              currentOrgId={profile.organizationId}
              elections={elections}
              organizations={organizations}
              voters={voters}
              initialElectionId={focusElectionId}
              maintenanceMode={settings.maintenanceMode}
              isStaff={isStaff}
              onNavigate={handleNavigate}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {activeTab === 'results' && (
            <ResultsAnalyticsView
              lang={lang}
              elections={elections}
              voters={voters}
              initialElectionId={focusElectionId}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {(activeTab === 'voters' || activeTab === 'users') && (
            <VotersAndUsersView
              mode={activeTab === 'users' && isAdminUrl ? 'users' : 'voters'}
              voters={voters}
              users={users}
              organizations={organizations}
              elections={elections}
              isStaff={isAdminUrl && isStaff}
              isSuperAdmin={isAdminUrl && isSuperAdmin}
              currentUid={authUser.id}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {(activeTab === 'reports' || activeTab === 'hub') && (
            <ReportsHubView
              mode={activeTab === 'reports' && isAdminUrl ? 'reports' : 'hub'}
              organizations={organizations}
              elections={elections}
              voters={voters}
              auditLogs={auditLogs}
              debates={debates}
              announcements={announcements}
              isStaff={isAdminUrl && isStaff}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          {(activeTab === 'security' || activeTab === 'settings' || activeTab === 'profile') && (
            <SecuritySettingsProfileView
              mode={activeTab === 'settings' && !isAdminUrl ? 'profile' : (activeTab as 'security' | 'settings' | 'profile')}
              profile={profile}
              privateInfo={privateInfo}
              isSuperAdmin={isAdminUrl && isSuperAdmin}
              isStaff={isAdminUrl && isStaff}
              auditLogs={auditLogs}
              loginHistory={loginHistory}
              settings={settings}
              organizations={organizations}
              elections={elections}
              voters={voters}
              jwtToken={jwtToken}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onUpdateSettings={async (next) => {
                await saveSystemSettings(next);
                setSettings(next);
                showToast('System settings updated.');
              }}
              onRefresh={handleRefresh}
              onNotify={showToast}
            />
          )}
          </div>
        </main>
      </div>

      {toast && (
        <div className="cb-toast-in fixed bottom-5 right-5 z-50 bg-[#0B1E3B] dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium no-print">
          {toast}
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
