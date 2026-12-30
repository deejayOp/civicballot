# CI/CD

Tools: GitHub Actions (CI/CD), Vercel (deployment).

## Pipeline
Push to main -> install -> type check -> tests -> build -> save artifact
-> deploy to Vercel -> health check (/api/health and /version.txt)

A failed step stops the pipeline. `feature/**` branches run CI only.

## Setup
1. Run `npx vercel login`, then `npx vercel link`.
2. In GitHub: Settings > Secrets and variables > Actions.
   - Secrets: `VERCEL_TOKEN` (Vercel account settings > Tokens), `VERCEL_ORG_ID` and
     `VERCEL_PROJECT_ID` (both in `.vercel/project.json`).
   - Variable: `APP_URL` (production link, no slash at the end).
3. Add the Supabase variables in Vercel project settings.

## Manual trigger
Actions tab > CI/CD > Run workflow > main.

## Demo
Change a visible text, commit, push, watch both jobs turn green, refresh the site.
