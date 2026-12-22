# Primo — Deploy (GitHub → Cloudflare Pages + Supabase)

One rule: **GitHub is the single source of truth.** Antigravity writes code and pushes to GitHub. Nothing is deployed from a laptop or from Antigravity directly.

```
Antigravity ──push──▶ GitHub repo ──┬──▶ Cloudflare Pages  (frontend, automatic on every push)
                                    └──▶ GitHub Action     (Supabase migrations + Edge Functions, on push to main)
```

## 1. Repo layout
```
/src, /public            React/Vite app
/supabase/migrations     SQL migrations (one file per change, never edit an applied one)
/supabase/functions      Edge Functions
/docs /prompts /seed /i18n /design   this build pack
.github/workflows/supabase-deploy.yml   (copy from deploy/github-workflows/)
```

## 2. Two Supabase projects
| Project | Plan | Used by |
|---|---|---|
| `primo-staging` | Free | preview deployments, your own testing |
| `primo-prod` | Pro from the first paying venue (SCALING.md) | primoapp.org |

## 3. Cloudflare Pages (frontend)
- Pages → Create → Connect to Git → select the repo.
- Framework preset: Vite. Build command `npm run build`. Output `dist`.
- Production branch: `main` → primoapp.org. Every other branch gets its own preview URL.
- Environment variables (Settings → Variables):
  - Production: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` of **primo-prod**
  - Preview: the same two of **primo-staging**
- Only the anon/publishable key goes in the frontend. The **service-role key never** goes into Pages or the repo.
- Custom domain: primoapp.org (+ www redirect). The domain is already on Cloudflare.
- SPA routing: no 404.html in `dist`, so Pages serves `index.html` for app routes; prerendered pages (front page, venue and dream pages, §12) are real HTML files.

## 4. Supabase (backend) via GitHub Action
- Copy `deploy/github-workflows/supabase-deploy.yml` to `.github/workflows/`.
- GitHub repo → Settings → Secrets → Actions:
  - `SUPABASE_ACCESS_TOKEN` (your personal token from the Supabase dashboard)
  - `SUPABASE_DB_PASSWORD` (prod database password)
  - `SUPABASE_PROJECT_ID` (prod project ref)
- On push to `main` it runs migrations and deploys Edge Functions to **prod**.
- Edge Function secrets (SMTP, VAPID keys, Stream token) are set once with `supabase secrets set …`, never in the repo.

## 5. Daily flow
1. Antigravity works on a branch (`phase-04-horeca`), pushes.
2. Cloudflare builds a preview URL → test it on your phone against **staging** (run migrations there with `supabase db push` linked to staging).
3. Phase "Done when" list OK → merge to `main` (pull request).
4. Merge = frontend live on primoapp.org + migrations on prod.

## 6. Safety
- Branch protection on `main`: merges only via pull request.
- Daily backups on Pro; before any risky migration, take a manual backup. **The Free plan has no backups at all**, so from the first real venue on: the nightly backup Action below, and Pro as soon as the pilots pay (see §9).
- Rollback frontend: Cloudflare Pages → Deployments → "Rollback" to the previous one.
- Rollback database: write a new migration that undoes the change (never delete applied migrations).

## 9. Uitval en back-ups (redundancy)

What keeps Primo working when one part fails. Each line is a requirement; docs/REDUNDANCY_REPORT.md explains why.

| Part | If it fails | Requirement |
|---|---|---|
| Supabase database | data loss after a bad migration or deletion | Nightly `pg_dump` via a GitHub Action to Cloudflare R2 (private bucket, 30 days kept), also on the Free plan. Restore test once per quarter on the staging project. Pro (daily backups) once pilots pay; add point-in-time recovery when there are more than ~20 paying venues. |
| Supabase Free pausing | Free projects with too little activity in 7 days are paused | Staging: a GitHub Action that runs one small query every 2 days. Production goes to Pro before it relies on real customers. |
| Realtime connection | an owner change does not arrive | Already covered: refetch on reconnect, app resume and every 60 s (WIRING.md rule 3). |
| Push (FCM / Apple) | no push arrives | The inbox is the source of truth; push is a copy. Deliveries retry and expire (ENGAGEMENT_ENGINE.md). |
| E-mail (magic links) | nobody can log in | Two SMTP providers: if the first fails twice, the edge function sends via the second. The 6-digit code in the same mail works without links. Sessions refresh for 30 days, so logged-in people keep working. |
| Domain primoapp.org | **every printed Primo-code on every sticker stops working** | Auto-renew on, registered for the maximum term (10 years), registrar lock and 2FA, renewal card that does not expire, a second admin contact on the registrar. |
| Cloudflare Pages | site unreachable | The service worker caches the app shell, so installed apps still open with the last data; rollback in one click (§6). |
| Counter phone without internet | staff cannot confirm orders | "Toog zonder internet" mode (PRIMO_SPEC §5.4.1): accept on the 4 digits and the order shown on the customer's screen, queued and synced later. |
| Scheduled jobs (session end, no-show, op-tijd orders) | prompts and orders do not move | Each job writes a heartbeat; an alert to the admin when one is older than 5 minutes; /dev/wires shows them. |
| Errors in the app | nobody notices | Error monitoring (e.g. Sentry free tier, or Cloudflare logs) and an uptime check every 5 minutes on primoapp.org and a `health` RPC, alerting the admin by mail and push. |
| One admin (Matei) | nobody can fix things when you are unreachable | A second admin account for a trusted person with 2FA, and a sealed recovery sheet (where the backups, registrar and keys are). |
| CDN libraries (QR, scanner) | QR codes or scanning fail | Bundle them with the app (no CDN in production); scanning always has the typed-code fallback. |

## 8. Docker: local only
- **No Dockerfiles for deploying.** Cloudflare Pages and Supabase are managed services; they don't run your containers.
- **Docker Desktop is used locally** by the Supabase CLI: `supabase start` runs Postgres, Auth, Storage and Studio on your computer in containers, so migrations and RLS policies can be tested offline before they touch staging. `supabase db reset` rebuilds the local database from `/supabase/migrations` + seed.
- Workflow: write migration → `supabase db reset` locally → test → push branch → staging → prod.

## 7. Not used
- **Vercel:** not needed; Cloudflare Pages already hosts the frontend with unlimited static bandwidth and your domain is there. Two hosts = two places to debug.
- **Deploying from Antigravity:** no — builds must be reproducible from GitHub.

## 10. Mails versturen (P14, notify-dispatch via Resend)
De app zet transactionele mails (bevestiging + .ics, herinnering, statuswijziging, e-mailcode voor gasten) in de wachtrij `public.notifications`. pg_cron roept elke minuut `public.dispatch_notifications_tick()` aan; die stuurt via pg_net een POST naar de Edge Function `notify-dispatch`, die via de Resend HTTP API verstuurt (max. 5 pogingen, idempotent, geen inhoud/links/codes in de logs). Eenmalig door Matei (nooit in de repo, nooit `supabase config push`):
1. Edge Function-geheimen: `npx supabase secrets set RESEND_API_KEY=… NOTIFY_DISPATCH_SECRET=<lange willekeurige waarde>`.
2. Functie uitrollen: `npx supabase functions deploy notify-dispatch` (`verify_jwt = false` staat in `supabase/config.toml`; de functie controleert zelf de header `x-dispatch-secret`).
3. In de SQL-editor van het project (Vault):
   `select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-dispatch', 'notify_dispatch_url');`
   `select vault.create_secret('<dezelfde waarde als NOTIFY_DISPATCH_SECRET>', 'notify_dispatch_secret');`
   Zonder deze twee geheimen doet de job niets (er wordt dan niets verstuurd).
