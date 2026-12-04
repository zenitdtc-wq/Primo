# Phase 09 — Klantenkaart & statistieken

Read docs/PRIMO_SPEC.md §0 and §1 first, then the sections listed below. Also read docs/WIRING.md (every action must reach the other side) and docs/DESIGN_STANDARD.md and apply it to every screen you build. Build ONLY this phase. Do not refactor, rename or restyle anything outside it.

**Read:** §17 (all), §16.1 (memberships), docs/ENGAGEMENT_ENGINE.md §4 (events as data source), §15 (keys under `privacy`, `customerCard`, `insights`), docs/OPEN_CHECKS.md (items marked for this phase).

## Goal
Give venues full insight into their OWN relationship with each customer and clear aggregated statistics, give customers full transparency and control, and keep Primo free of tracking.

## Build

### Step A — Cookies and statistics
- Audit and remove every non-essential cookie, pixel or third-party request on landing, hubs and /me.
- Add cookieless, EU-hosted statistics behind a single setting (`analytics_requires_consent`, default false) so it can be moved behind consent if the legal check says so.
- Click-to-load for maps and video embeds. Footer link "Cookie-instellingen" (shows what is stored; banner component ready but off while only necessary storage is used).

### Step B — Consent register
- `consents` table and helper (§17.3); migrate existing membership consents into it.
- New consent `share_contact` per venue. Every consent UI stores text key + version; no pre-ticked boxes.
- Withdraw anywhere in /me in one tap; emits `prefs.changed` so the engine suppresses queued marketing.

### Step C — Customer card (venue)
- One SQL function `member_card(venue_id, customer_id)` returning exactly the §17.4 fields, scoped by RLS and role (owner / staff / viewer).
- Studio screen: member list (search, filter by level/active/dormant), customer card with timeline of this venue's activity and the chat.
- Member export (CSV) only with shared contact fields; every export logged in audit_log.

### Step D — Transparency (customer)
- /me → "Wat {venue} van jou ziet" using the SAME `member_card` function.
- Download my data (JSON + readable HTML), withdraw consents, delete notes, leave venue, delete account (with the anonymisation rules of §17.5).

### Step E — Insights dashboards
- Aggregates from events and venue tables (materialised views refreshed every 15 min): the eight dashboards of §17.6.
- Privacy thresholds: postcode groups < 5 → "andere"; benchmarks only with ≥ 10 comparable venues.
- CSV export of aggregated metrics.

### Step F — Retention jobs
- 24-month inactivity anonymisation with one notice 30 days before; consent proof retention; extend the engine's retention job.

## Do not
- Return any data about a customer's activity at another venue, in any endpoint, export or dashboard.
- Add advertising pixels, fingerprinting or third-party trackers.
- Show individual rows in a benchmark.

## Done when
- [ ] Every wire in docs/WIRING.md whose phase is this one has a passing test in tests/wires/, and the report lists "Draden bijgewerkt: W.., W.." (add new wires to seed/wiring.json and docs/WIRING.md if you made new owner/customer interactions).
- [ ] All acceptance tests in §17.9 pass.
- [ ] The customer card and the transparency page render from the same function (snapshot test).
- [ ] A test with one customer at two venues proves neither venue can see the other relationship.
- [ ] Browser network check: no third-party requests before a click or consent on landing, hub and /me.

## Report when done
- Design checklist of docs/DESIGN_STANDARD.md §7 with phone screenshots
- Files changed and migrations added
- Test results
- Anything from the spec you could not do, and why
