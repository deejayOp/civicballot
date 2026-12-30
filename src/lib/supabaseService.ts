import type { User as SupabaseUser } from '@supabase/supabase-js';
import { supabase, SUPER_ADMIN_EMAIL } from './supabase';
import type {
  Announcement,
  AuditLog,
  Candidate,
  DashboardKpis,
  DebateEvent,
  Election,
  LoginHistoryItem,
  NotificationItem,
  Organization,
  OrganizationActivity,
  OrganizationActivityVote,
  OrganizationMember,
  Position,
  SystemSettings,
  UserPrivateInfo,
  UserProfile,
  UserRole,
  VoteReceipt,
  VoterEligibility,
  VoterRecord,
} from '../types/election';

export function isMissingDbRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function')
  );
}

export const ORG_ACTIVITY_SQL_PATCH = `-- Run in Supabase Dashboard > SQL Editor to enable Organization Join & Barangay Activity Voting
CREATE TABLE IF NOT EXISTS public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_name text NOT NULL DEFAULT '',
  barangay_zone text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'removed')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_org_member UNIQUE (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.organization_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  category text NOT NULL DEFAULT 'Sports Activity',
  barangay text NOT NULL DEFAULT 'All Barangays',
  description text NOT NULL DEFAULT '',
  scheduled_date text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organization_activity_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id uuid NOT NULL REFERENCES public.organization_activities(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  voted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_activity_vote_per_user UNIQUE (activity_id, user_id)
);

CREATE OR REPLACE FUNCTION public.join_organization_rpc(
  p_organization_id uuid,
  p_barangay_zone text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof record;
  v_org record;
  v_voter_id uuid;
  v_voter_no text;
  v_zone text := left(trim(COALESCE(p_barangay_zone, '')), 120);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  SELECT * INTO v_org FROM public.organizations WHERE id = p_organization_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization not found or inactive.'; END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found.'; END IF;

  INSERT INTO public.organization_members (organization_id, user_id, member_name, barangay_zone, status)
  VALUES (p_organization_id, v_uid, COALESCE(v_prof.display_name, 'Member'), v_zone, 'active')
  ON CONFLICT (organization_id, user_id) DO UPDATE
  SET status = 'active',
      member_name = EXCLUDED.member_name,
      barangay_zone = CASE WHEN EXCLUDED.barangay_zone <> '' THEN EXCLUDED.barangay_zone ELSE public.organization_members.barangay_zone END,
      joined_at = now();

  UPDATE public.profiles SET organization_id = p_organization_id WHERE id = v_uid;

  SELECT id INTO v_voter_id FROM public.voters WHERE user_id = v_uid LIMIT 1;
  IF v_voter_id IS NOT NULL THEN
    UPDATE public.voters SET organization_id = p_organization_id WHERE id = v_voter_id;
  ELSE
    v_voter_no := COALESCE(NULLIF(v_prof.voter_number, ''), 'VTR-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random() * 900000) + 100000)::text, 6, '0'));
    INSERT INTO public.voters (user_id, organization_id, voter_number, full_name, approval_status, qr_token)
    VALUES (v_uid, p_organization_id, v_voter_no, COALESCE(NULLIF(trim(v_prof.display_name), ''), 'Registered Voter'), 'pending', 'CBQR-' || v_voter_no || '-' || upper(left(replace(v_uid::text, '-', ''), 6)))
    ON CONFLICT (voter_number) DO NOTHING;
  END IF;
END;
$$;

ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_activity_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_members_select" ON public.organization_members;
CREATE POLICY "org_members_select" ON public.organization_members FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "org_members_insert" ON public.organization_members;
CREATE POLICY "org_members_insert" ON public.organization_members FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS "org_members_update" ON public.organization_members;
CREATE POLICY "org_members_update" ON public.organization_members FOR UPDATE TO authenticated USING (user_id = auth.uid() OR public.is_staff()) WITH CHECK (user_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS "org_members_delete" ON public.organization_members;
CREATE POLICY "org_members_delete" ON public.organization_members FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "org_activities_select" ON public.organization_activities;
CREATE POLICY "org_activities_select" ON public.organization_activities FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "org_activities_insert" ON public.organization_activities;
CREATE POLICY "org_activities_insert" ON public.organization_activities FOR INSERT TO authenticated WITH CHECK (public.is_staff() OR EXISTS (SELECT 1 FROM public.organization_members om WHERE om.organization_id = organization_activities.organization_id AND om.user_id = auth.uid() AND om.status = 'active'));
DROP POLICY IF EXISTS "org_activities_update" ON public.organization_activities;
CREATE POLICY "org_activities_update" ON public.organization_activities FOR UPDATE TO authenticated USING (public.is_staff() OR created_by = auth.uid()) WITH CHECK (public.is_staff() OR created_by = auth.uid());
DROP POLICY IF EXISTS "org_activities_delete" ON public.organization_activities;
CREATE POLICY "org_activities_delete" ON public.organization_activities FOR DELETE TO authenticated USING (public.is_staff() OR created_by = auth.uid());

DROP POLICY IF EXISTS "org_activity_votes_select" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_select" ON public.organization_activity_votes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "org_activity_votes_insert" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_insert" ON public.organization_activity_votes FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "org_activity_votes_delete" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_delete" ON public.organization_activity_votes FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_staff());

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;`;

export function generateVoterNumber(): string {
  const yr = new Date().getFullYear();
  const num = Math.floor(100000 + Math.random() * 900000);
  return `VTR-${yr}-${num}`;
}

export function detectDeviceString(): { browser: string; os: string; deviceType: string; summary: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua) && !/Chrome\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /iPhone|iPad|iPod/.test(ua)
          ? 'iOS'
          : 'Linux';
  const deviceType = /Mobile|Android|iPhone/.test(ua) ? 'Mobile' : /iPad|Tablet/.test(ua) ? 'Tablet' : 'Desktop';
  return { browser, os, deviceType, summary: `${browser} on ${os} (${deviceType})` };
}

