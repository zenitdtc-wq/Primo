-- Phase 05 (Step 0 & A) — Looks theme system schema & seed
-- Seeds all 18 Looks from design/looks/looks.json:
--   9 standard Looks (§14.1)
--   6 premium Stoer/Elegant Looks (§14.1b)
--   3 premium Rust Looks (§14.1c)
-- Strictly additive migration (never edits 0001–0015).

-- ---------------------------------------------------------------------------
-- 1. public.looks table (§14.2)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.looks (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  look_group text NOT NULL DEFAULT 'standard'
    CHECK (look_group IN ('standard', 'stoer', 'elegant', 'rust')),
  premium boolean NOT NULL DEFAULT false,
  no_cartoon boolean NOT NULL DEFAULT false,
  best_for text NOT NULL DEFAULT '',
  effects_nl text NOT NULL DEFAULT '',
  suggested_for_nl text NOT NULL DEFAULT '',
  tokens jsonb NOT NULL DEFAULT '{}'::jsonb,
  rules jsonb NOT NULL DEFAULT '{"show_primeurs":true,"starter_badge":false}'::jsonb,
  sample jsonb NOT NULL DEFAULT '{}'::jsonb,
  reference_file text,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_looks_active_sort
  ON public.looks (active, sort_order, slug);

DROP TRIGGER IF EXISTS trg_touch_looks_updated_at ON public.looks;
CREATE TRIGGER trg_touch_looks_updated_at
  BEFORE UPDATE ON public.looks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Seed all 18 Looks verbatim from design/looks/looks.json
-- ---------------------------------------------------------------------------
INSERT INTO public.looks (
  slug, name, look_group, premium, no_cartoon,
  best_for, effects_nl, suggested_for_nl,
  tokens, rules, sample, reference_file, active, sort_order
)
VALUES
  -- 9 Standard Looks (§14.1)
  (
    'bistro', 'Bistro', 'standard', false, false,
    'Café, bar, restaurant, pizzeria', '', '',
    '{
      "fonts": {"heading": "''Fraunces'', serif", "body": "''Inter'', sans-serif", "google_families": ["Fraunces", "Inter"]},
      "colors": {"background": "#1F1A17", "text": "#F4ECE1", "muted": "#C9BBA8", "surface": "#2B2420", "line": "#3D332C", "accent_default": "#E07A5F", "accent_options": ["#E07A5F", "#D4A373", "#81B29A", "#F2CC8F"], "cover_background": "#3A2A22"},
      "shape": {"radius_px": 14, "button": "rounded"},
      "layout": {"align": "left", "cover_motif": "arch", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Café De Linde", "category_label": "Café · Brasserie", "tagline": "Je vaste plek voor koffie, lunch en een glas op het terras.", "cta_primary": "Reserveer een tafel", "cta_secondary": "Bestel & haal af"}'::jsonb,
    'reference/Bistro.html', true, 1
  ),
  (
    'markt', 'Markt', 'standard', false, false,
    'Bakker, slager, kaas, groente, delicatessen', '', '',
    '{
      "fonts": {"heading": "''DM Serif Display'', serif", "body": "''DM Sans'', sans-serif", "google_families": ["DM Serif Display", "DM Sans"]},
      "colors": {"background": "#FBF6EE", "text": "#3B2A1A", "muted": "#6E5A45", "surface": "#FFFFFF", "line": "#E8DCC8", "accent_default": "#B5562B", "accent_options": ["#B5562B", "#6B8E23", "#A0522D", "#2F6690"], "cover_background": "#E9C46A"},
      "shape": {"radius_px": 10, "button": "rounded"},
      "layout": {"align": "left", "cover_motif": "stripes", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Bakkerij Korenaar", "category_label": "Ambachtelijke bakker", "tagline": "Elke ochtend vers. Vraag vooraf aan, dan ligt het voor je klaar.", "cta_primary": "Bestel voor morgen", "cta_secondary": "Vraag vooraf aan"}'::jsonb,
    'reference/Markt.html', true, 2
  ),
  (
    'salon', 'Salon', 'standard', false, false,
    'Kapper, schoonheid, nagels, massage, wellness', '', '',
    '{
      "fonts": {"heading": "''Cormorant Garamond'', serif", "body": "''Jost'', sans-serif", "google_families": ["Cormorant Garamond", "Jost"]},
      "colors": {"background": "#F7EEEA", "text": "#3A2E2E", "muted": "#6F5C5C", "surface": "#FFFFFF", "line": "#EAD9D3", "accent_default": "#A35D6A", "accent_options": ["#A35D6A", "#8E7DBE", "#5E8C7F", "#B08D57"], "cover_background": "#EBD3CC"},
      "shape": {"radius_px": 999, "button": "pill"},
      "layout": {"align": "center", "cover_motif": "circle", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Studio Lume", "category_label": "Schoonheid & nagels", "tagline": "Rust, aandacht en verzorging, op jouw moment.", "cta_primary": "Boek een afspraak", "cta_secondary": "Bekijk behandelingen"}'::jsonb,
    'reference/Salon.html', true, 3
  ),
  (
    'werkplaats', 'Werkplaats', 'standard', false, false,
    'Elektricien, schilder, klusjes, schoonmaak, tuin', '', '',
    '{
      "fonts": {"heading": "''Archivo'', sans-serif", "body": "''Archivo'', sans-serif", "google_families": ["Archivo"]},
      "colors": {"background": "#F1F0EC", "text": "#1D1D1B", "muted": "#55534E", "surface": "#FFFFFF", "line": "#D9D6CF", "accent_default": "#F2B705", "accent_options": ["#F2B705", "#E4572E", "#2E86AB", "#4C9F70"], "cover_background": "#1D1D1B"},
      "shape": {"radius_px": 4, "button": "square"},
      "layout": {"align": "left", "cover_motif": "grid", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Peeters Elektro", "category_label": "Elektricien · Kempen", "tagline": "Van stopcontact tot volledige renovatie. Snel een prijs, duidelijke afspraken.", "cta_primary": "Vraag een offerte", "cta_secondary": "Dringend? Bel ons"}'::jsonb,
    'reference/Werkplaats.html', true, 4
  ),
  (
    'garage', 'Garage', 'standard', false, false,
    'Car detailing, car wash, banden, fietsen', '', '',
    '{
      "fonts": {"heading": "''Space Grotesk'', sans-serif", "body": "''Inter'', sans-serif", "google_families": ["Space Grotesk", "Inter"]},
      "colors": {"background": "#0F1216", "text": "#EEF2F6", "muted": "#A7B0BC", "surface": "#181D23", "line": "#2A313A", "accent_default": "#4FD1C5", "accent_options": ["#4FD1C5", "#F6AD55", "#90CDF4", "#F56565"], "cover_background": "#1C232B"},
      "shape": {"radius_px": 8, "button": "rounded"},
      "layout": {"align": "left", "cover_motif": "diagonal", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Shine Detailing", "category_label": "Car detailing · Car wash", "tagline": "Je wagen als nieuw. Boek je slot, wij doen de rest.", "cta_primary": "Boek een wasbeurt", "cta_secondary": "Bekijk pakketten"}'::jsonb,
    'reference/Garage.html', true, 5
  ),
  (
    'atelier', 'Atelier', 'standard', false, false,
    'Theezaak, maatkleding, juwelier, bloemist, speciaalzaken', '', '',
    '{
      "fonts": {"heading": "''Playfair Display'', serif", "body": "''Karla'', sans-serif", "google_families": ["Playfair Display", "Karla"]},
      "colors": {"background": "#F3F0E8", "text": "#22313F", "muted": "#4E5D6A", "surface": "#FBF9F4", "line": "#DAD4C6", "accent_default": "#5E7D63", "accent_options": ["#5E7D63", "#8C5E3C", "#3E5C76", "#9A4C6B"], "cover_background": "#DDE3D5"},
      "shape": {"radius_px": 2, "button": "square"},
      "layout": {"align": "center", "cover_motif": "leaf", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Theehuis Mira", "category_label": "Thee & proeverijen", "tagline": "Losse thee uit kleine plantages, met verhaal en zorg geselecteerd.", "cta_primary": "Bekijk het assortiment", "cta_secondary": "Schrijf je in voor een proeverij"}'::jsonb,
    'reference/Atelier.html', true, 6
  ),
  (
    'ceremonie', 'Ceremonie', 'standard', false, false,
    'Bruidsmode, fotograaf, feestzaal, traiteur, DJ', '', '',
    '{
      "fonts": {"heading": "''Cormorant'', serif", "body": "''Montserrat'', sans-serif", "google_families": ["Cormorant", "Montserrat"]},
      "colors": {"background": "#FAF7F2", "text": "#2D2A26", "muted": "#5F5850", "surface": "#FFFFFF", "line": "#E7DFD3", "accent_default": "#9C7A43", "accent_options": ["#9C7A43", "#7D6B91", "#6F8F86", "#A65E5E"], "cover_background": "#EFE7DA"},
      "shape": {"radius_px": 0, "button": "square"},
      "layout": {"align": "center", "cover_motif": "rings", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{"name": "Maison Elise", "category_label": "Bruidsmode & maatwerk", "tagline": "Jouw jurk, rustig gekozen, met de tijd die het verdient.", "cta_primary": "Plan een pasafspraak", "cta_secondary": "Bekijk het trouwpakket"}'::jsonb,
    'reference/Ceremonie.html', true, 7
  ),
  (
    'sereen', 'Sereen', 'standard', false, false,
    'Begrafenisondernemer, grafsteenhouwer (sobere toon)', '', '',
    '{
      "fonts": {"heading": "''Lora'', serif", "body": "''Source Sans 3'', sans-serif", "google_families": ["Lora", "Source Sans 3"]},
      "colors": {"background": "#EEF0F2", "text": "#2F3A44", "muted": "#56616B", "surface": "#FFFFFF", "line": "#D5DAE0", "accent_default": "#4A6274", "accent_options": ["#4A6274", "#5E6B5A", "#6B5E73", "#3F4A54"], "cover_background": "#DCE2E8"},
      "shape": {"radius_px": 6, "button": "rounded"},
      "layout": {"align": "center", "cover_motif": "none", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": false, "starter_badge": false}'::jsonb,
    '{"name": "Uitvaartzorg Verhoeven", "category_label": "Uitvaartbegeleiding", "tagline": "We staan dag en nacht voor u klaar, met rust en respect.", "cta_primary": "Bel ons: dag en nacht", "cta_secondary": "Vraag een gesprek aan"}'::jsonb,
    'reference/Sereen.html', true, 8
  ),
  (
    'start', 'Start', 'standard', false, false,
    'Starters: profiel + wachtlijst (Primo Start)', '', '',
    '{
      "fonts": {"heading": "''Bricolage Grotesque'', sans-serif", "body": "''Inter'', sans-serif", "google_families": ["Bricolage Grotesque", "Inter"]},
      "colors": {"background": "#FFFFFF", "text": "#17152B", "muted": "#4F4B66", "surface": "#F5F3FF", "line": "#E4E0FA", "accent_default": "#5B3DF5", "accent_options": ["#5B3DF5", "#0F9D76", "#E2552D", "#C2367A"], "cover_background": "#D9F99D"},
      "shape": {"radius_px": 16, "button": "rounded"},
      "layout": {"align": "left", "cover_motif": "dots", "cover_height_px": 104}
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": true}'::jsonb,
    '{"name": "Nails by Yasmine", "category_label": "Startende nagelstyliste · aan huis", "tagline": "Ik start binnenkort. Laat weten wat je wilt, dan hou ik je op de hoogte.", "cta_primary": "Laat me weten als je start", "cta_secondary": "Bekijk mijn portfolio"}'::jsonb,
    'reference/Start.html', true, 9
  ),

  -- 6 Premium Stoer & Elegant Looks (§14.1b)
  (
    'strak', 'Strak', 'stoer', true, true,
    '', 'Ken-Burns-zoom op de cover; lichtflits over de hoofdknop; witte lichtstreep over dunne scheidingslijnen.',
    'elektricien, IT aan huis, garage, carwash, fietsenmaker, café en bar (keuze)',
    '{
      "--p-bg": "#0a0a0b",
      "--p-surface": "#141518",
      "--p-surface-2": "#1d1e22",
      "--p-text": "#ffffff",
      "--p-muted": "#a2a5ab",
      "--p-line": "rgba(255,255,255,.14)",
      "--p-accent": "#2b6cf0",
      "--p-on-accent": "#ffffff",
      "--p-header": "#0a0a0b",
      "--p-on-header": "#ffffff",
      "--p-radius": "2px",
      "--p-radius-button": "2px",
      "--p-font-heading": "''Archivo Narrow'',sans-serif",
      "--p-font-body": "''Inter'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "700",
      "--p-cover-placeholder": "radial-gradient(circle at 22% 30%,rgba(255,176,92,.7),transparent 10%),radial-gradient(circle at 72% 24%,rgba(255,206,140,.55),transparent 8%),radial-gradient(circle at 60% 80%,rgba(120,60,20,.6),transparent 30%),linear-gradient(180deg,#2a1a10,#0d0a08)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 10
  ),
  (
    'rosso', 'Rosso', 'stoer', true, true,
    '', 'Schuine smalle koppen in hoofdletters; snelheidsstrepen over de cover; rode balk die openschuift; knop met schuine kanten.',
    'schrijnwerker, meubelmaker, autodetailing, barbier',
    '{
      "--p-bg": "#0d0d0d",
      "--p-surface": "#171717",
      "--p-surface-2": "#222",
      "--p-text": "#ffffff",
      "--p-muted": "#a8a8a8",
      "--p-line": "#333333",
      "--p-accent": "#d7141a",
      "--p-on-accent": "#ffffff",
      "--p-header": "#0d0d0d",
      "--p-on-header": "#ffffff",
      "--p-radius": "0",
      "--p-radius-button": "0",
      "--p-font-heading": "''Barlow Condensed'',sans-serif",
      "--p-font-body": "''Barlow Semi Condensed'',sans-serif",
      "--p-heading-case": "uppercase",
      "--p-heading-style": "italic",
      "--p-heading-weight": "800",
      "--p-cover-placeholder": "repeating-linear-gradient(100deg,rgba(255,255,255,.05) 0 3px,transparent 3px 11px),radial-gradient(circle at 75% 30%,rgba(255,200,140,.55),transparent 18%),linear-gradient(160deg,#6b3a1c,#1a0c06 75%)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 11
  ),
  (
    'werf', 'Werf', 'stoer', true, true,
    '', 'Bewegende geel-zwarte waarschuwingsstreep onder de kop; prijslijst als technische fiche; harde zwarte knop.',
    'bandencentrale, klusjesman, bouw en renovatie, tuinaanleg, mazout',
    '{
      "--p-bg": "#f2f0ea",
      "--p-surface": "#ffffff",
      "--p-surface-2": "#e8e5db",
      "--p-text": "#111111",
      "--p-muted": "#55554f",
      "--p-line": "#111111",
      "--p-accent": "#ffcd00",
      "--p-on-accent": "#111111",
      "--p-header": "#111111",
      "--p-on-header": "#ffffff",
      "--p-radius": "0",
      "--p-radius-button": "0",
      "--p-font-heading": "''Big Shoulders Display'',sans-serif",
      "--p-font-body": "''IBM Plex Sans Condensed'',sans-serif",
      "--p-heading-case": "uppercase",
      "--p-heading-style": "normal",
      "--p-heading-weight": "900",
      "--p-cover-placeholder": "radial-gradient(circle at 50% 120%,rgba(255,205,0,.45),transparent 45%),repeating-linear-gradient(90deg,#1a1a1a 0 10px,#262626 10px 14px),linear-gradient(180deg,#333,#111)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 12
  ),
  (
    'couture', 'Couture', 'elegant', true, true,
    '', 'Veel wit; klassieke dunne Didone-letter; lijn die zich tekent; nummer en seizoen als in een modeblad.',
    'schoonheidsspecialiste, kledingboetiek, juwelier',
    '{
      "--p-bg": "#f6f2ec",
      "--p-surface": "#fffdf9",
      "--p-surface-2": "#efe8df",
      "--p-text": "#1a1a1a",
      "--p-muted": "#6b6058",
      "--p-line": "#d8cfc5",
      "--p-accent": "#1a1a1a",
      "--p-on-accent": "#f6f2ec",
      "--p-header": "#f6f2ec",
      "--p-on-header": "#1a1a1a",
      "--p-radius": "0",
      "--p-radius-button": "0",
      "--p-font-heading": "''Bodoni Moda'',serif",
      "--p-font-body": "''Jost'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "500",
      "--p-cover-placeholder": "radial-gradient(ellipse at 55% 40%,#f3dccb 0 22%,transparent 46%),radial-gradient(circle at 30% 80%,#e9cdb9,transparent 40%),linear-gradient(170deg,#efe6dc,#d9c6b4)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 13
  ),
  (
    'rosenoir', 'Rose Noir', 'elegant', true, true,
    '', 'Roze gloed die ademt; goudglans die over titels en knoppen schuift; foto in boogvorm; een paar zwevende goudstofjes.',
    'wimpers en wenkbrauwen, parfumerie, make-up, cocktailbar (keuze)',
    '{
      "--p-bg": "#0b0508",
      "--p-surface": "#160b10",
      "--p-surface-2": "#24131b",
      "--p-text": "#f3e6da",
      "--p-muted": "#bba397",
      "--p-line": "rgba(246,215,176,.24)",
      "--p-accent": "linear-gradient(100deg,#b8875a,#f6d7b0,#c99872)",
      "--p-on-accent": "#1a0c12",
      "--p-header": "#0b0508",
      "--p-on-header": "#f3e6da",
      "--p-radius": "14px",
      "--p-radius-button": "26px",
      "--p-font-heading": "''Cormorant Garamond'',serif",
      "--p-font-body": "''Jost'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "italic",
      "--p-heading-weight": "500",
      "--p-cover-placeholder": "radial-gradient(ellipse at 50% 58%,rgba(246,215,176,.5),transparent 22%),radial-gradient(ellipse at 50% 60%,rgba(120,40,60,.7),transparent 45%),linear-gradient(180deg,#1a0c12,#0b0508)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 14
  ),
  (
    'champagne', 'Champagne', 'elegant', true, true,
    '', 'Satijnen achtergrond die traag golft; zachte lichtvlek; foto’s naast elkaar als in een tijdschrift.',
    'nagelstudio, spa en wellness, bruidsmode, bloemist (keuze)',
    '{
      "--p-bg": "#f4e7d6",
      "--p-surface": "#fffaf3",
      "--p-surface-2": "#efe0cc",
      "--p-text": "#3b2f25",
      "--p-muted": "#776354",
      "--p-line": "#e0cdb5",
      "--p-accent": "#3b2f25",
      "--p-on-accent": "#f9efe2",
      "--p-header": "#f4e7d6",
      "--p-on-header": "#3b2f25",
      "--p-radius": "4px",
      "--p-radius-button": "2px",
      "--p-font-heading": "''Gilda Display'',serif",
      "--p-font-body": "''Manrope'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "400",
      "--p-cover-placeholder": "radial-gradient(ellipse at 40% 55%,#f1d8c7 0 20%,transparent 40%),radial-gradient(circle at 70% 35%,#c98f86,transparent 12%),linear-gradient(160deg,#efe2d3,#d8bfa6)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 15
  ),

  -- 3 Premium Rust Looks (§14.1c)
  (
    'zen', 'Zen', 'rust', true, true,
    '', 'Papierkorrel op de achtergrond; kaarten met zachte gelaagde schaduw; cover zweeft traag; rood stempel met de initiaal.',
    'massage, shiatsu, acupunctuur, osteopaat (keuze)',
    '{
      "--p-bg": "#f3efe7",
      "--p-surface": "#faf7f1",
      "--p-surface-2": "#ece5d9",
      "--p-text": "#2b2722",
      "--p-muted": "#6f655a",
      "--p-line": "#e0d7c9",
      "--p-accent": "#2b2722",
      "--p-on-accent": "#f3efe7",
      "--p-header": "#f3efe7",
      "--p-on-header": "#2b2722",
      "--p-radius": "6px",
      "--p-radius-button": "6px",
      "--p-font-heading": "''Shippori Mincho'',serif",
      "--p-font-body": "''Zen Kaku Gothic New'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "500",
      "--p-shadow": "0 1px 0 rgba(255,255,255,.9) inset,0 18px 30px -18px rgba(60,48,34,.45),0 3px 8px rgba(60,48,34,.08)",
      "--p-texture": "radial-gradient(rgba(90,80,60,.06) 1px,transparent 1.2px),radial-gradient(rgba(90,80,60,.04) 1px,transparent 1.2px)",
      "--p-cover-placeholder": "radial-gradient(ellipse 34% 20% at 34% 70%,#8f877b 0 60%,transparent 62%),radial-gradient(ellipse 22% 14% at 60% 62%,#b3ab9e 0 60%,transparent 62%),radial-gradient(ellipse 14% 9% at 76% 56%,#cfc7ba 0 60%,transparent 62%),linear-gradient(180deg,#efe9df,#d7cebf)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 16
  ),
  (
    'wabi', 'Wabi', 'rust', true, true,
    '', 'Linnen weefsel; boogvormige cover; zwevende kleikiezels; ronde knoppen.',
    'wellness, spa, yoga, keramiek, interieur',
    '{
      "--p-bg": "#ece3d6",
      "--p-surface": "#f4ece1",
      "--p-surface-2": "#e4d6c4",
      "--p-text": "#3d2b1f",
      "--p-muted": "#76604f",
      "--p-line": "#dccbb6",
      "--p-accent": "#9a5b3a",
      "--p-on-accent": "#f6eee4",
      "--p-header": "#ece3d6",
      "--p-on-header": "#3d2b1f",
      "--p-radius": "10px",
      "--p-radius-button": "26px",
      "--p-font-heading": "''Zen Old Mincho'',serif",
      "--p-font-body": "''Zen Kaku Gothic New'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "700",
      "--p-shadow": "0 18px 30px -18px rgba(90,55,30,.5),0 2px 6px rgba(90,55,30,.08)",
      "--p-texture": "repeating-linear-gradient(0deg,rgba(120,90,60,.05) 0 1px,transparent 1px 3px),repeating-linear-gradient(90deg,rgba(120,90,60,.04) 0 1px,transparent 1px 4px)",
      "--p-cover-placeholder": "radial-gradient(circle at 35% 35%,#e9c7a8 0 14%,#c98e66 15% 28%,transparent 29%),radial-gradient(circle at 68% 58%,#d7b291 0 10%,#a86b48 11% 20%,transparent 21%),linear-gradient(170deg,#e8dccd,#cdb9a2)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 17
  ),
  (
    'matcha', 'Matcha', 'rust', true, true,
    '', 'Cover kantelt zacht in 3D; ronde kaarten met diepe zachte schaduw; stoom boven een kom.',
    'theehuis, conceptstore, plantenwinkel, pilates',
    '{
      "--p-bg": "#eef0e6",
      "--p-surface": "#f7f8f2",
      "--p-surface-2": "#e2e6d6",
      "--p-text": "#2f3a25",
      "--p-muted": "#5d684f",
      "--p-line": "#d6dcc8",
      "--p-accent": "#56703c",
      "--p-on-accent": "#f3f5ec",
      "--p-header": "#eef0e6",
      "--p-on-header": "#2f3a25",
      "--p-radius": "18px",
      "--p-radius-button": "16px",
      "--p-font-heading": "''Zen Maru Gothic'',sans-serif",
      "--p-font-body": "''Zen Kaku Gothic New'',sans-serif",
      "--p-heading-case": "none",
      "--p-heading-style": "normal",
      "--p-heading-weight": "700",
      "--p-shadow": "0 22px 34px -22px rgba(40,55,30,.55),0 2px 8px rgba(40,55,30,.1)",
      "--p-texture": "none",
      "--p-cover-placeholder": "radial-gradient(ellipse 40% 60% at 70% 40%,rgba(255,255,255,.35),transparent 60%),repeating-linear-gradient(95deg,rgba(255,255,255,.06) 0 2px,transparent 2px 28px),linear-gradient(160deg,#a9b98f,#6f8257 60%,#4b5b3a)"
    }'::jsonb,
    '{"show_primeurs": true, "starter_badge": false}'::jsonb,
    '{}'::jsonb, NULL, true, 18
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  look_group = EXCLUDED.look_group,
  premium = EXCLUDED.premium,
  no_cartoon = EXCLUDED.no_cartoon,
  best_for = EXCLUDED.best_for,
  effects_nl = EXCLUDED.effects_nl,
  suggested_for_nl = EXCLUDED.suggested_for_nl,
  tokens = EXCLUDED.tokens,
  rules = EXCLUDED.rules,
  sample = EXCLUDED.sample,
  reference_file = EXCLUDED.reference_file,
  active = EXCLUDED.active,
  sort_order = EXCLUDED.sort_order;

-- ---------------------------------------------------------------------------
-- 3. Venue & venue_settings extensions (§14.2, §11.3 focal point, W20)
-- ---------------------------------------------------------------------------
ALTER TABLE public.venues
  ADD COLUMN IF NOT EXISTS cover_focal_x numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (cover_focal_x BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS cover_focal_y numeric(4,3) NOT NULL DEFAULT 0.500
    CHECK (cover_focal_y BETWEEN 0 AND 1);

ALTER TABLE public.venue_settings
  ADD COLUMN IF NOT EXISTS look jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Normalize any unknown legacy look_slug before adding foreign keys
UPDATE public.categories
SET look_slug = 'bistro'
WHERE look_slug IS NULL OR NOT EXISTS (SELECT 1 FROM public.looks l WHERE l.slug = public.categories.look_slug);

UPDATE public.venues
SET look_slug = 'bistro'
WHERE look_slug IS NULL OR NOT EXISTS (SELECT 1 FROM public.looks l WHERE l.slug = public.venues.look_slug);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_categories_look_slug'
  ) THEN
    ALTER TABLE public.categories
      ADD CONSTRAINT fk_categories_look_slug
      FOREIGN KEY (look_slug) REFERENCES public.looks(slug) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_venues_look_slug'
  ) THEN
    ALTER TABLE public.venues
      ADD CONSTRAINT fk_venues_look_slug
      FOREIGN KEY (look_slug) REFERENCES public.looks(slug) ON DELETE RESTRICT;
  END IF;
END;
$$;

-- Enable Supabase Realtime on public.venues so published Look changes propagate via W20
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'venues'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.venues;
    END IF;
  END IF;
END;
$$;
