# Open checks — what is verified, what is not

Purpose: keep Primo honest. Everything in the spec is either (a) checked against a source, (b) a design choice, or (c) an assumption that must be checked before go-live. This file lists (a) and (c). Nothing in category (c) may be presented to customers or venues as fact until it is checked.

Last review: 2026-12-02.

## A. Verified against a source (in this design session)

| Topic | What was verified | Source |
|---|---|---|
| Cookies (Belgium) | Prior, free, specific, informed, unambiguous consent; "refuse all" on the same layer as "accept all"; no cookie walls; withdrawing as easy as giving | GBA cookie checklist (dataprotectionauthority.be/publications/cookie-checklist.pdf) and summaries on legalnews.be |
| Privacy-friendly analytics | The GBA itself uses Plausible.io on its site | dataprotectionauthority.be |
| Prize games (Belgium) | Lotteries generally prohibited; safe route = free participation plus questions/tasks so chance is limited | lexgo.be (Rode Duivels article), legalnews.be |
| Google reviews | Google prohibits discouraging negative reviews or selectively soliciting positive reviews (review gating), and incentives for reviews | support.google.com/contributionpolicy/answer/7400114 |
| Google Business Profile links | Businesses can add links to book, reserve, order; links must lead to a dedicated page and let the customer complete the action; not social or messaging links | support.google.com/business/answer/6218037 and /13769188 |
| Alcohol ages | All drinks > 0,5 % vol forbidden under 18; from 16 beer and wine without added spirits or spirit aroma | stad.gent (ondernemen › alcohol aan jongeren), retaildetail.be |
| Alcohol online (NL, for Eindhoven) | Age check before purchase and at delivery; customer must actively enter age/date | ondernemersplein.overheid.nl |
| Taxi | Taxi services need a licence for individueel bezoldigd personenvervoer from the municipality of the operating seat, valid in all of Flanders; the decree defines "tussenpersoon" and "ceremonieel vervoer" | vlaanderen.be (taxidiensten), decree of 29 March 2019 |
| Sex work platforms | Advertising allowed on dedicated platforms; such websites must report suspected abuse/exploitation | justice.belgium.be |
| Payments for adult services | Mollie and Stripe refuse escort/adult services | Mollie and Stripe help pages |
| Student-zelfstandige | 18–25; no social contributions below € 8.687,40 net taxable income (2026); from 1 Oct 2026 status kept until the end of the quarter of graduation | wikifin.be, vlaio.be |
| VDAB | "Springplank naar zelfstandige": keep benefit 12 months while starting in bijberoep; Labo/Jumpstarters prestarter tracks exist | vdab.be, publicaties.vlaanderen.be |
| Peppol | From 2026 Belgian VAT-registered businesses must send/receive structured e-invoices via Peppol for domestic B2B; Accountable is a certified Peppol access point at no extra cost | accountable.eu |
| KBO number check | Last two digits = 97 − (first 8 digits mod 97) | tested on a known number |

## B. To check before go-live (assumptions)

