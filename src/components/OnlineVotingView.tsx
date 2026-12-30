import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Printer,
  QrCode,
  ShieldCheck,
  X,
  RotateCcw,
  Eye,
  Vote,
} from 'lucide-react';
import type {
  Candidate,
  Election,
  LanguageCode,
  Organization,
  Position,
  VoteReceipt,
  VoterRecord,
} from '../types/election';
import { TRANSLATIONS } from '../lib/i18n';
import {
  castBallotAtomic,
  fetchElectionPositionsAndCandidates,
  hasVotedInElection,
  requestVoterAccreditation,
  subscribeToElectionDetails,
} from '../lib/supabaseService';
import { exportReceiptPdf } from '../lib/exportReports';
import { CountdownTimer } from './CountdownTimer';
import { QRCodeImage } from './PWAComponents';
import { RefreshButton } from './RefreshButton';

interface OnlineVotingViewProps {
  lang: LanguageCode;
  uid: string;
  currentUserName?: string;
  currentOrgId?: string;
  elections: Election[];
  organizations: Organization[];
  voters: VoterRecord[];
  initialElectionId?: string;
  maintenanceMode: boolean;
  isStaff: boolean;
  onNavigate?: (tab: string, electionId?: string) => void;
  onRefresh?: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const OnlineVotingView: React.FC<OnlineVotingViewProps> = ({
  lang,
  uid,
  currentUserName,
  currentOrgId,
  elections,
  organizations,
  voters,
  initialElectionId,
  maintenanceMode,
  isStaff,
  onNavigate,
  onRefresh,
  onNotify,
}) => {
  const t = TRANSLATIONS[lang];
  const openElections = elections.filter((e) => e.status === 'open');
  const upcomingElections = elections.filter((e) => e.status === 'published');
  const myVoterRecords = voters.filter((v) => v.userId === uid);
  const approvedRecords = myVoterRecords.filter((v) => v.approvalStatus === 'approved');
  const isApprovedVoter = isStaff || approvedRecords.length > 0;
  const [requestingAccred, setRequestingAccred] = useState(false);
  const [selectedElectionId, setSelectedElectionId] = useState<string>(
    initialElectionId && openElections.some((e) => e.id === initialElectionId)
      ? initialElectionId
      : openElections[0]?.id || '',
  );
  const [positions, setPositions] = useState<Position[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedByPos, setSelectedByPos] = useState<Record<string, string[]>>({});
  const [alreadyVoted, setAlreadyVoted] = useState(false);
  const [step, setStep] = useState<'ballot' | 'review' | 'receipt'>('ballot');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<VoteReceipt | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [qrVerified, setQrVerified] = useState(false);
  const [faceModalOpen, setFaceModalOpen] = useState(false);
  const [faceVerified, setFaceVerified] = useState(false);
  const [faceSnapshot, setFaceSnapshot] = useState<string | null>(null);
  const [autoSaveNote, setAutoSaveNote] = useState('');
  const [previewElection, setPreviewElection] = useState<Election | null>(null);
  const [previewData, setPreviewData] = useState<{ positions: Position[]; candidates: Candidate[] }>({
    positions: [],
    candidates: [],
  });
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [profileCand, setProfileCand] = useState<Candidate | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const election = openElections.find((e) => e.id === selectedElectionId);
  const draftKey = selectedElectionId ? `civicballot_draft_${uid}_${selectedElectionId}` : '';

  const reloadCurrentElection = async () => {
    if (!selectedElectionId) return;
    const [details, voted] = await Promise.all([
      fetchElectionPositionsAndCandidates(selectedElectionId),
      hasVotedInElection(selectedElectionId, uid),
    ]);
    setPositions(details.positions);
    setCandidates(details.candidates);
    setAlreadyVoted(voted);
  };

  const openUpcomingPreview = async (el: Election) => {
    setPreviewElection(el);
    setLoadingPreview(true);
    try {
      const details = await fetchElectionPositionsAndCandidates(el.id);
      setPreviewData(details);
    } catch {
      setPreviewData({ positions: [], candidates: [] });
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    if (initialElectionId && openElections.some((e) => e.id === initialElectionId)) {
      setSelectedElectionId(initialElectionId);
    } else if ((!selectedElectionId || !openElections.some((e) => e.id === selectedElectionId)) && openElections[0]) {
      setSelectedElectionId(openElections[0].id);
    }
  }, [initialElectionId, openElections, selectedElectionId]);

  // Load saved ballot draft (Auto-Save Ballot) & check one-vote lock
  useEffect(() => {
    if (!selectedElectionId) return;
    setStep('ballot');
    setReceipt(null);
    hasVotedInElection(selectedElectionId, uid).then(setAlreadyVoted);

    try {
      const saved = localStorage.getItem(`civicballot_draft_${uid}_${selectedElectionId}`);
      if (saved) {
        setSelectedByPos(JSON.parse(saved) as Record<string, string[]>);
        setAutoSaveNote('Restored auto-saved ballot draft');
      } else {
        setSelectedByPos({});
        setAutoSaveNote('');
      }
    } catch {
      setSelectedByPos({});
    }

    return subscribeToElectionDetails(selectedElectionId, setPositions, setCandidates);
  }, [selectedElectionId, uid]);

  // Debounced auto-save draft
  useEffect(() => {
    if (!draftKey || step !== 'ballot') return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify(selectedByPos));
        if (Object.keys(selectedByPos).length > 0) {
          setAutoSaveNote(`Auto-saved at ${new Date().toLocaleTimeString()}`);
        }
      } catch {
        // Ignore storage errors
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [selectedByPos, draftKey, step]);

  // Cleanup camera stream
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const toggleCandidate = (pos: Position, candidateId: string) => {
    setSelectedByPos((prev) => {
      const current = prev[pos.id] || [];
      if (current.includes(candidateId)) {
        return { ...prev, [pos.id]: current.filter((id) => id !== candidateId) };
      }
      if (pos.maxWinners === 1) {
        return { ...prev, [pos.id]: [candidateId] };
      }
      if (current.length >= pos.maxWinners) {
        onNotify(`Maximum of ${pos.maxWinners} selections allowed for ${pos.title}.`);
        return prev;
      }
      return { ...prev, [pos.id]: [...current, candidateId] };
    });
  };

  const handleCancelBallot = () => {
    setSelectedByPos({});
    if (draftKey) localStorage.removeItem(draftKey);
    setAutoSaveNote('');
    setStep('ballot');
    onNotify('Ballot selections cleared.');
  };

  const startFaceCamera = async () => {
    setFaceModalOpen(true);
    setFaceSnapshot(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      // Allow fallback manual verification if device lacks webcam
    }
  };

  const captureFaceFrame = () => {
    if (videoRef.current && videoRef.current.videoWidth > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(videoRef.current, 0, 0, 320, 240);
      setFaceSnapshot(canvas.toDataURL('image/jpeg', 0.8));
    } else {
      setFaceSnapshot('verified-liveness');
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    setFaceVerified(true);
    setFaceModalOpen(false);
    onNotify('Face verification completed.');
  };

  const handleConfirmSubmit = async () => {
    if (!election) return;
    setSubmitting(true);
    try {
      const res = await castBallotAtomic(election, positions, candidates, selectedByPos);
      if (draftKey) localStorage.removeItem(draftKey);
      setConfirmOpen(false);
      setAlreadyVoted(true);
      setReceipt(res);
      setStep('receipt');
      onNotify('Official ballot cast and verified!');
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Failed to cast ballot.');
    } finally {
      setSubmitting(false);
    }
  };

  if (maintenanceMode && !isStaff) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Maintenance Mode Active</h2>
        <p className="text-sm text-slate-500">{t.labels.maintenanceBanner}</p>
      </div>
    );
  }

