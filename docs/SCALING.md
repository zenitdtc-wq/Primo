# Primo — Scaling stages (checked 2 Dec 2026)

Provider limits below are from the Supabase and Cloudflare pricing/docs pages on that date.
Everything marked **(assumption)** is an estimate, not a measurement. Replace it with real numbers
from the Supabase usage page after the first 10 venues, and load-test before stage 3.

## 1. Usage assumptions per venue (assumption)

| Item | Estimate | Why it matters |
|---|---|---|
| Logged-in customers per month (MAU) | 150 | Supabase bills auth MAU. Anonymous browsing of hub pages is NOT a MAU. |
| Database growth | ~4 MB/month; ~12 MB steady state with 90-day pruning of `engagement_events` and `deliveries` | 500 MB / 8 GB disk limits |
| Staff screens with Realtime open | 1–2 during opening hours | Realtime peak connections |
| Push messages | ~1,600/month (200 stamgasten × 8) | Free to send (Web Push); edge invocations only if not batched |
| Images | ≤ 50 per venue, WebP ≤ 150 KB | Storage + egress |

## 2. Architecture rules that keep it cheap (build these from day one)

1. Hub pages are static/prerendered on Cloudflare Pages: static requests and bandwidth are free and unlimited.
2. Customers browse without logging in. Login (magic link) only to become stamgast, order or book → keeps MAU low.
3. Customers do NOT hold Realtime connections; they get push. Only venue staff screens use Realtime.
4. Push and broadcasts are sent in batches (≤ 100 per edge-function call), never one invocation per message.
5. Images: compressed WebP, long cache headers; move to Cloudflare R2 or Images if Supabase egress grows.
6. Prune `engagement_events` / `deliveries` older than 90 days (keep monthly aggregates).
7. Custom SMTP for magic links from day one (Supabase's built-in mailer is only for testing). Check the free tier of the chosen provider.
8. If SEO pages use Pages Functions (server rendering), they count toward Workers: 100,000 requests/day on the free plan. Prefer build-time prerender.

## 3. Stages

| Stage | Monthly infra cost | Main limits | Venues (assumption) | Customers (MAU) | First ceiling you'll hit |
|---|---|---|---|---|---|
| **0 — Free** | €0 (Supabase Free + Cloudflare Pages Free) | 500 MB DB, 50k MAU, 5 GB egress, 200 Realtime peak, 2M Realtime msgs, 500k edge calls; project pauses after 1 week without activity; no paid support | ~25–30 | ~4,000 | **Database size**, then pausing/backups. Use for building and free pilots only, never for paying venues. |
| **1 — Pro + Micro** | ~$25 (Micro compute covered by the $10 credit) | 8 GB DB, 100k MAU, 250 GB egress, 500 Realtime peak (then $10 per 1,000), 5M Realtime msgs, 2M edge calls; Micro 1 GB RAM, 200 pooler connections | ~200–300 | ~30,000–45,000 | **Micro CPU/RAM at peak hours** (assumption) — watch CPU in the dashboard. Realtime >500 costs only $10/1,000. |
| **2 — Pro + Small** | ~$40 (+$15 Small) | 2 GB RAM, 400 pooler connections | ~500–700 | ~75,000–100,000 | **MAU passes 100k** → $0.00325 per extra MAU. |
| **3 — Pro + Medium** | ~$75 + MAU overage | 4 GB RAM | ~1,000–1,500 | ~150,000–225,000 | MAU overage becomes the main bill (e.g. 225k MAU ≈ $400/month extra). Load-test; consider read replica. |
| **4 — Larger compute / Team** | $210+ (XL) or Team plan | 8 GB+ RAM | several thousand | 500k+ | Compliance, SLA and support needs, not hardware. |

Cloudflare Pages Free covers all stages for static hosting (500 builds/month is the only practical limit; Pro is $25/month if you deploy very often).

## 4. Cost vs revenue (same assumptions)

| Stage | Venues | Infra/month | Revenue/month at avg €35 | Infra as % of revenue |
|---|---|---|---|---|
| 1 | 250 | ~$25 | €8,750 | <1% |
| 2 | 600 | ~$40 | €21,000 | <1% |
| 3 | 1,200 | ~$75 + ~$300 MAU | €42,000 | ~1% |

Conclusion: hosting is never the bottleneck for Primo. Sales, onboarding and support time are.
The one cost that grows with success is **auth MAU** — rule 2 above is the lever.

## 5. Bestelcode (§5.4.1) load check (assumption)

Busiest case: 300 venues × 40 scans in the lunch hour = 12,000 scans/hour ≈ 3–4 per second at peak.
Each scan = 1 RPC + 1 insert. That is light for Micro/Small. The real risk is a slow phone camera, not the server.

## 6. When to move up (watch these in the Supabase dashboard)

- CPU > 70% at lunch/evening peak for a week → next compute size.
- Disk > 70% → check pruning first, then add disk.
- Realtime peak > 450 → fine, overage is cheap; check that customers are not holding connections (rule 3).
- MAU > 80k → review who logs in and why.

## 7. Media (photos and video) — see PRIMO_SPEC §7.11

- Photos go to Cloudflare R2, not Supabase Storage: R2 has no egress fees, so popular pages don't create a bandwidth bill. Supabase egress (250 GB on Pro) stays for API data.
- Free dreamers: 12 photos ≈ 4 MB each account → the R2 free 10 GB covers ≈ 2,500 dreamers.
- Customer mementos (§16.7.20) are the only media customers upload: max 600 KB each, 30 per venue, 300 per customer. Assumption: an active customer keeps ~20 photos ≈ 7 MB → 10,000 such customers ≈ 70 GB on R2, about €1 per month at R2's list price of ~$0.015/GB-month (check the current price before launch). Most customers will upload none.
- Video is the only media that can get expensive. Free accounts get links + slideshow (zero cost); hosted clips only on paying plans via Cloudflare Stream (per-minute billing, encoding included).
