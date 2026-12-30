# CivicBallot — Multi-Organization Election Management & Online Voting Platform

A mobile-responsive, full-stack election governance web application built with **React + Vite (TypeScript)**, **Tailwind CSS**, **Supabase (PostgreSQL, Auth, Row Level Security, Triggers, SQL Views)**, and deployed on **Vercel**.

---

## Portal URLs (Separated Access)
- **Voter Portal (`/`):** Public voter sign-in, registration, accreditation status tracking, online ballot casting, live results, and announcements.
- **Admin Governance Portal (`/admin`):** Dedicated direct URL for election administrators (`super_admin`, `org_admin`, `election_officer`) to manage organizations, elections, positions, candidates, voter approvals, user roles, audit logs, and reports.

---

## Tech Stack
- **Frontend:** React 19, Vite 8, TypeScript, Tailwind CSS v4, Recharts, Lucide Icons, jsPDF, QRCode, PWA Support
- **Backend & Database:** Supabase PostgreSQL (3NF normalized schema), Supabase Auth (Email/Password + Google OAuth), Row Level Security (RLS), PL/pgSQL Triggers & Views
- **AI Analytics (Optional):** Server-side `@google/genai` endpoint (`/api/ai/analytics`)
- **Hosting:** GitHub + Vercel (`vercel.json` SPA routing + Serverless APIs)

---

## Normalized 3NF Database Summary (`supabase/schema.sql`)
Core relational tables and associative M:N junction tables:
1. `organizations` — Barangay, SK, School, Cooperative, Company, or Association bodies.
2. `profiles` — 1:1 extension of `auth.users` storing role (`super_admin`, `org_admin`, `election_officer`, `voter`), status, and security preferences.
3. `elections` — Election cycles linked via `FOREIGN KEY (organization_id)` with `CHECK (end_at > start_at)`.
4. `positions` — Contestable seats per election (`max_winners >= 1`).
5. `candidates` — Candidate filings linked to `elections`, `positions`, and `organizations` (`UNIQUE (position_id, ballot_number)`).
6. `voters` — Voter accreditation registry (`pending`, `approved`, `rejected`, `disabled`) with unique `voter_number` and `qr_token`.
7. **`voter_eligibilities` (M:N Junction Table)** — Normalizes multi-organization, multi-election, and multi-scope (`SK`, `Capitan`, `Mayor`, etc.) voter accreditations without repeating groups or comma-separated fields.
8. `ballots` — Enforces one-vote-per-election (`UNIQUE (election_id, voter_user_id)`) and stores cryptographic `receipt_hash`.
9. **`ballot_votes` (M:N Junction Table)** — Links `ballots` to selected `candidates` per `position`.
10. Supporting tables: `debates`, `announcements`, `notifications`, `audit_logs`, `login_history`, `system_settings`.

### SQL Triggers, Functions & Views
- **Trigger `on_auth_user_created` (`handle_new_user`):** Automatically creates a `profiles` row when a user signs up (assigning `super_admin` to the designated admin email and `voter` to others) and automatically registers new voters into `voters` as `pending`.
- **SQL Views (`candidate_tally_view`, `election_summary_view`, `dashboard_kpis_view`):** Dynamically aggregate ballot tallies and dashboard KPIs without redundant stored totals.
- **RPC `cast_ballot_rpc`:** Atomically validates election status, voter approval, and duplicate locks before recording votes and audit entries.

---

## Setup & Deployment Guide

### 1. Supabase Database Setup
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**, paste the full contents of `supabase/schema.sql`, and click **Run**.
3. Under **Authentication → Providers**, enable **Email** and optionally **Google** (add your localhost and Vercel URLs under **Authentication → URL Configuration → Redirect URLs**).
4. Copy your **Project URL** and **Anon Key** from **Project Settings → API**.

### 2. Local Development
```bash
npm install
cp .env.example .env
# Edit .env and set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```
- Voter Portal: `http://localhost:3000/`
- Admin Portal: `http://localhost:3000/admin`

### 3. Deploy to GitHub & Vercel
1. Push your code incrementally to GitHub (excluding `.env` and `node_modules/` via `.gitignore`).
2. Import the GitHub repository in [vercel.com](https://vercel.com) (Framework Preset: **Vite**).
3. Add **Environment Variables** in **Vercel Project Settings**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `GEMINI_API_KEY` *(optional, for AI election analytics)*
4. Deploy — both `/` and `/admin` work directly on mobile phones and desktop browsers.

## CI/CD
See [CICD.md](CICD.md) for the pipeline, setup and manual trigger.