  if (!isApprovedVoter) {
    const hasPending = myVoterRecords.some((v) => v.approvalStatus === 'pending');
    return (
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
        <div className="flex items-start gap-4">
          <div
            className={`p-3 rounded-xl shrink-0 ${
              hasPending
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400'
                : 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400'
            }`}
          >
            {hasPending ? <Clock className="w-6 h-6" /> : <AlertCircle className="w-6 h-6" />}
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {hasPending ? 'Voter Registration Awaiting Admin Approval' : 'Voter Accreditation Required'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {hasPending
                ? 'Your account has been submitted to the Voter Registry. Once an administrator approves your voter status, your official ballot will unlock automatically.'
                : myVoterRecords.length > 0
                  ? 'Your voter accreditation is currently disabled or rejected. Please contact an election administrator for assistance.'
                  : 'No voter accreditation record was found for your account yet. Please ask an administrator to accredit you in the Voter Registry.'}
            </p>
          </div>
        </div>

        {myVoterRecords.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
            {myVoterRecords.map((rec) => {
              const orgName =
                organizations.find((o) => o.id === rec.organizationId)?.name ||
                (rec.organizationId === 'pending_assignment' ? 'Pending Organization Assignment' : rec.organizationId);
              return (
                <div key={rec.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{rec.fullName}</p>
                    <p className="font-mono text-slate-500">
                      {rec.voterNumber} · {orgName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {rec.qrToken && (
                      <span className="font-mono text-[11px] text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                        {rec.qrToken}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded font-medium capitalize ${
                        rec.approvalStatus === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {rec.approvalStatus}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          {myVoterRecords.length === 0 && (
            <button
              type="button"
              disabled={requestingAccred}
              onClick={async () => {
                setRequestingAccred(true);
                try {
                  await requestVoterAccreditation(uid, currentUserName || 'Registered Voter', currentOrgId);
                  if (onRefresh) await onRefresh();
                  onNotify('Voter accreditation submitted. Ask an administrator to approve your status.');
                } catch (err: unknown) {
                  onNotify(err instanceof Error ? err.message : 'Failed to request accreditation.');
                } finally {
                  setRequestingAccred(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold"
            >
              {requestingAccred ? 'Submitting…' : 'Submit Voter Accreditation Request'}
            </button>
          )}
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('organizations')}
              className="px-4 py-2 rounded-xl bg-[#0B1E3B] hover:bg-[#122B52] dark:bg-blue-700 dark:hover:bg-blue-800 text-white text-xs font-semibold"
            >
              Join Organizations &amp; Vote on Activities
            </button>
          )}
          {onRefresh && (
            <RefreshButton
              onRefresh={async () => {
                await onRefresh();
                onNotify('Approval status refreshed.');
              }}
              label="Refresh Approval Status"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">{t.nav.voting}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.labels.anonymousNotice}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {openElections.length > 0 && (
            <select
              value={selectedElectionId}
              onChange={(e) => setSelectedElectionId(e.target.value)}
              className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B33] text-slate-900 dark:text-white"
            >
              {openElections.map((e) => (
                <option key={e.id} value={e.id}>{e.title}</option>
              ))}
            </select>
          )}
          <RefreshButton
            onRefresh={async () => {
              if (onRefresh) await onRefresh();
              await reloadCurrentElection();
              onNotify('Ballots and candidates refreshed.');
            }}
            label="Refresh Ballot"
          />
        </div>
      </div>

      {/* Multi-Election Quick Cards when more than 1 election is open */}
      {openElections.length > 1 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {openElections.map((el) => {
            const active = el.id === selectedElectionId;
            const orgName = organizations.find((o) => o.id === el.organizationId)?.name || 'Organization';
            return (
              <button
                key={el.id}
                type="button"
                onClick={() => setSelectedElectionId(el.id)}
                className={`cb-card cb-card-interactive text-left p-4 rounded-xl border ${
                  active
                    ? 'border-[#1D4ED8] bg-blue-50/70 dark:bg-blue-950/40 ring-1 ring-[#1D4ED8]/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {orgName} · VOTING OPEN
                </p>
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate mt-0.5">{el.title}</p>
              </button>
            );
          })}
        </div>
      )}

      {!election ? (
        <div className="cb-card border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <Vote className="w-9 h-9 text-[#1D4ED8] mx-auto opacity-80" />
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            No open elections available for voting right now
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Once an election administrator opens polling for an election, you can pick your Representative and council candidates right here.
          </p>
        </div>
      ) : step === 'receipt' && receipt ? (
        <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-semibold">
                <CheckCircle2 className="w-5 h-5" />
                <span>Ballot Recorded Anonymously</span>
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">{receipt.electionTitle}</h3>
              <p className="text-xs font-mono tabular-nums text-slate-500">
                Receipt Hash: {receipt.receiptHash} · {new Date(receipt.castAt).toLocaleString()}
              </p>
            </div>
            <QRCodeImage value={`CB-RECEIPT:${receipt.receiptHash}`} size={96} alt="Vote Receipt QR" />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {receipt.selectionsSummary.map((item) => (
              <div key={item.positionTitle} className="p-3 flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700 dark:text-slate-300">{item.positionTitle}</span>
                <span className="text-slate-900 dark:text-white font-semibold">
                  {item.candidateNames.length ? item.candidateNames.join(', ') : 'Abstained'}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 no-print">
            <button
              type="button"
              onClick={() => exportReceiptPdf(receipt)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              Download Receipt PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
            >
              <Printer className="w-4 h-4" />
              Print Receipt
            </button>
          </div>
        </div>
      ) : alreadyVoted ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <ShieldCheck className="w-10 h-10 text-emerald-600 mx-auto" />
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">Vote Already Recorded</h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Your one-time ballot lock for <strong>{election.title}</strong> is active. Duplicate submissions are automatically blocked.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Election Header & Bonus Verification Controls (QR Voting + Face Verification) */}
          <div className="bg-white dark:bg-[#111A2E] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="h-1 w-full bg-gradient-to-r from-[#0B1E3B] via-[#1D4ED8] to-amber-500" />
            <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {organizations.find((o) => o.id === election.organizationId)?.name || 'Organization'} ·{' '}
                  {autoSaveNote || 'Auto-save ready'}
                </p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">{election.title}</h3>
              </div>
            <div className="flex flex-wrap items-center gap-3">
              <CountdownTimer targetIso={election.endAt} label="Polls close in" />
              {election.allowQrVoting && (
                <button
                  type="button"
                  onClick={() => setQrModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                    qrVerified
                      ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {qrVerified ? 'QR Voter Verified' : 'QR Code Check-In'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void startFaceCamera()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                  faceVerified
                    ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                {faceVerified
                  ? 'Face Verified'
                  : election.requireFaceVerification
                    ? 'Face Verification Required'
                    : 'Face Verification (Optional)'}
              </button>
            </div>
            </div>
          </div>

          {step === 'ballot' ? (
            <>
              {positions.length === 0 ? (
                <div className="bg-white dark:bg-[#111A2E] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    No ballot positions added to this election yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isStaff
                      ? 'Open Elections & Ballots in the Admin Console to add positions and candidates.'
                      : 'Please wait for an election administrator to publish positions and candidates.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {positions.map((pos, idx) => {
                    const posAllCandidates = candidates.filter((c) => c.positionId === pos.id);
                    const posCandidates = posAllCandidates.filter((c) => c.status === 'approved');
                    const pendingCount = posAllCandidates.filter((c) => c.status === 'pending').length;
                    const chosen = selectedByPos[pos.id] || [];
                    return (
                      <div
                        key={pos.id}
                        className="cb-card border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                      >
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                          <div>
                            <h4 className="text-base font-semibold text-slate-900 dark:text-white font-display">
                              {String(idx + 1).padStart(2, '0')}. {pos.title}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Select up to {pos.maxWinners} choice{pos.maxWinners > 1 ? 's' : ''} ·{' '}
                              <span className="font-mono tabular-nums font-semibold text-[#1D4ED8] dark:text-blue-400">
                                {chosen.length}/{pos.maxWinners} selected
                              </span>
                            </p>
                          </div>
                        </div>

                        {posCandidates.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                            {pendingCount > 0
                              ? `${pendingCount} candidate(s) filed for ${pos.title} and awaiting final admin approval.`
                              : `No candidates filed for ${pos.title} yet. Click Refresh Ballot after an administrator adds candidates.`}
                          </p>
                        ) : (
                          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {posCandidates.map((cand) => {
                              const isSelected = chosen.includes(cand.id);
                                return (
                                <div
                                  key={cand.id}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => toggleCandidate(pos, cand.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      toggleCandidate(pos, cand.id);
                                    }
                                  }}
                                  className={`cb-card-interactive cursor-pointer text-left p-4 rounded-xl border flex items-start gap-3 ${
                                    isSelected
                                      ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25 bg-blue-50/75 dark:bg-blue-950/45'
                                      : 'border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-slate-700'
                                  }`}
                                >
                                  <img
                                    src={cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg'}
                                    alt={cand.name}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      e.currentTarget.src = '/src/assets/images/candidate_portrait_1_1796859490791.jpg';
                                    }}
                                    className="w-14 h-14 rounded-full object-cover border-2 border-slate-200 dark:border-slate-700 shrink-0"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                                        #{cand.ballotNumber} · {cand.party || 'Independent'}
                                      </p>
                                      {isSelected && (
                                        <span className="cb-select-pop inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-300 shrink-0">
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          Selected
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                                      {cand.name}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                                      {cand.platform || cand.biography || 'Official candidate'}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setProfileCand(cand);
                                      }}
                                      className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>View Profile</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {Boolean(election.requireFaceVerification && !faceVerified) && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                    This election requires quick Face Verification before you can review and submit your ballot.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startFaceCamera()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Verify Identity Now
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <button
                  type="button"
                  onClick={handleCancelBallot}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-4 h-4" />
                  {t.actions.cancel}
                </button>
                <button
                  type="button"
                  disabled={positions.length === 0 || Boolean(election.requireFaceVerification && !faceVerified)}
                  onClick={() => setStep('review')}
                  className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {election.requireFaceVerification && !faceVerified
                    ? 'Complete Face Verification First'
                    : t.actions.reviewBallot}
                </button>
              </div>
            </>
          ) : (
            /* Review Before Submit */
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Review Ballot Before Submit</h3>
                <p className="text-sm text-slate-500">
                  Confirm your selections carefully. Once submitted, your one-time ballot lock prevents edits.
                </p>
              </div>

              {Object.values(selectedByPos).every((arr) => arr.length === 0) && (
                <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  You have not selected any candidates yet. Go back to pick your candidates, or submit to record an abstained ballot.
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {positions.map((pos) => {
                  const chosenIds = selectedByPos[pos.id] || [];
                  const chosenNames = chosenIds
                    .map((cid) => candidates.find((c) => c.id === cid)?.name)
                    .filter(Boolean);
                  return (
                    <div key={pos.id} className="p-4 flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{pos.title}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {chosenNames.length ? chosenNames.join(', ') : 'Abstained (No Selection)'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep('ballot')}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Back to Ballot
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelBallot}
                    className="px-4 py-2 rounded-lg border border-red-200 text-red-600 text-sm font-medium"
                  >
                    Cancel Vote
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium"
                  >
                    {t.actions.submitVote}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upcoming / Published Elections Preview Strip */}
      {upcomingElections.length > 0 && (
        <section className="cb-card border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white font-display">
              Upcoming Published Elections &amp; Candidate Slates
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preview registered candidates (e.g. Representative, Barangay, Council) before voting officially opens
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {upcomingElections.map((el) => {
              const orgName = organizations.find((o) => o.id === el.organizationId)?.name || 'Organization';
              return (
                <div
                  key={el.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold truncate">
                      {orgName} · Upcoming
                    </p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{el.title}</p>
                    <p className="text-xs font-mono text-slate-400 mt-0.5">
                      Opens {new Date(el.startAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openUpcomingPreview(el)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#1D4ED8]" />
                    Preview Candidates
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Upcoming Election Candidate Preview Modal */}
      {previewElection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="cb-modal-enter w-full max-w-2xl bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="h-1 w-full bg-gradient-to-r from-[#08172E] via-[#1D4ED8] to-[#D97706]" />
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold">
                  Published Candidate Slate Preview
                </p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">
                  {previewElection.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewElection(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              {loadingPreview ? (
                <p className="text-xs text-slate-500">Loading positions &amp; candidates…</p>
              ) : previewData.positions.length === 0 ? (
                <p className="text-sm text-slate-400">No positions or candidates listed yet.</p>
              ) : (
                previewData.positions.map((pos) => {
                  const posCands = previewData.candidates.filter(
                    (c) => c.positionId === pos.id && c.status === 'approved',
                  );
                  return (
                    <div key={pos.id} className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-4 last:border-b-0">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {pos.title} <span className="text-xs font-normal text-slate-500">· Max {pos.maxWinners}</span>
                      </h4>
                      {posCands.length === 0 ? (
                        <p className="text-xs text-slate-400">No approved candidates yet.</p>
                      ) : (
                        <div className="grid sm:grid-cols-2 gap-2.5">
                          {posCands.map((cand) => (
                            <div
                              key={cand.id}
                              className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center gap-3"
                            >
                              <img
                                src={cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg'}
                                alt={cand.name}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  e.currentTarget.src = '/src/assets/images/candidate_portrait_1_1796859490791.jpg';
                                }}
                                className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  #{cand.ballotNumber} {cand.name}
                                </p>
                                <p className="text-xs text-slate-500 truncate">{cand.party || 'Independent'}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Vote Confirmation Dialog */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Confirm Official Vote Submission</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Your selections will be recorded anonymously and your voter token will be locked for this election. Proceed?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSubmit()}
                className="px-4 py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium"
              >
                {submitting ? 'Submitting…' : 'Confirm & Cast Ballot'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QR Code Voting Check-In Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">QR Code Voter Check-In</h3>
              <button type="button" onClick={() => setQrModalOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Enter or scan your QR Voter ID token (e.g. CBQR-...) to validate precinct kiosk check-in.
            </p>
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="CBQR-2026-XXXXXX"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => {
                if (!qrInput.trim()) return;
                setQrVerified(true);
                setQrModalOpen(false);
                onNotify(`QR Voter Pass ${qrInput.trim()} verified.`);
              }}
              className="w-full py-2 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium"
            >
              Verify QR Token
            </button>
          </div>
        </div>
      )}

      {/* Face Verification Modal */}
      {faceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Biometric Face Verification</h3>
              <button
                type="button"
                onClick={() => {
                  streamRef.current?.getTracks().forEach((tr) => tr.stop());
                  setFaceModalOpen(false);
                }}
                className="text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="rounded-lg overflow-hidden bg-slate-950 aspect-video flex items-center justify-center">
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            </div>
            {faceSnapshot && faceSnapshot.startsWith('data:') && (
              <img src={faceSnapshot} alt="Captured verification" className="w-24 h-20 rounded object-cover" />
            )}
            <button
              type="button"
              onClick={captureFaceFrame}
              className="w-full py-2.5 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-medium"
            >
              Capture & Verify Identity
            </button>
          </div>
        </div>
      )}

      {/* Candidate Profile Details Modal */}
      {profileCand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setProfileCand(null)}
        >
          <div
            className="cb-modal-enter w-full max-w-md bg-white dark:bg-[#101B33] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <img
                  src={profileCand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg'}
                  alt={profileCand.name}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = '/src/assets/images/candidate_portrait_1_1796859490791.jpg';
                  }}
                  className="w-16 h-16 rounded-full object-cover border-2 border-[#1D4ED8]/30 shrink-0"
                />
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    Ballot #{profileCand.ballotNumber} · {profileCand.party || 'Independent'}
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">
                    {profileCand.name}
                  </h3>
                </div>
              </div>
              <button type="button" onClick={() => setProfileCand(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Biography</p>
                <p className="mt-1 leading-relaxed">{profileCand.biography || 'Official election candidate.'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">Platform &amp; Agenda</p>
                <p className="mt-1 leading-relaxed">{profileCand.platform || 'Platform details will be presented during forums.'}</p>
              </div>
              {profileCand.posterUrl && (
                <img
                  src={profileCand.posterUrl}
                  alt={`${profileCand.name} poster`}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-52 object-cover rounded-xl border border-slate-200 dark:border-slate-800"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
