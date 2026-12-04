-- Phase 01 demo seed data.
-- All demo venues are explicitly flagged is_demo = true and sample posts is_sample = true (rendered with "Voorbeeld" badge).
-- Never store secrets or IBANs here.

INSERT INTO public.venues (
  id, slug, name, category_id, business_type, look_slug, accent_color, tagline,
  address, postcode, city, show_address, timezone, tone, plan, status, is_demo
)
VALUES
  (
    '11111111-1111-4111-8111-111111111101',
    'cafe-de-linde',
    'Café De Linde',
    (SELECT id FROM public.categories WHERE slug = 'cafe'),
    'horeca',
    'bistro',
    '#E07A5F',
    'Je vaste plek voor koffie, lunch en een glas op het terras.',
    'Grote Markt 12',
    '2300',
    'Turnhout',
    true,
    'Europe/Brussels',
    'normal',
    'pro',
    'published',
    true
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'salon-velours',
    'Salon Velours',
    (SELECT id FROM public.categories WHERE slug = 'kapper'),
    'appointment',
    'salon',
    '#A35D6A',
    'Rustig knippen en kleuren, altijd op jouw tempo.',
    'Gasthuisstraat 18',
    '2300',
    'Turnhout',
    true,
    'Europe/Brussels',
    'normal',
    'pro',
    'published',
    true
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.loyalty_programs (venue_id, stamps_required, reward_text, active)
VALUES
  ('11111111-1111-4111-8111-111111111101', 10, 'Gratis koffie of frisdrank', true),
  ('11111111-1111-4111-8111-111111111102', 8, 'Gratis verzorgend haarmasker', true)
ON CONFLICT (venue_id) DO NOTHING;

INSERT INTO public.posts (id, venue_id, type, title, body, valid_until, is_sample)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    '11111111-1111-4111-8111-111111111101',
    'update',
    'Wintercocktail met kaneel en appel',
    'Nieuw dit weekend aan de toog. Reserveer een tafel voor vrijdag- of zaterdagavond.',
    now() + interval '14 days',
    true
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    '11111111-1111-4111-8111-111111111102',
    'offer',
    'Hoofdhuidmassage bij elke knipbeurt',
    'Boek je afspraak deze maand en geniet van een extra verzorgingsmoment.',
    now() + interval '21 days',
    true
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.invites (id, venue_id, token, label, active)
VALUES
  (
    '33333333-3333-4333-8333-333333333301',
    '11111111-1111-4111-8111-111111111101',
    'demo-linde-toog',
    'Voorbeeld toog-uitnodiging',
    true
  )
ON CONFLICT (token) DO NOTHING;

INSERT INTO public.job_heartbeats (job_name, last_run_at, status, details)
VALUES ('notify-dispatch', now(), 'ok', '{"seeded": true}'::jsonb)
ON CONFLICT (job_name) DO NOTHING;

-- Phase 03 demo core data (opening hours, resources, services) for the two is_demo venues.
INSERT INTO public.opening_hours (id, venue_id, weekday, opens, closes)
VALUES
  ('44444444-4444-4444-8444-444444440100', '11111111-1111-4111-8111-111111111101', 0, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440101', '11111111-1111-4111-8111-111111111101', 1, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440102', '11111111-1111-4111-8111-111111111101', 2, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440103', '11111111-1111-4111-8111-111111111101', 3, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440104', '11111111-1111-4111-8111-111111111101', 4, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440105', '11111111-1111-4111-8111-111111111101', 5, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440106', '11111111-1111-4111-8111-111111111101', 6, '10:00', '23:00'),
  ('44444444-4444-4444-8444-444444440200', '11111111-1111-4111-8111-111111111102', 0, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440201', '11111111-1111-4111-8111-111111111102', 1, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440202', '11111111-1111-4111-8111-111111111102', 2, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440203', '11111111-1111-4111-8111-111111111102', 3, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440204', '11111111-1111-4111-8111-111111111102', 4, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440205', '11111111-1111-4111-8111-111111111102', 5, '09:00', '20:00'),
  ('44444444-4444-4444-8444-444444440206', '11111111-1111-4111-8111-111111111102', 6, '09:00', '20:00')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.resources (id, venue_id, kind, name, capacity, active, sort_order)
VALUES
  ('55555555-5555-4555-8555-555555550101', '11111111-1111-4111-8111-111111111101', 'table', 'Tafel 1 (raam)', 2, true, 1),
  ('55555555-5555-4555-8555-555555550102', '11111111-1111-4111-8111-111111111101', 'table', 'Tafel 2 (zaal)', 4, true, 2),
  ('55555555-5555-4555-8555-555555550103', '11111111-1111-4111-8111-111111111101', 'table', 'Tafel 3 (terras)', 6, true, 3),
  ('55555555-5555-4555-8555-555555550201', '11111111-1111-4111-8111-111111111102', 'chair', 'Stoel 1', 1, true, 1),
  ('55555555-5555-4555-8555-555555550202', '11111111-1111-4111-8111-111111111102', 'chair', 'Stoel 2', 1, true, 2)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.services (
  id, venue_id, name, description, duration_min, buffer_min, price_cents,
  price_from, resource_type, location_mode, active, sort_order
)
VALUES
  (
    '66666666-6666-4666-8666-666666660201',
    '11111111-1111-4111-8111-111111111102',
    'Knippen & drogen',
    'Wassen, knippen en in model drogen (Voorbeeld).',
    45,
    10,
    3800,
    false,
    'chair',
    'at_venue',
    true,
    1
  ),
  (
    '66666666-6666-4666-8666-666666660202',
    '11111111-1111-4111-8111-111111111102',
    'Kleuren & verzorging',
    'Volledige kleuring inclusief verzorgend masker (Voorbeeld).',
    90,
    15,
    7500,
    true,
    'chair',
    'at_venue',
    true,
    2
  )
ON CONFLICT (id) DO NOTHING;
