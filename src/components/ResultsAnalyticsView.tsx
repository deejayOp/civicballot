import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Printer, Sparkles, Trophy } from 'lucide-react';
import type {
  AiElectionAnalysis,
  Candidate,
  Election,
  LanguageCode,
  Position,
  VoterRecord,
} from '../types/election';
import { TRANSLATIONS } from '../lib/i18n';
import {
  fetchElectionPositionsAndCandidates,
  subscribeToElectionDetails,
} from '../lib/supabaseService';
import { apiClient } from '../lib/api';
import { RefreshButton } from './RefreshButton';

const PIE_COLORS = ['#1D4ED8', '#0EA5E9', '#16A34A', '#D97706', '#6366F1', '#DC2626'];

interface ResultsAnalyticsViewProps {
  lang: LanguageCode;
  elections: Election[];
  voters: VoterRecord[];
  initialElectionId?: string;
  onRefresh?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const ResultsAnalyticsView: React.FC<ResultsAnalyticsViewProps> = ({
  lang,
  elections,
  voters,
  initialElectionId,
  onRefresh,
  onNotify,
}) => {
  const t = TRANSLATIONS[lang];
  const [selectedId, setSelectedId] = useState<string>(initialElectionId || elections[0]?.id || '');
  const [positions, setPositions] = useState<Position[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [chartType, setChartType] = useState<'bar' | 'pie'>('bar');
  const [aiAnalysis, setAiAnalysis] = useState<AiElectionAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    if (!selectedId && elections[0]) setSelectedId(elections[0].id);
  }, [elections, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    setAiAnalysis(null);
    setAiError('');
    return subscribeToElectionDetails(selectedId, setPositions, setCandidates);
  }, [selectedId]);

  const election = elections.find((e) => e.id === selectedId);
  const electionVotersCount = useMemo(() => {
    const count = voters.filter((v) => v.electionId === selectedId && v.approvalStatus === 'approved').length;
    return Math.max(count, election?.totalBallotsCast || 0);
  }, [voters, selectedId, election]);

  const handleRefreshResults = async () => {
    await onRefresh?.();
    if (selectedId) {
      const { positions: p, candidates: c } = await fetchElectionPositionsAndCandidates(selectedId);
      setPositions(p);
      setCandidates(c);
    }
    onNotify?.('Live election tally refreshed.');
  };

  const turnoutPct = useMemo(() => {
    if (!election || electionVotersCount === 0) return 0;
    return Math.min(100, ((election.totalBallotsCast || 0) / electionVotersCount) * 100);
  }, [election, electionVotersCount]);

