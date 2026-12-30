-- ============================================================================
-- CivicBallot: Normalized 3NF PostgreSQL Schema for Supabase
-- Includes: 3NF Tables, M:N Junction Tables, Constraints, Triggers, Views, RLS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. ORGANIZATIONS
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  type text NOT NULL CHECK (type IN ('Barangay', 'SK', 'School', 'Cooperative', 'Company', 'Association')),
  description text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  contact_email text NOT NULL DEFAULT '',
  logo_url text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. PROFILES (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text UNIQUE NOT NULL,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) >= 1),
  role text NOT NULL DEFAULT 'voter' CHECK (role IN ('super_admin', 'org_admin', 'election_officer', 'voter')),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  avatar_url text NOT NULL DEFAULT '/src/assets/images/candidate_portrait_2_1796859491165.jpg',
  voter_number text UNIQUE,
  phone text NOT NULL DEFAULT '',
  email_verified boolean NOT NULL DEFAULT false,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_secret text,
  remember_me boolean NOT NULL DEFAULT true,
  session_timeout_minutes integer NOT NULL DEFAULT 30 CHECK (session_timeout_minutes BETWEEN 5 AND 1440),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. ELECTIONS
CREATE TABLE IF NOT EXISTS public.elections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  description text NOT NULL DEFAULT '',
  banner_url text NOT NULL DEFAULT '/src/assets/images/election_hero_banner_1796859490608.jpg',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'open', 'closed', 'archived')),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  allow_qr_voting boolean NOT NULL DEFAULT true,
  require_face_verification boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_election_dates CHECK (end_at > start_at)
);

-- 4. POSITIONS
CREATE TABLE IF NOT EXISTS public.positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 1),
  description text NOT NULL DEFAULT '',
  max_winners integer NOT NULL DEFAULT 1 CHECK (max_winners >= 1),
  sort_order integer NOT NULL DEFAULT 1 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. CANDIDATES
CREATE TABLE IF NOT EXISTS public.candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  party text NOT NULL DEFAULT 'Independent',
  ballot_number integer NOT NULL DEFAULT 1 CHECK (ballot_number >= 1),
  photo_url text NOT NULL DEFAULT '/src/assets/images/candidate_portrait_1_1796859490791.jpg',
  poster_url text NOT NULL DEFAULT '/src/assets/images/campaign_poster_civic_1796859490596.jpg',
  biography text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending', 'withdrawn', 'disqualified')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_candidate_ballot_slot UNIQUE (position_id, ballot_number)
);

-- 6. VOTERS (Accreditation Registry)
CREATE TABLE IF NOT EXISTS public.voters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  voter_number text UNIQUE NOT NULL,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'disabled')),
  qr_token text UNIQUE NOT NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  registered_at timestamptz NOT NULL DEFAULT now()
);

