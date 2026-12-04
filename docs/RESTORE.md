# Primo — Database Backup, Restore & Redundancy Runbook

Per `docs/DEPLOY.md` §9 and `docs/REDUNDANCY_REPORT.md` §3, this document specifies how nightly database backups are verified and restored every quarter on **`primo-staging`** before trusting them in production.

## 1. Automated Nightly Backups (`backup-nightly.yml`)
- Runs daily at **03:00 UTC** via `.github/workflows/backup-nightly.yml`.
- Uses `pg_dump --format=custom --no-owner --no-acl` against `PROD_DATABASE_URL`.
- Uploads `daily/primo-YYYYMMDDTHHMMSSZ.dump` to a **private Cloudflare R2 bucket** (`R2_BUCKET`).
- Deletes dumps older than **30 days** (pair with an R2 bucket lifecycle rule of 30 days as belt-and-suspenders).

## 2. Quarterly Restore Drill (on `primo-staging`, NEVER on prod)
Run once every quarter and log the date + result in the operations log:

```bash
# 1. List recent backups in Cloudflare R2
aws s3 ls "s3://${R2_BUCKET}/daily/" --endpoint-url "$R2_ENDPOINT"

# 2. Download the latest dump locally
aws s3 cp "s3://${R2_BUCKET}/daily/primo-YYYYMMDDTHHMMSSZ.dump" ./latest.dump \
  --endpoint-url "$R2_ENDPOINT"

# 3. Restore into a clean staging database (or local Docker Postgres)
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --dbname="$STAGING_DATABASE_URL" \
  ./latest.dump

# 4. Verify core tables, RLS, and health RPC
psql "$STAGING_DATABASE_URL" -c "SELECT public.health();"
psql "$STAGING_DATABASE_URL" -c "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname;"
```

Verify that:
- `public.health()` returns `{"ok": true, ...}`.
- Every table in `public` reports `relrowsecurity = t` and `relforcerowsecurity = t`.
- Test users can log in and cross-tenant RLS tests pass.

## 3. Staging Keep-Alive & Uptime Monitoring
- `.github/workflows/staging-keepalive.yml` calls `POST /rest/v1/rpc/health` every 2 days so the `primo-staging` Free project does not pause.
- `.github/workflows/uptime-check.yml` probes the app and `health()` RPC; pair with a 5-minute external monitor (e.g. Cloudflare / BetterStack) alerting admin by e-mail and push when `ok` is `false` or a scheduled job heartbeat in `job_heartbeats` is older than 5 minutes.

## 4. Required GitHub Actions & Supabase Secrets
Never commit secrets into git. Set them in GitHub (**Settings → Secrets and variables → Actions**) and Supabase (**Project Settings → Edge Functions → Secrets**):

| Secret | Where | Purpose |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | GitHub Actions | `supabase-deploy.yml` |
| `SUPABASE_DB_PASSWORD` | GitHub Actions | `supabase-deploy.yml` |
| `SUPABASE_PROJECT_ID` | GitHub Actions | `supabase-deploy.yml` |
| `STAGING_SUPABASE_URL` | GitHub Actions | `staging-keepalive.yml` (`https://rwjqiouoltgaxpnubito.supabase.co`) |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | GitHub Actions | `staging-keepalive.yml` |
| `PROD_DATABASE_URL` | GitHub Actions | `backup-nightly.yml` |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | GitHub Actions | `backup-nightly.yml` |
| `TURNSTILE_SECRET_KEY` | Supabase Auth & Edge Function Secrets | Server-side Cloudflare Turnstile check |
| `NOTIFY_DISPATCH_SECRET` | Supabase Edge Function Secrets | Authenticates scheduled `notify-dispatch` calls |
