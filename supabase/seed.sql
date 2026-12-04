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