-- 7. VOTER_ELIGIBILITIES (True M:N Junction Table: voters <-> elections / organizations / ballot scopes)
CREATE TABLE IF NOT EXISTS public.voter_eligibilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voter_id uuid NOT NULL REFERENCES public.voters(id) ON DELETE CASCADE,
  election_id uuid REFERENCES public.elections(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  scope_label text NOT NULL DEFAULT 'General' CHECK (char_length(trim(scope_label)) >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_voter_eligibility_tuple
  ON public.voter_eligibilities (
    voter_id,
    COALESCE(election_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
    scope_label
  );

-- 8. BALLOTS (One-vote-per-election lock + cryptographic receipt)
CREATE TABLE IF NOT EXISTS public.ballots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid NOT NULL REFERENCES public.elections(id) ON DELETE CASCADE,
  voter_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receipt_hash text UNIQUE NOT NULL,
  is_invalid boolean NOT NULL DEFAULT false,
  cast_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_one_ballot_per_voter UNIQUE (election_id, voter_user_id)
);

-- 9. BALLOT_VOTES (M:N Junction Table: ballots <-> candidates per position)
CREATE TABLE IF NOT EXISTS public.ballot_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ballot_id uuid NOT NULL REFERENCES public.ballots(id) ON DELETE CASCADE,
  position_id uuid NOT NULL REFERENCES public.positions(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES public.candidates(id) ON DELETE CASCADE,
  CONSTRAINT uq_ballot_candidate UNIQUE (ballot_id, candidate_id)
);

-- 10. DEBATES
CREATE TABLE IF NOT EXISTS public.debates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid REFERENCES public.elections(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  scheduled_at timestamptz NOT NULL,
  venue text NOT NULL DEFAULT 'Civic Assembly Hall',
  stream_url text NOT NULL DEFAULT '',
  speakers text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'upcoming', 'live', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 11. ANNOUNCEMENTS
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  election_id uuid REFERENCES public.elections(id) ON DELETE SET NULL,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(trim(title)) >= 2),
  body text NOT NULL,
  category text NOT NULL DEFAULT 'Official Notice',
  author_name text NOT NULL DEFAULT 'Election Commission',
  published_at timestamptz NOT NULL DEFAULT now()
);

-- 12. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_uid uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_broadcast boolean NOT NULL DEFAULT false,
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  channel text NOT NULL DEFAULT 'in_app',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '',
  device_info text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 14. LOGIN HISTORY
CREATE TABLE IF NOT EXISTS public.login_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '',
  method text NOT NULL,
  browser text NOT NULL DEFAULT 'Browser',
  os text NOT NULL DEFAULT 'OS',
  device_type text NOT NULL DEFAULT 'Desktop',
  status text NOT NULL CHECK (status IN ('success', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 15. SYSTEM SETTINGS
CREATE TABLE IF NOT EXISTS public.system_settings (
  id text PRIMARY KEY DEFAULT 'global',
  site_name text NOT NULL DEFAULT 'CivicBallot',
  tagline text NOT NULL DEFAULT 'Transparent Multi-Organization Election Governance',
  logo_url text NOT NULL DEFAULT '',
  maintenance_mode boolean NOT NULL DEFAULT false,
  accent_theme text NOT NULL DEFAULT 'cobalt',
  session_timeout_minutes integer NOT NULL DEFAULT 30 CHECK (session_timeout_minutes BETWEEN 5 AND 1440),
  default_language text NOT NULL DEFAULT 'en' CHECK (default_language IN ('en', 'ceb', 'fil')),
  allow_registration boolean NOT NULL DEFAULT true,
  enable_email_notifications boolean NOT NULL DEFAULT true,
  last_backup_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

-- 16. ORGANIZATION MEMBERS (Voters joining Organizations)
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

-- 17. ORGANIZATION ACTIVITIES (Sports, Feeding Programs per Barangay, Clean-up Drives, etc.)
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

-- 18. ORGANIZATION ACTIVITY VOTES (1 vote per voter per activity)
CREATE TABLE IF NOT EXISTS public.organization_activity_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id uuid NOT NULL REFERENCES public.organization_activities(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  voted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_activity_vote_per_user UNIQUE (activity_id, user_id)
);

-- ============================================================================
-- HELPER FUNCTIONS & TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND status = 'active'
      AND role IN ('super_admin', 'org_admin', 'election_officer')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND status = 'active'
      AND role = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_elections_updated_at ON public.elections;
CREATE TRIGGER trg_elections_updated_at
  BEFORE UPDATE ON public.elections
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_settings_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Trigger: Auto-create profile & pending voter registration on Supabase Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_name text;
  v_voter_no text;
  v_avatar text;
BEGIN
  v_role := CASE
    WHEN lower(COALESCE(NEW.email, '')) = 'opiasadeejay399@gmail.com' THEN 'super_admin'
    ELSE 'voter'
  END;

  v_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(COALESCE(NEW.email, 'Civic Member'), '@', 1)
  );

  v_avatar := COALESCE(
    NULLIF(NEW.raw_user_meta_data ->> 'avatar_url', ''),
    '/src/assets/images/candidate_portrait_2_1796859491165.jpg'
  );

  v_voter_no := 'VTR-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random() * 900000) + 100000)::text, 6, '0');

  INSERT INTO public.profiles (
    id, email, display_name, role, status, avatar_url, voter_number, email_verified
  ) VALUES (
    NEW.id,
    COALESCE(NEW.email, NEW.id::text || '@civicballot.local'),
    left(v_name, 120),
    v_role,
    'active',
    v_avatar,
    v_voter_no,
    true
  )
  ON CONFLICT (id) DO UPDATE
  SET email_verified = true;

  IF v_role = 'voter' THEN
    INSERT INTO public.voters (
      user_id, voter_number, full_name, approval_status, qr_token
    ) VALUES (
      NEW.id,
      v_voter_no,
      CASE WHEN char_length(v_name) >= 2 THEN left(v_name, 140) ELSE 'Registered Voter' END,
      'pending',
      'CBQR-' || v_voter_no || '-' || upper(left(replace(NEW.id::text, '-', ''), 6))
    )
    ON CONFLICT (voter_number) DO NOTHING;
  END IF;

  -- Skip Gmail confirmation lock: allow immediate login while admin approves voter status
  BEGIN
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, now())
    WHERE id = NEW.id AND email_confirmed_at IS NULL;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- SQL VIEWS (Power Dashboard KPIs & Real-Time Tallies without Redundant Data)
-- ============================================================================

CREATE OR REPLACE VIEW public.candidate_tally_view AS
SELECT
  c.id,
  c.election_id,
  c.position_id,
  c.organization_id,
  c.name,
  c.party,
  c.ballot_number,
  c.photo_url,
  c.poster_url,
  c.biography,
  c.platform,
  c.status,
  c.created_at,
  COALESCE(COUNT(bv.id), 0)::integer AS vote_count
FROM public.candidates c
LEFT JOIN public.ballot_votes bv ON bv.candidate_id = c.id
GROUP BY c.id;

CREATE OR REPLACE VIEW public.election_summary_view AS
SELECT
  e.id,
  e.organization_id,
  e.title,
  e.description,
  e.banner_url,
  e.status,
  e.start_at,
  e.end_at,
  e.allow_qr_voting,
  e.require_face_verification,
  e.created_by,
  e.created_at,
  e.updated_at,
  COALESCE(COUNT(DISTINCT b.id), 0)::integer AS total_ballots_cast,
  COALESCE(COUNT(DISTINCT b.id) FILTER (WHERE b.is_invalid), 0)::integer AS invalid_ballots
FROM public.elections e
LEFT JOIN public.ballots b ON b.election_id = e.id
GROUP BY e.id;

CREATE OR REPLACE VIEW public.dashboard_kpis_view AS
SELECT
  (SELECT COUNT(*)::integer FROM public.profiles) AS total_users,
  (SELECT COUNT(*)::integer FROM public.organizations WHERE status = 'active') AS total_organizations,
  (SELECT COUNT(*)::integer FROM public.elections WHERE status = 'open') AS active_elections,
  (SELECT COUNT(*)::integer FROM public.candidates) AS total_candidates,
  (SELECT COUNT(*)::integer FROM public.voters) AS total_voters,
  (SELECT COUNT(*)::integer FROM public.voters WHERE approval_status = 'pending') AS pending_voters,
  (SELECT COUNT(*)::integer FROM public.voters WHERE approval_status = 'approved') AS approved_voters,
  (SELECT COUNT(*)::integer FROM public.ballots) AS total_votes;

GRANT SELECT ON public.candidate_tally_view TO authenticated;
GRANT SELECT ON public.election_summary_view TO authenticated;
GRANT SELECT ON public.dashboard_kpis_view TO authenticated;

-- ============================================================================
-- ATOMIC BALLOT SUBMISSION RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.cast_ballot_rpc(
  p_election_id uuid,
  p_selections jsonb
)
RETURNS TABLE (receipt_hash text, cast_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_election record;
  v_is_approved boolean;
  v_ballot_id uuid;
  v_receipt text;
  v_now timestamptz := now();
  v_item jsonb;
  v_vote_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_election FROM public.elections WHERE id = p_election_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Election not found.';
  END IF;

  IF v_election.status <> 'open' THEN
    RAISE EXCEPTION 'This election is not currently open for voting.';
  END IF;

  SELECT (
    public.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.voters
      WHERE user_id = v_uid AND approval_status = 'approved'
    )
  ) INTO v_is_approved;

  IF NOT v_is_approved THEN
    RAISE EXCEPTION 'Your voter registration must be approved by an administrator before voting.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.ballots
    WHERE election_id = p_election_id AND voter_user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'You have already cast a ballot in this election.';
  END IF;

  v_receipt := upper(left(encode(sha256((p_election_id::text || ':' || v_uid::text || ':' || v_now::text || ':' || gen_random_uuid()::text)::bytea), 'hex'), 24));
  v_vote_count := jsonb_array_length(COALESCE(p_selections, '[]'::jsonb));

  INSERT INTO public.ballots (election_id, voter_user_id, receipt_hash, is_invalid, cast_at)
  VALUES (p_election_id, v_uid, v_receipt, (v_vote_count = 0), v_now)
  RETURNING id INTO v_ballot_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_selections, '[]'::jsonb))
  LOOP
    INSERT INTO public.ballot_votes (ballot_id, position_id, candidate_id)
    VALUES (
      v_ballot_id,
      (v_item ->> 'positionId')::uuid,
      (v_item ->> 'candidateId')::uuid
    );
  END LOOP;

  INSERT INTO public.audit_logs (actor_uid, actor_email, action, target_type, target_id, details)
  SELECT v_uid, COALESCE(email, ''), 'Cast Anonymous Ballot', 'election', p_election_id::text, 'Receipt ' || v_receipt
  FROM public.profiles WHERE id = v_uid;

  INSERT INTO public.notifications (recipient_uid, is_broadcast, type, title, message)
  VALUES (
    v_uid,
    false,
    'vote_cast',
    'Vote Confirmed',
    'Your ballot for ' || v_election.title || ' was recorded. Receipt: ' || v_receipt
  );

  RETURN QUERY SELECT v_receipt, v_now;
