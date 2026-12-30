import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  Database,
  LayoutDashboard,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Search,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Vote,
  X,
} from 'lucide-react';
import type {
  Election,
  Organization,
  OrganizationActivity,
  OrganizationActivityCategory,
  OrganizationActivityVote,
  OrganizationMember,
  OrgType,
  VoterRecord,
} from '../types/election';
import {
  joinOrganization,
  leaveOrganization,
  ORG_ACTIVITY_SQL_PATCH,
  removeOrganization,
  removeOrganizationActivity,
  saveOrganization,
  saveOrganizationActivity,
  saveVoter,
  toggleOrganizationActivityVote,
} from '../lib/supabaseService';
import { RefreshButton } from './RefreshButton';

const ORG_TYPES: OrgType[] = ['Barangay', 'SK', 'School', 'Cooperative', 'Company', 'Association'];

const ACTIVITY_CATEGORIES: OrganizationActivityCategory[] = [
  'Sports Activity',
  'Feeding Program',
  'Clean-Up Drive',
  'Health & Medical',
  'Youth & Education',
  'Livelihood',
  'Other Activity',
];

const ACTIVITY_PRESETS: {
  label: string;
  title: string;
  category: OrganizationActivityCategory;
  barangay: string;
  description: string;
}[] = [
  {
    label: '+ Sports Activity',
    title: 'Inter-Barangay Sports League & Youth Tournament',
    category: 'Sports Activity',
    barangay: 'Barangay Mabolo',
    description: 'Community basketball, volleyball, and youth athletics league open for barangay teams.',
  },
  {
    label: '+ Feeding Program',
    title: 'Barangay Children & Senior Nutrition Feeding Program',
    category: 'Feeding Program',
    barangay: 'Purok 1 - Centro',
    description: 'Weekly hot meal distribution and nutrition support for each barangay zone.',
  },
  {
    label: '+ Clean-Up Drive',
    title: 'Coastal & Canal Clean-Up Bayanihan Drive',
    category: 'Clean-Up Drive',
    barangay: 'All Barangays',
    description: 'Synchronized barangay drainage clearing, tree planting, and waste segregation.',
  },
  {
    label: '+ Medical Mission',
    title: 'Free Barangay Medical & Dental Check-Up',
    category: 'Health & Medical',
    barangay: 'Barangay Hall Covered Court',
    description: 'Free blood pressure screening, medicines, and pediatric consultation.',
  },
];