| # | Topic | Why it matters | Who |
|---|---|---|---|
| 1 | Does cookieless analytics need consent under Belgian/EU rules in our exact setup? | Decides whether a banner is needed | Privacy lawyer |
| 2 | New Belgian alcohol-advertising rules (approved by the Council of Ministers in March 2026): do they apply to broadcasts, primeurs and posts promoting alcoholic drinks from cafés and shops (warning text, audiences with minors)? | Could require a warning or blocking alcohol promotions to under-18 accounts | Lawyer / FOD Volksgezondheid |
| 3 | Processor agreement (verwerkersovereenkomst), privacy policy, terms of use, records of processing | Legally required for §17 | Privacy lawyer |
| 4 | Is Primo a "tussenpersoon" under the taxi decree when taxis list rides, and what are the obligations? | Taxi category stays "coming soon" until answered | Lawyer / Departement MOW |
| 5 | Liability and insurance for "Modellen gezocht" practice sessions | Schools, not Primo, should carry it; needs written agreement | Lawyer + each school |
| 6 | Chair rental between salons and starters: risks of disguised employment (schijnzelfstandigheid) | Primo shows a template; the parties must comply | Social secretariat / lawyer |
| 7 | Every "Aandachtspunt" in the category register (e.g. tattoo minimum age, biocide licence, foodtruck permits, driving schools, ketelonderhoud) | They are short working notes, not checked facts | Check per category before it goes live |
| 8 | VAT status of Primo revenue and Peppol obligations for a VAT-exempt small business | Affects invoicing from day one | Accountant |
| 9 | Contest rules template and maximum prize value | Must match Belgian rules on promotional games | Lawyer |
| 10 | Customer age limits (16+ for marketing and contests, 18+ for venue owners and starters) | Design choices; confirm they are sufficient | Privacy lawyer |
| 11 | Trademark "Primo": clearance search in TMview / BOIP register for classes 9, 35 and 42 before filing; "Primo" is a common word and may already be taken for software or business services | Decides whether you can register and keep the name | Trademark attorney or own search + BOIP |
| 12 | Ownership of AI-generated code: read Antigravity's terms on who owns output; under EU copyright, protection needs human creative input | Affects how strongly the code itself is protected | Lawyer |
| 13 | Open-source licences of all dependencies (no copyleft surprises such as AGPL in the hosted app) | Licence compliance | Automated licence scan |
| 14 | Professional liability insurance (BA beroepsaansprakelijkheid / cyber) for a SaaS handling customer data | Covers claims from venues or customers | Insurance broker |

## C. Corrections made during the audit

