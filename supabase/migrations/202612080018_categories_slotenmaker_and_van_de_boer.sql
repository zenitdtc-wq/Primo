-- Bundle 6-7 Dec 2026: move slotenmaker to status=later + add group "Van de boer" (8 categories).
-- Strictly additive migration (never edits applied migration 202612040004).

-- 1. Update slotenmaker status to later (seed/categories.csv)
UPDATE public.categories
SET status = 'later'
WHERE slug = 'slotenmaker';

-- 2. Idempotent seed of the 8 new "Van de boer" categories (§5.12)
INSERT INTO public.categories (
  slug, name_nl, name_en, group_nl, group_en, business_type, extra_capabilities,
  status, pitch_nl, pitch_en, life_moments, attention_nl, attention_verified,
  starter_allowed, regulated, tone, look_slug, accent_color, popup_style,
  popup_skin, popup_motifs, preorder_default, labels, default_services,
  default_products, extra_fields_schema, keywords, sort_order
)
VALUES
  ('hoevewinkel', 'Hoevewinkel', 'Farm shop', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw hoevewinkel op Primo: Oogstnieuws, vooraf bestellen, afhaalmoment, automaat.', 'Your farm shop on Primo (from the farm).', ARRAY['Feest', 'barbecue']::text[], 'FAVV-registratie/-toelating', false, true, false, 'normal', 'markt', '#7A9A3A', 'Speels', 'hoeve-krijt', ARRAY['mandjes', 'eitjes', 'blaadjes']::text[], 'on_timed', '{"your_venue":{"nl":"Jouw hoevewinkel","en":"Your farm shop"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['afhaalmoment', 'automaat', 'barbecue', 'bestellen', 'boer', 'de', 'farm', 'feest', 'from', 'hoevewinkel', 'jouw', 'oogstnieuws', 'shop', 'the', 'van', 'vooraf', 'your']::text[], 139),
  ('fruitteler', 'Fruitteler (aardbeien, kersen, appels)', 'Fruit grower (strawberries, cherries, apples)', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw fruitbedrijf op Primo: Seizoenskalender, kistjes reserveren, verkoop aan het hof.', 'Your fruit farm on Primo (from the farm).', '{}'::text[], 'FAVV-registratie/-toelating', false, true, false, 'normal', 'markt', '#C8323C', 'Speels', 'fruit-kistjes', ARRAY['aardbeitjes', 'kersjes', 'appeltjes']::text[], 'on_timed', '{"your_venue":{"nl":"Jouw fruitbedrijf","en":"Your fruit farm"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['aan', 'aardbeien', 'appels', 'apples', 'boer', 'cherries', 'de', 'farm', 'from', 'fruit', 'fruitbedrijf', 'fruitteler', 'grower', 'het', 'hof', 'jouw', 'kersen', 'kistjes', 'reserveren', 'seizoenskalender', 'strawberries', 'the', 'van', 'verkoop', 'your']::text[], 140),
  ('pluktuin', 'Pluktuin / zelfoogst', 'Pick-your-own garden', 'Van de boer', 'From the farm', 'capacity', '{}'::text[], 'coming_soon', 'Jouw pluktuin op Primo: Plukmomenten met plaatsen, oogstabonnement.', 'Your pick-your-own garden on Primo (from the farm).', ARRAY['Uitstap', 'verjaardag']::text[], 'FAVV-registratie/-toelating', false, true, false, 'normal', 'markt', '#5E8C31', 'Speels', 'pluk-gras', ARRAY['bloemetjes', 'schaartjes', 'mandjes']::text[], 'n/a', '{"your_venue":{"nl":"Jouw pluktuin","en":"Your pick-your-own garden"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['boer', 'de', 'farm', 'from', 'garden', 'jouw', 'met', 'oogstabonnement', 'own', 'pick', 'plaatsen', 'plukmomenten', 'pluktuin', 'the', 'uitstap', 'van', 'verjaardag', 'your', 'zelfoogst']::text[], 141),
  ('hoeve-ijs', 'Hoeve-ijs', 'Farm ice cream', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw hoeve-ijs op Primo: Seizoenssmaken, ijstaarten op bestelling.', 'Your farm ice cream on Primo (from the farm).', ARRAY['Verjaardag', 'communie']::text[], 'FAVV-toelating (zuivelverwerking)', false, true, false, 'normal', 'bistro', '#E07A5F', 'Speels', 'hoeve-pastel', ARRAY['koetjes', 'ijshoorntjes', 'weide']::text[], 'option_off', '{"your_venue":{"nl":"Jouw hoeve-ijs","en":"Your farm ice cream"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['bestelling', 'boer', 'communie', 'cream', 'de', 'farm', 'from', 'hoeve', 'ice', 'ijs', 'ijstaarten', 'jouw', 'op', 'seizoenssmaken', 'the', 'van', 'verjaardag', 'your']::text[], 142),
  ('zuivelboerderij', 'Zuivelboerderij (melk, kaas, yoghurt)', 'Dairy farm (milk, cheese, yoghurt)', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw zuivelboerderij op Primo: Melkautomaat, vaste bestellingen, primeurs.', 'Your dairy farm on Primo (from the farm).', '{}'::text[], 'FAVV-toelating; rauwe melk: waarschuwing', false, true, false, 'normal', 'markt', '#4A7FB5', 'Speels', 'weide-blauw', ARRAY['koetjes', 'melkflessen', 'kaasjes']::text[], 'on_timed', '{"your_venue":{"nl":"Jouw zuivelboerderij","en":"Your dairy farm"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['bestellingen', 'boer', 'cheese', 'dairy', 'de', 'farm', 'from', 'jouw', 'kaas', 'melk', 'melkautomaat', 'milk', 'primeurs', 'the', 'van', 'vaste', 'yoghurt', 'your', 'zuivelboerderij']::text[], 143),
  ('groentepakket', 'Groentepakket / boerderijabonnement', 'Vegetable box / farm subscription', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw boerderij op Primo: Wekelijks pakket, afhaalpunt, pauzeren.', 'Your farm on Primo (from the farm).', '{}'::text[], 'FAVV-registratie', false, true, false, 'normal', 'markt', '#6B8E23', 'Speels', 'markt-kistjes', ARRAY['wortels', 'preitjes', 'kistjes']::text[], 'on_timed', '{"your_venue":{"nl":"Jouw boerderij","en":"Your farm"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['afhaalpunt', 'boer', 'boerderij', 'boerderijabonnement', 'box', 'de', 'farm', 'from', 'groentepakket', 'jouw', 'pakket', 'pauzeren', 'subscription', 'the', 'van', 'vegetable', 'wekelijks', 'your']::text[], 144),
  ('hoeveslagerij', 'Hoeveslagerij / vleespakketten', 'Farm butcher / meat boxes', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw hoeveslagerij op Primo: Vleespakketten vooraf bestellen, slachtmomenten.', 'Your farm butcher on Primo (from the farm).', ARRAY['Feest', 'barbecue']::text[], 'FAVV-toelating; koeling bij afhalen', false, true, false, 'normal', 'markt', '#8B3A2B', 'Speels', 'hoeve-krijt', ARRAY['koetjes', 'varkentjes', 'pakjes']::text[], 'on_timed', '{"your_venue":{"nl":"Jouw hoeveslagerij","en":"Your farm butcher"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['barbecue', 'bestellen', 'boer', 'boxes', 'butcher', 'de', 'farm', 'feest', 'from', 'hoeveslagerij', 'jouw', 'meat', 'slachtmomenten', 'the', 'van', 'vleespakketten', 'vooraf', 'your']::text[], 145),
  ('imker', 'Imker', 'Beekeeper', 'Van de boer', 'From the farm', 'shop', '{}'::text[], 'coming_soon', 'Jouw imkerij op Primo: Honing per seizoen, geschenken.', 'Your apiary on Primo (from the farm).', ARRAY['Geschenk']::text[], 'FAVV-registratie', false, true, false, 'normal', 'atelier', '#D9A21B', 'Speels', 'honing-raat', ARRAY['bijtjes', 'honingraten', 'bloempjes']::text[], 'option_off', '{"your_venue":{"nl":"Jouw imkerij","en":"Your apiary"}}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, ARRAY['apiary', 'beekeeper', 'boer', 'de', 'farm', 'from', 'geschenk', 'geschenken', 'honing', 'imker', 'imkerij', 'jouw', 'per', 'seizoen', 'the', 'van', 'your']::text[], 146)
ON CONFLICT (slug) DO UPDATE SET
  name_nl = EXCLUDED.name_nl,
  name_en = EXCLUDED.name_en,
  group_nl = EXCLUDED.group_nl,
  group_en = EXCLUDED.group_en,
  business_type = EXCLUDED.business_type,
  extra_capabilities = EXCLUDED.extra_capabilities,
  status = EXCLUDED.status,
  pitch_nl = EXCLUDED.pitch_nl,
  pitch_en = EXCLUDED.pitch_en,
  life_moments = EXCLUDED.life_moments,
  attention_nl = EXCLUDED.attention_nl,
  starter_allowed = EXCLUDED.starter_allowed,
  regulated = EXCLUDED.regulated,
  tone = EXCLUDED.tone,
  look_slug = EXCLUDED.look_slug,
  accent_color = EXCLUDED.accent_color,
  popup_style = EXCLUDED.popup_style,
  popup_skin = EXCLUDED.popup_skin,
  popup_motifs = EXCLUDED.popup_motifs,
  preorder_default = EXCLUDED.preorder_default,
  labels = EXCLUDED.labels,
  keywords = EXCLUDED.keywords,
  sort_order = EXCLUDED.sort_order;