function throwPgError(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

// --- Row Mappers (snake_case SQL -> camelCase TS) ---
function mapOrg(row: Record<string, unknown>): Organization {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    type: (row.type as Organization['type']) || 'Association',
    description: String(row.description || ''),
    address: String(row.address || ''),
    contactEmail: String(row.contact_email || ''),
    logoUrl: String(row.logo_url || ''),
    status: (row.status as Organization['status']) || 'active',
    createdBy: String(row.created_by || ''),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapProfile(row: Record<string, unknown>): { profile: UserProfile; privateInfo: UserPrivateInfo } {
  const profile: UserProfile = {
    id: String(row.id),
    uid: String(row.id),
    displayName: String(row.display_name || 'Civic Member'),
    role: (row.role as UserRole) || 'voter',
    organizationId: row.organization_id ? String(row.organization_id) : undefined,
    status: (row.status as UserProfile['status']) || 'active',
    avatarUrl: row.avatar_url ? String(row.avatar_url) : undefined,
    voterNumber: row.voter_number ? String(row.voter_number) : undefined,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
  const privateInfo: UserPrivateInfo = {
    uid: String(row.id),
    email: String(row.email || ''),
    phone: row.phone ? String(row.phone) : '',
    emailVerified: Boolean(row.email_verified),
    twoFactorEnabled: Boolean(row.two_factor_enabled),
    twoFactorSecret: row.two_factor_secret ? String(row.two_factor_secret) : undefined,
    rememberMe: row.remember_me !== false,
    sessionTimeoutMinutes: Number(row.session_timeout_minutes || 30),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
  return { profile, privateInfo };
}

function mapElection(row: Record<string, unknown>): Election {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id || ''),
    title: String(row.title || ''),
    description: String(row.description || ''),
    bannerUrl: String(row.banner_url || ''),
    status: (row.status as Election['status']) || 'draft',
    startAt: String(row.start_at || new Date().toISOString()),
    endAt: String(row.end_at || new Date().toISOString()),
    allowQrVoting: row.allow_qr_voting !== false,
    requireFaceVerification: Boolean(row.require_face_verification),
    totalBallotsCast: Number(row.total_ballots_cast || 0),
    invalidBallots: Number(row.invalid_ballots || 0),
    createdBy: String(row.created_by || ''),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapPosition(row: Record<string, unknown>): Position {
  return {
    id: String(row.id),
    electionId: String(row.election_id),
    title: String(row.title || ''),
    description: String(row.description || ''),
    maxWinners: Number(row.max_winners || 1),
    sortOrder: Number(row.sort_order || 1),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

function mapCandidate(row: Record<string, unknown>): Candidate {
  return {
    id: String(row.id),
    electionId: String(row.election_id),
    positionId: String(row.position_id),
    organizationId: row.organization_id ? String(row.organization_id) : undefined,
    name: String(row.name || ''),
    party: String(row.party || 'Independent'),
    ballotNumber: Number(row.ballot_number || 1),
    photoUrl: row.photo_url ? String(row.photo_url) : undefined,
    posterUrl: row.poster_url ? String(row.poster_url) : undefined,
    biography: String(row.biography || ''),
    platform: String(row.platform || ''),
    status: (row.status as Candidate['status']) || 'approved',
    voteCount: Number(row.vote_count || 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

function mapVoter(row: Record<string, unknown>): VoterRecord {
  const rawElig = Array.isArray(row.voter_eligibilities)
    ? (row.voter_eligibilities as Record<string, unknown>[])
    : [];
  const eligibilities: VoterEligibility[] = rawElig.map((e) => ({
    id: String(e.id),
    voterId: String(e.voter_id),
    electionId: e.election_id ? String(e.election_id) : undefined,
    organizationId: e.organization_id ? String(e.organization_id) : undefined,
    scopeLabel: String(e.scope_label || 'General'),
    createdAt: e.created_at ? String(e.created_at) : undefined,
  }));

  const firstElectionId = eligibilities.find((e) => e.electionId)?.electionId || '';
  const scopeLabels = eligibilities.map((e) => e.scopeLabel).filter((s) => s && s !== 'General');

  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : '',
    organizationId: row.organization_id ? String(row.organization_id) : 'pending_assignment',
    electionId: firstElectionId || (scopeLabels.length ? `scope:${scopeLabels.join(',')}` : 'pending_assignment'),
    voterNumber: String(row.voter_number || ''),
    fullName: String(row.full_name || ''),
    approvalStatus: (row.approval_status as VoterRecord['approvalStatus']) || 'pending',
    qrToken: row.qr_token ? String(row.qr_token) : undefined,
    registeredAt: row.registered_at ? String(row.registered_at) : undefined,
    approvedBy: row.approved_by ? String(row.approved_by) : undefined,
    eligibilities,
  };
}

// --- Auth Profile Sync ---
export async function ensureUserProfile(
  supaUser: SupabaseUser,
): Promise<{ profile: UserProfile; privateInfo: UserPrivateInfo }> {
  const { data: sessData } = await supabase.auth.getSession();
  if (!sessData.session?.access_token) {
    throw new Error('Active session token is missing or expired. Please click Sign Out and sign in again.');
  }

  const isSuperEmail = (supaUser.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
  const isEmailConfirmed = Boolean(supaUser.email_confirmed_at || supaUser.confirmed_at);

  const { data: existing, error: fetchErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', supaUser.id)
    .maybeSingle();

  if (fetchErr) throwPgError(fetchErr, 'Failed to read profile from Supabase.');

  if (existing) {
    if (isSuperEmail && existing.role !== 'super_admin') {
      const { data: promoted } = await supabase
        .from('profiles')
        .update({ role: 'super_admin', email_verified: isEmailConfirmed })
        .eq('id', supaUser.id)
        .select('*')
        .single();
      if (promoted) return mapProfile(promoted);
    }
    if (Boolean(existing.email_verified) !== isEmailConfirmed) {
      await supabase.from('profiles').update({ email_verified: isEmailConfirmed }).eq('id', supaUser.id);
      existing.email_verified = isEmailConfirmed;
    }
    // Ensure non-staff voter accounts always have a linked voter registry row
    if (existing.role === 'voter') {
      const { data: voterRow } = await supabase
        .from('voters')
        .select('id')
        .eq('user_id', supaUser.id)
        .limit(1)
        .maybeSingle();
      if (!voterRow) {
        const vNum = existing.voter_number ? String(existing.voter_number) : generateVoterNumber();
        const safeName = String(existing.display_name || supaUser.email?.split('@')[0] || 'Registered Voter').trim();
        await supabase.from('voters').insert({
          user_id: supaUser.id,
          organization_id: existing.organization_id || null,
          voter_number: vNum,
          full_name: safeName.length >= 2 ? safeName.slice(0, 140) : 'Registered Voter',
          approval_status: 'pending',
          qr_token: `CBQR-${vNum}-${supaUser.id.slice(0, 6).toUpperCase()}`,
        });
      }
    }
    return mapProfile(existing);
  }

  // Fallback insert if handle_new_user trigger wasn't run before user existed
  const metaName =
    (supaUser.user_metadata?.full_name as string | undefined) ||
    (supaUser.user_metadata?.name as string | undefined) ||
    supaUser.email?.split('@')[0] ||
    'Civic Member';
  const vNum = generateVoterNumber();
  const role: UserRole = isSuperEmail ? 'super_admin' : 'voter';

  const { data: created, error: insertErr } = await supabase
    .from('profiles')
    .insert({
      id: supaUser.id,
      email: supaUser.email || `${supaUser.id}@civicballot.local`,
      display_name: metaName.slice(0, 120),
      role,
      status: 'active',
      avatar_url:
        (supaUser.user_metadata?.avatar_url as string | undefined) ||
        '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
      voter_number: vNum,
      email_verified: isEmailConfirmed,
    })
    .select('*')
    .single();

  if (insertErr || !created) throwPgError(insertErr, 'Failed to create user profile.');

  if (role === 'voter') {
    await supabase
      .from('voters')
      .insert({
        user_id: supaUser.id,
        voter_number: vNum,
        full_name: metaName.trim().length >= 2 ? metaName.trim().slice(0, 140) : 'Registered Voter',
        approval_status: 'pending',
        qr_token: `CBQR-${vNum}-${supaUser.id.slice(0, 6).toUpperCase()}`,
      })
      .select('id')
      .maybeSingle();
  }

  return mapProfile(created);
}

export async function requestVoterAccreditation(
  userId: string,
  fullName: string,
  organizationId?: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from('voters')
    .select('id')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle();
  if (existing) return;

  const vNum = generateVoterNumber();
  const safeName = fullName.trim().length >= 2 ? fullName.trim().slice(0, 140) : 'Registered Voter';
  const { error } = await supabase.from('voters').insert({
    user_id: userId,
    organization_id: organizationId || null,
    voter_number: vNum,
    full_name: safeName,
    approval_status: 'pending',
    qr_token: `CBQR-${vNum}-${userId.slice(0, 6).toUpperCase()}`,
  });
  if (error) throwPgError(error, 'Failed to submit voter accreditation request.');
}

export async function recordLoginHistory(
  userId: string,
  email: string,
  method: string,
  status: 'success' | 'failed',
) {
  const dev = detectDeviceString();
  try {
    await supabase.from('login_history').insert({
      user_id: userId,
      email,
      method,
      browser: dev.browser,
      os: dev.os,
      device_type: dev.deviceType,
      status,
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export async function logAuditAction(action: string, targetType: string, targetId: string, details: string) {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return;
  const dev = detectDeviceString();
  await supabase.from('audit_logs').insert({
    actor_uid: user.id,
    actor_email: user.email || '',
    action: action.slice(0, 120),
    target_type: targetType.slice(0, 80),
    target_id: targetId.slice(0, 128),
    details: details.slice(0, 1000),
    device_info: dev.summary.slice(0, 300),
  });
}

export async function createNotification(
  recipientUid: string,
  type: string,
  title: string,
  message: string,
  channel = 'in_app',
) {
  const isBroadcast = recipientUid === 'all';
  const { error } = await supabase.from('notifications').insert({
    recipient_uid: isBroadcast ? null : recipientUid,
    is_broadcast: isBroadcast,
    type,
    title: title.slice(0, 160),
    message: message.slice(0, 500),
    read: false,
    channel,
  });
  if (error) throwPgError(error, 'Failed to create notification.');
}

// --- Read Operations ---
export async function fetchDashboardKpis(): Promise<DashboardKpis | null> {
  const { data, error } = await supabase.from('dashboard_kpis_view').select('*').maybeSingle();
  if (error || !data) return null;
  return {
    totalUsers: Number(data.total_users || 0),
    totalOrganizations: Number(data.total_organizations || 0),
    activeElections: Number(data.active_elections || 0),
    totalCandidates: Number(data.total_candidates || 0),
    totalVoters: Number(data.total_voters || 0),
    pendingVoters: Number(data.pending_voters || 0),
    approvedVoters: Number(data.approved_voters || 0),
    totalVotes: Number(data.total_votes || 0),
  };
}

export async function fetchOrganizations(): Promise<Organization[]> {
  const { data, error } = await supabase
    .from('organizations')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throwPgError(error, 'Failed to load organizations.');
  return (data || []).map(mapOrg);
}

const electionListListeners = new Set<() => void>();
const electionDetailListeners = new Map<string, Set<() => void>>();

export function emitElectionsChanged() {
  electionListListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  });
}

export function onElectionsChanged(cb: () => void): () => void {
  electionListListeners.add(cb);
  return () => {
    electionListListeners.delete(cb);
  };
}

export function emitElectionDetailsChanged(electionId?: string) {
  if (electionId) {
    electionDetailListeners.get(electionId)?.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore listener error
      }
    });
  }
  electionDetailListeners.get('*')?.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  });
}

export function onElectionDetailsChanged(electionId: string, cb: () => void): () => void {
  let set = electionDetailListeners.get(electionId);
  if (!set) {
    set = new Set();
    electionDetailListeners.set(electionId, set);
  }
  set.add(cb);
  return () => {
    set?.delete(cb);
    if (set && set.size === 0) electionDetailListeners.delete(electionId);
  };
}

export async function fetchElections(): Promise<Election[]> {
  const { data, error } = await supabase
    .from('election_summary_view')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (!error && data) {
    return data.map(mapElection);
  }
  const fallback = await supabase
    .from('elections')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (fallback.error) throwPgError(fallback.error, 'Failed to load elections.');
  return (fallback.data || []).map(mapElection);
}

export function subscribeToElections(onData: (items: Election[]) => void): () => void {
  const refresh = () => {
    void fetchElections().then(onData).catch(() => {});
  };
  refresh();

  const offBus = onElectionsChanged(refresh);
  const channel = supabase
    .channel(`elections_live_${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'elections' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ballots' }, refresh)
    .subscribe();

  return () => {
    offBus();
    void supabase.removeChannel(channel);
  };
}

export async function fetchElectionPositionsAndCandidates(electionId: string) {
  const [posRes, candViewRes] = await Promise.all([
    supabase.from('positions').select('*').eq('election_id', electionId).order('sort_order', { ascending: true }),
    supabase
      .from('candidate_tally_view')
      .select('*')
      .eq('election_id', electionId)
      .order('ballot_number', { ascending: true }),
  ]);
  if (posRes.error) throwPgError(posRes.error, 'Failed to load positions.');

  let mappedCandidates: Candidate[] = [];
  if (!candViewRes.error && candViewRes.data) {
    mappedCandidates = candViewRes.data.map(mapCandidate);
  }

  // Always verify directly against public.candidates if view failed OR returned empty
  if (candViewRes.error || mappedCandidates.length === 0) {
    const directRes = await supabase
      .from('candidates')
      .select('*')
      .eq('election_id', electionId)
      .order('ballot_number', { ascending: true });
    if (directRes.error && candViewRes.error) {
      throwPgError(directRes.error, 'Failed to load candidates.');
    }
    if (directRes.data && directRes.data.length > 0) {
      const voteCountByCand = new Map<string, number>();
      const candIds = directRes.data.map((r) => String(r.id));
      const votesRes = await supabase
        .from('ballot_votes')
        .select('candidate_id')
        .in('candidate_id', candIds);
      if (!votesRes.error && votesRes.data) {
        votesRes.data.forEach((v) => {
          const cid = String(v.candidate_id);
          voteCountByCand.set(cid, (voteCountByCand.get(cid) || 0) + 1);
        });
      }
      mappedCandidates = directRes.data.map((row) =>
        mapCandidate({
          ...row,
          vote_count: voteCountByCand.get(String(row.id)) ?? row.vote_count ?? 0,
        }),
      );
    }
  }

  return {
    positions: (posRes.data || []).map(mapPosition),
    candidates: mappedCandidates,
  };
}

export function subscribeToElectionDetails(
  electionId: string,
  onPositions: (positions: Position[]) => void,
  onCandidates: (candidates: Candidate[]) => void,
): () => void {
  const refresh = () => {
    void fetchElectionPositionsAndCandidates(electionId)
      .then(({ positions, candidates }) => {
        onPositions(positions);
        onCandidates(candidates);
      })
      .catch(() => {});
  };
  refresh();

  const offBus = onElectionDetailsChanged(electionId, refresh);
  const channel = supabase
    .channel(`election_detail_${electionId}_${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'positions' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'candidates' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ballot_votes' }, refresh)
    .subscribe();

  return () => {
    offBus();
    void supabase.removeChannel(channel);
  };
}

export async function fetchUsers(isStaff: boolean, uid: string): Promise<UserProfile[]> {
  let req = supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200);
  if (!isStaff) {
    req = req.eq('id', uid);
  }
  const { data, error } = await req;
  if (error) throwPgError(error, 'Failed to load user profiles.');
  return (data || []).map((row) => mapProfile(row).profile);
}

export async function fetchVoters(isStaff: boolean, uid: string): Promise<VoterRecord[]> {
  let req = supabase
    .from('voters')
    .select('*, voter_eligibilities(*)')
    .order('registered_at', { ascending: false })
    .limit(250);
  if (!isStaff) {
    req = req.eq('user_id', uid);
  }
  const { data, error } = await req;
  if (error) throwPgError(error, 'Failed to load voter registry.');
  return (data || []).map(mapVoter);
}

export async function fetchDebates(): Promise<DebateEvent[]> {
  const { data, error } = await supabase
    .from('debates')
    .select('*')
    .order('scheduled_at', { ascending: true })
    .limit(100);
  if (error) throwPgError(error, 'Failed to load debates.');
  return (data || []).map((row) => ({
    id: String(row.id),
    electionId: row.election_id ? String(row.election_id) : '',
    title: String(row.title || ''),
    scheduledAt: String(row.scheduled_at),
    venue: String(row.venue || ''),
    streamUrl: String(row.stream_url || ''),
    speakers: String(row.speakers || ''),
    status: String(row.status || 'scheduled'),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  }));
}

export async function fetchAnnouncements(): Promise<Announcement[]> {
  const { data, error } = await supabase
    .from('announcements')
    .select('*')
    .order('published_at', { ascending: false })
    .limit(100);
  if (error) throwPgError(error, 'Failed to load announcements.');
  return (data || []).map((row) => ({
    id: String(row.id),
    electionId: row.election_id ? String(row.election_id) : undefined,
    organizationId: row.organization_id ? String(row.organization_id) : undefined,
    title: String(row.title || ''),
    body: String(row.body || ''),
    category: String(row.category || 'Official Notice'),
    authorName: String(row.author_name || 'Election Commission'),
    publishedAt: String(row.published_at),
  }));
}

export async function fetchNotifications(isStaff: boolean, uid: string): Promise<NotificationItem[]> {
  let req = supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(80);
  if (!isStaff) {
    req = req.or(`recipient_uid.eq.${uid},is_broadcast.eq.true`);
  }
  const { data, error } = await req;
  if (error) throwPgError(error, 'Failed to load notifications.');
  return (data || []).map((row) => ({
    id: String(row.id),
    recipientUid: row.is_broadcast ? 'all' : String(row.recipient_uid || ''),
    type: String(row.type || ''),
    title: String(row.title || ''),
    message: String(row.message || ''),
    read: Boolean(row.read),
    channel: String(row.channel || 'in_app'),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  }));
}

export async function fetchAuditLogs(isStaff: boolean): Promise<AuditLog[]> {
  if (!isStaff) return [];
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(120);
  if (error) throwPgError(error, 'Failed to load audit logs.');
  return (data || []).map((row) => ({
    id: String(row.id),
    actorUid: String(row.actor_uid || ''),
    actorEmail: String(row.actor_email || ''),
    action: String(row.action || ''),
    targetType: String(row.target_type || ''),
    targetId: String(row.target_id || ''),
    details: String(row.details || ''),
    deviceInfo: String(row.device_info || ''),
    createdAt: String(row.created_at),
  }));
}

export async function fetchLoginHistory(isStaff: boolean, uid: string): Promise<LoginHistoryItem[]> {
  let req = supabase
    .from('login_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(80);
  if (!isStaff) {
    req = req.eq('user_id', uid);
  }
  const { data, error } = await req;
  if (error) throwPgError(error, 'Failed to load login history.');
  return (data || []).map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    email: String(row.email || ''),
    method: String(row.method || ''),
    browser: String(row.browser || ''),
    os: String(row.os || ''),
    deviceType: String(row.device_type || ''),
    status: (row.status as 'success' | 'failed') || 'success',
    createdAt: String(row.created_at),
  }));
}

export async function fetchSystemSettings(): Promise<SystemSettings> {
  const { data } = await supabase.from('system_settings').select('*').eq('id', 'global').maybeSingle();
  if (!data) {
    return {
      siteName: 'CivicBallot',
      tagline: 'Transparent Multi-Organization Election Governance',
      maintenanceMode: false,
      accentTheme: 'cobalt',
      sessionTimeoutMinutes: 30,
      defaultLanguage: 'en',
      allowRegistration: true,
      enableEmailNotifications: true,
    };
  }
  return {
    siteName: String(data.site_name || 'CivicBallot'),
    tagline: String(data.tagline || ''),
    logoUrl: String(data.logo_url || ''),
    maintenanceMode: Boolean(data.maintenance_mode),
    accentTheme: String(data.accent_theme || 'cobalt'),
    sessionTimeoutMinutes: Number(data.session_timeout_minutes || 30),
    defaultLanguage: (data.default_language as SystemSettings['defaultLanguage']) || 'en',
    allowRegistration: data.allow_registration !== false,
    enableEmailNotifications: data.enable_email_notifications !== false,
    lastBackupAt: data.last_backup_at ? String(data.last_backup_at) : undefined,
    updatedAt: data.updated_at ? String(data.updated_at) : undefined,
  };
}

export async function hasVotedInElection(electionId: string, uid: string): Promise<boolean> {
  const { data } = await supabase
    .from('ballots')
    .select('id')
    .eq('election_id', electionId)
    .eq('voter_user_id', uid)
    .maybeSingle();
  return Boolean(data);
}

// --- Write / Mutation Operations ---
export async function saveOrganization(org: Partial<Organization> & { id?: string }): Promise<string> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Authentication required');

  const payload = {
    name: (org.name || 'New Organization').trim(),
    type: org.type || 'Association',
    description: org.description || '',
    address: org.address || '',
    contact_email: org.contactEmail || '',
    logo_url: org.logoUrl || '',
    status: org.status || 'active',
  };

  if (org.id) {
    const { data, error } = await supabase
      .from('organizations')
      .update(payload)
      .eq('id', org.id)
      .select('id')
      .single();
    if (error || !data) throwPgError(error, 'Failed to update organization.');
    await logAuditAction('Updated Organization', 'organization', data.id, `Updated ${payload.name}`);
    return String(data.id);
  }

  const { data, error } = await supabase
    .from('organizations')
    .insert({ ...payload, created_by: userData.user.id })
    .select('id')
    .single();
  if (error || !data) throwPgError(error, 'Failed to create organization.');
  await logAuditAction('Created Organization', 'organization', data.id, `Created ${payload.name}`);
  return String(data.id);
}

export async function removeOrganization(orgId: string) {
  const { error } = await supabase.from('organizations').delete().eq('id', orgId);
  if (error) throwPgError(error, 'Failed to delete organization.');
  await logAuditAction('Deleted Organization', 'organization', orgId, 'Removed organization record');
}

export async function saveElection(el: Partial<Election> & { id?: string }): Promise<string> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Authentication required');
  if (!el.organizationId) throw new Error('Please select or create an organization first.');

  const startIso = el.startAt || new Date().toISOString();
  const endMs = el.endAt ? new Date(el.endAt).getTime() : Date.now() + 86400000 * 3;
  const startMs = new Date(startIso).getTime();
  const safeEndIso = endMs > startMs ? new Date(endMs).toISOString() : new Date(startMs + 86400000).toISOString();

  const payload = {
    organization_id: el.organizationId,
    title: (el.title || 'Untitled Election').trim(),
    description: el.description || '',
    banner_url: el.bannerUrl || '/src/assets/images/election_hero_banner_1796859490608.jpg',
    status: el.status || 'draft',
    start_at: startIso,
    end_at: safeEndIso,
    allow_qr_voting: el.allowQrVoting ?? true,
    require_face_verification: el.requireFaceVerification ?? false,
  };

  if (el.id) {
    const { data, error } = await supabase
      .from('elections')
      .update(payload)
      .eq('id', el.id)
      .select('id')
      .single();
    if (error || !data) throwPgError(error, 'Failed to update election.');
    emitElectionsChanged();
    void logAuditAction('Updated Election', 'election', data.id, `Status: ${payload.status} · ${payload.title}`).catch(() => {});
    return String(data.id);
  }

  const { data, error } = await supabase
    .from('elections')
    .insert({ ...payload, created_by: userData.user.id })
    .select('id')
    .single();
  if (error || !data) throwPgError(error, 'Failed to create election.');
  emitElectionsChanged();
  void logAuditAction('Created Election', 'election', data.id, `Created ${payload.title}`).catch(() => {});
  return String(data.id);
}

export async function duplicateElection(source: Election) {
  const { positions } = await fetchElectionPositionsAndCandidates(source.id);
  const newId = await saveElection({
    organizationId: source.organizationId,
    title: `${source.title} (Copy)`,
    description: source.description,
    bannerUrl: source.bannerUrl,
    status: 'draft',
    startAt: new Date(Date.now() + 86400000).toISOString(),
    endAt: new Date(Date.now() + 86400000 * 4).toISOString(),
    allowQrVoting: source.allowQrVoting,
    requireFaceVerification: source.requireFaceVerification,
  });
  for (const p of positions) {
    await savePosition({
      electionId: newId,
      title: p.title,
      description: p.description,
      maxWinners: p.maxWinners,
      sortOrder: p.sortOrder,
    });
  }
  emitElectionsChanged();
  void logAuditAction('Duplicated Election', 'election', newId, `Duplicated from ${source.id}`).catch(() => {});
  return newId;
}

export async function removeElection(electionId: string) {
  const { error } = await supabase.from('elections').delete().eq('id', electionId);
  if (error) throwPgError(error, 'Failed to delete election.');
  emitElectionsChanged();
  void logAuditAction('Deleted Election', 'election', electionId, 'Deleted election').catch(() => {});
}

export async function savePosition(pos: Partial<Position> & { electionId: string; id?: string }): Promise<string> {
  const payload = {
    election_id: pos.electionId,
    title: (pos.title || 'Position').trim(),
    description: pos.description || '',
    max_winners: Math.max(1, pos.maxWinners || 1),
    sort_order: pos.sortOrder ?? 1,
  };

  if (pos.id) {
    const { data, error } = await supabase.from('positions').update(payload).eq('id', pos.id).select('id').single();
    if (error || !data) throwPgError(error, 'Failed to update position.');
    emitElectionDetailsChanged(pos.electionId);
    void logAuditAction('Updated Position', 'position', data.id, payload.title).catch(() => {});
    return String(data.id);
  }

  const { data, error } = await supabase.from('positions').insert(payload).select('id').single();
  if (error || !data) throwPgError(error, 'Failed to create position.');
  emitElectionDetailsChanged(pos.electionId);
  void logAuditAction('Added Position', 'position', data.id, payload.title).catch(() => {});
  return String(data.id);
}

export async function removePosition(electionId: string, positionId: string) {
  const { error } = await supabase.from('positions').delete().eq('id', positionId);
  if (error) throwPgError(error, 'Failed to delete position.');
  emitElectionDetailsChanged(electionId);
  void logAuditAction('Deleted Position', 'position', positionId, 'Removed position').catch(() => {});
}

export async function saveCandidate(
  cand: Partial<Candidate> & { electionId: string; positionId: string; id?: string },
): Promise<string> {
  const safeOrgId =
    cand.organizationId && cand.organizationId !== 'org_default' && cand.organizationId !== 'pending_assignment'
      ? cand.organizationId
      : null;

  const payload = {
    election_id: cand.electionId,
    position_id: cand.positionId,
    organization_id: safeOrgId,
    name: (cand.name || 'Candidate').trim(),
    party: cand.party || 'Independent',
    ballot_number: Math.max(1, cand.ballotNumber || 1),
    photo_url: cand.photoUrl || '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
    poster_url: cand.posterUrl || '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
    biography: cand.biography || '',
    platform: cand.platform || '',
    status: cand.status || 'approved',
  };

  if (cand.id) {
    const { data, error } = await supabase
      .from('candidates')
      .update(payload)
      .eq('id', cand.id)
      .select('id')
      .single();
    if (error || !data) throwPgError(error, 'Failed to update candidate.');
    emitElectionDetailsChanged(cand.electionId);
    void logAuditAction('Updated Candidate', 'candidate', data.id, payload.name).catch(() => {});
    return String(data.id);
  }

  const { data, error } = await supabase.from('candidates').insert(payload).select('id').single();
  if (error || !data) throwPgError(error, 'Failed to add candidate (check if ballot # already exists for this position).');
  emitElectionDetailsChanged(cand.electionId);
  void createNotification('all', 'new_candidate', 'New Candidate Filed', `${payload.name} was added to the official slate.`).catch(() => {});
  void logAuditAction('Added Candidate', 'candidate', data.id, payload.name).catch(() => {});
  return String(data.id);
}

export async function removeCandidate(electionId: string, candidateId: string) {
  const { error } = await supabase.from('candidates').delete().eq('id', candidateId);
  if (error) throwPgError(error, 'Failed to remove candidate.');
  emitElectionDetailsChanged(electionId);
  void logAuditAction('Deleted Candidate', 'candidate', candidateId, 'Removed candidate').catch(() => {});
}

export async function saveVoter(
  voter: Partial<VoterRecord> & {
    id?: string;
    eligibilityEntries?: { electionId?: string | null; organizationId?: string | null; scopeLabel: string }[];
  },
): Promise<string> {
  const { data: userData } = await supabase.auth.getUser();
  const currentUser = userData.user;
  if (!currentUser) throw new Error('Authentication required');

  const safeName = (voter.fullName || 'Registered Voter').trim().slice(0, 140);
  const finalName = safeName.length >= 2 ? safeName : 'Registered Voter';
  const safeVoterNum = (voter.voterNumber || generateVoterNumber()).slice(0, 40);
  const safeOrgId =
    voter.organizationId && voter.organizationId !== 'pending_assignment' && voter.organizationId !== 'org_default'
      ? voter.organizationId
      : null;

  let voterId = voter.id;

  if (voterId) {
    const updatePayload: Record<string, unknown> = {
      full_name: finalName,
      voter_number: safeVoterNum,
      approval_status: voter.approvalStatus || 'pending',
      approved_by: currentUser.id,
    };
    if (voter.organizationId !== undefined) {
      updatePayload.organization_id = safeOrgId;
    }
    const { error } = await supabase.from('voters').update(updatePayload).eq('id', voterId);
    if (error) throwPgError(error, 'Failed to update voter record.');
  } else {
    const { data, error } = await supabase
      .from('voters')
      .insert({
        user_id: voter.userId || null,
        organization_id: safeOrgId,
        voter_number: safeVoterNum,
        full_name: finalName,
        approval_status: voter.approvalStatus || 'pending',
        qr_token: voter.qrToken || `CBQR-${safeVoterNum}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        approved_by: voter.approvalStatus === 'approved' ? currentUser.id : null,
      })
      .select('id')
      .single();
    if (error || !data) throwPgError(error, 'Failed to create voter record.');
    voterId = String(data.id);
  }

  // Write normalized M:N junction rows into voter_eligibilities (3NF)
  if (voter.eligibilityEntries && voter.eligibilityEntries.length > 0 && voterId) {
    const rows = voter.eligibilityEntries.map((entry) => ({
      voter_id: voterId,
      election_id: entry.electionId || null,
      organization_id: entry.organizationId || null,
      scope_label: entry.scopeLabel.trim() || 'General',
    }));
    const { error: eligErr } = await supabase.from('voter_eligibilities').insert(rows);
    if (eligErr) throwPgError(eligErr, 'Voter saved, but failed to assign M:N eligibility scopes.');
  }

  await logAuditAction(
    voter.id ? 'Updated Voter' : 'Registered Voter',
    'voter',
    voterId!,
    `${finalName} (${voter.approvalStatus || 'pending'})`,
  );
  return voterId!;
}

export async function removeVoter(voterId: string) {
  const { error } = await supabase.from('voters').delete().eq('id', voterId);
  if (error) throwPgError(error, 'Failed to delete voter record.');
  await logAuditAction('Deleted Voter', 'voter', voterId, 'Removed voter record');
}

export async function updateUserAdmin(userId: string, updates: Partial<UserProfile>) {
  const payload: Record<string, unknown> = {};
  if (updates.displayName !== undefined) payload.display_name = updates.displayName;
  if (updates.role !== undefined) payload.role = updates.role;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.organizationId !== undefined) payload.organization_id = updates.organizationId || null;
  if (updates.avatarUrl !== undefined) payload.avatar_url = updates.avatarUrl;

  const { error } = await supabase.from('profiles').update(payload).eq('id', userId);
  if (error) throwPgError(error, 'Failed to update user account.');
  await logAuditAction('Updated User Account', 'user', userId, JSON.stringify(updates));
}

export async function updateUserPrivate(uid: string, updates: Partial<UserPrivateInfo>) {
  const payload: Record<string, unknown> = {};
  if (updates.phone !== undefined) payload.phone = updates.phone;
  if (updates.twoFactorEnabled !== undefined) payload.two_factor_enabled = updates.twoFactorEnabled;
  if (updates.twoFactorSecret !== undefined) payload.two_factor_secret = updates.twoFactorSecret;
  if (updates.rememberMe !== undefined) payload.remember_me = updates.rememberMe;
  if (updates.sessionTimeoutMinutes !== undefined) payload.session_timeout_minutes = updates.sessionTimeoutMinutes;

  const { error } = await supabase.from('profiles').update(payload).eq('id', uid);
  if (error) throwPgError(error, 'Failed to update security profile.');
}

async function computeReceiptHash(raw: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const buf = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
        .slice(0, 24);
    }
  } catch {
    // Fallback below
  }
  return `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`.toUpperCase().slice(0, 24);
}

export async function castBallotAtomic(
  election: Election,
  positions: Position[],
  candidates: Candidate[],
  selectedByPosition: Record<string, string[]>,
): Promise<VoteReceipt> {
  const selections: { positionId: string; candidateId: string }[] = [];
  const summary: { positionTitle: string; candidateNames: string[] }[] = [];

  positions.forEach((pos) => {
    const pickedIds = selectedByPosition[pos.id] || [];
    const pickedNames: string[] = [];
    pickedIds.forEach((cid) => {
      selections.push({ positionId: pos.id, candidateId: cid });
      const cand = candidates.find((c) => c.id === cid);
      if (cand) pickedNames.push(cand.name);
    });
    summary.push({ positionTitle: pos.title, candidateNames: pickedNames });
  });

  const { data, error } = await supabase.rpc('cast_ballot_rpc', {
    p_election_id: election.id,
    p_selections: selections,
  });

  if (!error) {
    const row = Array.isArray(data) ? data[0] : data;
    emitElectionsChanged();
    emitElectionDetailsChanged(election.id);
    return {
      electionId: election.id,
      electionTitle: election.title,
      receiptHash: String(row?.receipt_hash || ''),
      castAt: String(row?.cast_at || new Date().toISOString()),
      selectionsSummary: summary,
    };
  }

  // Fallback to direct RLS-enforced ballot tables if cast_ballot_rpc hasn't been installed yet
  if (!isMissingDbRelationError(error)) {
    throwPgError(error, 'Failed to cast ballot.');
  }

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error('Authentication required.');
  if (election.status !== 'open') throw new Error('This election is not currently open for voting.');

  const { data: prof } = await supabase.from('profiles').select('role, status').eq('id', user.id).maybeSingle();
  const staffUser =
    prof?.status === 'active' &&
    (prof.role === 'super_admin' || prof.role === 'org_admin' || prof.role === 'election_officer');

  if (!staffUser) {
    const { data: approvedVoter } = await supabase
      .from('voters')
      .select('id')
      .eq('user_id', user.id)
      .eq('approval_status', 'approved')
      .limit(1)
      .maybeSingle();
    if (!approvedVoter) {
      throw new Error('Your voter registration must be approved by an administrator before voting.');
    }
  }

  const already = await hasVotedInElection(election.id, user.id);
  if (already) throw new Error('You have already cast a ballot in this election.');

  const nowIso = new Date().toISOString();
  const receiptHash = await computeReceiptHash(`${election.id}:${user.id}:${nowIso}:${Math.random()}`);

  const { data: ballotRow, error: ballotErr } = await supabase
    .from('ballots')
    .insert({
      election_id: election.id,
      voter_user_id: user.id,
      receipt_hash: receiptHash,
      is_invalid: selections.length === 0,
      cast_at: nowIso,
    })
    .select('id, cast_at')
    .single();

  if (ballotErr || !ballotRow) {
    throwPgError(ballotErr, 'Failed to record official ballot.');
  }

  if (selections.length > 0) {
    const voteRows = selections.map((s) => ({
      ballot_id: ballotRow.id,
      position_id: s.positionId,
      candidate_id: s.candidateId,
    }));
    const { error: votesErr } = await supabase.from('ballot_votes').insert(voteRows);
    if (votesErr) throwPgError(votesErr, 'Ballot locked, but failed to store vote selections.');
  }

  void logAuditAction('Cast Anonymous Ballot', 'election', election.id, `Receipt ${receiptHash}`).catch(() => {});
  void createNotification(
    user.id,
    'vote_cast',
    'Vote Confirmed',
    `Your ballot for ${election.title} was recorded. Receipt: ${receiptHash}`,
  ).catch(() => {});

  emitElectionsChanged();
  emitElectionDetailsChanged(election.id);

  return {
    electionId: election.id,
    electionTitle: election.title,
    receiptHash,
    castAt: String(ballotRow.cast_at || nowIso),
    selectionsSummary: summary,
  };
}

export async function saveDebate(debate: Partial<DebateEvent> & { id?: string }) {
  const payload = {
    election_id: debate.electionId || null,
    title: (debate.title || 'Candidate Forum').trim(),
    scheduled_at: debate.scheduledAt || new Date().toISOString(),
    venue: debate.venue || 'Civic Assembly Hall',
    stream_url: debate.streamUrl || '',
    speakers: debate.speakers || '',
    status: debate.status || 'scheduled',
  };
  const { error } = debate.id
    ? await supabase.from('debates').update(payload).eq('id', debate.id)
    : await supabase.from('debates').insert(payload);
  if (error) throwPgError(error, 'Failed to save debate event.');
  await logAuditAction('Saved Debate Schedule', 'debate', debate.id || 'new', payload.title);
}

export async function removeDebate(debateId: string) {
  const { error } = await supabase.from('debates').delete().eq('id', debateId);
  if (error) throwPgError(error, 'Failed to delete debate.');
}

export async function saveAnnouncement(ann: Partial<Announcement> & { id?: string }) {
  const { data: userData } = await supabase.auth.getUser();
  const payload = {
    election_id: ann.electionId || null,
    organization_id: ann.organizationId || null,
    title: (ann.title || 'Commission Bulletin').trim(),
    body: ann.body || '',
    category: ann.category || 'Official Notice',
    author_name: ann.authorName || (userData.user?.user_metadata?.full_name as string | undefined) || 'Election Commission',
    published_at: ann.publishedAt || new Date().toISOString(),
  };
  const { error } = ann.id
    ? await supabase.from('announcements').update(payload).eq('id', ann.id)
    : await supabase.from('announcements').insert(payload);
  if (error) throwPgError(error, 'Failed to publish announcement.');
  await logAuditAction('Published Announcement', 'announcement', ann.id || 'new', payload.title);
}

export async function removeAnnouncement(annId: string) {
  const { error } = await supabase.from('announcements').delete().eq('id', annId);
  if (error) throwPgError(error, 'Failed to delete announcement.');
}

export async function markNotificationRead(id: string) {
  const { error } = await supabase.from('notifications').update({ read: true }).eq('id', id);
  if (error) throwPgError(error, 'Failed to mark notification read.');
}

export async function saveSystemSettings(settings: SystemSettings) {
  const { error } = await supabase.from('system_settings').upsert({
    id: 'global',
    site_name: settings.siteName,
    tagline: settings.tagline || '',
    logo_url: settings.logoUrl || '',
    maintenance_mode: settings.maintenanceMode,
    accent_theme: settings.accentTheme || 'cobalt',
    session_timeout_minutes: settings.sessionTimeoutMinutes || 30,
    default_language: settings.defaultLanguage || 'en',
    allow_registration: settings.allowRegistration ?? true,
    enable_email_notifications: settings.enableEmailNotifications ?? true,
    last_backup_at: settings.lastBackupAt || null,
  });
  if (error) throwPgError(error, 'Failed to update system settings.');
  await logAuditAction('Updated System Settings', 'settings', 'global', `Maintenance: ${settings.maintenanceMode}`);
}

export async function seedSampleCivicData(): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error('Must be signed in.');

  const now = new Date();
  const inThreeDays = new Date(now.getTime() + 3 * 86400000).toISOString();
  const inTenDays = new Date(now.getTime() + 10 * 86400000).toISOString();

  const { data: createdOrgs, error: orgErr } = await supabase
    .from('organizations')
    .insert([
      {
        name: 'Barangay Mabolo Council',
        type: 'Barangay',
        description: 'Local barangay governance council serving Precincts 1–14.',
        address: 'Mabolo Civic Complex, Cebu City',
        contact_email: 'comelec@mabolo-civic.org',
        status: 'active',
        created_by: user.id,
      },
      {
        name: 'Sangguniang Kabataan Youth Council',
        type: 'SK',
        description: 'Municipal youth council governing sports, scholarship, and digital literacy programs.',
        address: 'Youth Hub, City Hall Annex',
        contact_email: 'sk-elections@civicballot.org',
        status: 'active',
        created_by: user.id,
      },
      {
        name: 'Visayas Multi-Purpose Cooperative',
        type: 'Cooperative',
        description: 'Member-owned credit and agricultural cooperative board elections.',
        address: 'Osmena Blvd, Suite 402',
        contact_email: 'board@visayascoop.org',
        status: 'active',
        created_by: user.id,
      },
    ])
    .select('id, name');
  if (orgErr || !createdOrgs || createdOrgs.length < 3) throwPgError(orgErr, 'Failed to seed organizations.');

  const barangayOrgId = createdOrgs[0]!.id;
  const coopOrgId = createdOrgs[2]!.id;

  const { data: createdElections, error: elErr } = await supabase
    .from('elections')
    .insert([
      {
        organization_id: barangayOrgId,
        title: '2026 Barangay & Community Leadership Election',
        description: 'Official online and precinct-verified election for Barangay Executive and Council seats.',
        banner_url: '/src/assets/images/election_hero_banner_1796859490608.jpg',
        status: 'open',
        start_at: new Date(now.getTime() - 3600000 * 4).toISOString(),
        end_at: inThreeDays,
        allow_qr_voting: true,
        require_face_verification: false,
        created_by: user.id,
      },
      {
        organization_id: coopOrgId,
        title: '2026 Cooperative Board & Audit Committee Election',
        description: 'Annual general assembly election for Cooperative Directors, Treasurer, and Auditor.',
        banner_url: '/src/assets/images/election_hero_banner_1796859490608.jpg',
        status: 'published',
        start_at: inThreeDays,
        end_at: inTenDays,
        allow_qr_voting: true,
        require_face_verification: true,
        created_by: user.id,
      },
    ])
    .select('id');
  if (elErr || !createdElections?.length) throwPgError(elErr, 'Failed to seed elections.');

  const mainElectionId = createdElections[0]!.id;

  const { data: createdPositions, error: posErr } = await supabase
    .from('positions')
    .insert([
      { election_id: mainElectionId, title: 'Punong Barangay / Capitan', description: 'Chief executive presiding over the council.', max_winners: 1, sort_order: 1 },
      { election_id: mainElectionId, title: 'SK Chairperson', description: 'Sangguniang Kabataan youth council chair.', max_winners: 1, sort_order: 2 },
      { election_id: mainElectionId, title: 'Secretary', description: 'Official custodian of council minutes and ordinances.', max_winners: 1, sort_order: 3 },
      { election_id: mainElectionId, title: 'Treasurer', description: 'Chief custodian of civic funds and disbursements.', max_winners: 1, sort_order: 4 },
      { election_id: mainElectionId, title: 'Councilor (Kagawad)', description: 'Select up to 2 council representatives.', max_winners: 2, sort_order: 5 },
    ])
    .select('id, title');
  if (posErr || !createdPositions || createdPositions.length < 5) throwPgError(posErr, 'Failed to seed positions.');

  const [pCap, pSk, pSec, pTreas, pCounc] = createdPositions;

  await supabase.from('candidates').insert([
    {
      election_id: mainElectionId,
      position_id: pCap!.id,
      organization_id: barangayOrgId,
      name: 'Elena Villanueva-Reyes',
      party: 'Serbisyo Publiko Coalition',
      ballot_number: 1,
      photo_url: '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: '12-year civic administrator specializing in flood resilience and transparent e-procurement.',
      platform: 'Real-time barangay budget portal, solar street lighting, and community health clinic expansion.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pCap!.id,
      organization_id: barangayOrgId,
      name: 'Marco Antonio Navarro',
      party: 'Bayanihan Reform Movement',
      ballot_number: 2,
      photo_url: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'Cooperative director and neighborhood peace mediator for 9 years.',
      platform: 'Micro-enterprise livelihood grants, youth apprenticeship hubs, and 24/7 emergency response.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pSk!.id,
      organization_id: barangayOrgId,
      name: 'Clarissa Mendoza-Lim',
      party: 'Serbisyo Publiko Coalition',
      ballot_number: 1,
      photo_url: '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'Educator and former SK Chairperson championing digital literacy.',
      platform: 'Free community Wi-Fi zones and youth scholarships.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pSec!.id,
      organization_id: barangayOrgId,
      name: 'Rafael D. Bautista',
      party: 'Independent',
      ballot_number: 1,
      photo_url: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'Certified records specialist focused on open public registries.',
      platform: 'Same-day digital barangay clearance issuance.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pTreas!.id,
      organization_id: barangayOrgId,
      name: 'Teresita Uy-Santos',
      party: 'Serbisyo Publiko Coalition',
      ballot_number: 1,
      photo_url: '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'CPA with 15 years in municipal and cooperative auditing.',
      platform: 'Monthly public cash-flow dashboards and zero-paperwork voucher tracking.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pCounc!.id,
      organization_id: barangayOrgId,
      name: 'Patricia Mae Alonzo',
      party: 'Kabataan Pag-asa Slate',
      ballot_number: 1,
      photo_url: '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'Environmental engineer leading zero-waste recovery programs.',
      platform: 'Materials recovery facility modernization and urban garden co-ops.',
      status: 'approved',
    },
    {
      election_id: mainElectionId,
      position_id: pCounc!.id,
      organization_id: barangayOrgId,
      name: 'Roberto C. Villamor',
      party: 'Bayanihan Reform Movement',
      ballot_number: 2,
      photo_url: '/src/assets/images/candidate_portrait_3_1796859490421.jpg',
      poster_url: '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
      biography: 'Retired civil engineer and infrastructure volunteer.',
      platform: 'Drainage canal desilting and accessible pedestrian walkways.',
      status: 'approved',
    },
  ]);

  await supabase.from('debates').insert({
    election_id: mainElectionId,
    title: 'Town Hall Barangay & SK Leadership Debate',
    scheduled_at: new Date(now.getTime() + 86400000).toISOString(),
    venue: 'Mabolo Civic Gymnasium & Livestream',
    stream_url: 'https://civicballot.org/live/mabolo-townhall',
    speakers: 'Elena Villanueva-Reyes, Marco Antonio Navarro, Clarissa Mendoza-Lim',
    status: 'upcoming',
  });

  await supabase.from('announcements').insert({
    election_id: mainElectionId,
    organization_id: barangayOrgId,
    title: 'Online Voting Polls Are Now Officially Open',
    body: 'Verified voters may cast their encrypted anonymous ballot online or scan their QR Voter ID at precinct kiosks until polling closes.',
    category: 'Election Started',
    author_name: 'Office of the Election Officer',
  });

  await logAuditAction(
    'Initialized Sample Civic Data',
    'system',
    'seed',
    'Loaded 3NF organizations, elections, positions, candidates, debates, and notices',
  );
}

// --- Organization Membership & Community Activity Voting ---
export async function fetchOrganizationMembers(): Promise<{ items: OrganizationMember[]; missingTable: boolean }> {
  const { data, error } = await supabase
    .from('organization_members')
    .select('*')
    .order('joined_at', { ascending: false })
    .limit(500);
  if (error) {
    if (isMissingDbRelationError(error)) {
      return { items: [], missingTable: true };
    }
    throwPgError(error, 'Failed to load organization members.');
  }
  return {
    missingTable: false,
    items: (data || []).map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      userId: String(row.user_id),
      memberName: String(row.member_name || 'Member'),
      barangayZone: row.barangay_zone ? String(row.barangay_zone) : '',
      status: (row.status as OrganizationMember['status']) || 'active',
      joinedAt: row.joined_at ? String(row.joined_at) : undefined,
    })),
  };
}

export async function joinOrganization(
  orgId: string,
  userId: string,
  fullName: string,
  barangayZone = '',
): Promise<{ missingSchema: boolean }> {
  const { error: rpcErr } = await supabase.rpc('join_organization_rpc', {
    p_organization_id: orgId,
    p_barangay_zone: barangayZone.trim(),
  });

  if (!rpcErr) {
    return { missingSchema: false };
  }

  // Fallback if join_organization_rpc hasn't been executed in Supabase yet
  if (!isMissingDbRelationError(rpcErr)) {
    throwPgError(rpcErr, 'Failed to join organization.');
  }

  let missingSchema = false;

  const { error: memErr } = await supabase.from('organization_members').upsert(
    {
      organization_id: orgId,
      user_id: userId,
      member_name: fullName.trim() || 'Member',
      barangay_zone: barangayZone.trim(),
      status: 'active',
      joined_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id,user_id' },
  );
  if (memErr) {
    if (isMissingDbRelationError(memErr)) {
      missingSchema = true;
    } else {
      throwPgError(memErr, 'Failed to save organization membership.');
    }
  }

  const { error: profErr } = await supabase
    .from('profiles')
    .update({ organization_id: orgId })
    .eq('id', userId);
  if (profErr) throwPgError(profErr, 'Failed to assign organization to your profile.');

  await requestVoterAccreditation(userId, fullName, orgId).catch(() => {});
  void logAuditAction('Joined Organization', 'organization', orgId, `${fullName} (${barangayZone || 'General'})`).catch(
    () => {},
  );
  return { missingSchema };
}

export async function leaveOrganization(orgId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('organization_members')
    .delete()
    .eq('organization_id', orgId)
    .eq('user_id', userId);
  if (error && !isMissingDbRelationError(error)) {
    throwPgError(error, 'Failed to leave organization.');
  }
  const { data: prof } = await supabase.from('profiles').select('organization_id').eq('id', userId).maybeSingle();
  if (prof?.organization_id === orgId) {
    await supabase.from('profiles').update({ organization_id: null }).eq('id', userId);
  }
}

export async function fetchOrganizationActivities(): Promise<{
  activities: OrganizationActivity[];
  votes: OrganizationActivityVote[];
  missingTable: boolean;
}> {
  const [actRes, voteRes] = await Promise.all([
    supabase.from('organization_activities').select('*').order('created_at', { ascending: false }).limit(250),
    supabase.from('organization_activity_votes').select('*').limit(2000),
  ]);

  if (actRes.error || voteRes.error) {
    if (isMissingDbRelationError(actRes.error) || isMissingDbRelationError(voteRes.error)) {
      return { activities: [], votes: [], missingTable: true };
    }
    throwPgError(actRes.error || voteRes.error, 'Failed to load organization activities.');
  }

  return {
    missingTable: false,
    activities: (actRes.data || []).map((row) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      title: String(row.title || ''),
      category: String(row.category || 'Sports Activity'),
      barangay: String(row.barangay || 'All Barangays'),
      description: String(row.description || ''),
      scheduledDate: row.scheduled_date ? String(row.scheduled_date) : '',
      status: (row.status as OrganizationActivity['status']) || 'open',
      createdBy: row.created_by ? String(row.created_by) : undefined,
      createdAt: row.created_at ? String(row.created_at) : undefined,
    })),
    votes: (voteRes.data || []).map((row) => ({
      id: String(row.id),
      activityId: String(row.activity_id),
      organizationId: String(row.organization_id),
      userId: String(row.user_id),
      votedAt: row.voted_at ? String(row.voted_at) : undefined,
    })),
  };
}

export async function saveOrganizationActivity(
  act: Partial<OrganizationActivity> & { organizationId: string; id?: string },
): Promise<string> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) throw new Error('Authentication required.');

  const payload = {
    organization_id: act.organizationId,
    title: (act.title || 'Community Activity').trim(),
    category: act.category || 'Sports Activity',
    barangay: (act.barangay || 'All Barangays').trim() || 'All Barangays',
    description: act.description || '',
    scheduled_date: act.scheduledDate || '',
    status: act.status || 'open',
  };

  if (act.id) {
    const { data, error } = await supabase
      .from('organization_activities')
      .update(payload)
      .eq('id', act.id)
      .select('id')
      .single();
    if (error || !data) throwPgError(error, 'Failed to update activity.');
    return String(data.id);
  }

  const { data, error } = await supabase
    .from('organization_activities')
    .insert({ ...payload, created_by: userData.user.id })
    .select('id')
    .single();
  if (error || !data) {
    if (isMissingDbRelationError(error)) {
      throw new Error('Activity tables are not yet created in Supabase. Run the SQL patch shown in Organizations.');
    }
    throwPgError(error, 'Failed to create organization activity.');
  }
  void logAuditAction('Created Organization Activity', 'organization_activity', String(data.id), `${payload.title} (${payload.barangay})`).catch(
    () => {},
  );
  return String(data.id);
}

export async function removeOrganizationActivity(activityId: string): Promise<void> {
  const { error } = await supabase.from('organization_activities').delete().eq('id', activityId);
  if (error) throwPgError(error, 'Failed to delete activity.');
}

export async function toggleOrganizationActivityVote(
  activityId: string,
  organizationId: string,
  userId: string,
  currentlyVoted: boolean,
): Promise<void> {
  if (currentlyVoted) {
    const { error } = await supabase
      .from('organization_activity_votes')
      .delete()
      .eq('activity_id', activityId)
      .eq('user_id', userId);
    if (error) throwPgError(error, 'Failed to remove activity vote.');
    return;
  }

  const { error } = await supabase.from('organization_activity_votes').insert({
    activity_id: activityId,
    organization_id: organizationId,
    user_id: userId,
  });
  if (error) {
    if (isMissingDbRelationError(error)) {
      throw new Error('Activity voting tables are not yet created in Supabase. Please run the SQL patch shown above.');
    }
    throwPgError(error, 'Failed to record activity vote.');
  }
}
