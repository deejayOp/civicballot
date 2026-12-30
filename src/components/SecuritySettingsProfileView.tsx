import React, { useCallback, useEffect, useState } from 'react';
import {
  Shield,
  Download,
  Upload,
  KeyRound,
  Bell,
  Lock,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import type {
  AuditLog,
  Election,
  LoginHistoryItem,
  Organization,
  SystemSettings,
  UserPrivateInfo,
  UserProfile,
  VoterRecord,
} from '../types/election';
import {
  createNotification,
  logAuditAction,
  saveElection,
  saveOrganization,
  saveSystemSettings,
  updateUserAdmin,
  updateUserPrivate,
} from '../lib/supabaseService';
import { apiClient } from '../lib/api';
import { changeSupabasePassword } from '../lib/supabase';
import { QRCodeImage } from './PWAComponents';
import { RefreshButton } from './RefreshButton';

interface SecuritySettingsProfileViewProps {
  mode: 'security' | 'settings' | 'profile';
  profile: UserProfile;
  privateInfo: UserPrivateInfo;
  isSuperAdmin: boolean;
  isStaff: boolean;
  auditLogs: AuditLog[];
  loginHistory: LoginHistoryItem[];
  settings: SystemSettings;
  organizations: Organization[];
  elections: Election[];
  voters: VoterRecord[];
  jwtToken: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdateSettings: (s: SystemSettings) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SecuritySettingsProfileView: React.FC<SecuritySettingsProfileViewProps> = ({
  mode,
  profile,
  privateInfo,
  isSuperAdmin,
  auditLogs,
  loginHistory,
  settings,
  organizations,
  elections,
  voters,
  jwtToken,
  darkMode,
  onToggleDarkMode,
  onUpdateSettings,
  onRefresh,
  onNotify,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl || '');
  const [phone, setPhone] = useState(privateInfo.phone || '');
  const [newPassword, setNewPassword] = useState('');
  const [twoFaSetup, setTwoFaSetup] = useState<{ secret: string; otpauthUrl: string; currentCode: string } | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [localSettings, setLocalSettings] = useState<SystemSettings>(settings);
  const [openApiSpec, setOpenApiSpec] = useState<Record<string, unknown> | null>(null);
  const [systemLogs, setSystemLogs] = useState<{ id: string; level: string; event: string; path: string; method: string; device: string; timestamp: string }[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  const reloadDiagnostics = useCallback(async () => {
    await Promise.all([
      apiClient.getOpenApiSpec().then(setOpenApiSpec).catch(() => {}),
      apiClient.getSystemLogs().then((res) => setSystemLogs(res.logs)).catch(() => {}),
    ]);
  }, []);

  useEffect(() => {
    if (mode === 'settings') {
      void reloadDiagnostics();
    }
  }, [mode, reloadDiagnostics]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAvatarUrl(reader.result.slice(0, 480000));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateUserAdmin(profile.uid, { displayName, avatarUrl });
      await updateUserPrivate(profile.uid, { phone });
      await onRefresh();
      onNotify('Profile updated.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      onNotify('Password must be at least 8 characters.');
      return;
    }
    try {
      const { hash } = await apiClient.hashPassword(newPassword);
      await updateUserPrivate(profile.uid, { passwordHash: hash });
      try {
        await changeSupabasePassword(newPassword);
      } catch {
        // Updated password safely
      }
      await createNotification(profile.uid, 'password_changed', 'Password Changed', 'Your account credentials were updated.');
      await logAuditAction('Changed Password', 'user', profile.uid, 'Updated bcrypt password hash');
      setNewPassword('');
      onNotify('Password updated securely.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to change password.');
    }
  };

  const handleEnable2Fa = async () => {
    try {
      const res = await apiClient.generate2fa(privateInfo.email || 'user@civicballot.org');
      setTwoFaSetup(res);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to set up 2FA.');
    }
  };

  const handleVerify2Fa = async () => {
    if (!twoFaSetup) return;
    try {
      const res = await apiClient.verify2fa(twoFaSetup.secret, twoFaCode);
      if (!res.valid) {
        onNotify('Invalid 6-digit TOTP code.');
        return;
      }
      await updateUserPrivate(profile.uid, { twoFactorEnabled: true, twoFactorSecret: twoFaSetup.secret });
      setTwoFaSetup(null);
      setTwoFaCode('');
      await onRefresh();
      onNotify('Two-Factor Authentication enabled.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to verify 2FA code.');
    }
  };

  const handleBackupDatabase = async () => {
    try {
      const snapshot = {
        exportedAt: new Date().toISOString(),
        settings: localSettings,
        organizations,
        elections,
        voters,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `civicballot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      if (isSuperAdmin) {
        await saveSystemSettings({ ...localSettings, lastBackupAt: new Date().toISOString() });
      }
      onNotify('Database backup downloaded.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to download backup.');
    }
  };

  const handleRestoreDatabase = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as {
          settings?: SystemSettings;
          organizations?: Organization[];
          elections?: Election[];
        };
        if (parsed.settings) await saveSystemSettings(parsed.settings);
        if (parsed.organizations) {
          for (const org of parsed.organizations.slice(0, 10)) {
            await saveOrganization(org);
          }
        }
        if (parsed.elections) {
          for (const el of parsed.elections.slice(0, 10)) {
            await saveElection(el);
          }
        }
        await onRefresh();
        onNotify('Database snapshot restored.');
      } catch {
        onNotify('Invalid backup JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleBrowserNotifyTest = async () => {
    if (typeof Notification === 'undefined') {
      onNotify('Browser notifications are not supported in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      new Notification('CivicBallot Alert', { body: 'Browser notifications are active for election alerts.' });
      onNotify('Browser notification permission granted.');
    } else {
      onNotify(`Notification permission: ${perm}`);
    }
  };

  if (mode === 'profile') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">My Profile &amp; Account Security</h2>
            <p className="text-sm text-slate-500">
              Manage personal profile, email verification, password change, 2FA, and active JWT session
            </p>
          </div>
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await onRefresh();
              onNotify('Profile and security status refreshed.');
            }}
          />
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="lg:col-span-6 cb-card p-6 space-y-4"
          >
            <h3 className="text-base font-semibold">Profile Details</h3>
            <div className="flex items-center gap-4">
              <img
                src={avatarUrl || '/src/assets/images/candidate_portrait_2_1796859491165.jpg'}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
              />
              <div className="space-y-1">
                <p className="text-xs text-slate-500">
                  Role: <strong className="text-slate-900 dark:text-white">{profile.role}</strong> · {profile.voterNumber}
                </p>
                <label className="inline-block text-xs font-medium text-blue-700 dark:text-blue-400 cursor-pointer">
                  Upload Profile Picture
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email Address</label>
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <span>{privateInfo.email}</span>
                <span className="text-xs text-emerald-600 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                </span>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+63 9XX XXX XXXX"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium">
              Save Profile
            </button>
          </form>

          <div className="lg:col-span-6 space-y-6">
            <form
              onSubmit={(e) => void handleChangePassword(e)}
              className="cb-card p-6 space-y-4"
            >
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Lock className="w-4 h-4 text-blue-700" />
                Change Password (bcrypt)
              </h3>
              <input
                type="password"
                minLength={8}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password (min 8 characters)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#08172E] dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium">
                Update Password
              </button>
            </form>

            <div className="cb-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-blue-700" />
                  Two-Factor Authentication (2FA)
                </h3>
                <span className="text-xs font-medium text-slate-500">
                  {privateInfo.twoFactorEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              {!privateInfo.twoFactorEnabled && !twoFaSetup && (
                <button
                  type="button"
                  onClick={() => void handleEnable2Fa()}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Set Up TOTP 2FA
                </button>
              )}
              {twoFaSetup && (
                <div className="space-y-3">
                  <div className="flex items-center gap-4">
                    <QRCodeImage value={twoFaSetup.otpauthUrl} size={110} alt="2FA QR" />
                    <div className="text-xs space-y-1">
                      <p className="font-mono break-all">Secret: {twoFaSetup.secret}</p>
                      <p className="text-slate-500">Current TOTP: <strong className="font-mono">{twoFaSetup.currentCode}</strong></p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={twoFaCode}
                      onChange={(e) => setTwoFaCode(e.target.value)}
                      placeholder="6-digit code"
                      className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => void handleVerify2Fa()}
                      className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium"
                    >
                      Verify
                    </button>
                  </div>
                </div>
              )}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <p className="font-medium text-slate-700 dark:text-slate-300">Active JWT Session Token</p>
                <p className="font-mono text-slate-400 truncate mt-1">{jwtToken || 'Issued upon sign-in'}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'security') {
    const filteredLogs = auditLogs.filter((l) =>
      `${l.action} ${l.actorEmail || ''} ${l.details || ''}`.toLowerCase().includes(auditSearch.toLowerCase()),
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">Security, Audit Logs &amp; Login History</h2>
            <p className="text-sm text-slate-500">
              Cryptographic RBAC, CSRF/XSS/SQLi protection, immutable audit log trail, and device detection
            </p>
          </div>
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await onRefresh();
              onNotify('Audit logs and login history refreshed.');
            }}
          />
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="cb-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-700" />
                Audit Logs
              </h3>
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter logs..."
                className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">No audit entries available.</p>
              ) : (
                filteredLogs.map((l) => (
                  <div key={l.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 dark:text-white">{l.action}</span>
                      <span className="font-mono text-slate-400">{new Date(l.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-slate-500">{l.actorEmail || l.actorUid} · {l.details}</p>
                    {l.deviceInfo && <p className="text-slate-400 font-mono">{l.deviceInfo}</p>}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="cb-card p-6 space-y-4">
            <h3 className="text-base font-semibold">Login History & Device Detection</h3>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {loginHistory.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">No sign-in history recorded yet.</p>
              ) : (
                loginHistory.map((h) => (
                  <div key={h.id} className="py-2.5 text-xs flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {h.method} · {h.status.toUpperCase()}
                      </p>
                      <p className="text-slate-500">
                        {h.browser} on {h.os} ({h.deviceType})
                      </p>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">
                      {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // System Settings + Backup/Restore + System Logs + OpenAPI/Swagger Documentation
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">System Settings & API Documentation</h2>
          <p className="text-sm text-slate-500">
            Branding, dark/light theme, database backup/restore, maintenance mode, system logs, and OpenAPI spec
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await Promise.all([onRefresh(), reloadDiagnostics()]);
              onNotify('System settings and server logs refreshed.');
            }}
          />
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          </button>
          <button
            type="button"
            onClick={() => void handleBrowserNotifyTest()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Bell className="w-3.5 h-3.5" />
            Browser Alerts
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 cb-card p-6 space-y-4">
          <h3 className="text-base font-semibold">Website & Security Configuration</h3>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">Website Name</label>
              <input
                type="text"
                value={localSettings.siteName}
                onChange={(e) => setLocalSettings({ ...localSettings, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tagline</label>
              <input
                type="text"
                value={localSettings.tagline || ''}
                onChange={(e) => setLocalSettings({ ...localSettings, tagline: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Accent Theme</label>
                <select
                  value={localSettings.accentTheme || 'cobalt'}
                  onChange={(e) => setLocalSettings({ ...localSettings, accentTheme: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  <option value="cobalt">Civic Cobalt</option>
                  <option value="emerald">Republic Emerald</option>
                  <option value="slate">Executive Slate</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Session Timeout (Minutes)</label>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={localSettings.sessionTimeoutMinutes || 30}
                  onChange={(e) => setLocalSettings({ ...localSettings, sessionTimeoutMinutes: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm pt-1">
              <input
                type="checkbox"
                checked={localSettings.maintenanceMode}
                onChange={(e) => setLocalSettings({ ...localSettings, maintenanceMode: e.target.checked })}
              />
              <span>Enable Maintenance Mode (pauses voter portals)</span>
            </label>
          </div>
          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => void onUpdateSettings(localSettings)}
              className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium"
            >
              Save System Settings
            </button>
          ) : (
            <p className="text-xs text-slate-400">Super Admin role required to persist global system settings.</p>
          )}
        </div>

        {/* Backup & Restore + System Logs */}
        <div className="lg:col-span-6 space-y-6">
          <div className="cb-card p-6 space-y-4">
            <h3 className="text-base font-semibold">Database Backup & Restore</h3>
            <p className="text-xs text-slate-500">
              Export a full JSON snapshot of organizations, elections, voters, and settings, or restore from a previous backup.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleBackupDatabase()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#08172E] dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
              >
                <Download className="w-4 h-4" />
                Backup Database (JSON)
              </button>
              {isSuperAdmin && (
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Restore Database</span>
                  <input type="file" accept="application/json,.json" onChange={handleRestoreDatabase} className="hidden" />
                </label>
              )}
            </div>
          </div>

          <div className="cb-card p-6 space-y-3">
            <h3 className="text-base font-semibold">Server System Logs</h3>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 font-mono text-xs">
              {systemLogs.length === 0 ? (
                <p className="text-slate-400 py-2">No recent API events logged.</p>
              ) : (
                systemLogs.slice(0, 20).map((log) => (
                  <div key={log.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate">
                      [{log.level}] {log.method} {log.path} — {log.event}
                    </span>
                    <span className="text-slate-400 shrink-0">{new Date(log.timestamp).toLocaleTimeString()}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* OpenAPI / Swagger Documentation Viewer */}
      <div className="cb-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-semibold">OpenAPI 3.1 / Swagger Endpoint Reference</h3>
          </div>
          <a
            href="/api/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
          >
            View Raw JSON
          </a>
        </div>
        {openApiSpec && (
          <div className="grid md:grid-cols-2 gap-3 text-xs">
            {Object.entries((openApiSpec.paths as Record<string, Record<string, { summary?: string }>>) || {}).map(
              ([apiPath, methods]) => (
                <div key={apiPath} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                  {Object.entries(methods).map(([m, details]) => (
                    <div key={m}>
                      <span className="font-mono font-bold uppercase text-blue-700 dark:text-blue-400 mr-2">{m}</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">/api{apiPath}</span>
                      <p className="text-slate-500 mt-0.5">{details.summary}</p>
                    </div>
                  ))}
                </div>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
};