END;
$$;

-- ============================================================================
-- JOIN ORGANIZATION & SYNC VOTER ACCREDITATION RPC
-- ============================================================================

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
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_org FROM public.organizations WHERE id = p_organization_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organization not found or inactive.';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  INSERT INTO public.organization_members (organization_id, user_id, member_name, barangay_zone, status)
  VALUES (p_organization_id, v_uid, COALESCE(v_prof.display_name, 'Member'), v_zone, 'active')
  ON CONFLICT (organization_id, user_id) DO UPDATE
  SET status = 'active',
      member_name = EXCLUDED.member_name,
      barangay_zone = CASE WHEN EXCLUDED.barangay_zone <> '' THEN EXCLUDED.barangay_zone ELSE public.organization_members.barangay_zone END,
      joined_at = now();

  UPDATE public.profiles
  SET organization_id = p_organization_id
  WHERE id = v_uid;

  SELECT id INTO v_voter_id FROM public.voters WHERE user_id = v_uid LIMIT 1;
  IF v_voter_id IS NOT NULL THEN
    UPDATE public.voters
    SET organization_id = p_organization_id
    WHERE id = v_voter_id;
  ELSE
    v_voter_no := COALESCE(NULLIF(v_prof.voter_number, ''), 'VTR-' || to_char(now(), 'YYYY') || '-' || lpad((floor(random() * 900000) + 100000)::text, 6, '0'));
    INSERT INTO public.voters (user_id, organization_id, voter_number, full_name, approval_status, qr_token)
    VALUES (
      v_uid,
      p_organization_id,
      v_voter_no,
      CASE WHEN char_length(COALESCE(v_prof.display_name, '')) >= 2 THEN left(v_prof.display_name, 140) ELSE 'Registered Voter' END,
      'pending',
      'CBQR-' || v_voter_no || '-' || upper(left(replace(v_uid::text, '-', ''), 6))
    )
    ON CONFLICT (voter_number) DO NOTHING;
  END IF;

  INSERT INTO public.audit_logs (actor_uid, actor_email, action, target_type, target_id, details)
  VALUES (v_uid, COALESCE(v_prof.email, ''), 'Joined Organization', 'organization', p_organization_id::text, v_org.name || CASE WHEN v_zone <> '' THEN ' (' || v_zone || ')' ELSE '' END);
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) ON EVERY TABLE
-- ============================================================================

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voter_eligibilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ballot_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.debates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_activity_votes ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_super_admin() OR (public.is_staff() AND role <> 'super_admin'))
  WITH CHECK (
    (id = auth.uid() AND role = public.current_user_role())
    OR public.is_super_admin()
    OR (public.is_staff() AND role <> 'super_admin')
  );

