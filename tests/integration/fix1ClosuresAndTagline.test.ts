import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createSafeTestSupabaseClient,
  resolveSafeLiveSupabaseUrl,
} from './prodGuard';

function loadLocalEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const filename of ['.env.local', '.env.test']) {
    const fullPath = path.resolve(filename);
    if (!fs.existsSync(fullPath)) continue;
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) merged[key] = val;
    }
  }
  return merged;
}

const fileEnv = loadLocalEnvFiles();
const env = (key: string): string | undefined => process.env[key] || fileEnv[key] || undefined;

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
const liveAnonKey =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const hasLiveLocalSupabase = Boolean(liveUrl && liveAnonKey && liveServiceRole);

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612180030_fix1_closures_tagline_slots.sql'),
  'utf8',
);

function runLocalPsql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

describe('FIX1 migration 0030 — centralized effective_hours_for, closures, conflicts & tagline', () => {
  it('defines centralized STABLE SECURITY INVOKER effective_hours_for with fixed search_path and preserves security checks', () => {
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.effective_hours_for(');
    expect(migrationSql).toMatch(/CREATE OR REPLACE FUNCTION public\.effective_hours_for[\s\S]*?STABLE[\s\S]*?SET search_path = public, pg_temp/);
    // Ensure effective_hours_for itself is NOT SECURITY DEFINER
    const helperMatch = migrationSql.match(/CREATE OR REPLACE FUNCTION public\.effective_hours_for[\s\S]*?\$\$;/);
    expect(helperMatch).not.toBeNull();
    expect(helperMatch![0]).not.toMatch(/SECURITY DEFINER/i);

    // Every availability/slot/order function delegates to effective_hours_for
    for (const fnName of [
      'available_slots_at',
      'day_slots_with_status',
      'day_availability',
      'create_booking',
      'reschedule_booking',
      'available_pickup_slots',
      'available_shop_pickup_slots',
      'available_shop_delivery_days',
      'available_preorder_slots',
      'create_order',
      'create_order_code',
    ]) {
      const rx = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fnName}\\([\\s\\S]*?\\$\\$;`);
      const block = migrationSql.match(rx);
      expect(block, `Function ${fnName} must be defined in 0030`).not.toBeNull();
      expect(block![0], `Function ${fnName} must call public.effective_hours_for`).toContain(
        'public.effective_hours_for(',
      );
    }

    // check_closure_conflicts enforces membership + aal2
    const conflictFn = migrationSql.match(
      /CREATE OR REPLACE FUNCTION public\.check_closure_conflicts\([\s\S]*?\$\$;/,
    );
    expect(conflictFn).not.toBeNull();
    expect(conflictFn![0]).toContain('public.is_venue_member(p_venue_id)');
    expect(conflictFn![0]).toContain('public.is_venue_owner_aal2(p_venue_id)');

    // Tagline cleanup uses exact literal matching against categories.pitch_nl / pitch_en only
    expect(migrationSql).toContain("btrim(v.tagline) = btrim(coalesce(c.pitch_nl, ''))");
    expect(migrationSql).toContain('btrim(v.tagline) = btrim(c.pitch_en)');
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase SQL & RPC verification (0001→0030)', () => {
    const admin = liveUrl && liveServiceRole
      ? createSafeTestSupabaseClient(liveUrl, liveServiceRole, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

    const createdVenueIds: string[] = [];
    const createdUserIds: string[] = [];

    afterAll(async () => {
      if (!admin) return;
      for (const vid of createdVenueIds) {
        await admin.from('venues').delete().eq('id', vid);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
    });

    it('verifies effective_hours_for across Kerstvakantie 24/12–2/1, repeat_yearly (incl. 29 Feb), and custom_hours after midnight', () => {
      const slug = `fix1-sql-${Date.now()}`;
      const output = runLocalPsql(`
        BEGIN;
        DO $$
        DECLARE
          v_vid uuid;
          v_cat uuid;
          v_rec record;
        BEGIN
          SELECT id INTO v_cat FROM public.categories WHERE slug = 'cafe' LIMIT 1;
          INSERT INTO public.venues (slug, name, category_id, business_type, look_slug, tagline, status)
          VALUES ('${slug}', 'FIX1 Test Café', v_cat, 'horeca', 'bistro', '', 'published')
          RETURNING id INTO v_vid;

          -- Regular opening hours: Mon..Sun 10:00–22:00
          INSERT INTO public.opening_hours (venue_id, weekday, opens, closes)
          SELECT v_vid, wd, '10:00'::time, '22:00'::time FROM generate_series(0, 6) AS wd;

          -- 1. Kerstvakantie 24/12–2/1 with repeat_yearly = true
          INSERT INTO public.closures (venue_id, date_from, date_to, reason, repeat_yearly, kind)
          VALUES (v_vid, '2026-12-24', '2027-01-02', 'Kerstvakantie', true, 'closed');

          -- 2. Leap day repeat_yearly = true (2028-02-29)
          INSERT INTO public.closures (venue_id, date_from, date_to, reason, repeat_yearly, kind)
          VALUES (v_vid, '2028-02-29', '2028-02-29', 'Schrikkeldag', true, 'closed');

          -- 3. Custom hours after midnight (18:00–02:00) on 2027-03-15
          INSERT INTO public.closures (venue_id, date_from, date_to, reason, repeat_yearly, kind, opens, closes)
          VALUES (v_vid, '2027-03-15', '2027-03-15', 'Nachtopening', false, 'custom_hours', '18:00'::time, '02:00'::time);

          -- Check Kerstvakantie on 2026-12-24, 2027-01-01, and repeated 2028-01-01
          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2026-12-24'::date) LIMIT 1;
          IF NOT v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2026-12-24 closed'; END IF;

          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2027-01-01'::date) LIMIT 1;
          IF NOT v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2027-01-01 closed'; END IF;

          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2028-01-01'::date) LIMIT 1;
          IF NOT v_rec.is_closed THEN RAISE EXCEPTION 'Expected repeated 2028-01-01 closed'; END IF;

          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2028-01-03'::date) LIMIT 1;
          IF v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2028-01-03 open'; END IF;

          -- Check Feb 29 repeat_yearly clamping in 2029 (non-leap -> Feb 28) and 2032 (leap -> Feb 29)
          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2029-02-28'::date) LIMIT 1;
          IF NOT v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2029-02-28 closed (clamped Feb 29)'; END IF;

          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2032-02-28'::date) LIMIT 1;
          IF v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2032-02-28 open in leap year'; END IF;

          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2032-02-29'::date) LIMIT 1;
          IF NOT v_rec.is_closed THEN RAISE EXCEPTION 'Expected 2032-02-29 closed'; END IF;

          -- Check custom_hours 18:00–02:00 spans into next calendar day (+8 hours)
          SELECT * INTO v_rec FROM public.effective_hours_for(v_vid, '2027-03-15'::date) LIMIT 1;
          IF v_rec.is_closed OR NOT v_rec.is_custom THEN
            RAISE EXCEPTION 'Expected 2027-03-15 custom_hours open';
          END IF;
          IF extract(epoch FROM (v_rec.win_end - v_rec.win_start)) <> 8 * 3600 THEN
            RAISE EXCEPTION 'Expected 8-hour overnight window, got %', (v_rec.win_end - v_rec.win_start);
          END IF;

          -- Check opens = closes is rejected by constraint
          BEGIN
            INSERT INTO public.closures (venue_id, date_from, date_to, reason, kind, opens, closes)
            VALUES (v_vid, '2027-03-16', '2027-03-16', 'Bad', 'custom_hours', '12:00'::time, '12:00'::time);
            RAISE EXCEPTION 'Expected opens = closes to fail CHECK constraint';
          EXCEPTION WHEN check_violation THEN
            NULL;
          END;

          -- Verify shop pickup/delivery/horeca pickup return 0 slots on Kerstvakantie 2027-01-01
          IF EXISTS (SELECT 1 FROM public.available_pickup_slots(v_vid, '2027-01-01'::date)) THEN
            RAISE EXCEPTION 'Expected 0 horeca pickup slots on Kerstvakantie';
          END IF;
          IF EXISTS (SELECT 1 FROM public.available_shop_pickup_slots(v_vid, '2027-01-01'::date, 0)) THEN
            RAISE EXCEPTION 'Expected 0 shop pickup slots on Kerstvakantie';
          END IF;
        END $$;
        SELECT 'OK';
        ROLLBACK;
      `);
      expect(output).toContain('OK');
    });

    it('verifies day_slots_with_status distinguishes unavailable vs full, check_closure_conflicts enforces membership+aal2, and save_closure never cancels or emails', () => {
      const slug = `fix1-slots-${Date.now()}`;
      const output = runLocalPsql(`
        BEGIN;
        DO $$
        DECLARE
          v_vid uuid;
          v_cat uuid;
          v_owner uuid := gen_random_uuid();
          v_other uuid := gen_random_uuid();
          v_cust uuid := gen_random_uuid();
          v_tbl uuid;
          v_booking_id uuid;
          v_unavail_cnt int;
          v_full_cnt int;
          v_conflicts jsonb;
          v_notif_before int;
          v_notif_after int;
          v_booking_status text;
          v_target_day date := (now() AT TIME ZONE 'Europe/Brussels')::date + 7;
        BEGIN
          INSERT INTO auth.users (id, email, aud, role, raw_user_meta_data, created_at, updated_at)
          VALUES
            (v_owner, '${slug}-owner@primo.test', 'authenticated', 'authenticated', '{}'::jsonb, now(), now()),
            (v_other, '${slug}-other@primo.test', 'authenticated', 'authenticated', '{}'::jsonb, now(), now()),
            (v_cust,  '${slug}-cust@primo.test',  'authenticated', 'authenticated', '{}'::jsonb, now(), now());

          SELECT id INTO v_cat FROM public.categories WHERE slug = 'cafe' LIMIT 1;
          INSERT INTO public.venues (slug, name, category_id, business_type, look_slug, tagline, status)
          VALUES ('${slug}', 'FIX1 Slots Café', v_cat, 'horeca', 'bistro', '', 'published')
          RETURNING id INTO v_vid;

          INSERT INTO public.venue_staff (venue_id, user_id, role, active)
          VALUES (v_vid, v_owner, 'owner', true);

          INSERT INTO public.opening_hours (venue_id, weekday, opens, closes)
          SELECT v_vid, wd, '17:00'::time, '21:00'::time FROM generate_series(0, 6) AS wd;

          -- A) With 0 tables, day_slots_with_status MUST return 'unavailable', NEVER 'full'
          SELECT count(*) FILTER (WHERE slot_status = 'unavailable'),
                 count(*) FILTER (WHERE slot_status = 'full')
            INTO v_unavail_cnt, v_full_cnt
          FROM public.day_slots_with_status(
            p_venue_id => v_vid,
            p_date => v_target_day,
            p_party_size => 2,
            p_kind => 'table'
          );
          IF v_unavail_cnt = 0 OR v_full_cnt <> 0 THEN
            RAISE EXCEPTION 'With 0 tables expected unavailable>0 and full=0, got unavail=%, full=%', v_unavail_cnt, v_full_cnt;
          END IF;

          -- B) Add one 4-seat table -> party of 6 is 'unavailable', booked party of 2 makes slot 'full'
          INSERT INTO public.resources (venue_id, name, kind, capacity, active)
          VALUES (v_vid, 'Tafel 1', 'table', 4, true)
          RETURNING id INTO v_tbl;

          SELECT count(*) FILTER (WHERE slot_status = 'unavailable'),
                 count(*) FILTER (WHERE slot_status = 'full')
            INTO v_unavail_cnt, v_full_cnt
          FROM public.day_slots_with_status(
            p_venue_id => v_vid,
            p_date => v_target_day,
            p_party_size => 6,
            p_kind => 'table'
          );
          IF v_unavail_cnt = 0 OR v_full_cnt <> 0 THEN
            RAISE EXCEPTION 'With party 6 > max table 4 expected unavailable>0 and full=0, got unavail=%, full=%', v_unavail_cnt, v_full_cnt;
          END IF;

          -- Book the 4-seat table at 18:00–20:00 Brussels on v_target_day
          INSERT INTO public.bookings (venue_id, customer_id, kind, resource_id, start_at, end_at, party_size, status, customer_name)
          VALUES (
            v_vid, v_cust, 'table', v_tbl,
            (v_target_day::text || ' 18:00:00')::timestamp AT TIME ZONE 'Europe/Brussels',
            (v_target_day::text || ' 20:00:00')::timestamp AT TIME ZONE 'Europe/Brussels',
            2, 'confirmed', 'Klant Test'
          )
          RETURNING id INTO v_booking_id;

          SELECT count(*) FILTER (WHERE slot_status = 'full')
            INTO v_full_cnt
          FROM public.day_slots_with_status(
            p_venue_id => v_vid,
            p_date => v_target_day,
            p_party_size => 2,
            p_kind => 'table'
          );
          IF v_full_cnt = 0 THEN
            RAISE EXCEPTION 'Expected booked table slot to report full';
          END IF;

          -- C) check_closure_conflicts rejects non-member
          PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_other::text, 'aal', 'aal2', 'role', 'authenticated')::text, true);
          BEGIN
            PERFORM public.check_closure_conflicts(v_vid, v_target_day - 1, v_target_day + 1, 'closed', NULL::time, NULL::time);
            RAISE EXCEPTION 'Expected non-member to fail check_closure_conflicts';
          EXCEPTION WHEN insufficient_privilege THEN
            NULL;
          END;

          -- D) check_closure_conflicts rejects owner without aal2
          PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_owner::text, 'aal', 'aal1', 'role', 'authenticated')::text, true);
          BEGIN
            PERFORM public.check_closure_conflicts(v_vid, v_target_day - 1, v_target_day + 1, 'closed', NULL::time, NULL::time);
            RAISE EXCEPTION 'Expected aal1 owner to fail check_closure_conflicts';
          EXCEPTION WHEN insufficient_privilege THEN
            NULL;
          END;

          -- E) check_closure_conflicts succeeds for aal2 owner and lists the existing booking
          PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_owner::text, 'aal', 'aal2', 'role', 'authenticated')::text, true);
          v_conflicts := public.check_closure_conflicts(v_vid, v_target_day - 1, v_target_day + 1, 'closed', NULL::time, NULL::time);
          IF (v_conflicts->>'total_conflicts')::int <> 1 THEN
            RAISE EXCEPTION 'Expected 1 conflict, got %', v_conflicts;
          END IF;

          -- F) save_closure saves the closure WITHOUT cancelling the booking or creating customer notifications
          SELECT count(*) INTO v_notif_before FROM public.notifications WHERE venue_id = v_vid;
          PERFORM public.save_closure(
            p_venue_id => v_vid,
            p_date_from => v_target_day - 1,
            p_date_to => v_target_day + 1,
            p_reason => 'Paasverlof',
            p_repeat_yearly => false,
            p_kind => 'closed',
            p_opens => NULL::time,
            p_closes => NULL::time
          );
          SELECT count(*) INTO v_notif_after FROM public.notifications WHERE venue_id = v_vid;
          SELECT status INTO v_booking_status FROM public.bookings WHERE id = v_booking_id;

          IF v_booking_status <> 'confirmed' THEN
            RAISE EXCEPTION 'Booking must NEVER be auto-cancelled on save_closure, got %', v_booking_status;
          END IF;
          IF v_notif_after <> v_notif_before THEN
            RAISE EXCEPTION 'save_closure must NEVER auto-notify customers';
          END IF;
        END $$;
        SELECT 'OK';
        ROLLBACK;
      `);
      expect(output).toContain('OK');
    });

    it('verifies tagline cleanup clears ONLY exact category pitches and leaves custom owner taglines intact', () => {
      const slugA = `fix1-tag-pitch-${Date.now()}`;
      const slugB = `fix1-tag-custom-${Date.now()}`;
      const output = runLocalPsql(`
        BEGIN;
        DO $$
        DECLARE
          v_cat uuid;
          v_pitch text;
          v_vid_a uuid;
          v_vid_b uuid;
          v_tag_a text;
          v_tag_b text;
        BEGIN
          SELECT id, pitch_nl INTO v_cat, v_pitch FROM public.categories WHERE pitch_nl IS NOT NULL AND btrim(pitch_nl) <> '' LIMIT 1;

          INSERT INTO public.venues (slug, name, category_id, business_type, look_slug, tagline, status)
          VALUES
            ('${slugA}', 'Pitch Venue', v_cat, 'horeca', 'bistro', v_pitch, 'draft'),
            ('${slugB}', 'Custom Venue', v_cat, 'horeca', 'bistro', 'Jouw gezellige huiskamer sinds 1987.', 'draft');

          SELECT id INTO v_vid_a FROM public.venues WHERE slug = '${slugA}';
          SELECT id INTO v_vid_b FROM public.venues WHERE slug = '${slugB}';

          -- Run exact cleanup predicate from 0030
          UPDATE public.venues v
          SET tagline = ''
          FROM public.categories c
          WHERE v.category_id = c.id
            AND v.id IN (v_vid_a, v_vid_b)
            AND v.tagline IS NOT NULL
            AND btrim(v.tagline) <> ''
            AND (
              (c.pitch_nl IS NOT NULL AND btrim(v.tagline) = btrim(c.pitch_nl))
              OR (c.pitch_en IS NOT NULL AND btrim(v.tagline) = btrim(c.pitch_en))
            );

          SELECT tagline INTO v_tag_a FROM public.venues WHERE id = v_vid_a;
          SELECT tagline INTO v_tag_b FROM public.venues WHERE id = v_vid_b;

          IF v_tag_a <> '' THEN
            RAISE EXCEPTION 'Expected exact category pitch to be cleared, got: %', v_tag_a;
          END IF;
          IF v_tag_b <> 'Jouw gezellige huiskamer sinds 1987.' THEN
            RAISE EXCEPTION 'Expected custom owner tagline to remain untouched, got: %', v_tag_b;
          END IF;

          -- Verify venue_public_state hides past non-repeating closures and keeps current/future/repeat_yearly
          UPDATE public.venues SET status = 'published' WHERE id = v_vid_a;
          INSERT INTO public.closures (venue_id, date_from, date_to, reason, repeat_yearly, kind)
          VALUES
            (v_vid_a, '2024-05-01', '2024-05-05', 'Verlopen sluiting', false, 'closed'),
            (v_vid_a, '2024-12-24', '2025-01-02', 'Jaarlijkse kerst', true, 'closed'),
            (v_vid_a, (now() AT TIME ZONE 'Europe/Brussels')::date + 5, (now() AT TIME ZONE 'Europe/Brussels')::date + 8, 'Toekomstig verlof', false, 'closed');

          IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements((public.venue_public_state(v_vid_a))->'closures') elem
            WHERE elem->>'reason' = 'Verlopen sluiting'
          ) THEN
            RAISE EXCEPTION 'Past non-repeating closure must NOT be exposed in venue_public_state()';
          END IF;

          IF (SELECT jsonb_array_length((public.venue_public_state(v_vid_a))->'closures')) <> 2 THEN
            RAISE EXCEPTION 'Expected exactly 2 public closures (yearly + future), got %',
              (public.venue_public_state(v_vid_a))->'closures';
          END IF;
        END $$;
        SELECT 'OK';
        ROLLBACK;
      `);
      expect(output).toContain('OK');
    });
  });
});
