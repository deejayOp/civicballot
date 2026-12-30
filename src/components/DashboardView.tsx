import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Sparkles,
  Vote,
  CheckCircle2,
  Clock,
  BarChart3,
  UserCheck,
} from 'lucide-react';
import type {
  AuditLog,
  DebateEvent,
  Election,
  LanguageCode,
  NotificationItem,
  Organization,
  OrganizationActivity,
  OrganizationMember,
  UserProfile,
  VoterRecord,
} from '../types/election';
import { TRANSLATIONS } from '../lib/i18n';
import { CountdownTimer } from './CountdownTimer';
import { RefreshButton } from './RefreshButton';

interface DashboardViewProps {
  lang: LanguageCode;
  isStaff: boolean;
  currentUid?: string;
  users: UserProfile[];
  organizations: Organization[];
  elections: Election[];
  organizationActivities?: OrganizationActivity[];
  organizationMembers?: OrganizationMember[];
  candidatesCount: number;
  voters: VoterRecord[];
  debates: DebateEvent[];
  notifications: NotificationItem[];
  auditLogs: AuditLog[];
  onNavigate: (tab: string, electionId?: string) => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
  onRefresh?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

const TIMELINE_STEPS = [
  { key: 'filing', label: 'Filing' },
  { key: 'campaign', label: 'Campaign' },
  { key: 'debate', label: 'Debates' },
  { key: 'open', label: 'Voting Open' },
  { key: 'closed', label: 'Canvassing' },
  { key: 'archived', label: 'Proclaimed' },
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  isStaff,
  currentUid,
  users,
  organizations,
  elections,
  organizationActivities = [],
  organizationMembers = [],
  candidatesCount,
  voters,
  debates,
  notifications,
  auditLogs,
  onNavigate,
  onSeedSample,
  seeding,
  onRefresh,
  onNotify,
}) => {
  const t = TRANSLATIONS[lang];
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<number>(() => new Date().getDate());
  const [spotlightImgError, setSpotlightImgError] = useState(false);

  const activeElections = elections.filter((e) => e.status === 'open');
  const totalVotes = elections.reduce((acc, e) => acc + (e.totalBallotsCast || 0), 0);
  const approvedVotersCount = voters.filter((v) => v.approvalStatus === 'approved').length;
  const spotlight = activeElections[0] || elections[0];

  const chartData = useMemo(() => {
    return elections.slice(0, 6).map((el) => ({
      name: el.title.length > 18 ? `${el.title.slice(0, 18)}…` : el.title,
      votes: el.totalBallotsCast || 0,
      invalid: el.invalidBallots || 0,
    }));
  }, [elections]);

  // Calendar calculation
  const daysInMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
  const firstWeekday = calMonth.getDay();

  const eventsByDay = useMemo(() => {
    const map: Record<number, { title: string; kind: string }[]> = {};
    const addEvent = (iso: string, title: string, kind: string) => {
      const d = new Date(iso);
      if (d.getFullYear() === calMonth.getFullYear() && d.getMonth() === calMonth.getMonth()) {
        const day = d.getDate();
        map[day] = map[day] || [];
        map[day].push({ title, kind });
      }
    };
    elections.forEach((e) => {
      addEvent(e.startAt, `Poll Opens: ${e.title}`, 'Election');
      addEvent(e.endAt, `Poll Closes: ${e.title}`, 'Deadline');
    });
    debates.forEach((deb) => addEvent(deb.scheduledAt, deb.title, 'Debate'));
    return map;
  }, [elections, debates, calMonth]);

  const timelineActiveIdx = spotlight
    ? spotlight.status === 'draft'
      ? 0
      : spotlight.status === 'published'
        ? 1
        : spotlight.status === 'open'
          ? 3
          : spotlight.status === 'closed'
            ? 4
            : 5
    : 0;

  const pendingVotersCount = voters.filter((v) => v.approvalStatus === 'pending').length;

  const spotlightTurnoutPct = useMemo(() => {
    if (!spotlight) return 0;
    const eligible = Math.max(approvedVotersCount, spotlight.totalBallotsCast || 0);
    if (eligible === 0) return 0;
    return Math.min(100, ((spotlight.totalBallotsCast || 0) / eligible) * 100);
  }, [spotlight, approvedVotersCount]);

  return (
    <div className="space-y-6">
      {/* Top Overview Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            {isStaff ? 'Election Command Overview' : 'Civic Voting & Organization Hub'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isStaff
              ? 'Monitor live ballots, approve voters, and manage elections and community activities'
              : 'Vote in open elections, preview candidate slates, and join organizations to vote on activities'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isStaff && activeElections.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('voting', activeElections[0]!.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold shadow-sm"
            >
              <Vote className="w-3.5 h-3.5" />
              <span>{t.actions.castBallot}</span>
            </button>
          )}
          {onRefresh && (
            <RefreshButton
              label="Refresh"
              onRefresh={async () => {
                await onRefresh();
                onNotify?.('Dashboard overview refreshed.');
              }}
            />
          )}
        </div>
      </div>

      {/* Staff Pending Voter Alert */}
      {isStaff && pendingVotersCount > 0 && (
        <div className="cb-card bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                {pendingVotersCount} Voter Registration{pendingVotersCount > 1 ? 's' : ''} Awaiting Your Approval
              </p>
              <p className="text-xs text-amber-800/85 dark:text-amber-300/85">
                Newly registered voters appear in Voter Registry so you can review and approve them directly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('voters')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <span>Review &amp; Approve Voters</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Empty / Quick-Start Banner */}
      {(elections.length === 0 || (isStaff && candidatesCount === 0 && elections.some((e) => e.id === 'elec_barangay_2026'))) && (
        <div className="cb-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white font-display">
              Welcome to CivicBallot Governance
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {isStaff
                ? 'Initialize sample Barangay, SK, and Cooperative elections with candidates and voters, or create your first organization.'
                : 'No elections are currently open. Once an Election Officer publishes a poll, it will appear here.'}
            </p>
          </div>
          {isStaff && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void onSeedSample()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {seeding ? 'Initializing…' : t.actions.initializeSample}
            </button>
          )}
        </div>
      )}

      {/* 6-Column Civic KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {[
          {
            label: t.labels.activeElections,
            value: activeElections.length,
            accent: 'bg-emerald-600',
            sub: activeElections.length > 0 ? 'Polls Open Now' : 'No Open Polls',
          },
          {
            label: t.labels.totalVotes,
            value: totalVotes,
            accent: 'bg-[#1D4ED8]',
            sub: 'Ballots Recorded',
          },
          {
            label: t.labels.totalCandidates,
            value: candidatesCount,
            accent: 'bg-amber-500',
            sub: 'Candidates & Options',
          },
          {
            label: t.labels.totalVoters,
            value: voters.length,
            accent: 'bg-[#0B1E3B] dark:bg-blue-400',
            sub: `${approvedVotersCount} Approved`,
          },
          {
            label: t.labels.totalOrganizations,
            value: organizations.length,
            accent: 'bg-indigo-600',
            sub: 'Barangay · SK · Orgs',
          },
          {
            label: t.labels.totalUsers,
            value: users.length,
            accent: 'bg-slate-500',
            sub: 'Registered Accounts',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="cb-card cb-card-interactive overflow-hidden"
          >
            <div className={`h-1.5 w-full ${kpi.accent}`} />
            <div className="p-4">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{kpi.label}</p>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {kpi.value.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 truncate">{kpi.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Dominant Focal Anchor: Election Spotlight + Countdown + Timeline */}
      {spotlight && (
        <div className="cb-card overflow-hidden grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 relative min-h-[240px] bg-[#0B1E3B]">
            {!spotlightImgError ? (
              <img
                src={spotlight.bannerUrl || '/src/assets/images/voting_ballot_hero_1796894161265.jpg'}
                alt={spotlight.title}
                referrerPolicy="no-referrer"
                onError={() => setSpotlightImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0B1E3B] to-[#1D4ED8]/50 flex items-center justify-center">
                <Vote className="w-12 h-12 text-amber-300" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#08152B]/95 via-[#08152B]/40 to-transparent" />
            <div className="absolute bottom-5 left-5 right-5 text-white space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-blue-200">
                <span>{organizations.find((o) => o.id === spotlight.organizationId)?.name || 'Civic Organization'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-300 capitalize">{spotlight.status}</span>
              </div>
              <h3 className="text-xl font-bold font-display leading-snug text-white">{spotlight.title}</h3>
              <div className="pt-1 space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-200 font-mono tabular-nums">
                  <span>{(spotlight.totalBallotsCast || 0).toLocaleString()} ballots cast</span>
                  <span>{spotlightTurnoutPct.toFixed(0)}% turnout</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{ width: `${Math.max(4, spotlightTurnoutPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Schedule · {new Date(spotlight.startAt).toLocaleDateString()} – {new Date(spotlight.endAt).toLocaleDateString()}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                  {spotlight.description || 'Official online and precinct-verified election cycle.'}
                </p>
              </div>
              <CountdownTimer
                targetIso={spotlight.status === 'published' ? spotlight.startAt : spotlight.endAt}
                label={spotlight.status === 'published' ? 'Opens in' : 'Closes in'}
              />
            </div>

            {/* Election Lifecycle Stepper */}
            <div className="pt-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-3">Election Lifecycle</p>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {TIMELINE_STEPS.map((step, idx) => {
                  const done = idx <= timelineActiveIdx;
                  const current = idx === timelineActiveIdx;
                  return (
                    <div key={step.key} className="space-y-1.5">
                      <div
                        className={`h-2 rounded-full transition-colors ${
                          current
                            ? 'bg-amber-500'
                            : done
                              ? 'bg-[#1D4ED8] dark:bg-blue-500'
                              : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                      <p
                        className={`text-xs truncate ${
                          current
                            ? 'font-bold text-[#0B1E3B] dark:text-amber-300'
                            : done
                              ? 'font-semibold text-slate-800 dark:text-slate-200'
                              : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {step.label}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                {spotlight.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('voting', spotlight.id)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Vote className="w-4 h-4" />
                    <span>{t.actions.castBallot}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('results', spotlight.id)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium transition-colors whitespace-nowrap"
                >
                  <BarChart3 className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
                  <span>{t.labels.liveTally}</span>
                </button>
              </div>
              {isStaff && (
                <button
                  type="button"
                  onClick={() => onNavigate('elections', spotlight.id)}
                  className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
                >
                  Manage Candidates &amp; Polls
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active & Published Polls Quick-Vote Strip */}
      {elections.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                Elections &amp; Activity Polls
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select an open election or referendum to cast your ballot or review live standings
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(isStaff ? 'elections' : 'voting')}
              className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {isStaff ? 'Open Elections Manager' : 'Open Voting Booth'}
            </button>
          </div>

          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {elections.slice(0, 4).map((el) => {
              const orgName = organizations.find((o) => o.id === el.organizationId)?.name || 'Civic Organization';
              const isOpen = el.status === 'open';
              return (
                <div
                  key={el.id}
                  className="cb-card cb-card-interactive p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400 truncate">{orgName}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 ${
                          isOpen
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : el.status === 'closed'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isOpen ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                        <span className="capitalize">{isOpen ? 'Voting Open' : el.status}</span>
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                      {el.title}
                    </h4>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {(el.totalBallotsCast || 0).toLocaleString()} ballots cast
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    {isOpen ? (
                      <button
                        type="button"
                        onClick={() => onNavigate('voting', el.id)}
                        className="flex-1 py-2 px-3 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        Vote Now
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate('results', el.id)}
                        className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        View Tally
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('results', el.id)}
                      className="py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap"
                    >
                      Results
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Organizations & Barangay Activity Voting Quick Strip */}
      {organizations.length > 0 && (
        <section className="cb-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">
              Organizations &amp; Barangay Activity Votes
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isStaff
                ? `Manage ${organizations.length} active organization${organizations.length > 1 ? 's' : ''} and ${organizationActivities.filter((a) => a.status === 'open').length} open community activity polls`
                : currentUid && organizationMembers.some((m) => m.userId === currentUid && m.status === 'active')
                  ? `You are an active member · ${organizationActivities.filter((a) => a.status === 'open').length} open community activity polls (Sports, Feeding Programs, Clean-Up)`
                  : `Join ${organizations.length} active organization${organizations.length > 1 ? 's' : ''} and vote for Sports Activities, Feeding Programs, and barangay projects`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('organizations')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#08172E] hover:bg-[#0E2447] dark:bg-[#1D4ED8] dark:hover:bg-[#1E40AF] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <span>{isStaff ? 'Manage Organizations & Activities' : 'Browse Organizations & Vote Activities'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Charts + Interactive Calendar Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 cb-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                Ballots Cast Overview
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Valid vs. abstained/invalid ballots across elections
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('results')}
              className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Open Full Results
            </button>
          </div>
          <div className="h-64 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1E3B',
                      borderColor: '#1E3A68',
                      borderRadius: '12px',
                      color: '#F8FAFC',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="votes" name="Valid Ballots" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="invalid" name="Abstained/Invalid" fill="#94A3B8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                No election ballot tallies recorded yet.
              </div>
            )}
          </div>
        </div>

        {/* Election & Debate Calendar */}
        <div className="lg:col-span-5 cb-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                {calMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
              </h3>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-400 font-medium">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-xs font-mono tabular-nums">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`empty-${i}`} className="h-8" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const hasEvent = Boolean(eventsByDay[day]?.length);
              const isSelected = selectedDay === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`h-8 rounded-lg flex flex-col items-center justify-center transition-colors ${
                    isSelected
                      ? 'bg-[#0B1E3B] dark:bg-[#1D4ED8] text-white font-semibold'
                      : hasEvent
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Schedule for {calMonth.toLocaleString('en-US', { month: 'short' })} {selectedDay}
            </p>
            {(eventsByDay[selectedDay] || []).length > 0 ? (
              eventsByDay[selectedDay]!.map((ev, i) => (
                <p key={i} className="text-xs text-slate-700 dark:text-slate-200">
                  <span className="font-semibold text-[#1D4ED8] dark:text-blue-400">{ev.kind}</span> · {ev.title}
                </p>
              ))
            ) : (
              <p className="text-xs text-slate-400">No scheduled elections or debates on this date.</p>
            )}
          </div>
        </div>
      </div>

      {/* Recent Activity & Notifications Split */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="cb-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">Notifications</h3>
            <span className="text-xs text-slate-500 tabular-nums">{notifications.length} total</span>
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-400">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.slice(0, 5).map((n) => (
                <div key={n.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{n.title}</p>
                    <span className="text-xs text-slate-400 font-mono tabular-nums">
                      {n.createdAt ? new Date(n.createdAt).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cb-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">Recent Audit Activity</h3>
            {isStaff && (
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                View Security Log
              </button>
            )}
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-slate-400">
              {isStaff ? 'Audit entries appear here as actions occur.' : 'Audit logs are restricted to Election Officers and Admins.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{log.action}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {log.actorEmail || log.actorUid} · {log.details}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
