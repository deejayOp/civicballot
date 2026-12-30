import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Download,
  Upload,
  QrCode,
  Check,
  X,
  Ban,
  ArrowUpDown,
  UserCheck,
  Eye,
  Clock,
  Trash2,
} from 'lucide-react';
import type {
  Election,
  Organization,
  OrgType,
  UserProfile,
  UserRole,
  VoterApprovalStatus,
  VoterRecord,
} from '../types/election';
import {
  createNotification,
  generateVoterNumber,
  removeVoter,
  saveOrganization,
  saveVoter,
  updateUserAdmin,
} from '../lib/supabaseService';
import { exportVotersCsv, parseVoterCsv } from '../lib/exportReports';
import { QRCodeImage } from './PWAComponents';
import { RefreshButton } from './RefreshButton';

interface VotersAndUsersViewProps {
  mode: 'voters' | 'users';
  voters: VoterRecord[];
  users: UserProfile[];
  organizations: Organization[];
  elections: Election[];
  isStaff: boolean;
  isSuperAdmin: boolean;
  currentUid: string;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const QUICK_CIVIC_SCOPES = [
  'SK',
  'Capitan',
  'Mayor',
  'Vice Mayor',
  'Councilor',
  'President',
  'Vice President',
  'Secretary',
  'Treasurer',
  'Auditor',
];

const QUICK_ORG_PRESETS: { key: string; name: string; type: OrgType }[] = [
  { key: 'preset_barangay', name: 'Barangay Council (Capitan)', type: 'Barangay' },
  { key: 'preset_sk', name: 'Sangguniang Kabataan (SK)', type: 'SK' },
  { key: 'preset_mayor', name: 'Municipal / City Mayor Office', type: 'Association' },
];

export const VotersAndUsersView: React.FC<VotersAndUsersViewProps> = ({
  mode,
  voters,
  users,
  organizations,
  elections,
  isStaff,
  isSuperAdmin,
  currentUid,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [orgFilter, setOrgFilter] = useState('all');
  const [sortAsc, setSortAsc] = useState(true);
  const [registerModal, setRegisterModal] = useState(false);

  // Register Voter Modal State
  const [selectedUserId, setSelectedUserId] = useState<string>('manual');
  const [newVoterName, setNewVoterName] = useState('');
  const [newVoterOrg, setNewVoterOrg] = useState<string>('');
  const [selectedOrgIds, setSelectedOrgIds] = useState<string[]>([]);
  const [selectedElectionIds, setSelectedElectionIds] = useState<string[]>([]);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [customOrgName, setCustomOrgName] = useState('');
  const [customOrgType, setCustomOrgType] = useState<OrgType>('Barangay');
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [savingVoter, setSavingVoter] = useState(false);
  const [newVoterNumber, setNewVoterNumber] = useState(generateVoterNumber);

  const [qrVoter, setQrVoter] = useState<VoterRecord | null>(null);
  const [viewUser, setViewUser] = useState<UserProfile | null>(null);
  const [confirmDeleteVoter, setConfirmDeleteVoter] = useState<VoterRecord | null>(null);

  // Keep default organization/election synced as data loads
  useEffect(() => {
    if (organizations.length > 0 && !newVoterOrg) {
      setNewVoterOrg(organizations[0]!.id);
    }
  }, [organizations, newVoterOrg]);

  const openRegisterModal = () => {
    setSelectedUserId('manual');
    setNewVoterName('');
    setNewVoterNumber(generateVoterNumber());
    const firstOrgId = organizations[0]?.id || '';
    setNewVoterOrg(firstOrgId);
    setSelectedOrgIds(firstOrgId ? [firstOrgId] : []);
    setSelectedElectionIds(elections[0]?.id ? [elections[0].id] : []);
    setSelectedScopes([]);
    setCustomOrgName('');
    setRegisterModal(true);
  };

  // Registered user accounts (role === 'voter') who don't yet have a VoterRegistry entry
  const unlinkedRegisteredUsers = useMemo(() => {
    if (!isStaff) return [];
    const voterUserIds = new Set(voters.map((v) => v.userId));
    return users.filter((u) => !voterUserIds.has(u.uid) && u.role === 'voter');
  }, [users, voters, isStaff]);

  const pendingVotersCount = useMemo(
    () => voters.filter((v) => v.approvalStatus === 'pending').length + unlinkedRegisteredUsers.length,
    [voters, unlinkedRegisteredUsers],
  );

  const approvedVotersCount = useMemo(
    () => voters.filter((v) => v.approvalStatus === 'approved').length,
    [voters],
  );

  const filteredVoters = useMemo(() => {
    return voters
      .filter((v) => (statusFilter === 'all' ? true : v.approvalStatus === statusFilter))
      .filter((v) => (orgFilter === 'all' ? true : v.organizationId === orgFilter))
      .filter((v) =>
        `${v.fullName} ${v.voterNumber} ${v.qrToken || ''} ${v.electionId || ''}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      )
      .sort((a, b) => (sortAsc ? a.fullName.localeCompare(b.fullName) : b.fullName.localeCompare(a.fullName)));
  }, [voters, statusFilter, orgFilter, search, sortAsc]);

  const filteredUsers = useMemo(() => {
    return users
      .filter((u) => (statusFilter === 'all' ? true : u.role === statusFilter || u.status === statusFilter))
      .filter((u) =>
        `${u.displayName} ${u.role} ${u.voterNumber || ''}`.toLowerCase().includes(search.toLowerCase()),
      )
      .sort((a, b) => (sortAsc ? a.displayName.localeCompare(b.displayName) : b.displayName.localeCompare(a.displayName)));
  }, [users, statusFilter, search, sortAsc]);

  const toggleItem = (list: string[], value: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const handleSelectUserAccount = (uidValue: string) => {
    setSelectedUserId(uidValue);
    if (uidValue === 'manual') {
      setNewVoterName('');
      setNewVoterNumber(generateVoterNumber());
      return;
    }
    const found = users.find((u) => u.uid === uidValue);
    if (found) {
      setNewVoterName(found.displayName);
      setNewVoterNumber(found.voterNumber || generateVoterNumber());
    }
  };

  const handleQuickCreateOrganization = async () => {
    const trimmed = customOrgName.trim();
    if (trimmed.length < 2) {
      onNotify('Organization name must be at least 2 characters.');
      return;
    }
    setCreatingOrg(true);
    try {
      const id = await saveOrganization({
        name: trimmed,
        type: customOrgType,
        status: 'active',
        description: `${customOrgType} electoral body`,
      });
      setCustomOrgName('');
      await onRefresh();
      setNewVoterOrg(id);
      setSelectedOrgIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      onNotify(`Created organization "${trimmed}".`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to create organization.');
    } finally {
      setCreatingOrg(false);
    }
  };

  const resolveOrgLabel = (orgId: string) => {
    if (!orgId || orgId === 'pending_assignment') return 'Pending Assignment';
    if (orgId === 'org_default') return 'General Civic';
    return organizations.find((o) => o.id === orgId)?.name || orgId;
  };

  const resolveElectionOrScopeLabel = (v: VoterRecord) => {
    const elig = v.eligibilities || [];
    if (elig.length > 0) {
      const labels = Array.from(
        new Set(
          elig.map((item) => {
            const elTitle = item.electionId ? elections.find((e) => e.id === item.electionId)?.title : '';
            if (elTitle && item.scopeLabel && item.scopeLabel !== 'General') {
              return `${elTitle} (${item.scopeLabel})`;
            }
            return elTitle || item.scopeLabel;
          }),
        ),
      );
      return labels.join(' · ');
    }
    if (!v.electionId || v.electionId === 'pending_assignment') return 'General / Pending';
    if (v.electionId === 'elec_default' || v.electionId === 'all') return 'All Open Elections';
    if (v.electionId.startsWith('scope:')) {
      return v.electionId.replace('scope:', '').split(',').join(' · ');
    }
    return elections.find((e) => e.id === v.electionId)?.title || v.electionId;
  };

  const handleRegisterVoter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newVoterName.trim().length < 2) {
      onNotify('Voter full name must be at least 2 characters.');
      return;
    }
    setSavingVoter(true);
    try {
      // Combine primary org + checked multi-orgs
      const rawOrgSelections = Array.from(
        new Set([...selectedOrgIds, ...(newVoterOrg ? [newVoterOrg] : [])]),
      ).filter(Boolean);

      // Auto-create any selected preset organizations that don't exist yet (staff only)
      const resolvedOrgIds: string[] = [];
      for (const sel of rawOrgSelections) {
        const preset = QUICK_ORG_PRESETS.find((p) => p.key === sel);
        if (preset) {
          const existing = organizations.find(
            (o) => o.name.toLowerCase() === preset.name.toLowerCase() || o.type === preset.type,
          );
          if (existing) {
            resolvedOrgIds.push(existing.id);
          } else if (isStaff) {
            const createdOrgId = await saveOrganization({
              name: preset.name,
              type: preset.type,
              status: 'active',
              description: `Auto-created ${preset.type} electoral body`,
            });
            resolvedOrgIds.push(createdOrgId);
          } else {
            resolvedOrgIds.push(preset.key);
          }
        } else {
          resolvedOrgIds.push(sel);
        }
      }

      if (resolvedOrgIds.length === 0) {
        resolvedOrgIds.push(organizations[0]?.id || '');
      }

      // Build normalized 3NF M:N eligibility tuples (voter <-> election / organization / scope_label)
      const targetUserUid = selectedUserId !== 'manual' ? selectedUserId : undefined;
      const baseVoterNum = (newVoterNumber || generateVoterNumber()).trim();
      const scopesToAssign = selectedScopes.length > 0 ? selectedScopes : ['General'];
      const electionsToAssign = selectedElectionIds.length > 0 ? selectedElectionIds : [''];

      const eligibilityEntries: {
        electionId?: string | null;
        organizationId?: string | null;
        scopeLabel: string;
      }[] = [];

      for (const orgId of resolvedOrgIds) {
        const cleanOrgId = orgId && orgId !== 'pending_assignment' ? orgId : null;
        for (const elecId of electionsToAssign) {
          const cleanElecId = elecId && elecId !== 'pending_assignment' ? elecId : null;
          for (const scopeLabel of scopesToAssign) {
            eligibilityEntries.push({
              organizationId: cleanOrgId,
              electionId: cleanElecId,
              scopeLabel,
            });
          }
        }
      }

      const primaryOrg = resolvedOrgIds.find((id) => id && id !== 'pending_assignment') || undefined;

      await saveVoter({
        userId: targetUserUid,
        organizationId: primaryOrg,
        voterNumber: baseVoterNum.slice(0, 40),
        fullName: newVoterName.trim(),
        approvalStatus: isStaff ? 'approved' : 'pending',
        eligibilityEntries,
      });

      if (isStaff && selectedUserId !== 'manual') {
        await createNotification(
          selectedUserId,
          'registration_approved',
          'Voter Accreditation Approved',
          `You have been accredited (${baseVoterNum}) across ${eligibilityEntries.length} eligibility scope${eligibilityEntries.length > 1 ? 's' : ''}.`,
        );
      }

      setRegisterModal(false);
      setNewVoterName('');
      setNewVoterNumber(generateVoterNumber());
      await onRefresh();
      onNotify(
        eligibilityEntries.length > 1
          ? `Registered voter with ${eligibilityEntries.length} M:N eligibility scopes.`
          : 'Voter registered successfully.',
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to register voter.');
    } finally {
      setSavingVoter(false);
    }
  };

  const handleVoterStatus = async (v: VoterRecord, next: VoterApprovalStatus) => {
    try {
      await saveVoter({
        id: v.id,
        fullName: v.fullName,
        voterNumber: v.voterNumber,
        approvalStatus: next,
      });
      if (next === 'approved' && v.userId) {
        await createNotification(
          v.userId,
          'registration_approved',
          'Voter Registration Approved',
          `Voter ID ${v.voterNumber} is now accredited to vote.`,
        );
      }
      await onRefresh();
      onNotify(`Voter ${v.fullName} (${v.voterNumber}) marked ${next}.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update voter status.');
    }
  };

  const handleDeleteVoterConfirm = async () => {
    if (!confirmDeleteVoter) return;
    try {
      await removeVoter(confirmDeleteVoter.id);
      setConfirmDeleteVoter(null);
      await onRefresh();
      onNotify('Voter record removed.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete voter.');
    }
  };

  const handleApproveUnlinkedUser = async (u: UserProfile, status: VoterApprovalStatus) => {
    try {
      const voterNumber = u.voterNumber || generateVoterNumber();
      await saveVoter({
        userId: u.uid,
        organizationId: u.organizationId || organizations[0]?.id || undefined,
        voterNumber,
        fullName: u.displayName,
        approvalStatus: status,
        eligibilityEntries: elections[0]?.id
          ? [{ electionId: elections[0].id, organizationId: organizations[0]?.id || null, scopeLabel: 'General' }]
          : [],
      });
      if (status === 'approved') {
        await createNotification(
          u.uid,
          'registration_approved',
          'Voter Registration Approved',
          `Your registered account (${voterNumber}) has been approved by an administrator.`,
        );
      }
      await onRefresh();
      onNotify(`${u.displayName} marked ${status} in Voter Registry.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update registered user.');
    }
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const rows = parseVoterCsv(text).slice(0, 25);
        for (const row of rows) {
          await saveVoter({
            userId: currentUid,
            organizationId: organizations[0]?.id || 'pending_assignment',
            electionId: elections[0]?.id || 'pending_assignment',
            voterNumber: row.voterNumber || generateVoterNumber(),
            fullName: row.fullName,
            approvalStatus: 'approved',
          });
        }
        await onRefresh();
        onNotify(`Imported ${rows.length} voter records from CSV.`);
      } catch (err: unknown) {
        onNotify(err instanceof Error ? err.message : 'CSV import failed.');
      }
    };
    reader.readAsText(file);
  };

  if (mode === 'users') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">User Management &amp; Roles</h2>
            <p className="text-sm text-slate-500">
              Manage Super Admin, Organization Admin, Election Officer, and Voter accounts
            </p>
          </div>
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await onRefresh();
              onNotify('User accounts refreshed.');
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <option value="all">All Roles & Statuses</option>
            <option value="super_admin">Super Admin</option>
            <option value="org_admin">Organization Admin</option>
            <option value="election_officer">Election Officer</option>
            <option value="voter">Voter</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <button
            type="button"
            onClick={() => setSortAsc((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            {sortAsc ? 'A–Z' : 'Z–A'}
          </button>
        </div>

        <div className="cb-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="px-4 py-3 text-left font-medium">User</th>
                <th className="px-4 py-3 text-left font-medium">Voter Number</th>
                <th className="px-4 py-3 text-left font-medium">Role</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="h-12 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-medium text-slate-900 dark:text-white">{u.displayName}</td>
                  <td className="px-4 py-2 font-mono text-xs text-slate-500">{u.voterNumber || '—'}</td>
                  <td className="px-4 py-2">
                    {isSuperAdmin ? (
                      <select
                        value={u.role}
                        onChange={(e) =>
                          void updateUserAdmin(u.id, { role: e.target.value as UserRole })
                            .then(onRefresh)
                            .then(() => onNotify(`Updated role for ${u.displayName}`))
                            .catch((err: unknown) =>
                              onNotify(err instanceof Error ? err.message : 'Failed to update role.'),
                            )
                        }
                        className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="super_admin">Super Admin</option>
                        <option value="org_admin">Organization Admin</option>
                        <option value="election_officer">Election Officer</option>
                        <option value="voter">Voter</option>
                      </select>
                    ) : (
                      <span className="text-xs text-slate-600 dark:text-slate-300">{u.role}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    <span className={u.status === 'active' ? 'text-emerald-600 font-medium' : 'text-red-600 font-medium'}>
                      {u.status === 'active' ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setViewUser(u)}
                      className="p-1.5 rounded text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      title="View User Profile"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    {isStaff && u.uid !== currentUid && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateUserAdmin(u.id, {
                            status: u.status === 'active' ? 'inactive' : 'active',
                          })
                            .then(onRefresh)
                            .then(() => onNotify(`Updated status for ${u.displayName}`))
                            .catch((err: unknown) =>
                              onNotify(err instanceof Error ? err.message : 'Failed to update status.'),
                            )
                        }
                        className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700"
                      >
                        {u.status === 'active' ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {viewUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
            <div className="cb-card cb-modal-enter w-full max-w-md p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">User Profile</h3>
                <button type="button" onClick={() => setViewUser(null)} className="text-slate-400">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center gap-3">
                <img
                  src={viewUser.avatarUrl || '/src/assets/images/candidate_portrait_2_1796859491165.jpg'}
                  alt={viewUser.displayName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover border border-slate-200"
                />
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">{viewUser.displayName}</p>
                  <p className="text-xs text-slate-500">
                    Role: {viewUser.role} · {viewUser.status}
                  </p>
                  <p className="text-xs font-mono text-slate-400 mt-0.5">{viewUser.voterNumber}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Voters Registry Mode
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Voter Registry & QR IDs</h2>
          <p className="text-sm text-slate-500">
            Review self-registered voters, approve accreditations, assign multiple organizations/ballots, and issue QR Voter IDs
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await onRefresh();
              onNotify('Voter registry refreshed.');
            }}
          />
          <button
            type="button"
            onClick={() => exportVotersCsv(filteredVoters)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          {isStaff && (
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Import CSV</span>
              <input type="file" accept=".csv,text/csv" onChange={handleCsvImport} className="hidden" />
            </label>
          )}
          <button
            type="button"
            onClick={openRegisterModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Register Voter
          </button>
        </div>
      </div>

      {/* Quick Approval Summary Bar for Admin */}
      {isStaff && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
            className={`text-left p-4 rounded-xl border transition-colors ${
              statusFilter === 'pending'
                ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              Pending Voter Approval
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 mt-1">{pendingVotersCount}</p>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'approved' ? 'all' : 'approved')}
            className={`text-left p-4 rounded-xl border transition-colors ${
              statusFilter === 'approved'
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <p className="text-xs text-slate-500">Approved Accredited Voters</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-emerald-600 mt-1">{approvedVotersCount}</p>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <p className="text-xs text-slate-500">Total Registry Records</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {voters.length + unlinkedRegisteredUsers.length}
            </p>
          </button>
        </div>
      )}

      {/* Pending Self-Registered Voters & Unlinked Accounts Awaiting Admin Approval */}
      {isStaff && (voters.some((v) => v.approvalStatus === 'pending') || unlinkedRegisteredUsers.length > 0) && (
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Pending Voter Registrations Awaiting Your Approval ({pendingVotersCount})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Users who registered on the Voter Portal appear here immediately. Click Approve to activate their voting ballot access.
              </p>
            </div>
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-900/50 bg-white dark:bg-slate-900 rounded-lg border border-amber-200/60 dark:border-amber-900/60">
            {voters
              .filter((v) => v.approvalStatus === 'pending')
              .map((v) => (
                <div key={v.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{v.fullName}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {v.voterNumber} · {resolveOrgLabel(v.organizationId)} · Pending Approval
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleVoterStatus(v, 'approved')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleVoterStatus(v, 'rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-medium"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            {unlinkedRegisteredUsers.map((u) => (
              <div key={u.uid} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{u.displayName}</p>
                  <p className="text-xs font-mono text-slate-500">
                    {u.voterNumber || 'Pending ID'} · Registered Account ({u.status})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleApproveUnlinkedUser(u, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve Voter
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApproveUnlinkedUser(u, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-medium"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search voters by name, number, or scope..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          />
        </div>
        <select
          value={orgFilter}
          onChange={(e) => setOrgFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <option value="all">All Organizations</option>
          {organizations.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="disabled">Disabled</option>
        </select>
        <button
          type="button"
          onClick={() => setSortAsc((s) => !s)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          {sortAsc ? 'A–Z' : 'Z–A'}
        </button>
      </div>

      <div className="cb-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <th className="px-4 py-3 text-left font-medium">Voter Number</th>
              <th className="px-4 py-3 text-left font-medium">Full Name</th>
              <th className="px-4 py-3 text-left font-medium">Organization</th>
              <th className="px-4 py-3 text-left font-medium">Election / Ballot Scope</th>
              <th className="px-4 py-3 text-left font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredVoters.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                  No voter records match your filters yet.
                </td>
              </tr>
            ) : (
              filteredVoters.map((v) => (
                <tr key={v.id} className="h-12 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 font-mono text-xs text-slate-700 dark:text-slate-300">{v.voterNumber}</td>
                  <td className="px-4 py-2 font-medium text-slate-900 dark:text-white">{v.fullName}</td>
                  <td className="px-4 py-2 text-xs text-slate-500">{resolveOrgLabel(v.organizationId)}</td>
                  <td className="px-4 py-2 text-xs text-slate-500">{resolveElectionOrScopeLabel(v)}</td>
                  <td className="px-4 py-2 text-xs font-medium capitalize">
                    <span
                      className={
                        v.approvalStatus === 'approved'
                          ? 'text-emerald-600'
                          : v.approvalStatus === 'pending'
                            ? 'text-amber-600'
                            : 'text-red-600'
                      }
                    >
                      {v.approvalStatus}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right space-x-1 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setQrVoter(v)}
                      className="p-1.5 rounded text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      title="QR Code Voter ID"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                    {isStaff && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleVoterStatus(v, 'approved')}
                          className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50"
                          title="Approve Voter"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleVoterStatus(v, 'rejected')}
                          className="p-1.5 rounded text-amber-600 hover:bg-amber-50"
                          title="Reject Voter"
                        >
                          <X className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleVoterStatus(v, 'disabled')}
                          className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Disable Voter"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteVoter(v)}
                          className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="Delete Voter"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Register Voter Modal (Supports Select Organization + Multi-Org & Multi-Scope Batch Creation) */}
      {registerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <form
            onSubmit={(e) => void handleRegisterVoter(e)}
            className="cb-card cb-modal-enter w-full max-w-xl p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold flex items-center gap-2 text-slate-900 dark:text-white">
                <UserCheck className="w-5 h-5 text-blue-700" />
                Register Voter (Single or Multiple)
              </h3>
              <button type="button" onClick={() => setRegisterModal(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {isStaff && users.length > 0 && (
                <div>
                  <label className="block text-xs font-medium mb-1">Link Registered User Account (Optional)</label>
                  <select
                    value={selectedUserId}
                    onChange={(e) => handleSelectUserAccount(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  >
                    <option value="manual">Walk-in / Enter Voter Name Manually</option>
                    {users.map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName} ({u.role} · {u.voterNumber || 'No ID'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Voter Number</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newVoterNumber}
                      onChange={(e) => setNewVoterNumber(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => setNewVoterNumber(generateVoterNumber())}
                      className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                    >
                      Generate
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={newVoterName}
                    onChange={(e) => setNewVoterName(e.target.value)}
                    placeholder="Juan Dela Cruz"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Primary Organization Dropdown + Multi-Org Checkboxes */}
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Primary Organization</label>
                  <select
                    value={newVoterOrg}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewVoterOrg(val);
                      if (val && !selectedOrgIds.includes(val)) {
                        setSelectedOrgIds((prev) => [...prev, val]);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  >
                    <option value="">-- Select Organization --</option>
                    {organizations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} ({o.type})
                      </option>
                    ))}
                    {QUICK_ORG_PRESETS.filter(
                      (p) => !organizations.some((o) => o.name.toLowerCase() === p.name.toLowerCase()),
                    ).map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} (Quick Setup)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Select Multiple Organizations (Check all to enroll at once)
                  </label>
                  <div className="grid sm:grid-cols-2 gap-1.5 max-h-28 overflow-y-auto">
                    {organizations.map((o) => (
                      <label key={o.id} className="flex items-center gap-2 text-xs cursor-pointer p-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800">
                        <input
                          type="checkbox"
                          checked={selectedOrgIds.includes(o.id)}
                          onChange={() => toggleItem(selectedOrgIds, o.id, setSelectedOrgIds)}
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span className="truncate">{o.name}</span>
                      </label>
                    ))}
                    {QUICK_ORG_PRESETS.filter(
                      (p) => !organizations.some((o) => o.name.toLowerCase() === p.name.toLowerCase()),
                    ).map((p) => (
                      <label key={p.key} className="flex items-center gap-2 text-xs cursor-pointer p-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800">
                        <input
                          type="checkbox"
                          checked={selectedOrgIds.includes(p.key)}
                          onChange={() => toggleItem(selectedOrgIds, p.key, setSelectedOrgIds)}
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span className="truncate">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {isStaff && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2 items-center">
                    <input
                      type="text"
                      value={customOrgName}
                      onChange={(e) => setCustomOrgName(e.target.value)}
                      placeholder="New org name (e.g. Barangay Guadalupe)"
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={customOrgType}
                      onChange={(e) => setCustomOrgType(e.target.value as OrgType)}
                      className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                    >
                      <option value="Barangay">Barangay</option>
                      <option value="SK">SK</option>
                      <option value="School">School</option>
                      <option value="Cooperative">Cooperative</option>
                      <option value="Company">Company</option>
                      <option value="Association">Association</option>
                    </select>
                    <button
                      type="button"
                      disabled={creatingOrg}
                      onClick={() => void handleQuickCreateOrganization()}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-600 text-blue-700 dark:text-blue-400"
                    >
                      {creatingOrg ? 'Adding…' : '+ Add Org'}
                    </button>
                  </div>
                )}
              </div>

              {/* Multi-Select Ballot Scopes (SK, Capitan, Mayor, etc.) + Elections */}
              <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Multiple Ballot Scopes / Positions (e.g., SK, Capitan, Mayor)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {QUICK_CIVIC_SCOPES.map((scope) => (
                      <label key={scope} className="flex items-center gap-2 text-xs cursor-pointer p-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800">
                        <input
                          type="checkbox"
                          checked={selectedScopes.includes(scope)}
                          onChange={() => toggleItem(selectedScopes, scope, setSelectedScopes)}
                          className="rounded border-slate-300 text-blue-700"
                        />
                        <span>{scope}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {elections.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="block text-xs font-semibold mb-1.5">
                      Eligible Elections (Check 1 or more)
                    </label>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {elections.map((el) => (
                        <label key={el.id} className="flex items-center gap-2 text-xs cursor-pointer p-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800">
                          <input
                            type="checkbox"
                            checked={selectedElectionIds.includes(el.id)}
                            onChange={() => toggleItem(selectedElectionIds, el.id, setSelectedElectionIds)}
                            className="rounded border-slate-300 text-blue-700"
                          />
                          <span className="truncate">{el.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRegisterModal(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingVoter}
                className="px-4 py-2 text-sm rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-medium"
              >
                {savingVoter ? 'Saving…' : 'Save Voter'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Code Voter ID Modal */}
      {qrVoter && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <div className="cb-card cb-modal-enter w-full max-w-sm p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Official QR Voter ID</h3>
              <button type="button" onClick={() => setQrVoter(null)} className="text-slate-400 no-print">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex justify-center">
              <QRCodeImage value={qrVoter.qrToken || qrVoter.voterNumber} size={180} alt={qrVoter.voterNumber} />
            </div>
            <div>
              <p className="text-base font-bold text-slate-900 dark:text-white">{qrVoter.fullName}</p>
              <p className="text-xs text-slate-500 mt-0.5">{resolveOrgLabel(qrVoter.organizationId)}</p>
              <p className="text-xs font-mono text-slate-500 mt-1">{qrVoter.voterNumber}</p>
              <p className="text-xs font-mono text-blue-700 dark:text-blue-400 mt-0.5">{qrVoter.qrToken}</p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium no-print"
            >
              Print Voter ID Card
            </button>
          </div>
        </div>
      )}

      {/* Confirm Delete Voter Modal */}
      {confirmDeleteVoter && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <div className="cb-card cb-modal-enter w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Remove Voter Record?</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Delete <strong>{confirmDeleteVoter.fullName}</strong> ({confirmDeleteVoter.voterNumber}) and all linked election eligibilities? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteVoter(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteVoterConfirm()}
                className="px-4 py-2 text-xs rounded-lg bg-red-600 hover:bg-red-700 text-white font-medium"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