interface OrganizationsViewProps {
  organizations: Organization[];
  elections: Election[];
  voters: VoterRecord[];
  organizationMembers: OrganizationMember[];
  organizationActivities: OrganizationActivity[];
  organizationActivityVotes: OrganizationActivityVote[];
  schemaNeedsSql: boolean;
  currentUid: string;
  currentUserName: string;
  currentUserOrgId?: string;
  isStaff: boolean;
  isSuperAdmin: boolean;
  onNavigate: (tab: string, electionId?: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const OrganizationsView: React.FC<OrganizationsViewProps> = ({
  organizations,
  elections,
  voters,
  organizationMembers,
  organizationActivities,
  organizationActivityVotes,
  schemaNeedsSql,
  currentUid,
  currentUserName,
  currentUserOrgId,
  isStaff,
  isSuperAdmin,
  onNavigate,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [sortAsc, setSortAsc] = useState(true);
  const [editing, setEditing] = useState<Partial<Organization> | null>(null);
  const [saving, setSaving] = useState(false);

  // Join organization modal state
  const [joinTargetOrg, setJoinTargetOrg] = useState<Organization | null>(null);
  const [joinZone, setJoinZone] = useState('');
  const [joiningOrgId, setJoiningOrgId] = useState<string | null>(null);

  // Hub modal state (Activities, Elections, Members)
  const [hubOrgId, setHubOrgId] = useState<string | null>(null);
  const [hubTab, setHubTab] = useState<'activities' | 'elections' | 'members'>('activities');
  const [actCategoryFilter, setActCategoryFilter] = useState<string>('all');
  const [actBarangayFilter, setActBarangayFilter] = useState<string>('all');
  const [showSqlHelp, setShowSqlHelp] = useState(false);

  // Create/Edit Activity form inside Hub
  const [actFormOpen, setActFormOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Partial<OrganizationActivity> | null>(null);
  const [savingActivity, setSavingActivity] = useState(false);
  const [votingActivityId, setVotingActivityId] = useState<string | null>(null);
  const [approvingVoterId, setApprovingVoterId] = useState<string | null>(null);

  const hubOrg = useMemo(
    () => organizations.find((o) => o.id === hubOrgId) || null,
    [organizations, hubOrgId],
  );

  const isMemberOf = (orgId: string) => {
    if (
      organizationMembers.some(
        (m) => m.organizationId === orgId && m.userId === currentUid && m.status === 'active',
      )
    ) {
      return true;
    }
    if (currentUserOrgId === orgId) return true;
    return voters.some((v) => v.userId === currentUid && v.organizationId === orgId);
  };

  const filtered = useMemo(() => {
    return organizations
      .filter((o) => (isStaff ? true : o.status === 'active'))
      .filter((o) => (typeFilter === 'all' ? true : o.type === typeFilter))
      .filter((o) =>
        `${o.name} ${o.type} ${o.address || ''} ${o.description || ''}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      )
      .sort((a, b) => (sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
  }, [organizations, isStaff, typeFilter, search, sortAsc]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && editing) {
        setEditing({ ...editing, logoUrl: reader.result.slice(0, 480000) });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.name || editing.name.trim().length < 2) {
      onNotify('Organization name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await saveOrganization(editing);
      setEditing(null);
      await onRefresh();
      onNotify('Organization saved successfully.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to save organization.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (org: Organization) => {
    try {
      await removeOrganization(org.id);
      if (hubOrgId === org.id) setHubOrgId(null);
      await onRefresh();
      onNotify(`Deleted organization "${org.name}".`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete organization.');
    }
  };

  const handleJoinConfirm = async (org: Organization, zoneText: string) => {
    setJoiningOrgId(org.id);
    try {
      const res = await joinOrganization(org.id, currentUid, currentUserName, zoneText);
      setJoinTargetOrg(null);
      setJoinZone('');
      await onRefresh();
      if (res.missingSchema) {
        setShowSqlHelp(true);
        onNotify(`Joined ${org.name}. Run the SQL patch in Organizations to sync members & activity voting.`);
      } else {
        onNotify(`Successfully joined ${org.name}! You can now vote on activities and request ballot approval.`);
      }
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to join organization.');
    } finally {
      setJoiningOrgId(null);
    }
  };

  const handleLeave = async (org: Organization) => {
    setJoiningOrgId(org.id);
    try {
      await leaveOrganization(org.id, currentUid);
      await onRefresh();
      onNotify(`Left ${org.name}.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to leave organization.');
    } finally {
      setJoiningOrgId(null);
    }
  };

  const openHub = (org: Organization, initialTab: 'activities' | 'elections' | 'members' = 'activities') => {
    setHubOrgId(org.id);
    setHubTab(initialTab);
    setActCategoryFilter('all');
    setActBarangayFilter('all');
    setActFormOpen(false);
    setEditingActivity(null);
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hubOrg || !editingActivity?.title || editingActivity.title.trim().length < 2) {
      onNotify('Activity title must be at least 2 characters.');
      return;
    }
    setSavingActivity(true);
    try {
      await saveOrganizationActivity({
        ...editingActivity,
        organizationId: hubOrg.id,
      });
      setActFormOpen(false);
      setEditingActivity(null);
      await onRefresh();
      onNotify('Activity saved and open for community voting.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save activity.';
      if (msg.toLowerCase().includes('sql patch') || msg.toLowerCase().includes('not yet created')) {
        setShowSqlHelp(true);
      }
      onNotify(msg);
    } finally {
      setSavingActivity(false);
    }
  };

  const handleVoteActivity = async (act: OrganizationActivity) => {
    const alreadyVoted = organizationActivityVotes.some(
      (v) => v.activityId === act.id && v.userId === currentUid,
    );
    setVotingActivityId(act.id);
    try {
      // Auto-join organization if voter clicks "Join & Vote"
      if (!isMemberOf(act.organizationId) && !isStaff) {
        await joinOrganization(act.organizationId, currentUid, currentUserName, act.barangay || '');
      }
      await toggleOrganizationActivityVote(act.id, act.organizationId, currentUid, alreadyVoted);
      await onRefresh();
      onNotify(alreadyVoted ? `Removed your vote for "${act.title}".` : `Voted for "${act.title}"!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to cast activity vote.';
      if (msg.toLowerCase().includes('sql patch') || msg.toLowerCase().includes('not yet created')) {
        setShowSqlHelp(true);
      }
      onNotify(msg);
    } finally {
      setVotingActivityId(null);
    }
  };

  const handleApproveVoter = async (v: VoterRecord, nextStatus: 'approved' | 'rejected') => {
    setApprovingVoterId(v.id);
    try {
      await saveVoter({
        id: v.id,
        fullName: v.fullName,
        voterNumber: v.voterNumber,
        organizationId: v.organizationId === 'pending_assignment' ? hubOrg?.id : v.organizationId,
        approvalStatus: nextStatus,
      });
      await onRefresh();
      onNotify(`Voter ${v.fullName} marked as ${nextStatus}.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update voter status.');
    } finally {
      setApprovingVoterId(null);
    }
  };

  const hubActivities = useMemo(() => {
    if (!hubOrg) return [];
    return organizationActivities
      .filter((a) => a.organizationId === hubOrg.id)
      .filter((a) => (actCategoryFilter === 'all' ? true : a.category === actCategoryFilter))
      .filter((a) => (actBarangayFilter === 'all' ? true : a.barangay === actBarangayFilter))
      .map((a) => {
        const votes = organizationActivityVotes.filter((v) => v.activityId === a.id);
        const userVoted = votes.some((v) => v.userId === currentUid);
        return { ...a, voteCount: votes.length, userVoted };
      })
      .sort((a, b) => b.voteCount - a.voteCount);
  }, [hubOrg, organizationActivities, organizationActivityVotes, actCategoryFilter, actBarangayFilter, currentUid]);

  const hubBarangays = useMemo(() => {
    if (!hubOrg) return [];
    const set = new Set<string>();
    organizationActivities
      .filter((a) => a.organizationId === hubOrg.id)
      .forEach((a) => {
        if (a.barangay) set.add(a.barangay);
      });
    return Array.from(set).sort();
  }, [hubOrg, organizationActivities]);

  const maxHubActivityVotes = useMemo(
    () => Math.max(1, ...hubActivities.map((a) => a.voteCount)),
    [hubActivities],
  );

  const hubMembers = useMemo(() => {
    if (!hubOrg) return [];
    return organizationMembers.filter((m) => m.organizationId === hubOrg.id && m.status === 'active');
  }, [hubOrg, organizationMembers]);

  const hubOrgVoters = useMemo(() => {
    if (!hubOrg) return [];
    const memberUids = new Set(hubMembers.map((m) => m.userId));
    return voters.filter((v) => v.organizationId === hubOrg.id || memberUids.has(v.userId));
  }, [hubOrg, voters, hubMembers]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
            {isStaff ? 'Organizations & Community Activities' : 'Organizations & Barangay Activity Voting'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isStaff
              ? 'Manage Barangay, SK, School, and Civic organizations, approve joined voters, and run community activity polls'
              : 'Browse organizations created by admins, join your organization, and vote for sports, feeding programs, and barangay activities'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RefreshButton
            onRefresh={async () => {
              await onRefresh();
              onNotify('Organizations & activities refreshed.');
            }}
            label="Refresh"
          />
          {(schemaNeedsSql || showSqlHelp) && isStaff && (
            <button
              type="button"
              onClick={() => setShowSqlHelp((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-semibold whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Supabase SQL Setup
            </button>
          )}
          {isStaff && (
            <button
              type="button"
              onClick={() => setEditing({ name: '', type: 'Barangay', status: 'active' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Organization
            </button>
          )}
        </div>
      </div>

      {/* Optional Supabase SQL Setup Banner if tables are not yet created */}
      {(schemaNeedsSql || showSqlHelp) && (
        <div className="bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                Database Update Needed for Organization Membership &amp; Activity Voting
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-200/90 leading-relaxed">
                {isStaff
                  ? 'Run this SQL once in Supabase Dashboard → SQL Editor → New query to enable organization joining and barangay activity voting.'
                  : 'An administrator needs to run the updated organization activity SQL script in Supabase Dashboard before activity votes can be stored.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(ORG_ACTIVITY_SQL_PATCH);
                    onNotify('SQL patch copied to clipboard! Paste & Run in Supabase SQL Editor.');
                  } catch {
                    onNotify('Select the SQL box below and copy it.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy SQL Patch
              </button>
              <button
                type="button"
                onClick={() => setShowSqlHelp(false)}
                className="p-1 text-amber-700 dark:text-amber-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {showSqlHelp && (
            <pre className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-900 font-mono text-[11px] max-h-48 overflow-y-auto select-all whitespace-pre-wrap text-slate-800 dark:text-slate-200">
              {ORG_ACTIVITY_SQL_PATCH}
            </pre>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search organizations or barangays..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] text-slate-900 dark:text-white"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-x-auto">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                typeFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Types
            </button>
            {ORG_TYPES.map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => setTypeFilter(tp)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                  typeFilter === tp
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tp}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setSortAsc((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            {sortAsc ? 'A–Z' : 'Z–A'}
          </button>
        </div>
      </div>

      {/* Organization Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
          No organizations match your filter criteria.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((org) => {
            const orgElections = elections.filter((e) => e.organizationId === org.id);
            const orgActCount = organizationActivities.filter((a) => a.organizationId === org.id).length;
            const orgMemCount = Math.max(
              organizationMembers.filter((m) => m.organizationId === org.id && m.status === 'active').length,
              voters.filter((v) => v.organizationId === org.id).length,
            );
            const joined = isMemberOf(org.id);

            return (
              <div
                key={org.id}
                className={`cb-card cb-card-interactive border rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                  !isStaff && joined
                    ? 'border-blue-400 dark:border-blue-700'
                    : 'border-slate-200/90 dark:border-slate-800'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {org.logoUrl ? (
                        <img
                          src={org.logoUrl}
                          alt={org.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-[#1D4ED8] dark:text-blue-300 shrink-0">
                          <Building2 className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white truncate font-display">
                          {org.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                          <span>{org.type}</span>
                          <span aria-hidden="true">·</span>
                          <span>{org.status === 'active' ? 'Active' : 'Inactive'}</span>
                          {!isStaff && joined && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" />
                                Joined
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                    {org.description || 'Registered electoral and community governance organization.'}
                  </p>
                  <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                    {org.address && (
                      <p className="flex items-center gap-1.5 truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{org.address}</span>
                      </p>
                    )}
                    <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400 pt-0.5">
                      {orgElections.length} Elections · {orgActCount} Activities · {orgMemCount} Members
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isStaff && (!joined ? (
                      <button
                        type="button"
                        disabled={joiningOrgId === org.id}
                        onClick={() => {
                          setJoinTargetOrg(org);
                          setJoinZone(org.address || '');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Join Organization
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={joiningOrgId === org.id}
                        onClick={() => void handleLeave(org)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Leave
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => openHub(org, 'activities')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#08172E] hover:bg-[#0F274B] dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-semibold transition-colors"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      Activities &amp; Votes
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openHub(org, 'elections')}
                      title="Organization Elections & Overview"
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <LayoutDashboard className="w-3.5 h-3.5" />
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => setEditing(org)}
                        aria-label={`Edit ${org.name}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(org)}
                        aria-label={`Delete ${org.name}`}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Join Organization Modal */}
      {!isStaff && joinTargetOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinConfirm(joinTargetOrg, joinZone);
            }}
            className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400">{joinTargetOrg.type} Membership</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">
                  Join {joinTargetOrg.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJoinTargetOrg(null)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Joining connects your account to this organization so you can participate in barangay activity polls and link your voter accreditation.
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Barangay / Purok / Zone (Optional)
              </label>
              <input
                type="text"
                value={joinZone}
                onChange={(e) => setJoinZone(e.target.value)}
                placeholder="e.g. Barangay Mabolo · Purok 3"
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setJoinTargetOrg(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={joiningOrgId === joinTargetOrg.id}
                className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
              >
                {joiningOrgId === joinTargetOrg.id ? 'Joining…' : 'Confirm & Join Organization'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Update Organization Modal (Admin) */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="cb-modal-enter w-full max-w-lg bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white font-display">
                {editing.id ? 'Update Organization' : 'Create Organization'}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Organization Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Type</label>
                <select
                  value={editing.type || 'Barangay'}
                  onChange={(e) => setEditing({ ...editing, type: e.target.value as OrgType })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {ORG_TYPES.map((tp) => (
                    <option key={tp} value={tp}>{tp}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editing.status || 'active'}
                  onChange={(e) => setEditing({ ...editing, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Contact Email</label>
                <input
                  type="email"
                  value={editing.contactEmail || ''}
                  onChange={(e) => setEditing({ ...editing, contactEmail: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Organization Logo</label>
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="w-full text-xs text-slate-500" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Address / Barangay</label>
                <input
                  type="text"
                  value={editing.address || ''}
                  onChange={(e) => setEditing({ ...editing, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editing.description || ''}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white"
              >
                {saving ? 'Saving…' : 'Save Organization'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Organization Hub Modal: Community Activity Voting + Elections + Members */}
      {hubOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5">
          <div className="cb-modal-enter w-full max-w-4xl bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="h-1 w-full bg-gradient-to-r from-[#08172E] via-[#1D4ED8] to-[#D97706] shrink-0" />
            <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4 shrink-0">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {hubOrg.type} Organization Hub · {hubOrg.address || 'Registered Community Body'}
                </p>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white font-display mt-0.5">
                  {hubOrg.name}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <RefreshButton
                  compact
                  onRefresh={async () => {
                    await onRefresh();
                    onNotify('Organization hub refreshed.');
                  }}
                  label="Refresh hub"
                />
                {!isStaff && (!isMemberOf(hubOrg.id) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setJoinTargetOrg(hubOrg);
                      setJoinZone(hubOrg.address || '');
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Join Organization
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Joined Member
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setHubOrgId(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Hub Segmented Navigation */}
            <div className="px-5 sm:px-6 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-[#0B1426]">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl">
                <button
                  type="button"
                  onClick={() => setHubTab('activities')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    hubTab === 'activities'
                      ? 'bg-white dark:bg-[#1D4ED8] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Activity Voting ({organizationActivities.filter((a) => a.organizationId === hubOrg.id).length})
                </button>
                <button
                  type="button"
                  onClick={() => setHubTab('elections')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    hubTab === 'elections'
                      ? 'bg-white dark:bg-[#1D4ED8] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Elections ({elections.filter((e) => e.organizationId === hubOrg.id).length})
                </button>
                <button
                  type="button"
                  onClick={() => setHubTab('members')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    hubTab === 'members'
                      ? 'bg-white dark:bg-[#1D4ED8] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Members &amp; Voters ({Math.max(hubMembers.length, hubOrgVoters.length)})
                </button>
              </div>

              {hubTab === 'activities' && (isStaff || isMemberOf(hubOrg.id)) && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingActivity({
                      title: '',
                      category: 'Sports Activity',
                      barangay: hubOrg.address || 'All Barangays',
                      description: '',
                      scheduledDate: '',
                      status: 'open',
                    });
                    setActFormOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {actFormOpen ? 'Close Activity Form' : 'Add Barangay Activity'}
                </button>
              )}
            </div>

            {/* Hub Body */}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {hubTab === 'activities' && (
                <>
                  {/* Add / Propose Activity Form */}
                  {actFormOpen && editingActivity && (
                    <form
                      onSubmit={(e) => void handleSaveActivity(e)}
                      className="bg-slate-50 dark:bg-[#0B1426] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {editingActivity.id ? 'Edit Organization Activity' : 'Create / Propose Activity Poll'}
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {ACTIVITY_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                setEditingActivity({
                                  ...editingActivity,
                                  title: preset.title,
                                  category: preset.category,
                                  barangay: preset.barangay,
                                  description: preset.description,
                                })
                              }
                              className="px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-[11px] font-medium text-[#1D4ED8] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Activity Name
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            value={editingActivity.title || ''}
                            onChange={(e) => setEditingActivity({ ...editingActivity, title: e.target.value })}
                            placeholder="e.g. Feeding Program — Barangay Mabolo, Sports League..."
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Activity Category
                          </label>
                          <select
                            value={editingActivity.category || 'Sports Activity'}
                            onChange={(e) => setEditingActivity({ ...editingActivity, category: e.target.value })}
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          >
                            {ACTIVITY_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>{cat}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Barangay / Zone Location
                          </label>
                          <input
                            type="text"
                            value={editingActivity.barangay || ''}
                            onChange={(e) => setEditingActivity({ ...editingActivity, barangay: e.target.value })}
                            placeholder="e.g. Barangay Lahug, Purok 2, All Barangays"
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Target Schedule (Optional)
                          </label>
                          <input
                            type="text"
                            value={editingActivity.scheduledDate || ''}
                            onChange={(e) => setEditingActivity({ ...editingActivity, scheduledDate: e.target.value })}
                            placeholder="e.g. May 24, 2026 · 8:00 AM"
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Poll Status
                          </label>
                          <select
                            value={editingActivity.status || 'open'}
                            onChange={(e) =>
                              setEditingActivity({
                                ...editingActivity,
                                status: e.target.value as 'open' | 'closed',
                              })
                            }
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          >
                            <option value="open">Open for Voting</option>
                            <option value="closed">Closed</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            Description / Details
                          </label>
                          <textarea
                            rows={2}
                            value={editingActivity.description || ''}
                            onChange={(e) => setEditingActivity({ ...editingActivity, description: e.target.value })}
                            placeholder="Describe what this barangay activity will cover..."
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActFormOpen(false);
                            setEditingActivity(null);
                          }}
                          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingActivity}
                          className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                        >
                          {savingActivity ? 'Saving…' : 'Publish Activity Poll'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Category & Barangay Filter Controls */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setActCategoryFilter('all')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                          actCategoryFilter === 'all'
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        All Activities
                      </button>
                      {ACTIVITY_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setActCategoryFilter(cat)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                            actCategoryFilter === cat
                              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>

                    {hubBarangays.length > 0 && (
                      <select
                        value={actBarangayFilter}
                        onChange={(e) => setActBarangayFilter(e.target.value)}
                        className="px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                      >
                        <option value="all">All Barangays / Zones</option>
                        {hubBarangays.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Activity Voting List */}
                  {hubActivities.length === 0 ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        No activities listed for this organization yet
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        Add community programs like Sports Activities, Feeding Programs per barangay, Clean-Up Drives, or Medical Missions so voters can vote on the projects they want most.
                      </p>
                      {(isStaff || isMemberOf(hubOrg.id)) && !actFormOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingActivity({
                              title: 'Barangay Feeding & Youth Sports Day',
                              category: 'Feeding Program',
                              barangay: hubOrg.address || 'All Barangays',
                              description: 'Community meal outreach and barangay youth sports fest.',
                              status: 'open',
                            });
                            setActFormOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Create First Activity Poll
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {hubActivities.map((act, idx) => {
                        const pct = Math.round((act.voteCount / maxHubActivityVotes) * 100);
                        const isLeader = idx === 0 && act.voteCount > 0;
                        const canEdit = isStaff || act.createdBy === currentUid;
                        return (
                          <div
                            key={act.id}
                            className={`border rounded-2xl p-4 sm:p-5 space-y-3 transition-colors ${
                              act.userVoted
                                ? 'border-[#1D4ED8] bg-blue-50/40 dark:bg-blue-950/25'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1628]'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[#1D4ED8] dark:text-blue-400">{act.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3" />
                                    {act.barangay}
                                  </span>
                                  {act.scheduledDate && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1">
                                        <Calendar className="w-3 h-3" />
                                        {act.scheduledDate}
                                      </span>
                                    </>
                                  )}
                                  {isLeader && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                                        Top Requested
                                      </span>
                                    </>
                                  )}
                                  {act.status === 'closed' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-slate-500">Closed</span>
                                    </>
                                  )}
                                </p>
                                <h4 className="text-base font-bold text-slate-900 dark:text-white font-display">
                                  {act.title}
                                </h4>
                                {act.description && (
                                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {act.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={act.status === 'closed' || votingActivityId === act.id}
                                  onClick={() => void handleVoteActivity(act)}
                                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all disabled:opacity-50 ${
                                    act.userVoted
                                      ? 'cb-select-pop bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : 'bg-[#1D4ED8] hover:bg-[#1E40AF] text-white'
                                  }`}
                                >
                                  {act.userVoted ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Voted ({act.voteCount})
                                    </>
                                  ) : (
                                    <>
                                      <ThumbsUp className="w-3.5 h-3.5" />
                                      {isMemberOf(act.organizationId) || isStaff ? 'Vote Activity' : 'Join & Vote'}
                                    </>
                                  )}
                                </button>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingActivity(act);
                                      setActFormOpen(true);
                                    }}
                                    title="Edit activity"
                                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await removeOrganizationActivity(act.id);
                                      await onRefresh();
                                      onNotify('Activity removed.');
                                    }}
                                    title="Delete activity"
                                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                <span>{act.voteCount} supporter vote{act.voteCount === 1 ? '' : 's'}</span>
                                <span>{pct}% of top choice</span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    act.userVoted ? 'bg-emerald-500' : 'bg-[#1D4ED8]'
                                  }`}
                                  style={{ width: `${Math.max(act.voteCount > 0 ? 4 : 0, pct)}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {hubTab === 'elections' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs text-slate-500">Elections</p>
                      <p className="text-xl font-bold font-mono tabular-nums mt-1">
                        {elections.filter((e) => e.organizationId === hubOrg.id).length}
                      </p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs text-slate-500">Members</p>
                      <p className="text-xl font-bold font-mono tabular-nums mt-1">
                        {Math.max(hubMembers.length, hubOrgVoters.length)}
                      </p>
                    </div>
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs text-slate-500">Ballots Cast</p>
                      <p className="text-xl font-bold font-mono tabular-nums mt-1">
                        {elections
                          .filter((e) => e.organizationId === hubOrg.id)
                          .reduce((acc, e) => acc + (e.totalBallotsCast || 0), 0)}
                      </p>
                    </div>
                  </div>

                  {elections.filter((e) => e.organizationId === hubOrg.id).length === 0 ? (
                    <p className="text-sm text-slate-400 py-4 text-center">
                      No elections created for this organization yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                      {elections
                        .filter((e) => e.organizationId === hubOrg.id)
                        .map((el) => (
                          <div key={el.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{el.title}</p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {el.status.toUpperCase()} · {new Date(el.startAt).toLocaleDateString()} –{' '}
                                {new Date(el.endAt).toLocaleDateString()} · {el.totalBallotsCast} votes
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {el.status === 'open' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHubOrgId(null);
                                    onNavigate('voting', el.id);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                                >
                                  <Vote className="w-3.5 h-3.5" />
                                  Cast Ballot
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setHubOrgId(null);
                                  onNavigate('results', el.id);
                                }}
                                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                              >
                                Results
                              </button>
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {hubTab === 'members' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Joined members and linked voter accreditations for {hubOrg.name}
                    </p>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      <Users className="w-3.5 h-3.5 inline mr-1" />
                      {hubMembers.length} Joined
                    </span>
                  </div>

                  {hubMembers.length === 0 && hubOrgVoters.length === 0 ? (
                    <p className="text-sm text-slate-400 py-6 text-center">
                      No members have joined this organization yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                      {hubOrgVoters.map((v) => {
                        const mem = hubMembers.find((m) => m.userId === v.userId);
                        return (
                          <div key={v.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{v.fullName}</p>
                              <p className="text-slate-500 font-mono">
                                {v.voterNumber}
                                {mem?.barangayZone ? ` · ${mem.barangayZone}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-semibold capitalize ${
                                  v.approvalStatus === 'approved'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : v.approvalStatus === 'pending'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {v.approvalStatus}
                              </span>
                              {isStaff && v.approvalStatus !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={approvingVoterId === v.id}
                                  onClick={() => void handleApproveVoter(v, 'approved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                                >
                                  <UserCheck className="w-3 h-3" />
                                  Approve Voter
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {hubMembers
                        .filter((m) => !hubOrgVoters.some((v) => v.userId === m.userId))
                        .map((m) => (
                          <div key={m.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-white">{m.memberName}</p>
                              <p className="text-slate-500">
                                {m.barangayZone || 'General Member'} · Joined{' '}
                                {m.joinedAt ? new Date(m.joinedAt).toLocaleDateString() : ''}
                              </p>
                            </div>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">Active Member</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
