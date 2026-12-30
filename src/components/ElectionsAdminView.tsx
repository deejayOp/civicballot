import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Copy,
  ArrowUp,
  ArrowDown,
  Search,
  Eye,
  X,
  Play,
  Square,
  Archive,
  Send,
  CheckCircle2,
  Upload,
  Image as ImageIcon,
} from 'lucide-react';
import type { Candidate, CandidateStatus, Election, ElectionStatus, Organization, Position } from '../types/election';
import {
  duplicateElection,
  fetchElectionPositionsAndCandidates,
  removeCandidate,
  removeElection,
  removePosition,
  saveCandidate,
  saveElection,
  saveOrganization,
  savePosition,
  subscribeToElectionDetails,
  createNotification,
} from '../lib/supabaseService';
import { RefreshButton } from './RefreshButton';

interface ElectionsAdminViewProps {
  elections: Election[];
  organizations: Organization[];
  isStaff: boolean;
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string, electionId?: string) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_PORTRAITS = [
  '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
  '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
  '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
];

type ElectionCategoryKey =
  | 'Barangay'
  | 'SK'
  | 'Activity Poll'
  | 'Local Politics'
  | 'School'
  | 'Cooperative'
  | 'Association';

const ELECTION_CATEGORY_PRESETS: Record<
  ElectionCategoryKey,
  {
    label: string;
    orgType: Organization['type'];
    defaultTitle: string;
    positions: { title: string; maxWinners: number }[];
    starterEntries?: { name: string; party: string; platform: string }[];
  }
> = {
  Barangay: {
    label: 'Barangay Elections',
    orgType: 'Barangay',
    defaultTitle: 'Barangay Council General Election',
    positions: [
      { title: 'Punong Barangay (Captain)', maxWinners: 1 },
      { title: 'Barangay Kagawad', maxWinners: 7 },
    ],
  },
  SK: {
    label: 'SK (Sangguniang Kabataan)',
    orgType: 'SK',
    defaultTitle: 'Sangguniang Kabataan (SK) Election',
    positions: [
      { title: 'SK Chairperson', maxWinners: 1 },
      { title: 'SK Kagawad', maxWinners: 7 },
    ],
  },
  'Activity Poll': {
    label: 'Barangay / SK Activity Poll',
    orgType: 'SK',
    defaultTitle: 'SK Youth Project Referendum',
    positions: [
      { title: 'Priority Barangay/SK Activity', maxWinners: 1 },
    ],
    starterEntries: [
      {
        name: 'Basketball League',
        party: 'Youth Sports Program',
        platform: 'Inter-purok youth basketball tournament and sports equipment support.',
      },
      {
        name: 'Scholarship Program',
        party: 'Education Assistance',
        platform: 'Educational stipends and school supply grants for qualified youth.',
      },
      {
        name: 'Clean-Up Drive',
        party: 'Community & Environment',
        platform: 'Monthly barangay coastal, canal, and street waste-segregation drive.',
      },
    ],
  },
  'Local Politics': {
    label: 'Local Politics (Mayor / Representative / Council)',
    orgType: 'Association',
    defaultTitle: 'Municipal & District Representative Election',
    positions: [
      { title: 'Representative', maxWinners: 1 },
      { title: 'Mayor', maxWinners: 1 },
      { title: 'Vice Mayor', maxWinners: 1 },
      { title: 'Councilor', maxWinners: 8 },
    ],
  },
  School: {
    label: 'School / Student Council',
    orgType: 'School',
    defaultTitle: 'Student Council Election',
    positions: [
      { title: 'President', maxWinners: 1 },
      { title: 'Vice President', maxWinners: 1 },
      { title: 'Secretary', maxWinners: 1 },
      { title: 'Treasurer', maxWinners: 1 },
      { title: 'Representative', maxWinners: 4 },
    ],
  },
  Cooperative: {
    label: 'Cooperative',
    orgType: 'Cooperative',
    defaultTitle: 'Cooperative Board Election',
    positions: [
      { title: 'Board Chairperson', maxWinners: 1 },
      { title: 'Board Director', maxWinners: 5 },
      { title: 'Treasurer', maxWinners: 1 },
    ],
  },
  Association: {
    label: 'Association / Organization',
    orgType: 'Association',
    defaultTitle: 'Organization Officers Election',
    positions: [
      { title: 'President', maxWinners: 1 },
      { title: 'Vice President', maxWinners: 1 },
      { title: 'Representative', maxWinners: 2 },
      { title: 'Secretary', maxWinners: 1 },
      { title: 'Board Member', maxWinners: 3 },
    ],
  },
};