DROP POLICY IF EXISTS "profiles_delete_super_admin" ON public.profiles;
CREATE POLICY "profiles_delete_super_admin" ON public.profiles
  FOR DELETE TO authenticated
  USING (public.is_super_admin() AND id <> auth.uid());

-- ORGANIZATIONS
DROP POLICY IF EXISTS "organizations_select" ON public.organizations;
CREATE POLICY "organizations_select" ON public.organizations
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "organizations_insert" ON public.organizations;
CREATE POLICY "organizations_insert" ON public.organizations
  FOR INSERT TO authenticated WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "organizations_update" ON public.organizations;
CREATE POLICY "organizations_update" ON public.organizations
  FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "organizations_delete" ON public.organizations;
CREATE POLICY "organizations_delete" ON public.organizations
  FOR DELETE TO authenticated USING (public.is_super_admin() OR public.is_staff());

-- ELECTIONS
DROP POLICY IF EXISTS "elections_select" ON public.elections;
CREATE POLICY "elections_select" ON public.elections
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "elections_insert" ON public.elections;
CREATE POLICY "elections_insert" ON public.elections
  FOR INSERT TO authenticated WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "elections_update" ON public.elections;
CREATE POLICY "elections_update" ON public.elections
  FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "elections_delete" ON public.elections;
