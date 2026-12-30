import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, Printer, Plus, Calendar, Newspaper, Image as ImageIcon, X } from 'lucide-react';
import type {
  Announcement,
  AuditLog,
  Candidate,
  DebateEvent,
  Election,
  Organization,
  VoterRecord,
} from '../types/election';
import {
  fetchElectionPositionsAndCandidates,
  saveAnnouncement,
  saveDebate,
} from '../lib/supabaseService';
import { exportReportExcel, exportReportPdf } from '../lib/exportReports';
import { RefreshButton } from './RefreshButton';

interface ReportsHubViewProps {
  mode: 'reports' | 'hub';
  organizations: Organization[];
  elections: Election[];
  voters: VoterRecord[];
  auditLogs: AuditLog[];
  debates: DebateEvent[];
  announcements: Announcement[];
  isStaff: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({
  mode,
  organizations,
  elections,
  voters,
  auditLogs,
  debates,
  announcements,
  isStaff,
  onRefresh,
  onNotify,
}) => {
  const [reportType, setReportType] = useState<'election' | 'candidate' | 'organization' | 'voter' | 'activity'>('election');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [allCandidates, setAllCandidates] = useState<Candidate[]>([]);
  const [newDebate, setNewDebate] = useState<Partial<DebateEvent> | null>(null);
  const [newAnn, setNewAnn] = useState<Partial<Announcement> | null>(null);
  const [lightboxPoster, setLightboxPoster] = useState<{ url: string; title: string } | null>(null);

  const loadAllCandidates = useCallback(async () => {
    const results = await Promise.all(elections.map((e) => fetchElectionPositionsAndCandidates(e.id)));
    setAllCandidates(results.flatMap((r) => r.candidates));
  }, [elections]);

  useEffect(() => {
    void loadAllCandidates().catch(() => {});
  }, [loadAllCandidates]);

  const handleRefreshAll = async () => {
    await onRefresh();
    await loadAllCandidates().catch(() => {});
  };

  const inDateRange = (iso?: string) => {
    if (!iso) return true;
    const t = new Date(iso).getTime();
    if (dateFrom && t < new Date(dateFrom).getTime()) return false;
    if (dateTo && t > new Date(dateTo).getTime() + 86400000) return false;
    return true;
  };

  const reportData = useMemo(() => {
    if (reportType === 'election') {
      const rows = elections.filter((e) => inDateRange(e.startAt));
      return {
        title: 'Election Summary Report',
        headers: ['Title', 'Organization', 'Status', 'Start', 'End', 'Ballots Cast'],
        rows: rows.map((e) => [
          e.title,
          organizations.find((o) => o.id === e.organizationId)?.name || e.organizationId,
          e.status,
          new Date(e.startAt).toLocaleDateString(),
          new Date(e.endAt).toLocaleDateString(),
          e.totalBallotsCast,
        ]),
        excelRows: rows.map((e) => ({
          Title: e.title,
          Organization: organizations.find((o) => o.id === e.organizationId)?.name || e.organizationId,
          Status: e.status,
          Start: e.startAt,
          End: e.endAt,
          BallotsCast: e.totalBallotsCast,
          InvalidBallots: e.invalidBallots,
        })),
      };
    }
    if (reportType === 'candidate') {
      return {
        title: 'Candidate Slate & Vote Report',
        headers: ['Ballot #', 'Candidate', 'Party', 'Status', 'Votes'],
        rows: allCandidates.map((c) => [c.ballotNumber, c.name, c.party || 'Independent', c.status, c.voteCount || 0]),
        excelRows: allCandidates.map((c) => ({
          BallotNumber: c.ballotNumber,
          Name: c.name,
          Party: c.party || 'Independent',
          Status: c.status,
          Votes: c.voteCount || 0,
        })),
      };
    }
    if (reportType === 'organization') {
      return {
        title: 'Organization Directory Report',
        headers: ['Name', 'Type', 'Status', 'Contact Email', 'Address'],
        rows: organizations.map((o) => [o.name, o.type, o.status, o.contactEmail || '', o.address || '']),
        excelRows: organizations.map((o) => ({
          Name: o.name,
          Type: o.type,
          Status: o.status,
          ContactEmail: o.contactEmail || '',
          Address: o.address || '',
        })),
      };
    }
    if (reportType === 'voter') {
      const rows = voters.filter((v) => inDateRange(v.registeredAt));
      return {
        title: 'Accredited Voter Registry Report',
        headers: ['Voter Number', 'Full Name', 'Organization', 'Status', 'Registered'],
        rows: rows.map((v) => [
          v.voterNumber,
          v.fullName,
          organizations.find((o) => o.id === v.organizationId)?.name || v.organizationId,
          v.approvalStatus,
          v.registeredAt ? new Date(v.registeredAt).toLocaleDateString() : '',
        ]),
        excelRows: rows.map((v) => ({
          VoterNumber: v.voterNumber,
          FullName: v.fullName,
          Organization: organizations.find((o) => o.id === v.organizationId)?.name || v.organizationId,
          Status: v.approvalStatus,
          RegisteredAt: v.registeredAt || '',
        })),
      };
    }
    const rows = auditLogs.filter((l) => inDateRange(l.createdAt));
    return {
      title: 'System Activity & Audit Report',
      headers: ['Action', 'Actor', 'Target', 'Details', 'Timestamp'],
      rows: rows.map((l) => [l.action, l.actorEmail || l.actorUid, l.targetType, l.details || '', new Date(l.createdAt).toLocaleString()]),
      excelRows: rows.map((l) => ({
        Action: l.action,
        Actor: l.actorEmail || l.actorUid,
        TargetType: l.targetType,
        Details: l.details || '',
        CreatedAt: l.createdAt,
      })),
    };
  }, [reportType, elections, organizations, allCandidates, voters, auditLogs, dateFrom, dateTo]);

  if (mode === 'reports') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Official Reports & Exports</h2>
            <p className="text-sm text-slate-500">
              Generate certified Election, Candidate, Organization, Voter, and Activity reports
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RefreshButton
              label="Refresh"
              onRefresh={async () => {
                await handleRefreshAll();
                onNotify('Reports refreshed.');
              }}
            />
            <button
              type="button"
              onClick={() =>
                exportReportPdf(
                  reportData.title,
                  `CivicBallot Commission`,
                  reportData.headers,
                  reportData.rows,
                  `civicballot-${reportType}-report.pdf`,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold shadow-sm"
            >
              <FileDown className="w-4 h-4" />
              PDF Export
            </button>
            <button
              type="button"
              onClick={() =>
                exportReportExcel(
                  [{ name: reportType, rows: reportData.excelRows }],
                  `civicballot-${reportType}-report.xlsx`,
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel Export
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
            >
              <Printer className="w-4 h-4" />
              Print Report
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
            {(
              [
                ['election', 'Election Report'],
                ['candidate', 'Candidate Report'],
                ['organization', 'Organization Report'],
                ['voter', 'Voter Report'],
                ['activity', 'Activity Report'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setReportType(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                  reportType === key
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="cb-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">{reportData.title}</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">{reportData.rows.length} rows</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  {reportData.headers.map((h) => (
                    <th key={h} className="py-2 px-3 text-left font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reportData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={reportData.headers.length} className="py-8 text-center text-slate-400">
                      No records found for this report filter.
                    </td>
                  </tr>
                ) : (
                  reportData.rows.map((row, idx) => (
                    <tr key={idx} className="h-10">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="py-2 px-3 text-slate-700 dark:text-slate-300">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Debates, Announcements & Campaign Poster Gallery Mode
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Debates, Election News & Campaign Gallery
          </h2>
          <p className="text-sm text-slate-500">
            Official debate schedule, commission bulletins, and verified candidate campaign posters
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton
            label="Refresh"
            onRefresh={async () => {
              await handleRefreshAll();
              onNotify('Debates, bulletins, and campaign gallery refreshed.');
            }}
          />
          {isStaff && (
            <>
              <button
                type="button"
                onClick={() =>
                  setNewDebate({
                    electionId: elections[0]?.id || '',
                    title: '',
                    scheduledAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
                    venue: '',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Schedule Debate
              </button>
              <button
                type="button"
                onClick={() => setNewAnn({ title: '', body: '', category: 'Commission Update' })}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                Post Announcement
              </button>
            </>
          )}
        </div>
      </div>

      {/* Debates + Announcements Grid */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="cb-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Calendar className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-semibold">Candidate Debate Schedule</h3>
          </div>
          {debates.length === 0 ? (
            <p className="text-sm text-slate-400">No debates scheduled yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {debates.map((d) => (
                <div key={d.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                    {new Date(d.scheduledAt).toLocaleString()} · {d.venue}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{d.title}</p>
                  {d.speakers && <p className="text-xs text-slate-500">Speakers: {d.speakers}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cb-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Newspaper className="w-4 h-4 text-blue-700" />
            <h3 className="text-base font-semibold">Election News & Announcements</h3>
          </div>
          {announcements.length === 0 ? (
            <p className="text-sm text-slate-400">No bulletins published yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {announcements.map((a) => (
                <div key={a.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <p className="text-xs text-slate-500">
                    {a.category || 'Bulletin'} · {new Date(a.publishedAt).toLocaleDateString()}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{a.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Campaign Poster Gallery */}
      <div className="cb-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ImageIcon className="w-4 h-4 text-blue-700" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">Campaign Poster Gallery</h3>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {allCandidates.length > 0 ? (
            allCandidates.slice(0, 8).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() =>
                  setLightboxPoster({
                    url: c.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
                    title: `${c.name} — ${c.party || 'Independent'}`,
                  })
                }
                className="cb-card-interactive text-left group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-blue-600"
              >
                <div className="aspect-[3/4] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <img
                    src={c.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg'}
                    alt={c.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                </div>
                <div className="p-3">
                  <p className="text-xs text-slate-500">Ballot #{c.ballotNumber} · {c.party || 'Independent'}</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{c.name}</p>
                </div>
              </button>
            ))
          ) : (
            <button
              type="button"
              onClick={() =>
                setLightboxPoster({
                  url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
                  title: 'Official Civic Engagement Campaign Poster',
                })
              }
              className="text-left rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800"
            >
              <div className="aspect-[3/4] bg-slate-100">
                <img
                  src="/src/assets/images/campaign_poster_civic_1796859490596.jpg"
                  alt="Civic Campaign Poster"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3">
                <p className="text-sm font-semibold">Official Civic Unity Poster</p>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Modals */}
      {newDebate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveDebate(newDebate);
                setNewDebate(null);
                await onRefresh();
                onNotify('Debate scheduled.');
              } catch (err: unknown) {
                onNotify(err instanceof Error ? err.message : 'Failed to schedule debate.');
              }
            }}
            className="cb-card cb-modal-enter w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Schedule Candidate Debate</h3>
              <button type="button" onClick={() => setNewDebate(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newDebate.title || ''}
              onChange={(e) => setNewDebate({ ...newDebate, title: e.target.value })}
              placeholder="Debate Title"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <input
              type="datetime-local"
              required
              value={(newDebate.scheduledAt || '').slice(0, 16)}
              onChange={(e) => {
                if (!e.target.value) return;
                const d = new Date(e.target.value);
                if (!Number.isNaN(d.getTime())) {
                  setNewDebate({ ...newDebate, scheduledAt: d.toISOString() });
                }
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder="Venue or Livestream Hall"
              value={newDebate.venue || ''}
              onChange={(e) => setNewDebate({ ...newDebate, venue: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder="Participating Speakers"
              value={newDebate.speakers || ''}
              onChange={(e) => setNewDebate({ ...newDebate, speakers: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewDebate(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm rounded-lg bg-blue-700 text-white font-medium">
                Save Debate
              </button>
            </div>
          </form>
        </div>
      )}

      {newAnn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await saveAnnouncement(newAnn);
                setNewAnn(null);
                await onRefresh();
                onNotify('Announcement published.');
              } catch (err: unknown) {
                onNotify(err instanceof Error ? err.message : 'Failed to publish announcement.');
              }
            }}
            className="cb-card cb-modal-enter w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Publish Announcement</h3>
              <button type="button" onClick={() => setNewAnn(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="Headline"
              value={newAnn.title || ''}
              onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <textarea
              rows={4}
              required
              placeholder="Official bulletin details..."
              value={newAnn.body || ''}
              onChange={(e) => setNewAnn({ ...newAnn, body: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewAnn(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm rounded-lg bg-[#1D4ED8] text-white font-medium">
                Publish
              </button>
            </div>
          </form>
        </div>
      )}

      {lightboxPoster && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-4"
          onClick={() => setLightboxPoster(null)}
        >
          <div className="cb-card cb-modal-enter max-w-md w-full overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <img src={lightboxPoster.url} alt={lightboxPoster.title} referrerPolicy="no-referrer" className="w-full object-cover" />
            <div className="p-4 flex items-center justify-between">
              <p className="text-sm font-semibold">{lightboxPoster.title}</p>
              <button type="button" onClick={() => setLightboxPoster(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