- Alcohol: earlier wording "beer and wine from 16, spirits from 18" was incomplete. Corrected to: everything > 0,5 % vol from 18, except plain beer and wine from 16 (no added spirits). Spec §9 and i18n `legal.alcoholNotice` updated.
- Multi-city forecast (chat, 2026-12-01): support staff costs of € 2.000–4.000 per month were too low for Belgian employment costs and the churn, commission and growth figures are assumptions, not market data. Treat that forecast as a scenario sketch only; redo it with real quotes (social secretariat for staff cost) before using it for decisions or investors.
- Pitch examples ("34 aanvragen", "62 mensen op de wachtlijst", "binnen 5 minuten weg") are invented illustrations. They are now labelled as fictional in the pitch document and must never be presented as real results.
- Sample businesses in the Looks are fictional names (spec §14.1).
- Social Deal leads (chat, 2026-12-01) were a snapshot of that day; deals change daily. Re-check before each visit.
15. Pricing validation: test €25/€49 and founders €29 with the first 10 venues before printing prices on public material.
16. Scaling numbers in docs/SCALING.md are estimates: replace with measured usage after 10 venues and load-test Bestelcode + broadcasts before 300 venues.
17. ~~Choose the SMTP provider~~ **Done (18 Dec 2026, Matei):** Resend is configured (auth mails, domain primoapp.org verified). Transactional mail from the app goes through the Edge Function `notify-dispatch` via the Resend HTTP API (from "Primo <noreply@primoapp.org>", reply-to hallo@primoapp.org). Still to confirm: Resend plan limits vs. expected volume, and DMARC policy on primoapp.org.
18. Speelhoek (§13.1): check whether an alcohol-themed mini-game (drinks shops) counts as alcohol advertising under the 2026 rules, and have the weekly-prize contest template checked, before building phase 20.
19. Brand media (§11.2.0): confirm the AI video tool's licence allows commercial use for your plan, and get written permission from the painter or owner of the painting before primoapp.org goes live.
20. In de spotlight (§16.7.2): have the portrait-consent wording ("De artiest is akkoord dat we naam en foto tonen") checked; the venue, not OnePigeon, is responsible for the artist's permission — say so in the venue terms.
21. Cartoon fonts (§16.7.3): keep the licence files of Luckiest Guy (Apache 2.0) and Lilita One (SIL OFL) in the repo and confirm the subsets render é, ë, ï and ç before launch.
22. Care categories (Zorg, later): check the Belgian rules on advertising by healthcare professionals (kinesitherapeut, osteopaat, diëtist, podoloog) before allowing any reward, discount or promotional pop-up for them.
23. Personeel (§16.7.7): have a social secretariat confirm the wording of the legal notice and which registrations (Dimona, work-time registration with the registered cash system in horeca, part-time schedules) stay outside Primo, and whether storing shift data creates any extra obligation for the venue as employer.
24. Vacatures (§16.7.12): have the job-ad wording check and the information text on flexi-jobs and student work reviewed (social secretariat or Unia guidance), and confirm the 6-month retention of applications in the privacy policy.
25. Photo enhancement (§7.11): before ever offering generative AI on product photos, check the consumer-protection rules on misleading product images and the EU AI Act transparency duties for AI-edited images; until then only light/colour/sharpness corrections are allowed.
26. Aanbiedingen (§6.1): have the price-reduction rules checked (30-day reference price for percentage and struck-through prices; whether and how it applies to multi-buy offers such as 2+1 and to bundles; unit-price display), e.g. with FOD Economie guidance or Unizo.
27. Loterij (§6.2): ask the Nationale Loterij (retailer conditions) and the Kansspelcommissie what a point of sale may communicate in its own app (jackpot amounts, draws, group play). Until then Primo only allows the neutral line "Verkooppunt Nationale Loterij".
28. Apotheek (§16.7.15): have the Orde der Apothekers / APB confirm what a pharmacy may publish in its own app (duty announcements, parafarmacie offers, push to members), and check the current duty-line number, cost and duty fee before launch.
29. Alcohol bij bestellen (§16.7.18): confirm with FOD Volksgezondheid (or a horeca federation) how the age rules (no beer/wine under 16, no spirits under 18) apply when alcohol is ordered in an app at the table or ahead, and that a staff ID check at handover is enough. Until then Primo only shows the 16+/18+ flag and never sells alcohol online with payment.
30. Check-ins (§16.7.18): have the privacy text reviewed for "Ik ben er" data (who is inside, which spot, per-event attendance), the "Nu binnen" view for staff and the 13-month reduction to counts; confirm whether a DPIA is needed.
31. QR-bibliotheken (§16.7.19): keep the licence files of qrcode-generator (MIT) and jsQR (Apache 2.0) in the repo, and test the scanner on the 3 oldest phones the pilot venues actually use behind the counter.
32. Herinneringen (§16.7.20): have the privacy text checked for private photos of friends (stored for the customer only) and for the "Deel met de zaak" flow (consent of everyone in the photo, withdrawal, venue reuse); confirm retention after an account is deleted.
33. Raamsticker (§16.7.21): check with the city of Turnhout whether a window sticker counts as signage needing a permit or a tax (usually not for small stickers on your own window, but confirm), and which print shops in Turnhout do small vinyl runs.
34. Welkomstpakket (§16.7.22): get quotes from 2–3 print shops (Turnhout or online) for small runs of personalised vinyl window stickers, A6 stands, table cards and stamp cards; decide whether the pack is included in the plan price or charged, and what an extra sticker order costs.
35. Vibrating push (§16.4.1): test on the pilot venues' customers' phones that Android shows the action buttons and vibration, and that iOS (16.4+, installed app) opens the prompt when the push is tapped.
36. Uitnodigingen (§16.7.23): check the Belgian/EU rules on commercial messages (e-privacy, Code of Economic Law book XII) for an owner sending invitations to his own WhatsApp contacts, and word the hint under the form accordingly; check WhatsApp's current forwarding limit and terms for business use of personal accounts.
37. Spelen (§16.7.24): have a lawyer confirm that free in-venue games with a weekly non-alcoholic prize (no stake) fall outside the Kansspelwet, and that the Strafrad and challenges stay within the Belgian alcohol-advertising rules.
38. Trakteer de Gremlin (§16.7.24): before using real drink names (gin-tonic, vodka, whisky) instead of the invented ones, have a lawyer check the Belgian rules on alcohol advertising and the App Store / Google Play rules on drinking games. Until then: invented drinks only.
39. Weekend (§16.7.25): choose a weather source (e.g. the KMI/IRM public forecast or another free API), check its terms of use and whether it may be shown in the app. Until then the planner ignores the weather.
40. Spelers verbinden (docs/GAMES.md §3b): before building table-vs-table or friends, check GDPR (consent for showing presence to friends), the minimum age, and the App Store and Google Play rules for apps where users interact (for example whether blocking and reporting must be built in).
41. Wifi als check-in-hint (docs/GAMES.md §3c): storing the venue's public IP address and comparing it with a customer's is processing of personal data; check the legal basis and say it in the privacy policy. Guest play (§3d): check what may be kept without an account.
42. Primo-reclame (§16.7.26): have a lawyer confirm the pop-up meets the Belgian rules for advertising to consumers (clearly recognisable as advertising, frequency, opt-out) and the GDPR basis for `promo_events`.
43. Quests (§16.7.25): location check at public places needs consent for location data; every city-quest fact must be checked on site and dated; ask the city (toerisme/evenementen) whether a city quest on public ground needs permission.
44. Primo Start Junior (§7.1b): confirm with a lawyer that a public showcase page for 16–17-year-olds without sales is allowed, that a parent's e-mail confirmation is enough, and how school mini-companies (Vlajo) may take orders. Ask Vlajo about a partnership.
45. Klanttips en cadeaulinks (§16.7.25b): sending an invitation to a business on a customer's behalf is fine as a message the customer sends themselves (WhatsApp share); Primo must not e-mail or call the business from the tip without a legal basis.
46. Security (docs/SECURITY.md): an external penetration test of the app, the RPCs and the RLS rules before the first paying venues; check that the Supabase Auth rate limits are really enforced as configured; decide the AI-crawler policy (§7).
47. Algemene winkel (§9): seed the list of EU-authorised health claims for vitamins and minerals (EU register of nutrition and health claims) and have someone check the supplement rules in Primo (refused words, fixed line) with the FOD Volksgezondheid guidance before the first general store goes live.

