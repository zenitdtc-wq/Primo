# Primo — Stack decisions (fixed; do not change without updating this file)

| Decision | Choice | Why |
|---|---|---|
| Builder | **Antigravity** builds Primo from this pack. Primo is **not** built with Emergent. | Emergent was the old OnePigeon build; Primo starts fresh. |
| Data store | **Supabase Postgres from scratch.** No MongoDB, nothing to migrate. | Relational data (venues ↔ customers ↔ bookings ↔ memberships) + Row-Level Security. |
| Multi-tenant rule | `venue_id` on every venue-owned table and **RLS on from the first migration**. | One café can never read another café's data. |
| Language (code) | **TypeScript end to end** (frontend, Edge Functions, scripts). | One language, typed contracts. |
| Frontend | **React + Vite PWA**, opened via link/QR/WhatsApp, installable, Web Push. | No app store needed. |
| Hosting | **Cloudflare Pages** (frontend), deploy from GitHub (docs/DEPLOY.md). | Domain already on Cloudflare, unlimited static bandwidth. |
| Payments | **Stripe via OnePigeon** (later phase, §13). | OnePigeon is the legal entity behind the trade name Primo. |
| UI language | **Dutch (nl-BE) default**, English included, French later; i18n from day one; the venue sets its default language, the customer can switch. | Turnhout, Antwerp and Eindhoven all work in Dutch. |
| i18n library | **FormatJS / react-intl (ICU MessageFormat)**, keys in `i18n/*.json` (§15). | ICU plurals and nl-BE number/date formatting are already used in 928 keys. (An earlier chat suggested react-i18next; FormatJS stays because the key files are built for ICU.) |
| Charts | **Apache ECharts** (SVG renderer) for dashboards and reports. | Line, bar, pie, heatmap and candlestick in one library; SVG prints sharp. |
| PDF | **Server-rendered from an HTML report page** via **Cloudflare Browser Rendering** (`page.pdf()`), not hand-drawn PDFs (§17.6.1). | Same output on every device, already on Cloudflare. |