CREATE POLICY "elections_delete" ON public.elections
  FOR DELETE TO authenticated USING (public.is_staff());

-- POSITIONS
DROP POLICY IF EXISTS "positions_select" ON public.positions;
CREATE POLICY "positions_select" ON public.positions
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "positions_modify" ON public.positions;
CREATE POLICY "positions_modify" ON public.positions
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

-- CANDIDATES
DROP POLICY IF EXISTS "candidates_select" ON public.candidates;
CREATE POLICY "candidates_select" ON public.candidates
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "candidates_modify" ON public.candidates;
CREATE POLICY "candidates_modify" ON public.candidates
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

-- VOTERS
DROP POLICY IF EXISTS "voters_select" ON public.voters;
CREATE POLICY "voters_select" ON public.voters
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "voters_insert" ON public.voters;
CREATE POLICY "voters_insert" ON public.voters
  FOR INSERT TO authenticated
  WITH CHECK (public.is_staff() OR (user_id = auth.uid() AND approval_status = 'pending'));

DROP POLICY IF EXISTS "voters_update" ON public.voters;
CREATE POLICY "voters_update" ON public.voters
  FOR UPDATE TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "voters_delete" ON public.voters;
CREATE POLICY "voters_delete" ON public.voters
  FOR DELETE TO authenticated
  USING (public.is_staff());