  const handleRunAiAnalytics = async () => {
    if (!election) return;
    setAiLoading(true);
    setAiError('');
    try {
      const payload = {
        title: election.title,
        status: election.status,
        totalBallotsCast: election.totalBallotsCast,
        invalidBallots: election.invalidBallots,
        registeredVoters: electionVotersCount,
        turnoutPercent: Number(turnoutPct.toFixed(1)),
        positions: positions.map((p) => ({
          title: p.title,
          maxWinners: p.maxWinners,
          candidates: candidates
            .filter((c) => c.positionId === p.id)
            .map((c) => ({ name: c.name, party: c.party, votes: c.voteCount || 0 })),
        })),
      };
      const res = await apiClient.generateAiAnalytics(payload, lang);
      setAiAnalysis(res.analysis);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Failed to generate AI analytics.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t.labels.liveTally}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time vote count, automatic winner projection, turnout metrics, and printable canvass sheet
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          >
            {elections.map((e) => (
              <option key={e.id} value={e.id}>{e.title}</option>
            ))}
          </select>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                chartType === 'bar' ? 'bg-white dark:bg-slate-800 shadow-sm' : 'text-slate-500'
              }`}
            >
              Bar Graph
            </button>
            <button
              type="button"
              onClick={() => setChartType('pie')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                chartType === 'pie' ? 'bg-white dark:bg-slate-800 shadow-sm' : 'text-slate-500'
              }`}
            >
              Pie Graph
            </button>
          </div>
          <RefreshButton onRefresh={handleRefreshResults} label="Refresh" />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Printer className="w-4 h-4" />
            Printable Results
          </button>
          <button
            type="button"
            disabled={aiLoading || !election}
            onClick={() => void handleRunAiAnalytics()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white text-xs font-medium shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            {aiLoading ? 'Analyzing…' : t.actions.analyzeWithAi}
          </button>
        </div>
      </div>

      {!election ? (
        <div className="cb-card p-10 text-center text-sm text-slate-500">
          Select an election to inspect live results.
        </div>
      ) : (
        <>
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="cb-card p-4">
              <p className="text-xs text-slate-500">Total Ballots Cast</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                {(election.totalBallotsCast || 0).toLocaleString()}
              </p>
            </div>
            <div className="cb-card p-4">
              <p className="text-xs text-slate-500">{t.labels.turnout}</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#1D4ED8] dark:text-blue-400">{turnoutPct.toFixed(1)}%</p>
            </div>
            <div className="cb-card p-4">
              <p className="text-xs text-slate-500">Invalid / Abstained</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">
                {(election.invalidBallots || 0).toLocaleString()}
              </p>
            </div>
            <div className="cb-card p-4">
              <p className="text-xs text-slate-500">Contested Positions</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-slate-900 dark:text-white">{positions.length}</p>
            </div>
          </div>

          {/* AI-Powered Election Analytics Card */}
          {(aiAnalysis || aiError) && (
            <div className="cb-card border-blue-200 dark:border-blue-900 p-6 space-y-4">
              <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                <Sparkles className="w-4 h-4" />
                <h3 className="text-base font-semibold">AI Election Intelligence Report</h3>
              </div>
              {aiError ? (
                <p className="text-sm text-red-600">{aiError}</p>
              ) : (
                aiAnalysis && (
                  <div className="grid md:grid-cols-2 gap-4 text-sm">
                    <div className="space-y-2">
                      <p className="font-semibold text-slate-900 dark:text-white">Executive Summary</p>
                      <p className="text-slate-600 dark:text-slate-300">{aiAnalysis.executiveSummary}</p>
                      <p className="font-semibold text-slate-900 dark:text-white pt-2">Turnout Assessment</p>
                      <p className="text-slate-600 dark:text-slate-300">{aiAnalysis.turnoutAssessment}</p>
                      <p className="font-semibold text-slate-900 dark:text-white pt-2">Integrity Check</p>
                      <p className="text-slate-600 dark:text-slate-300">{aiAnalysis.anomalyCheck}</p>
                    </div>
                    <div className="space-y-2">
                      <p className="font-semibold text-slate-900 dark:text-white">Competitiveness Insights</p>
                      <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-300">
                        {aiAnalysis.competitivenessInsights.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                      <p className="font-semibold text-slate-900 dark:text-white pt-2">Recommendations</p>
                      <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-300">
                        {aiAnalysis.recommendations.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )
              )}
            </div>
          )}

          {/* Per-Position Rankings, Winners & Charts */}
          <div className="space-y-6">
            {positions.map((pos) => {
              const ranked = [...candidates]
                .filter((c) => c.positionId === pos.id)
                .sort((a, b) => (b.voteCount || 0) - (a.voteCount || 0));
              const posTotalVotes = ranked.reduce((s, c) => s + (c.voteCount || 0), 0);

              return (
                <div
                  key={pos.id}
                  className="cb-card p-6 space-y-5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{pos.title}</h3>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {posTotalVotes.toLocaleString()} total votes · Top {pos.maxWinners} seat{pos.maxWinners > 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="grid lg:grid-cols-12 gap-6 items-center">
                    <div className="lg:col-span-7 overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                            <th className="py-2 text-left font-medium">Rank</th>
                            <th className="py-2 text-left font-medium">Candidate</th>
                            <th className="py-2 text-right font-medium">Votes</th>
                            <th className="py-2 text-right font-medium">Share</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {ranked.map((cand, idx) => {
                            const pct = posTotalVotes > 0 ? ((cand.voteCount || 0) / posTotalVotes) * 100 : 0;
                            const isWinner = idx < pos.maxWinners && (cand.voteCount || 0) > 0;
                            return (
                              <tr key={cand.id} className="h-11">
                                <td className="py-2 font-mono tabular-nums text-xs text-slate-500">
                                  #{idx + 1}
                                </td>
                                <td className="py-2">
                                  <div className="flex items-center gap-2.5">
                                    <img
                                      src={cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg'}
                                      alt={cand.name}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        e.currentTarget.src = '/src/assets/images/candidate_portrait_1_1796859490791.jpg';
                                      }}
                                      className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="font-medium text-slate-900 dark:text-white">{cand.name}</span>
                                        {isWinner && (
                                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                            <Trophy className="w-3.5 h-3.5" />
                                            {election.status === 'closed' || election.status === 'archived' ? 'Winner' : 'Leading'}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-slate-400">{cand.party || 'Independent'}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2 text-right font-mono tabular-nums font-semibold">
                                  {(cand.voteCount || 0).toLocaleString()}
                                </td>
                                <td className="py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                  {pct.toFixed(1)}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="lg:col-span-5 h-56">
                      {ranked.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          {chartType === 'bar' ? (
                            <BarChart data={ranked.map((c) => ({ name: c.name.split(' ')[0], votes: c.voteCount || 0 }))}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                              <Tooltip />
                              <Bar dataKey="votes" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                            </BarChart>
                          ) : (
                            <PieChart>
                              <Pie
                                data={ranked.map((c) => ({ name: c.name, value: c.voteCount || 0 }))}
                                dataKey="value"
                                nameKey="name"
                                outerRadius={78}
                                label
                              >
                                {ranked.map((entry, index) => (
                                  <Cell key={entry.id} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                                ))}
                              </Pie>
                              <Tooltip />
                            </PieChart>
                          )}
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-xs text-slate-400">
                          No candidates
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