export const ElectionsAdminView: React.FC<ElectionsAdminViewProps> = ({
  elections,
  organizations,
  isStaff,
  onRefresh,
  onNavigate,
  onNotify,
}) => {
  const [selectedElectionId, setSelectedElectionId] = useState<string>(elections[0]?.id || '');
  const [positions, setPositions] = useState<Position[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [orgFilter, setOrgFilter] = useState('all');
  const [searchPos, setSearchPos] = useState('');
  const [editingElection, setEditingElection] = useState<Partial<Election> | null>(null);
  const [electionCategory, setElectionCategory] = useState<ElectionCategoryKey>('Barangay');
  const [autoAddCategoryPositions, setAutoAddCategoryPositions] = useState(true);
  const [autoAddStarterEntries, setAutoAddStarterEntries] = useState(true);
  const [editingPos, setEditingPos] = useState<Partial<Position> | null>(null);
  const [editingCand, setEditingCand] = useState<Partial<Candidate> | null>(null);
  const [candCategory, setCandCategory] = useState<ElectionCategoryKey>('Barangay');
  const [candPresetPositionTitle, setCandPresetPositionTitle] = useState<string>('');
  const [previewCand, setPreviewCand] = useState<Candidate | null>(null);
  const [savingCand, setSavingCand] = useState(false);

  const refreshPositionsAndCandidates = async (targetId = selectedElectionId) => {
    if (!targetId) {
      setPositions([]);
      setCandidates([]);
      return;
    }
    const { positions: nextPos, candidates: nextCands } = await fetchElectionPositionsAndCandidates(targetId);
    setPositions(nextPos);
    setCandidates(nextCands);
  };

  useEffect(() => {
    if (!selectedElectionId && elections[0]) {
      setSelectedElectionId(elections[0].id);
    }
  }, [elections, selectedElectionId]);

  useEffect(() => {
    if (!selectedElectionId) {
      setPositions([]);
      setCandidates([]);
      return;
    }
    return subscribeToElectionDetails(selectedElectionId, setPositions, setCandidates);
  }, [selectedElectionId]);

  const filteredElections = useMemo(() => {
    return elections.filter((e) => (orgFilter === 'all' ? true : e.organizationId === orgFilter));
  }, [elections, orgFilter]);

  const selectedElection = elections.find((e) => e.id === selectedElectionId);

  const filteredPositions = useMemo(() => {
    return positions.filter((p) => p.title.toLowerCase().includes(searchPos.toLowerCase()));
  }, [positions, searchPos]);

  const handleStatusChange = async (el: Election, nextStatus: ElectionStatus) => {
    try {
      await saveElection({ ...el, status: nextStatus });
      if (nextStatus === 'open') {
        void createNotification('all', 'election_started', 'Election Started', `${el.title} is now open for online voting.`).catch(() => {});
      } else if (nextStatus === 'closed') {
        void createNotification('all', 'election_closed', 'Election Closed', `${el.title} polling has closed. Final canvassing underway.`).catch(() => {});
      }
      await onRefresh();
      await refreshPositionsAndCandidates(el.id);
      onNotify(`Election status updated to ${nextStatus.toUpperCase()}.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to update election status.');
    }
  };

  const handleMovePosition = async (pos: Position, dir: -1 | 1) => {
    const idx = positions.findIndex((p) => p.id === pos.id);
    const swap = positions[idx + dir];
    if (!swap) return;
    try {
      await Promise.all([
        savePosition({ ...pos, sortOrder: swap.sortOrder }),
        savePosition({ ...swap, sortOrder: pos.sortOrder }),
      ]);
      await refreshPositionsAndCandidates(selectedElectionId);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to reorder position.');
    }
  };

  const resolveCategoryFromOrg = (orgId?: string): ElectionCategoryKey => {
    const org = organizations.find((o) => o.id === orgId);
    if (!org) return 'Barangay';
    if (org.type === 'SK') return 'SK';
    if (org.type === 'School') return 'School';
    if (org.type === 'Cooperative') return 'Cooperative';
    if (org.type === 'Association') return 'Association';
    return 'Barangay';
  };

  const handleSaveElectionForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingElection?.title || editingElection.title.trim().length < 3) {
      onNotify('Election title must be at least 3 characters.');
      return;
    }
    try {
      const preset = ELECTION_CATEGORY_PRESETS[electionCategory];
      let orgId = editingElection.organizationId;
      if (!orgId || orgId === 'org_default') {
        const matchingOrg = organizations.find((o) => o.type === preset.orgType);
        orgId =
          matchingOrg?.id ||
          (await saveOrganization({
            name: `${preset.label} Body`,
            type: preset.orgType,
            status: 'active',
          }));
      }
      const isNew = !editingElection.id;
      const id = await saveElection({ ...editingElection, organizationId: orgId });
      if (isNew && autoAddCategoryPositions) {
        let firstPosId = '';
        for (let i = 0; i < preset.positions.length; i++) {
          const p = preset.positions[i]!;
          const posId = await savePosition({
            electionId: id,
            title: p.title,
            maxWinners: p.maxWinners,
            sortOrder: i + 1,
          });
          if (i === 0) firstPosId = posId;
        }
        if (autoAddStarterEntries && preset.starterEntries && firstPosId) {
          for (let j = 0; j < preset.starterEntries.length; j++) {
            const entry = preset.starterEntries[j]!;
            await saveCandidate({
              electionId: id,
              positionId: firstPosId,
              organizationId: orgId,
              name: entry.name,
              party: entry.party,
              platform: entry.platform,
              ballotNumber: j + 1,
              status: 'approved',
              photoUrl: DEFAULT_PORTRAITS[j % DEFAULT_PORTRAITS.length],
              posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
            });
          }
        }
      }
      setEditingElection(null);
      setSelectedElectionId(id);
      await Promise.all([onRefresh(), refreshPositionsAndCandidates(id)]);
      onNotify(
        isNew && autoAddCategoryPositions
          ? `Election saved with ${preset.label} setup.`
          : 'Election saved.',
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to save election.');
    }
  };

  const handleApplyCategoryPositions = async (cat: ElectionCategoryKey) => {
    if (!selectedElectionId) return;
    const preset = ELECTION_CATEGORY_PRESETS[cat];
    try {
      const existingTitles = new Map(positions.map((p) => [p.title.toLowerCase(), p.id]));
      let order = positions.length + 1;
      let added = 0;
      let firstPosId = '';
      for (const p of preset.positions) {
        const existingId = existingTitles.get(p.title.toLowerCase());
        if (!existingId) {
          const posId = await savePosition({
            electionId: selectedElectionId,
            title: p.title,
            maxWinners: p.maxWinners,
            sortOrder: order++,
          });
          if (!firstPosId) firstPosId = posId;
          added++;
        } else if (!firstPosId) {
          firstPosId = existingId;
        }
      }

      let entriesAdded = 0;
      if (preset.starterEntries && firstPosId) {
        const existingEntries = candidates.filter((c) => c.positionId === firstPosId);
        if (existingEntries.length === 0) {
          for (let j = 0; j < preset.starterEntries.length; j++) {
            const entry = preset.starterEntries[j]!;
            await saveCandidate({
              electionId: selectedElectionId,
              positionId: firstPosId,
              organizationId: selectedElection?.organizationId || '',
              name: entry.name,
              party: entry.party,
              platform: entry.platform,
              ballotNumber: j + 1,
              status: 'approved',
              photoUrl: DEFAULT_PORTRAITS[j % DEFAULT_PORTRAITS.length],
              posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
            });
            entriesAdded++;
          }
        }
      }

      await refreshPositionsAndCandidates(selectedElectionId);
      onNotify(
        added > 0 || entriesAdded > 0
          ? `Added ${added} ${preset.label} position(s)${entriesAdded > 0 ? ` and ${entriesAdded} starter options` : ''}.`
          : `All ${preset.label} positions already exist in this election.`,
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to load category positions.');
    }
  };

  const handleSavePositionForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPos?.title || !selectedElectionId) return;
    try {
      await savePosition({
        ...editingPos,
        electionId: selectedElectionId,
        sortOrder: editingPos.sortOrder ?? positions.length + 1,
      });
      setEditingPos(null);
      await refreshPositionsAndCandidates(selectedElectionId);
      onNotify('Position saved and added to the ballot.');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to save position.');
    }
  };

  const openAddCandidateModal = () => {
    if (!selectedElection) return;
    const cat = resolveCategoryFromOrg(selectedElection.organizationId);
    const preset = ELECTION_CATEGORY_PRESETS[cat];
    const firstPos = positions[0];
    setCandCategory(cat);
    setCandPresetPositionTitle(firstPos ? firstPos.title : preset.positions[0]?.title || 'Representative');
    const posCands = firstPos ? candidates.filter((c) => c.positionId === firstPos.id) : [];
    const maxSlot = posCands.reduce((m, c) => Math.max(m, c.ballotNumber || 0), 0);
    setEditingCand({
      electionId: selectedElection.id,
      positionId: firstPos?.id || '',
      name: '',
      party: 'Independent',
      ballotNumber: maxSlot + 1,
      status: 'approved',
      photoUrl: DEFAULT_PORTRAITS[candidates.length % DEFAULT_PORTRAITS.length],
      posterUrl: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
    });
  };

  const handleSaveCandidateForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCand?.name || !selectedElectionId) return;
    setSavingCand(true);
    try {
      let targetPosId = editingCand.positionId || '';
      if (!targetPosId) {
        const chosenTitle =
          candPresetPositionTitle.trim() ||
          ELECTION_CATEGORY_PRESETS[candCategory].positions[0]?.title ||
          'Representative';
        const existingPos = positions.find(
          (p) => p.title.toLowerCase() === chosenTitle.toLowerCase(),
        );
        if (existingPos) {
          targetPosId = existingPos.id;
        } else {
          const presetMatch = ELECTION_CATEGORY_PRESETS[candCategory].positions.find(
            (p) => p.title.toLowerCase() === chosenTitle.toLowerCase(),
          );
          targetPosId = await savePosition({
            electionId: selectedElectionId,
            title: chosenTitle,
            maxWinners: presetMatch?.maxWinners || 1,
            sortOrder: positions.length + 1,
          });
        }
      }

      await saveCandidate({
        ...editingCand,
        electionId: selectedElectionId,
        positionId: targetPosId,
        organizationId: selectedElection?.organizationId || '',
        status: editingCand.status || 'approved',
      });
      setEditingCand(null);
      await Promise.all([refreshPositionsAndCandidates(selectedElectionId), onRefresh()]);
      onNotify('Candidate saved and displayed on the election ballot!');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to save candidate.');
    } finally {
      setSavingCand(false);
    }
  };

  const compressImageFile = (file: File, maxDim: number, quality = 0.84): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = () => {
        const src = typeof reader.result === 'string' ? reader.result : '';
        if (!src) {
          reject(new Error('Invalid image file.'));
          return;
        }
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported image format.'));
        img.onload = () => {
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src.slice(0, 480000));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed);
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });

  const handleFileUpload =
    (field: 'bannerUrl' | 'photoUrl' | 'posterUrl', target: 'election' | 'cand') =>
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const maxDim = field === 'photoUrl' ? 380 : 960;
        const compressed = await compressImageFile(file, maxDim, 0.84);
        if (target === 'election') {
          setEditingElection((prev) => (prev ? { ...prev, bannerUrl: compressed } : prev));
        } else {
          setEditingCand((prev) => (prev ? { ...prev, [field]: compressed } : prev));
        }
        onNotify(
          field === 'photoUrl'
            ? 'Candidate profile picture uploaded and optimized!'
            : field === 'posterUrl'
              ? 'Campaign poster uploaded!'
              : 'Election banner uploaded!',
        );
      } catch (err: unknown) {
        onNotify(err instanceof Error ? err.message : 'Failed to process image.');
      }
    };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Elections, Positions & Candidates</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure schedules, ballot positions, multi-winner limits, and official candidate slates
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <RefreshButton
            onRefresh={async () => {
              await Promise.all([onRefresh(), refreshPositionsAndCandidates()]);
              onNotify('Elections and ballot candidates refreshed.');
            }}
            label="Refresh"
          />
          {isStaff && (
            <button
              type="button"
              onClick={() => {
                setElectionCategory('Barangay');
                setAutoAddCategoryPositions(true);
                setEditingElection({
                  organizationId: organizations[0]?.id || 'org_default',
                  title: '',
                  description: '',
                  status: 'draft',
                  startAt: new Date().toISOString().slice(0, 16),
                  endAt: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 16),
                  allowQrVoting: true,
                  requireFaceVerification: false,
                });
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Election
            </button>
          )}
        </div>
      </div>

      {/* Organization Filter + Elections Selector */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-3">
          <select
            value={orgFilter}
            onChange={(e) => setOrgFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
          >
            <option value="all">All Organizations</option>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>

          <div className="space-y-2">
            {filteredElections.map((el) => {
              const orgName = organizations.find((o) => o.id === el.organizationId)?.name || 'Organization';
              const active = el.id === selectedElectionId;
              return (
                <div
                  key={el.id}
                  onClick={() => setSelectedElectionId(el.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedElectionId(el.id)}
                  className={`cb-card cb-card-interactive p-4 rounded-xl border cursor-pointer ${
                    active
                      ? 'bg-blue-50/70 dark:bg-blue-950/35 border-[#1D4ED8]'
                      : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {orgName} · {el.status.toUpperCase()}
                      </p>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 line-clamp-2">
                        {el.title}
                      </h3>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                    <span>{new Date(el.startAt).toLocaleDateString()}</span>
                    <span>{el.totalBallotsCast} ballots</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Election Builder */}
        <div className="lg:col-span-8 space-y-6">
          {selectedElection ? (
            <>
              <div className="cb-card border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="h-1 w-full bg-gradient-to-r from-[#08172E] via-[#1D4ED8] to-[#D97706]" />
                <div className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Status: <strong className="text-slate-900 dark:text-white uppercase">{selectedElection.status}</strong> ·{' '}
                      {selectedElection.allowQrVoting ? 'QR Voting Enabled' : 'Standard Login'} ·{' '}
                      {selectedElection.requireFaceVerification ? 'Face Check Required' : 'Face Check Optional'}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">{selectedElection.title}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{selectedElection.description}</p>
                  </div>
                  {isStaff && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingElection(selectedElection)}
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        title="Edit Election"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void duplicateElection(selectedElection)
                            .then(onRefresh)
                            .then(() => onNotify('Election duplicated as draft.'))
                            .catch((err: unknown) =>
                              onNotify(err instanceof Error ? err.message : 'Failed to duplicate election.'),
                            )
                        }
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        title="Duplicate Election"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void removeElection(selectedElection.id)
                            .then(() => {
                              setSelectedElectionId('');
                              return onRefresh();
                            })
                            .then(() => onNotify('Election deleted.'))
                            .catch((err: unknown) =>
                              onNotify(err instanceof Error ? err.message : 'Failed to delete election.'),
                            )
                        }
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        title="Delete Election"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Workflow Action Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {isStaff && selectedElection.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedElection, 'published')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Publish Election
                    </button>
                  )}
                  {isStaff && (selectedElection.status === 'published' || selectedElection.status === 'draft') && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedElection, 'open')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Open Voting
                    </button>
                  )}
                  {isStaff && selectedElection.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedElection, 'closed')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Close Voting
                    </button>
                  )}
                  {isStaff && selectedElection.status === 'closed' && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedElection, 'archived')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      Archive Election
                    </button>
                  )}
                  {isStaff && selectedElection.status !== 'open' && candidates.length > 0 && (
                    <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                      Click Open Voting so voters can cast ballots for these candidates.
                    </span>
                  )}
                  {selectedElection.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('voting', selectedElection.id)}
                      className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                    >
                      Open Ballot Booth
                    </button>
                  )}
                </div>
                </div>
              </div>

              {/* Positions & Candidates Section */}
              <div className="cb-card border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchPos}
                      onChange={(e) => setSearchPos(e.target.value)}
                      placeholder="Search positions..."
                      className="w-full pl-9 pr-3 py-1.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <RefreshButton
                      onRefresh={async () => {
                        await refreshPositionsAndCandidates(selectedElection.id);
                        onNotify('Ballot positions & candidates refreshed.');
                      }}
                      label="Refresh Ballot"
                    />
                    {isStaff && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingPos({
                              electionId: selectedElection.id,
                              title: '',
                              maxWinners: 1,
                              sortOrder: positions.length + 1,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Position
                        </button>
                        <button
                          type="button"
                          onClick={openAddCandidateModal}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Candidate
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isStaff && (
                  <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] font-medium text-slate-500 mr-1">Quick-load category positions:</span>
                    {(Object.keys(ELECTION_CATEGORY_PRESETS) as ElectionCategoryKey[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => void handleApplyCategoryPositions(cat)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-400 transition-colors"
                      >
                        + {cat}
                      </button>
                    ))}
                  </div>
                )}

                {filteredPositions.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    No positions defined yet. Click a category above (Barangay, SK, Local Politics, School, Cooperative) or click Add Candidate directly.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {filteredPositions.map((pos, posIdx) => {
                      const posCandidates = candidates.filter((c) => c.positionId === pos.id);
                      return (
                        <div key={pos.id} className="border-t border-slate-100 dark:border-slate-800 pt-4 first:border-t-0 first:pt-0 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                                {String(posIdx + 1).padStart(2, '0')}. {pos.title}
                              </h4>
                              <p className="text-xs text-slate-500">
                                Max Winners: {pos.maxWinners} · {posCandidates.length} Candidates
                              </p>
                            </div>
                            {isStaff && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleMovePosition(pos, -1)}
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                  title="Move Up"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleMovePosition(pos, 1)}
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                  title="Move Down"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingPos(pos)}
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void removePosition(selectedElection.id, pos.id)
                                      .then(() => refreshPositionsAndCandidates(selectedElection.id))
                                      .then(() => onNotify('Position removed.'))
                                      .catch((err: unknown) =>
                                        onNotify(err instanceof Error ? err.message : 'Failed to remove position.'),
                                      )
                                  }
                                  className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {posCandidates.length === 0 ? (
                            <p className="text-xs text-slate-400">
                              No candidates filed for {pos.title} yet. Click Add Candidate to place one on this ballot.
                            </p>
                          ) : (
                            <div className="grid sm:grid-cols-2 gap-3">
                              {posCandidates.map((cand) => (
                                <div
                                  key={cand.id}
                                  className="cb-card cb-card-interactive flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <img
                                      src={cand.photoUrl || DEFAULT_PORTRAITS[0]}
                                      alt={cand.name}
                                      referrerPolicy="no-referrer"
                                      onError={(e) => {
                                        e.currentTarget.src = DEFAULT_PORTRAITS[0];
                                      }}
                                      className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                        #{cand.ballotNumber} {cand.name}
                                      </p>
                                      <p className="text-xs text-slate-500 truncate">
                                        {cand.party || 'Independent'} ·{' '}
                                        <span
                                          className={
                                            cand.status === 'approved'
                                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                              : 'font-semibold text-amber-600 dark:text-amber-400'
                                          }
                                        >
                                          {cand.status}
                                        </span>
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {isStaff && cand.status !== 'approved' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void saveCandidate({ ...cand, status: 'approved' })
                                            .then(() => refreshPositionsAndCandidates(selectedElection.id))
                                            .then(() => onNotify(`${cand.name} approved for ballot.`))
                                        }
                                        className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                        title="Approve for Ballot"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setPreviewCand(cand)}
                                      className="p-1.5 rounded text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                      title="Candidate Preview"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                    {isStaff && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => setEditingCand(cand)}
                                          className="p-1.5 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void removeCandidate(selectedElection.id, cand.id)
                                              .then(() => refreshPositionsAndCandidates(selectedElection.id))
                                              .then(() => onNotify('Candidate removed.'))
                                              .catch((err: unknown) =>
                                                onNotify(err instanceof Error ? err.message : 'Failed to remove candidate.'),
                                              )
                                          }
                                          className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
              Select or create an election to manage its positions and candidates.
            </div>
          )}
        </div>
      </div>

      {/* Modals for Election, Position, Candidate, and Candidate Preview */}
      {editingElection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleSaveElectionForm(e)}
            className="cb-modal-enter w-full max-w-lg bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {editingElection.id ? 'Edit Election' : 'Create Election'}
              </h3>
              <button type="button" onClick={() => setEditingElection(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Election Category</label>
                <select
                  value={electionCategory}
                  onChange={(e) => {
                    const cat = e.target.value as ElectionCategoryKey;
                    setElectionCategory(cat);
                    const preset = ELECTION_CATEGORY_PRESETS[cat];
                    const matchOrg = organizations.find((o) => o.type === preset.orgType);
                    setEditingElection((prev) =>
                      prev
                        ? {
                            ...prev,
                            organizationId: matchOrg?.id || prev.organizationId || '',
                            title: prev.title ? prev.title : preset.defaultTitle,
                          }
                        : prev,
                    );
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  {(Object.keys(ELECTION_CATEGORY_PRESETS) as ElectionCategoryKey[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {ELECTION_CATEGORY_PRESETS[cat].label}
                    </option>
                  ))}
                </select>
                {!editingElection.id && (
                  <div className="space-y-1.5 mt-2">
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoAddCategoryPositions}
                        onChange={(e) => setAutoAddCategoryPositions(e.target.checked)}
                      />
                      <span>
                        Auto-add positions ({ELECTION_CATEGORY_PRESETS[electionCategory].positions.map((p) => p.title).join(', ')})
                      </span>
                    </label>
                    {ELECTION_CATEGORY_PRESETS[electionCategory].starterEntries && autoAddCategoryPositions && (
                      <label className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoAddStarterEntries}
                          onChange={(e) => setAutoAddStarterEntries(e.target.checked)}
                        />
                        <span>
                          Include starter activity choices (Basketball League, Scholarship Program, Clean-Up Drive)
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Organization</label>
                <select
                  value={editingElection.organizationId || ''}
                  onChange={(e) => setEditingElection({ ...editingElection, organizationId: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  {organizations.length === 0 ? (
                    <option value="">Auto-Create {ELECTION_CATEGORY_PRESETS[electionCategory].label} Organization</option>
                  ) : (
                    organizations.map((o) => (
                      <option key={o.id} value={o.id}>{o.name} ({o.type})</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Election Title</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={editingElection.title || ''}
                  onChange={(e) => setEditingElection({ ...editingElection, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Start Schedule</label>
                  <input
                    type="datetime-local"
                    required
                    value={(editingElection.startAt || '').slice(0, 16)}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const d = new Date(e.target.value);
                      if (!Number.isNaN(d.getTime())) {
                        setEditingElection({ ...editingElection, startAt: d.toISOString() });
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End Schedule</label>
                  <input
                    type="datetime-local"
                    required
                    value={(editingElection.endAt || '').slice(0, 16)}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      const d = new Date(e.target.value);
                      if (!Number.isNaN(d.getTime())) {
                        setEditingElection({ ...editingElection, endAt: d.toISOString() });
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Election Banner</label>
                <input type="file" accept="image/*" onChange={handleFileUpload('bannerUrl', 'election')} className="text-xs" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingElection.description || ''}
                  onChange={(e) => setEditingElection({ ...editingElection, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex items-center gap-6 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingElection.allowQrVoting ?? true}
                    onChange={(e) => setEditingElection({ ...editingElection, allowQrVoting: e.target.checked })}
                  />
                  <span>Enable QR Code Voting</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingElection.requireFaceVerification ?? false}
                    onChange={(e) => setEditingElection({ ...editingElection, requireFaceVerification: e.target.checked })}
                  />
                  <span>Require Face Verification</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingElection(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm rounded-lg bg-blue-700 text-white font-medium">
                Save Election
              </button>
            </div>
          </form>
        </div>
      )}

      {editingPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleSavePositionForm(e)}
            className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{editingPos.id ? 'Edit Position' : 'Add Position'}</h3>
              <button type="button" onClick={() => setEditingPos(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Position Title</label>
                <input
                  type="text"
                  required
                  placeholder="President, Vice President, Secretary..."
                  value={editingPos.title || ''}
                  onChange={(e) => setEditingPos({ ...editingPos, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Max Winners</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={editingPos.maxWinners || 1}
                    onChange={(e) => setEditingPos({ ...editingPos, maxWinners: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Order</label>
                  <input
                    type="number"
                    min={0}
                    value={editingPos.sortOrder ?? 1}
                    onChange={(e) => setEditingPos({ ...editingPos, sortOrder: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingPos.description || ''}
                  onChange={(e) => setEditingPos({ ...editingPos, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingPos(null)} className="px-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-sm rounded-lg bg-blue-700 text-white font-medium">
                Save Position
              </button>
            </div>
          </form>
        </div>
      )}

      {editingCand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={(e) => void handleSaveCandidateForm(e)}
            className="cb-modal-enter w-full max-w-lg bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{editingCand.id ? 'Edit Candidate' : 'Add Candidate'}</h3>
              <button type="button" onClick={() => setEditingCand(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Election Category</label>
                <select
                  value={candCategory}
                  onChange={(e) => {
                    const cat = e.target.value as ElectionCategoryKey;
                    setCandCategory(cat);
                    const firstPreset = ELECTION_CATEGORY_PRESETS[cat].positions[0]?.title || '';
                    setCandPresetPositionTitle(firstPreset);
                    const matchExisting = positions.find(
                      (p) => p.title.toLowerCase() === firstPreset.toLowerCase(),
                    );
                    const nextPosId = matchExisting?.id || '';
                    const posCands = nextPosId ? candidates.filter((c) => c.positionId === nextPosId) : [];
                    const maxSlot = posCands.reduce((m, c) => Math.max(m, c.ballotNumber || 0), 0);
                    setEditingCand({ ...editingCand, positionId: nextPosId, ballotNumber: maxSlot + 1 });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  {(Object.keys(ELECTION_CATEGORY_PRESETS) as ElectionCategoryKey[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {ELECTION_CATEGORY_PRESETS[cat].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Position</label>
                <select
                  value={
                    editingCand.positionId
                      ? `id:${editingCand.positionId}`
                      : `preset:${candPresetPositionTitle}`
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.startsWith('id:')) {
                      const posId = val.slice(3);
                      const posObj = positions.find((p) => p.id === posId);
                      const posCands = candidates.filter((c) => c.positionId === posId);
                      const maxSlot = posCands.reduce((m, c) => Math.max(m, c.ballotNumber || 0), 0);
                      setCandPresetPositionTitle(posObj?.title || '');
                      setEditingCand({ ...editingCand, positionId: posId, ballotNumber: maxSlot + 1 });
                    } else {
                      const title = val.replace(/^preset:/, '');
                      const matchExisting = positions.find(
                        (p) => p.title.toLowerCase() === title.toLowerCase(),
                      );
                      const nextPosId = matchExisting?.id || '';
                      const posCands = nextPosId ? candidates.filter((c) => c.positionId === nextPosId) : [];
                      const maxSlot = posCands.reduce((m, c) => Math.max(m, c.ballotNumber || 0), 0);
                      setCandPresetPositionTitle(title);
                      setEditingCand({ ...editingCand, positionId: nextPosId, ballotNumber: maxSlot + 1 });
                    }
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  {positions.length > 0 && (
                    <optgroup label="Current Election Positions">
                      {positions.map((p) => (
                        <option key={p.id} value={`id:${p.id}`}>
                          {p.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label={`${candCategory} Category Presets`}>
                    {ELECTION_CATEGORY_PRESETS[candCategory].positions.map((p) => (
                      <option key={p.title} value={`preset:${p.title}`}>
                        {p.title}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ballot Number</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editingCand.ballotNumber || 1}
                  onChange={(e) => setEditingCand({ ...editingCand, ballotNumber: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {candCategory === 'Activity Poll' ? 'Candidate / Activity Option Name' : 'Candidate Name'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={candCategory === 'Activity Poll' ? 'e.g. Basketball League, Scholarship Program' : ''}
                  value={editingCand.name || ''}
                  onChange={(e) => setEditingCand({ ...editingCand, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {candCategory === 'Activity Poll' ? 'Program Category / Tag' : 'Political Party / Slate'}
                </label>
                <input
                  type="text"
                  placeholder={candCategory === 'Activity Poll' ? 'e.g. Youth Sports, Education, Environment' : ''}
                  value={editingCand.party || ''}
                  onChange={(e) => setEditingCand({ ...editingCand, party: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Status</label>
                <select
                  value={editingCand.status || 'approved'}
                  onChange={(e) => setEditingCand({ ...editingCand, status: e.target.value as CandidateStatus })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                >
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="withdrawn">Withdrawn</option>
                  <option value="disqualified">Disqualified</option>
                </select>
              </div>
              <div className="sm:col-span-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
                <label className="block text-xs font-semibold text-slate-900 dark:text-white">
                  Candidate Profile Picture
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <img
                    src={editingCand.photoUrl || DEFAULT_PORTRAITS[0]}
                    alt={editingCand.name || 'Candidate photo preview'}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = DEFAULT_PORTRAITS[0];
                    }}
                    className="w-16 h-16 rounded-full object-cover border-2 border-[#1D4ED8]/30 shadow-sm shrink-0"
                  />
                  <div className="flex-1 space-y-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Profile Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleFileUpload('photoUrl', 'cand')(e)}
                          className="hidden"
                        />
                      </label>
                      {DEFAULT_PORTRAITS.map((presetUrl, pIdx) => (
                        <button
                          key={presetUrl}
                          type="button"
                          onClick={() => setEditingCand({ ...editingCand, photoUrl: presetUrl })}
                          title={`Use preset avatar ${pIdx + 1}`}
                          className={`w-7 h-7 rounded-full overflow-hidden border transition-all ${
                            editingCand.photoUrl === presetUrl
                              ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/30 scale-105'
                              : 'border-slate-300 dark:border-slate-700 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={presetUrl} alt={`Preset ${pIdx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                    <input
                      type="url"
                      value={editingCand.photoUrl?.startsWith('data:') ? '' : editingCand.photoUrl || ''}
                      onChange={(e) => setEditingCand({ ...editingCand, photoUrl: e.target.value })}
                      placeholder="Or paste direct photo URL (https://...)"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2">
                <label className="block text-xs font-semibold text-slate-900 dark:text-white">
                  Campaign Poster (Optional)
                </label>
                <div className="flex items-center gap-3">
                  <img
                    src={editingCand.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg'}
                    alt="Campaign poster preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = '/src/assets/images/campaign_poster_civic_1796859490596.jpg';
                    }}
                    className="w-12 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="flex-1 space-y-2 min-w-0">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium cursor-pointer">
                      <ImageIcon className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      <span>Upload Campaign Poster</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleFileUpload('posterUrl', 'cand')(e)}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="url"
                      value={editingCand.posterUrl?.startsWith('data:') ? '' : editingCand.posterUrl || ''}
                      onChange={(e) => setEditingCand({ ...editingCand, posterUrl: e.target.value })}
                      placeholder="Or paste poster URL (https://...)"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Biography</label>
                <textarea
                  rows={2}
                  value={editingCand.biography || ''}
                  onChange={(e) => setEditingCand({ ...editingCand, biography: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Platform & Agenda</label>
                <textarea
                  rows={2}
                  value={editingCand.platform || ''}
                  onChange={(e) => setEditingCand({ ...editingCand, platform: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingCand(null)} className="px-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCand}
                className="px-4 py-2 text-sm rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 text-white font-semibold"
              >
                {savingCand ? 'Saving…' : 'Save Candidate'}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewCand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="cb-modal-enter w-full max-w-lg bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <img
                  src={previewCand.photoUrl || DEFAULT_PORTRAITS[0]}
                  alt={previewCand.name}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = DEFAULT_PORTRAITS[0];
                  }}
                  className="w-16 h-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                />
                <div>
                  <p className="text-xs text-slate-500">
                    Ballot #{previewCand.ballotNumber} · {previewCand.party || 'Independent'}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{previewCand.name}</h3>
                </div>
              </div>
              <button type="button" onClick={() => setPreviewCand(null)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Biography</p>
                <p className="mt-1">{previewCand.biography || 'No biography provided.'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Platform</p>
                <p className="mt-1">{previewCand.platform || 'No platform summary provided.'}</p>
              </div>
              {previewCand.posterUrl && (
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white mb-1.5">Campaign Poster</p>
                  <img
                    src={previewCand.posterUrl}
                    alt={`${previewCand.name} campaign poster`}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-52 object-cover rounded-xl border border-slate-200 dark:border-slate-800"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