-- VOTER_ELIGIBILITIES (M:N Junction)
DROP POLICY IF EXISTS "eligibilities_select" ON public.voter_eligibilities;
CREATE POLICY "eligibilities_select" ON public.voter_eligibilities
  FOR SELECT TO authenticated
  USING (
    public.is_staff()
    OR EXISTS (SELECT 1 FROM public.voters v WHERE v.id = voter_id AND v.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "eligibilities_modify" ON public.voter_eligibilities;
CREATE POLICY "eligibilities_modify" ON public.voter_eligibilities
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

-- BALLOTS & BALLOT_VOTES (Private to voter + staff; inserted via cast_ballot_rpc)
DROP POLICY IF EXISTS "ballots_select" ON public.ballots;
CREATE POLICY "ballots_select" ON public.ballots
  FOR SELECT TO authenticated
  USING (voter_user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "ballots_insert" ON public.ballots;
CREATE POLICY "ballots_insert" ON public.ballots
  FOR INSERT TO authenticated
  WITH CHECK (voter_user_id = auth.uid());

DROP POLICY IF EXISTS "ballot_votes_select" ON public.ballot_votes;
CREATE POLICY "ballot_votes_select" ON public.ballot_votes
  FOR SELECT TO authenticated
  USING (
    public.is_staff()
    OR EXISTS (SELECT 1 FROM public.ballots b WHERE b.id = ballot_id AND b.voter_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "ballot_votes_insert" ON public.ballot_votes;
CREATE POLICY "ballot_votes_insert" ON public.ballot_votes
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.ballots b WHERE b.id = ballot_id AND b.voter_user_id = auth.uid())
  );

-- DEBATES & ANNOUNCEMENTS
DROP POLICY IF EXISTS "debates_select" ON public.debates;
CREATE POLICY "debates_select" ON public.debates
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "debates_modify" ON public.debates;
CREATE POLICY "debates_modify" ON public.debates
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS "announcements_select" ON public.announcements;
CREATE POLICY "announcements_select" ON public.announcements
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "announcements_modify" ON public.announcements;
CREATE POLICY "announcements_modify" ON public.announcements
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

-- NOTIFICATIONS
DROP POLICY IF EXISTS "notifications_select" ON public.notifications;
CREATE POLICY "notifications_select" ON public.notifications
  FOR SELECT TO authenticated
  USING (recipient_uid = auth.uid() OR is_broadcast = true OR public.is_staff());

DROP POLICY IF EXISTS "notifications_insert" ON public.notifications;
CREATE POLICY "notifications_insert" ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (recipient_uid = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "notifications_update" ON public.notifications;
CREATE POLICY "notifications_update" ON public.notifications
  FOR UPDATE TO authenticated
  USING (recipient_uid = auth.uid() OR is_broadcast = true OR public.is_staff());

-- AUDIT LOGS
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select" ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_staff());

DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_insert" ON public.audit_logs
  FOR INSERT TO authenticated WITH CHECK (actor_uid = auth.uid() OR public.is_staff());

-- LOGIN HISTORY
DROP POLICY IF EXISTS "login_history_select" ON public.login_history;
CREATE POLICY "login_history_select" ON public.login_history
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "login_history_insert" ON public.login_history;
CREATE POLICY "login_history_insert" ON public.login_history
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

-- SYSTEM SETTINGS
DROP POLICY IF EXISTS "settings_select" ON public.system_settings;
CREATE POLICY "settings_select" ON public.system_settings
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "settings_modify" ON public.system_settings;
CREATE POLICY "settings_modify" ON public.system_settings
  FOR ALL TO authenticated USING (public.is_super_admin() OR public.is_staff()) WITH CHECK (public.is_super_admin() OR public.is_staff());

-- ORGANIZATION MEMBERS
DROP POLICY IF EXISTS "org_members_select" ON public.organization_members;
CREATE POLICY "org_members_select" ON public.organization_members
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "org_members_insert" ON public.organization_members;
CREATE POLICY "org_members_insert" ON public.organization_members
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "org_members_update" ON public.organization_members;
CREATE POLICY "org_members_update" ON public.organization_members
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_staff())
  WITH CHECK (user_id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "org_members_delete" ON public.organization_members;
CREATE POLICY "org_members_delete" ON public.organization_members
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_staff());

-- ORGANIZATION ACTIVITIES
DROP POLICY IF EXISTS "org_activities_select" ON public.organization_activities;
CREATE POLICY "org_activities_select" ON public.organization_activities
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "org_activities_insert" ON public.organization_activities;
CREATE POLICY "org_activities_insert" ON public.organization_activities
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.organization_members om
      WHERE om.organization_id = organization_activities.organization_id
        AND om.user_id = auth.uid()
        AND om.status = 'active'
    )
  );

DROP POLICY IF EXISTS "org_activities_update" ON public.organization_activities;
CREATE POLICY "org_activities_update" ON public.organization_activities
  FOR UPDATE TO authenticated
  USING (public.is_staff() OR created_by = auth.uid())
  WITH CHECK (public.is_staff() OR created_by = auth.uid());

DROP POLICY IF EXISTS "org_activities_delete" ON public.organization_activities;
CREATE POLICY "org_activities_delete" ON public.organization_activities
  FOR DELETE TO authenticated
  USING (public.is_staff() OR created_by = auth.uid());

-- ORGANIZATION ACTIVITY VOTES
DROP POLICY IF EXISTS "org_activity_votes_select" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_select" ON public.organization_activity_votes
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "org_activity_votes_insert" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_insert" ON public.organization_activity_votes
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "org_activity_votes_delete" ON public.organization_activity_votes;
CREATE POLICY "org_activity_votes_delete" ON public.organization_activity_votes
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_staff());

-- ============================================================================
-- EXPLICIT SCHEMA, TABLE, VIEW, SEQUENCE & FUNCTION GRANTS (RLS ENFORCED)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT SELECT ON public.candidate_tally_view, public.election_summary_view, public.dashboard_kpis_view TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- Unlock any existing accounts that were waiting on Gmail confirmation
DO $$
BEGIN
  UPDATE auth.users
  SET email_confirmed_at = COALESCE(email_confirmed_at, now())
  WHERE email_confirmed_at IS NULL;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