4. Controle: `select * from cron.job;` toont `primo-notify-dispatch` en `primo-guest-purge`; `job_heartbeats` toont `notify-dispatch` (elke minuut als er mail is) en `guest-purge` (dagelijks 02:30 UTC).
Mails in de wachtrij die ouder zijn dan 6 uur worden nooit alsnog verstuurd (status `failed`, fout `stale`).

## 11. Cloudflare Turnstile op gastformulieren & nieuwe chataccounts (auth-verify-turnstile)
Gastformulieren (`create_guest_booking`, `request_guest_email_code`, `create_guest_order`, `create_guest_order_code`, `submit_venue_suggestion`) en de eerste chatstappen van nieuwe accounts (`set_chat_display_name`, eerste `send_chat_message`) lopen server-side via de Edge Function `auth-verify-turnstile`.
1. **Cloudflare Dashboard → Turnstile → Add widget**:
   - Hostnames: `primoapp.org` (en preview-domein voor staging).
   - Widget Mode: **Managed** (aanbevolen; onzichtbaar via `appearance: 'interaction-only'` tenzij verdacht) of **Invisible**.
2. **Cloudflare Pages / Workers → Settings → Variables and Secrets (Build variable)**:
   - Zet `VITE_TURNSTILE_SITE_KEY=<site key>`.
3. **Supabase Edge Function secret** (nooit in de repo, nooit `supabase config push`):
   - `npx supabase secrets set TURNSTILE_SECRET_KEY=<secret key>`
4. **Uitrolvolgorde (belangrijk — voorkomt een venster waarin gast-RPC's niet meer direct aanroepbaar zijn)**:
   1. `npx supabase functions deploy auth-verify-turnstile --no-verify-jwt`
   2. `npx supabase db push --remote`
   3. `git push` (triggert meteen de Cloudflare-build met de nieuwe frontend).
5. **Lokaal testen** (alleen via Cloudflare's officiële testkeys):
   - Frontend: `VITE_TURNSTILE_SITE_KEY=1x00000000000000000000BB` (Always-Passes Invisible)
   - Edge Function: `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA` (Always-Passes Test Secret)