| Payments (§5.9) | Mollie Connect for Platforms: onboarding per venue (KYC), Tap to Pay via the Mollie app on Belgian iPhone/Android, Wero availability for merchants per bank, Primo application fee and VAT on it (ask the accountant) | Mollie docs + accountant |
| Taxi: Primo as "tussenpersoon" (§5.10) | Flemish taxi decree 29 March 2019 defines tussenpersoon (paid mediation / platform between operators and customers): which obligations apply to Primo (registration, only licensed operators, complaints)? Department MOW / lawyer | codex.vlaanderen.be decree + Departement MOW |
| Tegoed (§5.11) | Closed-loop balance per venue stays under the PSD2 limited-network exclusion (no e-money licence)? VAT: multi-purpose voucher (VAT at spend, via the venue's registered cash system)? Minimum validity and refund duties for prepaid balances under Belgian consumer law? | NBB / accountant / FOD Economie |
| Van de boer (§5.12) | Which FAVV status (registratie vs toelating) applies per farm activity (hofverkoop eigen producten, hoeve-ijs, zuivel, rauwe melk, vlees), and the exact legal raw-milk warning text | FAVV (favv-afsca.be) |
| Plekken / licenties (§7.10) | Terms for prepaid year/2-year plekken: refund when the owner stops early or when the admin removes a venue for abuse; B2B only (KBO required) so consumer cooling-off does not apply? VAT on Primo invoices: **decided — OnePigeon is btw-plichtig (normale regeling); B2B-facturen via Peppol** (check Accountable Peppol support); invoice numbering | Liantis / Accountable / accountant |
| Tegoed: cash en witwassen (§5.11.1) | **Decided 15 Dec 2026: no cash top-ups.** Still open: does the anti-money-laundering law (wet 18 september 2017) apply to Primo or to venues for a closed-loop tegoed with these limits? | NBB / lawyer / accountant |
