import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createClient as _rawCreateClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  assertNotProductionSupabaseUrl,
  createSafeTestSupabaseClient,
  resolveSafeLiveSupabaseUrl,
} from './prodGuard';
import { loadCategoriesFromCsv } from '../../scripts/seed-categories.mjs';

const createClient: typeof _rawCreateClient = ((url: string, key: string, options?: Parameters<typeof _rawCreateClient>[2]) =>
  createSafeTestSupabaseClient(url, key, options)) as typeof _rawCreateClient;

/**
 * Loads key=value pairs from .env.local and .env.test (if present) into a local map
 * without logging or mutating committed files. Real process.env takes precedence.
 */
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

const schemaSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040001_fundament_schema.sql'),
  'utf8',
);
const rlsSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040002_fundament_rls_and_rpcs.sql'),
  'utf8',
);
const phase02SchemaSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040003_category_registry_schema.sql'),
  'utf8',
);
const phase02SeedSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040004_category_registry_seed_and_venues_fk.sql'),
  'utf8',
);
const phase02RlsSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040005_category_registry_rls_and_rpcs.sql'),
  'utf8',
);
const phase03SchemaSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040006_shared_core_schema.sql'),
  'utf8',
);
const phase03EngineSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040007_shared_core_engine_and_triggers.sql'),
  'utf8',
);
const phase03RlsSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040008_shared_core_rls_and_rpcs.sql'),
  'utf8',
);
const phase04SchemaSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040009_horeca_afspraak_schema.sql'),
  'utf8',
);
const phase04EngineSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040010_horeca_afspraak_engine.sql'),
  'utf8',
);
const phase04RlsSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612040011_horeca_afspraak_rls_and_rpcs.sql'),
  'utf8',
);

describe('Supabase RLS & aal2 contract checks (static migration verification)', () => {
  it('enables and forces RLS on every table created in Phase 01', () => {
    const tables = [...schemaSql.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)].map((m) => m[1]!);
    expect(tables.length).toBeGreaterThanOrEqual(14);

    for (const table of tables) {
      expect(rlsSql, `Missing ENABLE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
      expect(rlsSql, `Missing FORCE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`,
      );
    }
  });

  it('enforces aal2 inside all sensitive owner RPCs', () => {
    const sensitiveRpcs = [
      'get_venue_customers',
      'get_venue_customer_card',
      'export_venue_customers_csv',
      'manage_venue_staff',
    ];
    for (const fnName of sensitiveRpcs) {
      const idx = rlsSql.indexOf(`FUNCTION public.${fnName}`);
      expect(idx, `Missing RPC ${fnName}`).toBeGreaterThan(-1);
      const body = rlsSql.slice(idx, idx + 900);
      expect(body, `${fnName} must enforce is_venue_owner_aal2`).toContain('is_venue_owner_aal2');
    }
  });

  it('requires verified auth.uid() in follow_venue (never logs in by email)', () => {
    const idx = rlsSql.indexOf('FUNCTION public.follow_venue');
    expect(idx).toBeGreaterThan(-1);
    const body = rlsSql.slice(idx, idx + 700);
    expect(body).toContain('auth.uid()');
    expect(body).not.toContain('devMagicToken');
  });

  it('enables and forces RLS on every table created in Phase 02 and restricts PII to platform admin (aal2)', () => {
    const tables = [...phase02SchemaSql.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)].map((m) => m[1]!);
    expect(tables.sort()).toEqual([
      'business_types',
      'categories',
      'category_waitlist',
      'venue_suggestions',
    ]);

    for (const table of tables) {
      expect(phase02RlsSql, `Missing ENABLE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
      expect(phase02RlsSql, `Missing FORCE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`,
      );
    }

    expect(phase02RlsSql).toContain('CREATE POLICY category_waitlist_select_admin');
    expect(phase02RlsSql).toContain('CREATE POLICY venue_suggestions_select_admin');
    expect(phase02SeedSql).toContain('trg_venues_guard_category');
  });

  it('enforces aal2 platform admin, attention_verified gate, rate limits, and excluded-category refusal in Phase 02 RPCs', () => {
    const adminRpcs = [
      'admin_update_category',
      'admin_waitlist_summary',
      'admin_list_waitlist',
      'admin_list_suggestions',
    ];
    for (const fnName of adminRpcs) {
      const idx = phase02RlsSql.indexOf(`FUNCTION public.${fnName}`);
      expect(idx, `Missing RPC ${fnName}`).toBeGreaterThan(-1);
      const body = phase02RlsSql.slice(idx, idx + 1200);
      expect(body, `${fnName} must enforce is_platform_admin`).toContain('is_platform_admin');
    }

    const updateIdx = phase02RlsSql.indexOf('FUNCTION public.admin_update_category');
    const updateBody = phase02RlsSql.slice(updateIdx, updateIdx + 1800);
    expect(updateBody).toContain('p_attention_verified');

    const waitlistIdx = phase02RlsSql.indexOf('FUNCTION public.join_category_waitlist');
    const waitlistBody = phase02RlsSql.slice(waitlistIdx, waitlistIdx + 2400);
    expect(waitlistBody).toContain("v_cat.status = 'excluded'");
    expect(waitlistBody).toContain('hit_rate_limit');

    const onboardIdx = phase02RlsSql.indexOf('FUNCTION public.create_venue_onboarding');
    const onboardBody = phase02RlsSql.slice(onboardIdx, onboardIdx + 1200);
    expect(onboardBody).toContain("v_cat.status <> 'live'");
    expect(onboardBody).toContain('auth.uid()');
  });

  it('enables and forces RLS on all 7 Phase 03 tables and enforces staff/resource overlap, available_slots(), and nl/en status-change notifications', () => {
    const tables = [...phase03SchemaSql.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)].map((m) => m[1]!);
    expect(tables.sort()).toEqual([
      'closures',
      'customer_addresses',
      'opening_hours',
      'resources',
      'services',
      'staff_absences',
      'staff_availability',
    ]);

    for (const table of tables) {
      expect(phase03RlsSql, `Missing ENABLE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
      expect(phase03RlsSql, `Missing FORCE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`,
      );
    }

    // Transactional overlap + GiST exclusion constraints
    expect(phase03SchemaSql).toContain('CREATE EXTENSION IF NOT EXISTS btree_gist;');
    expect(phase03SchemaSql).toContain('excl_bookings_staff_overlap');
    expect(phase03SchemaSql).toContain('excl_bookings_resource_overlap');
    expect(phase03SchemaSql).toContain('pg_advisory_xact_lock');
    expect(phase03SchemaSql).toContain('trg_bookings_guard_and_overlap');

    // Availability engine + status-change notification trigger (nl/en)
    expect(phase03EngineSql).toContain('FUNCTION public.available_slots(');
    expect(phase03EngineSql).toContain('FUNCTION public.available_slots_at(');
    expect(phase03EngineSql).toContain('FUNCTION public.render_booking_notification(');
    expect(phase03EngineSql).toContain('CREATE TRIGGER trg_bookings_status_notify');
    expect(phase03EngineSql).toContain('booking.cancelled_by_customer');
    expect(phase03EngineSql).toContain('Confirmed: %s, %s at %s');
    expect(phase03EngineSql).toContain('Bevestigd: %s, %s om %s');

    // Private staff schedule & customer address RLS guards
    expect(phase03RlsSql).toContain('CREATE POLICY staff_absences_select_staff');
    expect(phase03RlsSql).toContain('CREATE POLICY customer_addresses_select_own');
    expect(phase03RlsSql).toContain('FUNCTION public.is_venue_editor');
  });

  it('enables and forces RLS on all 10 Phase 04 tables and enforces §5.0/§5.1/§5.2/§9 rules', () => {
    const tables = [...phase04SchemaSql.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)].map(
      (m) => m[1]!,
    );
    expect(tables.sort()).toEqual([
      'booking_waitlist',
      'bundle_items',
      'bundles',
      'customer_series',
      'order_items',
      'orders',
      'product_variants',
      'products',
      'venue_portfolio_items',
      'venue_settings',
    ]);

    for (const table of tables) {
      expect(phase04RlsSql, `Missing ENABLE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
      expect(phase04RlsSql, `Missing FORCE ROW LEVEL SECURITY on ${table}`).toContain(
        `ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`,
      );
    }

    // Storage bucket RLS for venue-media
    expect(phase04SchemaSql).toContain("'venue-media'");
    expect(phase04RlsSql).toContain('CREATE POLICY venue_media_insert_editor');

    // §5.0, §5.1, §5.2 & §9 server-side enforcement
    expect(phase04EngineSql).toContain('FUNCTION public.day_slots_with_status(');
    expect(phase04EngineSql).toContain('FUNCTION public.available_days_summary(');
    expect(phase04EngineSql).toContain('FUNCTION public.first_available_slot(');
    expect(phase04EngineSql).toContain('FUNCTION public.available_pickup_slots(');
    expect(phase04EngineSql).toContain('FUNCTION public.reschedule_booking(');
    expect(phase04EngineSql).toContain('OUTSIDE_GRID');
    expect(phase04EngineSql).toContain('RETURNING_ONLY');
    expect(phase04EngineSql).toContain('NO_SHOW_LIMIT');
    expect(phase04EngineSql).toContain('SERIES_EXHAUSTED');
    expect(phase04EngineSql).toContain('booking.reminder_24h');
    expect(phase04EngineSql).toContain('CREATE TRIGGER trg_orders_status_notify');

    // Alcohol age confirmation in create_order + safe bookable staff RPC
    expect(phase04RlsSql).toContain('FUNCTION public.create_order(');
    expect(phase04RlsSql).toContain('AGE_CONFIRMATION_REQUIRED');
    expect(phase04RlsSql).toContain('FUNCTION public.get_venue_bookable_staff(');
    expect(phase04RlsSql).toContain('FUNCTION public.get_venue_bookings_with_meta(');
    expect(phase04RlsSql).toContain('FUNCTION public.save_venue_booking_settings(');

    // Phase 04b: venue_booking_windows RLS, audit_log trigger, booking_window_for & day_availability
    const phase04bSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612040012_booking_windows_and_month_view.sql'),
      'utf8',
    );
    expect(phase04bSql).toContain('ALTER TABLE public.venue_booking_windows ENABLE ROW LEVEL SECURITY;');
    expect(phase04bSql).toContain('ALTER TABLE public.venue_booking_windows FORCE ROW LEVEL SECURITY;');
    expect(phase04bSql).toContain('CREATE TRIGGER trg_venue_booking_windows_audit');
    expect(phase04bSql).toContain('FUNCTION public.booking_window_for(');
    expect(phase04bSql).toContain('FUNCTION public.day_availability(');
    expect(phase04bSql).toContain('OUTSIDE_BOOKING_WINDOW');
    expect(phase04bSql).toContain('RANGE_TOO_LARGE');

    // Booking fix 0019: fail-closed opening_hours check in create_booking() & reschedule_booking()
    const bookingHoursFixSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612080019_booking_require_opening_hours.sql'),
      'utf8',
    );
    expect(bookingHoursFixSql).toContain('CREATE OR REPLACE FUNCTION public.create_booking(');
    expect(bookingHoursFixSql).toContain('CREATE OR REPLACE FUNCTION public.reschedule_booking(');
    expect(bookingHoursFixSql).toContain('CLOSURE_DAY');
    expect(bookingHoursFixSql).toContain('OUTSIDE_HOURS');
    expect(bookingHoursFixSql).toContain('OUTSIDE_BOOKING_WINDOW');
    expect(bookingHoursFixSql).not.toContain('IF EXISTS (SELECT 1 FROM public.opening_hours');

    // Phase 03b: member_codes RLS + privacy-minimal staff resolve & stamp RPCs
    const phase03bSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612040013_qr_member_codes.sql'),
      'utf8',
    );
    expect(phase03bSql).toContain('ALTER TABLE public.member_codes ENABLE ROW LEVEL SECURITY;');
    expect(phase03bSql).toContain('ALTER TABLE public.member_codes FORCE ROW LEVEL SECURITY;');
    expect(phase03bSql).toContain('FUNCTION public.get_or_create_my_member_code(');
    expect(phase03bSql).toContain('FUNCTION public.resolve_member_code_for_staff(');
    expect(phase03bSql).toContain('FUNCTION public.scan_member_stamp(');
    expect(phase03bSql).toContain('OTHER_VENUE');

    // Phase 03c: venues.primo_code immutability, reserved_primo_codes, welcome_packs RLS & aal2 admin RPCs
    const phase03cSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612040014_primo_code_and_welcome_pack.sql'),
      'utf8',
    );
    expect(phase03cSql).toContain('ALTER TABLE public.reserved_primo_codes ENABLE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('ALTER TABLE public.reserved_primo_codes FORCE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('ALTER TABLE public.welcome_packs ENABLE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('ALTER TABLE public.welcome_packs FORCE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('ALTER TABLE public.primo_code_scans ENABLE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('ALTER TABLE public.primo_code_scans FORCE ROW LEVEL SECURITY;');
    expect(phase03cSql).toContain('PRIMO_CODE_IMMUTABLE');
    expect(phase03cSql).toContain('PRIMO_CODE_RESERVED');
    expect(phase03cSql).toContain('FUNCTION public.allocate_unique_primo_code(');
    expect(phase03cSql).toContain('FUNCTION public.resolve_primo_code(');
    expect(phase03cSql).toContain('FUNCTION public.admin_list_welcome_packs(');
    expect(phase03cSql).toContain('FUNCTION public.admin_update_welcome_pack(');

    // Phase 03d: venue_events append-only RLS, emit_venue_event, set_crowd & venue_public_state
    const phase03dSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612040015_wiring_events_and_public_state.sql'),
      'utf8',
    );
    expect(phase03dSql).toContain('ALTER TABLE public.venue_events ENABLE ROW LEVEL SECURITY;');
    expect(phase03dSql).toContain('ALTER TABLE public.venue_events FORCE ROW LEVEL SECURITY;');
    expect(phase03dSql).toContain('ALTER TABLE public.venue_live ENABLE ROW LEVEL SECURITY;');
    expect(phase03dSql).toContain('ALTER TABLE public.venue_live FORCE ROW LEVEL SECURITY;');
    expect(phase03dSql).toContain('REVOKE INSERT, UPDATE, DELETE ON public.venue_events FROM anon, authenticated;');
    expect(phase03dSql).toContain('FUNCTION public.emit_venue_event(');
    expect(phase03dSql).toContain('FUNCTION public.set_crowd(');
    expect(phase03dSql).toContain('FUNCTION public.venue_public_state(');

    // Phase 06b: order_codes + engagement_events RLS, SHA-256 token hash, idempotent claim & engine command
    const phase06bSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612120022_phase06b_bestelcode.sql'),
      'utf8',
    );
    expect(phase06bSql).toContain('ALTER TABLE public.order_codes ENABLE ROW LEVEL SECURITY;');
    expect(phase06bSql).toContain('ALTER TABLE public.order_codes FORCE ROW LEVEL SECURITY;');
    expect(phase06bSql).toContain(
      'REVOKE INSERT, UPDATE, DELETE ON public.order_codes FROM anon, authenticated;',
    );
    expect(phase06bSql).toContain('ALTER TABLE public.engagement_events ENABLE ROW LEVEL SECURITY;');
    expect(phase06bSql).toContain('ALTER TABLE public.engagement_events FORCE ROW LEVEL SECURITY;');
    expect(phase06bSql).toContain(
      'REVOKE INSERT, UPDATE, DELETE ON public.engagement_events FROM anon, authenticated;',
    );
    expect(phase06bSql).toContain("digest(v_token, 'sha256')");
    expect(phase06bSql).toContain('FUNCTION public.create_order_code(');
    expect(phase06bSql).toContain('FUNCTION public.lookup_order_code(');
    expect(phase06bSql).toContain('FUNCTION public.claim_order_code(');
    expect(phase06bSql).toContain('FUNCTION public.pause_venue_preorders(');
    expect(phase06bSql).toContain('FUNCTION public.available_preorder_slots(');
    expect(phase06bSql).toContain('PREORDER_PAUSED');
    expect(phase06bSql).toContain('PREORDER_SLOT_FULL');
    expect(phase06bSql).toContain('OTHER_VENUE');
    expect(phase06bSql).toContain('CODE_EXPIRED');
    expect(phase06bSql).toContain('CODE_ALREADY_USED');
    expect(phase06bSql).toContain("'idempotent', true");
    expect(phase06bSql).toContain("'order.completed'");

    // Admin venues list (0023): strict platform-admin + aal2 guard, revoked from anon/public
    const adminVenuesSql = fs.readFileSync(
      path.resolve('supabase/migrations/202612140023_admin_venues_list_and_new_venue_notify.sql'),
      'utf8',
    );
    expect(adminVenuesSql).toContain('ADD COLUMN IF NOT EXISTS pilot_status');
    expect(adminVenuesSql).toContain('DROP CONSTRAINT IF EXISTS chk_venues_pilot_status;');
    expect(adminVenuesSql).toContain('CREATE OR REPLACE FUNCTION public.admin_list_venues()');
    expect(adminVenuesSql).toContain('IF NOT public.is_platform_admin() THEN');
    expect(adminVenuesSql).toContain('PERFORM public.require_aal2();');
    expect(adminVenuesSql).toContain('REVOKE ALL ON FUNCTION public.admin_list_venues() FROM PUBLIC;');
    expect(adminVenuesSql).toContain('REVOKE ALL ON FUNCTION public.admin_list_venues() FROM anon;');

    // notify-new-venue Edge Function reads Resend key from env secret only (never hardcoded)
    const notifyFn = fs.readFileSync(
      path.resolve('supabase/functions/notify-new-venue/index.ts'),
      'utf8',
    );
    expect(notifyFn).toContain("Deno.env.get('RESEND_API_KEY')");
    expect(notifyFn).toContain('hallo@primoapp.org');
    expect(notifyFn).not.toMatch(/re_[A-Za-z0-9]{16,}/);
  });
});

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv);
if (liveUrl) {
  assertNotProductionSupabaseUrl(liveUrl, 'rls.test.ts');
}
const liveAnon =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const describeLiveAnon = liveUrl && liveAnon ? describe : describe.skip;
const describeLive = liveUrl && liveAnon && liveServiceRole ? describe : describe.skip;

describeLiveAnon('Live Supabase staging smoke & deny-by-default RLS (publishable key)', () => {
  const VENUE_A = '11111111-1111-4111-8111-111111111101';

  it(
    'verifies health() RPC, seeded demo venues, anon RLS isolation, and unauthenticated write refusal',
    async () => {
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // 1. health() RPC works on primo-staging (checks db_time & stale_jobs structure)
      const healthRes = await anon.rpc('health');
      expect(healthRes.error).toBeNull();
      expect(typeof healthRes.data?.ok).toBe('boolean');
      expect(healthRes.data).toHaveProperty('db_time');
      expect(Array.isArray(healthRes.data?.stale_jobs)).toBe(true);

      // 2. Seeded published demo venues are publicly readable
      const venuesRes = await anon
        .from('venues')
        .select('slug, is_demo')
        .in('slug', ['cafe-de-linde', 'salon-velours']);
      expect(venuesRes.error).toBeNull();
      expect(venuesRes.data?.length).toBe(2);

      // 3. Deny-by-default RLS hides private tables from anonymous callers
      const privateTables = [
        'bookings',
        'follows',
        'loyalty_cards',
        'audit_log',
        'notifications',
        'push_subscriptions',
      ];
      const tableResults = await Promise.all(
        privateTables.map((table) => anon.from(table).select('*').limit(5)),
      );
      privateTables.forEach((table, idx) => {
        expect(tableResults[idx]?.data ?? [], `anon must see 0 rows in ${table}`).toEqual([]);
      });

      // 4. Unauthenticated follow_venue & sensitive RPCs are refused
      const [anonFollow, anonCard] = await Promise.all([
        anon.rpc('follow_venue', { p_venue_id: VENUE_A }),
        anon.rpc('get_venue_customers', { p_venue_id: VENUE_A }),
      ]);
      expect(anonFollow.error).not.toBeNull();
      expect(anonCard.error).not.toBeNull();
    },
    20_000,
  );
});

async function signInTestUser(
  url: string,
  anonKey: string,
  email: string,
  password: string,
): Promise<SupabaseClient> {
  const client = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(`Test sign-in failed for ${email}: ${error.message}`);
  }
  return client;
}

describeLive('Live Supabase cross-tenant RLS, aal2 & deactivation tests (primo-staging)', () => {
  const VENUE_A = '11111111-1111-4111-8111-111111111101'; // cafe-de-linde
  const VENUE_B = '11111111-1111-4111-8111-111111111102'; // salon-velours

  const isolatedVenuesToClean: Array<{ id: string; primoCode: string | null }> = [];

  /**
   * Computes a deterministic future weekday (0=Sun..6=Sat, default 3=Wednesday)
   * in Europe/Brussels, at least `minDaysAhead` days from today so it is always
   * strictly in the future and inside the default 30-day booking window.
   */
  function nextBrusselsWeekday(targetDow = 3, minDaysAhead = 3): string {
    const todayYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Brussels',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const [y, m, d] = todayYmd.split('-').map(Number);
    for (let offset = minDaysAhead; offset < minDaysAhead + 14; offset += 1) {
      const candidate = new Date(Date.UTC(y!, m! - 1, d! + offset));
      if (candidate.getUTCDay() === targetDow) {
        return candidate.toISOString().slice(0, 10);
      }
    }
    throw new Error(`Could not find weekday ${targetDow}`);
  }

  /**
   * Creates an isolated, uniquely tagged published venue with deterministic
   * Mon-Sun opening_hours, venue_settings, and loyalty_program. Tracked for
   * guaranteed deletion in afterAll so live tests never depend on shared demo
   * rows or leave behind closures/absences/bookings.
   */
  async function createIsolatedTestVenue(
    admin: SupabaseClient,
    opts: {
      tag: string;
      businessType: 'horeca' | 'appointment';
      opens: string;
      closes: string;
      withDefaultTable?: boolean;
    },
  ): Promise<{ id: string; slug: string; primoCode: string | null }> {
    const slug = `test-${opts.tag.toLowerCase().replace(/[^a-z0-9-]/g, '-')}`;
    const ins = await admin
      .from('venues')
      .insert({
        slug,
        name: `Test ${opts.tag}`,
        business_type: opts.businessType,
        look_slug: opts.businessType === 'horeca' ? 'bistro' : 'salon',
        accent_color: opts.businessType === 'horeca' ? '#E07A5F' : '#A35D6A',
        timezone: 'Europe/Brussels',
        status: 'published',
        is_demo: true,
      })
      .select('id, slug, primo_code')
      .single();
    expect(ins.error, `Failed to create isolated test venue ${slug}`).toBeNull();
    const id = ins.data!.id as string;
    const primoCode = (ins.data!.primo_code as string | null) ?? null;
    isolatedVenuesToClean.push({ id, primoCode });

    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      venue_id: id,
      weekday,
      opens: opts.opens,
      closes: opts.closes,
    }));
    const hrIns = await admin.from('opening_hours').insert(hours);
    expect(hrIns.error, `Failed to seed opening_hours for ${slug}`).toBeNull();

    const setIns = await admin.from('venue_settings').upsert(
      {
        venue_id: id,
        booking:
          opts.businessType === 'horeca'
            ? {
                enabled_kinds: ['table', 'group'],
                booking_window_days: 30,
                lead_time_min: 0,
                free_cancel_hours: 24,
                auto_confirm: true,
                table_reservations_enabled: true,
                max_party_size: 8,
                slot_step_min: 30,
                order_collect_enabled: true,
                live_menu_enabled: true,
                age_confirm_enabled: true,
              }
            : {
                enabled_kinds: ['appointment'],
                booking_window_days: 30,
                lead_time_min: 0,
                free_cancel_hours: 24,
                auto_confirm: true,
                slot_step_min: 15,
                series_enabled: true,
                returning_customers_only: false,
              },
      },
      { onConflict: 'venue_id' },
    );
    expect(setIns.error, `Failed to seed venue_settings for ${slug}`).toBeNull();

    const lpIns = await admin.from('loyalty_programs').upsert(
      { venue_id: id, stamps_required: 10, reward_text: 'Test reward', active: true },
      { onConflict: 'venue_id' },
    );
    expect(lpIns.error).toBeNull();

    if (opts.withDefaultTable) {
      const tblIns = await admin.from('resources').insert({
        venue_id: id,
        kind: 'table',
        name: `Table ${opts.tag}`,
        capacity: 4,
        active: true,
        sort_order: 1,
      });
      expect(tblIns.error).toBeNull();
    }

    return { id, slug, primoCode };
  }

  async function deleteIsolatedTestVenue(
    admin: SupabaseClient,
    venue: { id: string; primoCode: string | null } | null,
  ): Promise<void> {
    if (!venue) return;
    // Delete trigger-emitting child tables before deleting the venue so AFTER DELETE
    // venue_events triggers never fire after the parent venues row is gone.
    const childTables = [
      'bookings',
      'orders',
      'products',
      'posts',
      'opening_hours',
      'venue_booking_windows',
      'closures',
      'staff_absences',
      'loyalty_cards',
      'customer_series',
      'bundles',
      'services',
      'resources',
      'follows',
      'loyalty_programs',
      'venue_staff',
      'venue_settings',
      'venue_live',
      'welcome_packs',
      'notifications',
      'audit_log',
      'venue_events',
    ];
    for (const tbl of childTables) {
      await admin.from(tbl).delete().eq('venue_id', venue.id);
    }
    const { error: delErr } = await admin.from('venues').delete().eq('id', venue.id);
    expect(delErr, `Failed to delete isolated test venue ${venue.id}`).toBeNull();
    if (venue.primoCode) {
      await admin.from('reserved_primo_codes').delete().eq('code', venue.primoCode.trim());
    }
    const idx = isolatedVenuesToClean.findIndex((v) => v.id === venue.id);
    if (idx !== -1) isolatedVenuesToClean.splice(idx, 1);
  }

  afterAll(async () => {
    if (isolatedVenuesToClean.length === 0) return;
    const admin = createClient(liveUrl!, liveServiceRole!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    for (const v of [...isolatedVenuesToClean]) {
      await deleteIsolatedTestVenue(admin, v);
    }
  });

  it(
    'enforces tenant isolation, aal2 on owner RPCs, unauthenticated join block, and immediate staff deactivation',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // 1. Health RPC check (DEPLOY.md §9)
      const healthRes = await anon.rpc('health');
      expect(healthRes.error).toBeNull();
      expect(healthRes.data).toHaveProperty('db_time');

      // Ensure seeded demo venues exist on staging
      const { data: venues } = await admin
        .from('venues')
        .select('id')
        .in('id', [VENUE_A, VENUE_B]);
      expect(venues?.length, 'Run supabase/seed.sql on primo-staging first').toBe(2);

      const stamp = Date.now();
      const pw = `PrimoTest!${stamp}`;
      const ownerAEmail = `rls-owner-a-${stamp}@example.test`;
      const staffBEmail = `rls-staff-b-${stamp}@example.test`;
      const customerEmail = `rls-cust-${stamp}@example.test`;

      const createdUserIds: string[] = [];
      let isoVenueA: { id: string; slug: string; primoCode: string | null } | null = null;
      let isoVenueB: { id: string; slug: string; primoCode: string | null } | null = null;
      let createdBookingBId: string | null = null;
      let createdBookingAId: string | null = null;
      let createdPostBId: string | null = null;

      try {
        isoVenueA = await createIsolatedTestVenue(admin, {
          tag: `rls-a-${stamp}`,
          businessType: 'horeca',
          opens: '10:00',
          closes: '23:00',
          withDefaultTable: true,
        });
        isoVenueB = await createIsolatedTestVenue(admin, {
          tag: `rls-b-${stamp}`,
          businessType: 'appointment',
          opens: '09:00',
          closes: '20:00',
        });

        // Create ephemeral test users via Admin API
        for (const email of [ownerAEmail, staffBEmail, customerEmail]) {
          const { data, error } = await admin.auth.admin.createUser({
            email,
            password: pw,
            email_confirm: true,
          });
          expect(error, `Failed to create test user ${email}`).toBeNull();
          createdUserIds.push(data.user!.id);
        }

        const [ownerAId, staffBId, customerId] = createdUserIds as [string, string, string];

        // Assign Owner A to isoVenueA, Staff B to isoVenueB
        const { error: staffInsertErr } = await admin.from('venue_staff').insert([
          { venue_id: isoVenueA.id, user_id: ownerAId, role: 'owner', display_name: 'Owner A', active: true },
          { venue_id: isoVenueB.id, user_id: staffBId, role: 'staff', display_name: 'Staff B', active: true },
        ]);
        expect(staffInsertErr).toBeNull();

        const ownerA = await signInTestUser(liveUrl!, liveAnon!, ownerAEmail, pw);
        const staffB = await signInTestUser(liveUrl!, liveAnon!, staffBEmail, pw);
        const customer = await signInTestUser(liveUrl!, liveAnon!, customerEmail, pw);

        // 2. Unauthenticated join is refused (joining with someone else's email never authenticates)
        const anonFollow = await anon.rpc('follow_venue', { p_venue_id: isoVenueA.id });
        expect(anonFollow.error).not.toBeNull();

        // 3. Customer follows both venues, books at both
        const fA = await customer.rpc('follow_venue', { p_venue_id: isoVenueA.id });
        expect(fA.error).toBeNull();
        const fB = await customer.rpc('follow_venue', { p_venue_id: isoVenueB.id });
        expect(fB.error).toBeNull();

        // Deterministic Brussels Wednesday daytime slot (14:00-15:00 local)
        const futureDay = nextBrusselsWeekday(3, 3);
        const startIso = `${futureDay}T13:00:00.000Z`;
        const endIso = `${futureDay}T14:00:00.000Z`;

        const bA = await customer.rpc('create_booking', {
          p_venue_id: isoVenueA.id,
          p_kind: 'table',
          p_start_at: startIso,
          p_end_at: endIso,
          p_party_size: 2,
        });
        expect(bA.error).toBeNull();
        createdBookingAId = (bA.data as { id: string }).id;

        const bB = await customer.rpc('create_booking', {
          p_venue_id: isoVenueB.id,
          p_kind: 'appointment',
          p_start_at: startIso,
          p_end_at: endIso,
          p_party_size: 1,
          p_service_name: 'RLS Test Cut',
        });
        expect(bB.error).toBeNull();
        createdBookingBId = (bB.data as { id: string }).id;

        // Staff B creates a post in Venue B
        const pB = await staffB.rpc('create_post', {
          p_venue_id: isoVenueB.id,
          p_type: 'update',
          p_title: `Venue B Post ${stamp}`,
          p_body: 'Private tenant write test',
        });
        expect(pB.error).toBeNull();
        createdPostBId = (pB.data as { id: string }).id;

        // 4. Cross-tenant isolation: Owner A MUST NOT read Venue B bookings, follows, or loyalty cards
        const crossBookings = await ownerA.from('bookings').select('id').eq('venue_id', isoVenueB.id);
        expect(crossBookings.error).toBeNull();
        expect(crossBookings.data).toEqual([]);

        const crossFollows = await ownerA.from('follows').select('customer_id').eq('venue_id', isoVenueB.id);
        expect(crossFollows.error).toBeNull();
        expect(crossFollows.data).toEqual([]);

        const crossCards = await ownerA.from('loyalty_cards').select('id').eq('venue_id', isoVenueB.id);
        expect(crossCards.error).toBeNull();
        expect(crossCards.data).toEqual([]);

        // Owner A MUST NOT write to Venue B (posts, stamps, booking status)
        const crossPost = await ownerA.rpc('create_post', {
          p_venue_id: isoVenueB.id,
          p_type: 'update',
          p_title: 'Unauthorized',
          p_body: 'Should fail',
        });
        expect(crossPost.error).not.toBeNull();

        const crossStamp = await ownerA.rpc('give_stamp', {
          p_venue_id: isoVenueB.id,
          p_customer_id: customerId,
        });
        expect(crossStamp.error).not.toBeNull();

        const crossStatus = await ownerA.rpc('update_booking_status', {
          p_booking_id: createdBookingBId,
          p_status: 'confirmed',
        });
        expect(crossStatus.error).not.toBeNull();

        // Owner A CAN read Venue A bookings and give stamps in Venue A
        const ownBookings = await ownerA.from('bookings').select('id').eq('venue_id', isoVenueA.id);
        expect(ownBookings.error).toBeNull();
        expect(ownBookings.data?.some((r) => r.id === createdBookingAId)).toBe(true);

        const ownStamp = await ownerA.rpc('give_stamp', {
          p_venue_id: isoVenueA.id,
          p_customer_id: customerId,
        });
        expect(ownStamp.error).toBeNull();

        // 5. aal2 enforcement (§3.8): Owner A at aal1 MUST be refused by customer card, CSV export & staff RPCs
        const aal1Customers = await ownerA.rpc('get_venue_customers', { p_venue_id: isoVenueA.id });
        expect(aal1Customers.error).not.toBeNull();

        const aal1Card = await ownerA.rpc('get_venue_customer_card', {
          p_venue_id: isoVenueA.id,
          p_customer_id: customerId,
        });
        expect(aal1Card.error).not.toBeNull();

        const aal1Export = await ownerA.rpc('export_venue_customers_csv', { p_venue_id: isoVenueA.id });
        expect(aal1Export.error).not.toBeNull();

        const aal1Staff = await ownerA.rpc('manage_venue_staff', {
          p_venue_id: isoVenueA.id,
          p_user_id: staffBId,
          p_role: 'staff',
          p_active: true,
        });
        expect(aal1Staff.error).not.toBeNull();

        // 6. Immediate staff deactivation (§3.8): setting active = false blocks the very next request
        const { error: deactErr } = await admin
          .from('venue_staff')
          .update({ active: false })
          .eq('venue_id', isoVenueB.id)
          .eq('user_id', staffBId);
        expect(deactErr).toBeNull();

        const afterDeactRead = await staffB.from('bookings').select('id').eq('venue_id', isoVenueB.id);
        expect(afterDeactRead.error).toBeNull();
        expect(afterDeactRead.data).toEqual([]);

        const afterDeactWrite = await staffB.rpc('create_post', {
          p_venue_id: isoVenueB.id,
          p_type: 'update',
          p_title: 'Should fail after deactivation',
          p_body: 'Blocked immediately',
        });
        expect(afterDeactWrite.error).not.toBeNull();
      } finally {
        if (createdPostBId) await admin.from('posts').delete().eq('id', createdPostBId);
        if (createdBookingAId) await admin.from('bookings').delete().eq('id', createdBookingAId);
        if (createdBookingBId) await admin.from('bookings').delete().eq('id', createdBookingBId);
        await deleteIsolatedTestVenue(admin, isoVenueA);
        await deleteIsolatedTestVenue(admin, isoVenueB);
        for (const uid of createdUserIds) {
          await admin.from('follows').delete().eq('customer_id', uid);
          await admin.from('loyalty_cards').delete().eq('customer_id', uid);
          await admin.from('venue_staff').delete().eq('user_id', uid);
          await admin.from('notifications').delete().eq('recipient_user_id', uid);
          await admin.from('audit_log').delete().eq('actor', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 02 live DB verification: all CSV categories, migrated venues FK, non-empty filter, Sauna waitlist, excluded refusal & PII RLS',
    async () => {
      const expectedCategoryCount = loadCategoriesFromCsv().length;
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const runId = Date.now().toString(36);
      const testEmail = `phase02-waitlist-${runId}@example.invalid`;
      let createdWaitlistId: string | null = null;
      let createdTipId: string | null = null;

      try {
        // 1. All 6 business_types and all CSV categories seeded
        const btRes = await anon.from('business_types').select('slug');
        expect(btRes.error).toBeNull();
        expect(btRes.data?.length).toBe(6);

        const page1 = await anon.from('categories').select('id, slug, status').order('sort_order').range(0, 99);
        const page2 = await anon.from('categories').select('id, slug, status').order('sort_order').range(100, 199);
        expect(page1.error).toBeNull();
        expect(page2.error).toBeNull();
        const allCats = [...(page1.data ?? []), ...(page2.data ?? [])];
        expect(allCats.length).toBe(expectedCategoryCount);

        const sauna = allCats.find((c) => c.slug === 'sauna');
        const excluded = allCats.find((c) => c.slug === 'erotische-diensten-escort');
        const cafe = allCats.find((c) => c.slug === 'cafe');
        const kapper = allCats.find((c) => c.slug === 'kapper');
        expect(sauna?.status).toBe('coming_soon');
        expect(excluded?.status).toBe('excluded');

        // 2. Demo venues migrated to UUID category_id FK
        const demoVenues = await anon
          .from('venues')
          .select('slug, category_id')
          .in('slug', ['cafe-de-linde', 'salon-velours']);
        expect(demoVenues.error).toBeNull();
        expect(demoVenues.data?.find((v) => v.slug === 'cafe-de-linde')?.category_id).toBe(cafe?.id);
        expect(demoVenues.data?.find((v) => v.slug === 'salon-velours')?.category_id).toBe(kapper?.id);

        // 3. Landing filter RPC hides empty categories
        const countsRes = await anon.rpc('get_published_category_counts');
        expect(countsRes.error).toBeNull();
        const countSlugs = (countsRes.data as Array<{ slug: string }>).map((r) => r.slug);
        expect(countSlugs).toContain('cafe');
        expect(countSlugs).toContain('kapper');
        expect(countSlugs).not.toContain('sauna');

        // 4. Signing up as Sauna stores a category_waitlist row; excluded category is refused
        const wlOk = await anon.rpc('join_category_waitlist', {
          p_category_id: sauna!.id,
          p_business_name: 'Test Sauna Live',
          p_contact_name: 'Test Contact',
          p_email: testEmail,
          p_city: 'Turnhout',
          p_is_starter: false,
        });
        expect(wlOk.error).toBeNull();
        createdWaitlistId = (wlOk.data as { id: string }).id;
        expect(createdWaitlistId).toBeTruthy();

        const wlExcluded = await anon.rpc('join_category_waitlist', {
          p_category_id: excluded!.id,
          p_business_name: 'Refused Biz',
          p_contact_name: 'Test Contact',
          p_email: testEmail,
          p_city: 'Turnhout',
          p_is_starter: false,
        });
        expect(wlExcluded.error).not.toBeNull();

        // 5. Tip een zaak RPC is gated behind Turnstile (service_role only; direct anon call refused)
        const tipAnonRefused = await anon.rpc('submit_venue_suggestion', {
          p_business_name: 'Test Tip Bakker',
          p_category_id: cafe!.id,
          p_city: 'Turnhout',
          p_suggested_by_email: testEmail,
        });
        expect(tipAnonRefused.error).not.toBeNull();

        const tipOk = await admin.rpc('submit_venue_suggestion', {
          p_business_name: 'Test Tip Bakker',
          p_category_id: cafe!.id,
          p_city: 'Turnhout',
          p_suggested_by_email: testEmail,
        });
        expect(tipOk.error).toBeNull();
        createdTipId = (tipOk.data as { id: string }).id;

        // 6. Anon CANNOT read category_waitlist or venue_suggestions (PII protected by RLS)
        const anonWlRead = await anon.from('category_waitlist').select('id');
        expect(anonWlRead.error).toBeNull();
        expect(anonWlRead.data).toEqual([]);

        const anonTipRead = await anon.from('venue_suggestions').select('id');
        expect(anonTipRead.error).toBeNull();
        expect(anonTipRead.data).toEqual([]);

        // 7. Anon CANNOT call admin RPCs
        const anonAdminSum = await anon.rpc('admin_waitlist_summary');
        expect(anonAdminSum.error).not.toBeNull();
      } finally {
        if (createdWaitlistId) await admin.from('category_waitlist').delete().eq('id', createdWaitlistId);
        if (createdTipId) await admin.from('venue_suggestions').delete().eq('id', createdTipId);
        await admin.from('rate_counters').delete().like('key', `%${testEmail}%`);
      }
    },
    30_000,
  );

  it(
    'Phase 03 live DB verification: available_slots(), closures, staff absence, buffer, double booking & nl/en status notification trigger',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const stamp = Date.now();
      const pw = `PrimoP3!${stamp}`;
      const custEmail = `p3-cust-${stamp}@example.test`;
      const staffEmail = `p3-staff-${stamp}@example.test`;
      // Deterministic future Wednesday (Europe/Brussels) inside the default 30-day booking window
      const testDate = nextBrusselsWeekday(3, 3);
      const pastDate = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString().slice(0, 10);

      const createdUserIds: string[] = [];
      let isoVenue: { id: string; slug: string; primoCode: string | null } | null = null;
      let createdServiceId: string | null = null;
      let createdResourceId: string | null = null;
      let createdClosureId: string | null = null;
      let createdAbsenceId: string | null = null;
      let createdBookingId: string | null = null;

      try {
        isoVenue = await createIsolatedTestVenue(admin, {
          tag: `p3-${stamp}`,
          businessType: 'appointment',
          opens: '09:00',
          closes: '20:00',
        });

        for (const email of [custEmail, staffEmail]) {
          const { data, error } = await admin.auth.admin.createUser({
            email,
            password: pw,
            email_confirm: true,
          });
          expect(error).toBeNull();
          createdUserIds.push(data.user!.id);
        }
        const [custId, staffId] = createdUserIds as [string, string];

        await admin.from('profiles').update({ locale: 'en', display_name: 'Phase3 Tester' }).eq('id', custId);
        await admin.from('venue_staff').insert({
          venue_id: isoVenue.id,
          user_id: staffId,
          role: 'staff',
          display_name: 'P3 Stylist',
          active: true,
        });

        const customer = await signInTestUser(liveUrl!, liveAnon!, custEmail, pw);

        // 1. Anon cannot read private staff_absences or customer_addresses
        const [anonAbs, anonAddr] = await Promise.all([
          anon.from('staff_absences').select('id'),
          anon.from('customer_addresses').select('id'),
        ]);
        expect(anonAbs.data).toEqual([]);
        expect(anonAddr.data).toEqual([]);

        // 2. Create dedicated test chair + 30m/15m-buffer service pinned to staffId
        const resIns = await admin
          .from('resources')
          .insert({
            venue_id: isoVenue.id,
            kind: 'cabin',
            name: `P3 Cabin ${stamp}`,
            capacity: 1,
            active: true,
          })
          .select('id')
          .single();
        expect(resIns.error).toBeNull();
        createdResourceId = resIns.data!.id;

        const svcIns = await admin
          .from('services')
          .insert({
            venue_id: isoVenue.id,
            name: `P3 Treatment ${stamp}`,
            duration_min: 30,
            buffer_min: 15,
            price_cents: 4500,
            staff_ids: [staffId],
            resource_type: 'cabin',
            active: true,
          })
          .select('id')
          .single();
        expect(svcIns.error).toBeNull();
        createdServiceId = svcIns.data!.id;

        // 3. Past date returns 0 slots
        const pastSlots = await anon.rpc('available_slots', {
          p_venue_id: isoVenue.id,
          p_service_id: createdServiceId,
          p_date_from: pastDate,
          p_date_to: pastDate,
        });
        expect(pastSlots.error).toBeNull();
        expect(pastSlots.data).toEqual([]);

        // 4. Deterministic future Wednesday returns slots; booking at 03:00 (outside hours) is rejected
        const openSlots = await anon.rpc('available_slots', {
          p_venue_id: isoVenue.id,
          p_service_id: createdServiceId,
          p_date_from: testDate,
          p_date_to: testDate,
        });
        expect(openSlots.error).toBeNull();
        const firstSlot = (openSlots.data as Array<{ slot_start: string; slot_end: string }>)[0]!;
        expect(firstSlot).toBeTruthy();

        const outsideHours = await customer.rpc('create_booking', {
          p_venue_id: isoVenue.id,
          p_kind: 'appointment',
          p_start_at: `${testDate}T02:00:00.000Z`,
          p_service_id: createdServiceId,
          p_staff_id: staffId,
          p_resource_id: createdResourceId,
        });
        expect(outsideHours.error).not.toBeNull();

        // 5. Create valid booking -> queues English confirmation via trigger, blocks buffer & double booking
        const okBooking = await customer.rpc('create_booking', {
          p_venue_id: isoVenue.id,
          p_kind: 'appointment',
          p_start_at: firstSlot.slot_start,
          p_service_id: createdServiceId,
          p_staff_id: staffId,
          p_resource_id: createdResourceId,
        });
        expect(okBooking.error).toBeNull();
        createdBookingId = (okBooking.data as { id: string }).id;

        // Double booking same slot OR overlapping the 15-min buffer is rejected
        const doubleBook = await customer.rpc('create_booking', {
          p_venue_id: isoVenue.id,
          p_kind: 'appointment',
          p_start_at: firstSlot.slot_end, // falls inside the 15-min buffer!
          p_service_id: createdServiceId,
          p_staff_id: staffId,
          p_resource_id: createdResourceId,
        });
        expect(doubleBook.error).not.toBeNull();

        // Trigger queued localized English notification for customer
        const notifs = await admin
          .from('notifications')
          .select('template, payload, channel')
          .eq('recipient_user_id', custId);
        expect(notifs.data?.some((n) => n.template === 'booking.confirmed' && n.payload?.locale === 'en')).toBe(
          true,
        );

        // 6. Staff absence blocks slots for that window
        const absIns = await admin
          .from('staff_absences')
          .insert({
            venue_id: isoVenue.id,
            staff_id: staffId,
            start_at: `${testDate}T00:00:00.000Z`,
            end_at: `${testDate}T23:59:59.000Z`,
            reason: `Test absence ${stamp}`,
          })
          .select('id')
          .single();
        createdAbsenceId = absIns.data!.id;

        const absentSlots = await anon.rpc('available_slots', {
          p_venue_id: isoVenue.id,
          p_service_id: createdServiceId,
          p_date_from: testDate,
          p_date_to: testDate,
        });
        expect(absentSlots.data).toEqual([]);
        await admin.from('staff_absences').delete().eq('id', createdAbsenceId);
        createdAbsenceId = null;

        // 7. Venue closure blocks entire day
        const clsIns = await admin
          .from('closures')
          .insert({
            venue_id: isoVenue.id,
            date_from: testDate,
            date_to: testDate,
            reason: `Test closure ${stamp}`,
          })
          .select('id')
          .single();
        createdClosureId = clsIns.data!.id;

        const closedSlots = await anon.rpc('available_slots', {
          p_venue_id: isoVenue.id,
          p_service_id: createdServiceId,
          p_date_from: testDate,
          p_date_to: testDate,
        });
        expect(closedSlots.data).toEqual([]);
      } finally {
        if (createdBookingId) await admin.from('bookings').delete().eq('id', createdBookingId);
        if (createdClosureId) await admin.from('closures').delete().eq('id', createdClosureId);
        if (createdAbsenceId) await admin.from('staff_absences').delete().eq('id', createdAbsenceId);
        if (createdServiceId) await admin.from('services').delete().eq('id', createdServiceId);
        if (createdResourceId) await admin.from('resources').delete().eq('id', createdResourceId);
        await deleteIsolatedTestVenue(admin, isoVenue);
        for (const uid of createdUserIds) {
          await admin.from('venue_staff').delete().eq('user_id', uid);
          await admin.from('notifications').delete().eq('recipient_user_id', uid);
          await admin.from('audit_log').delete().eq('actor', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 04 live DB verification (§5.1 & §5.2 acceptance): 03:00 reject, table overlap, 18+ alcohol gate, series decrement/restore, returning-only & atomic reschedule',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Skip gracefully if Phase 04 migrations (0009-0011) have not yet been applied to staging
      const probe = await admin.from('venue_settings').select('venue_id').limit(1);
      if (probe.error) {
        throw new Error(
          `Phase 04 migrations (0009-0011) not yet applied on staging: ${probe.error.message}`,
        );
      }

      const stamp = Date.now();
      const pw = `PrimoP4!${stamp}`;
      const cust1Email = `p4-cust1-${stamp}@example.test`;
      const cust2Email = `p4-cust2-${stamp}@example.test`;
      const createdUserIds: string[] = [];
      let isoHoreca: { id: string; slug: string; primoCode: string | null } | null = null;
      let isoSalon: { id: string; slug: string; primoCode: string | null } | null = null;
      let createdProductId: string | null = null;
      let createdTableId: string | null = null;
      let createdServiceId: string | null = null;
      let createdBundleId: string | null = null;
      let createdSeriesId: string | null = null;
      const createdBookingIds: string[] = [];
      const createdOrderIds: string[] = [];

      // Deterministic future Wednesday (Europe/Brussels) inside the default 30-day booking window
      const testDate = nextBrusselsWeekday(3, 3);

      try {
        isoHoreca = await createIsolatedTestVenue(admin, {
          tag: `p4-h-${stamp}`,
          businessType: 'horeca',
          opens: '10:00',
          closes: '23:00',
        });
        isoSalon = await createIsolatedTestVenue(admin, {
          tag: `p4-s-${stamp}`,
          businessType: 'appointment',
          opens: '09:00',
          closes: '20:00',
        });

        for (const email of [cust1Email, cust2Email]) {
          const { data, error } = await admin.auth.admin.createUser({
            email,
            password: pw,
            email_confirm: true,
            user_metadata: { display_name: email.split('@')[0], locale: 'nl-BE' },
          });
          expect(error).toBeNull();
          createdUserIds.push(data.user!.id);
        }
        const [cust1Id] = createdUserIds as [string, string];
        const cust1 = await signInTestUser(liveUrl!, liveAnon!, cust1Email, pw);
        const cust2 = await signInTestUser(liveUrl!, liveAnon!, cust2Email, pw);

        // 1. §5.1 Horeca: booking at 03:00 rejected (OUTSIDE_HOURS)
        const at3am = await cust1.rpc('create_booking', {
          p_venue_id: isoHoreca.id,
          p_kind: 'table',
          p_start_at: `${testDate}T02:00:00.000Z`,
          p_party_size: 2,
        });
        if (at3am.data?.id) createdBookingIds.push(at3am.data.id);
        expect(at3am.error).not.toBeNull();
        expect(at3am.error?.message).toContain('OUTSIDE_HOURS');

        // 2. §5.1 Horeca: two overlapping bookings for a dedicated 4-seat table -> second rejected
        const tblIns = await admin
          .from('resources')
          .insert({
            venue_id: isoHoreca.id,
            kind: 'table',
            name: `P4 4-seat ${stamp}`,
            capacity: 4,
            active: true,
          })
          .select('id')
          .single();
        expect(tblIns.error).toBeNull();
        createdTableId = tblIns.data!.id;

        const firstTableBk = await cust1.rpc('create_booking', {
          p_venue_id: isoHoreca.id,
          p_kind: 'table',
          p_start_at: `${testDate}T17:00:00.000Z`,
          p_end_at: `${testDate}T19:00:00.000Z`,
          p_party_size: 4,
          p_resource_id: createdTableId,
          p_customer_name: 'Lotte P4',
        });
        expect(firstTableBk.error).toBeNull();
        createdBookingIds.push(firstTableBk.data.id);

        const secondTableBk = await cust2.rpc('create_booking', {
          p_venue_id: isoHoreca.id,
          p_kind: 'table',
          p_start_at: `${testDate}T17:30:00.000Z`,
          p_end_at: `${testDate}T19:30:00.000Z`,
          p_party_size: 4,
          p_resource_id: createdTableId,
        });
        expect(secondTableBk.error).not.toBeNull();

        // 3. §5.0 atomic reschedule never leaves two bookings
        const moved = await cust1.rpc('reschedule_booking', {
          p_booking_id: firstTableBk.data.id,
          p_new_start_at: `${testDate}T19:00:00.000Z`,
          p_new_end_at: `${testDate}T21:00:00.000Z`,
          p_resource_id: createdTableId,
        });
        expect(moved.error).toBeNull();
        expect(moved.data.id).toBe(firstTableBk.data.id);

        // 4. §5.1 + §9 Alcohol order without age confirmation rejected; with confirmation succeeds
        const prodIns = await admin
          .from('products')
          .insert({
            venue_id: isoHoreca.id,
            name: `P4 Cocktail ${stamp}`,
            category: 'Cocktails',
            base_price_cents: 1150,
            age_restricted: '18',
            active: true,
          })
          .select('id')
          .single();
        expect(prodIns.error).toBeNull();
        createdProductId = prodIns.data!.id;

        const noAge = await cust1.rpc('create_order', {
          p_venue_id: isoHoreca.id,
          p_items: [{ product_id: createdProductId, quantity: 1 }],
          p_age_confirmed: false,
        });
        expect(noAge.error).not.toBeNull();
        expect(noAge.error?.message).toContain('AGE_CONFIRMATION_REQUIRED');

        const withAge = await cust1.rpc('create_order', {
          p_venue_id: isoHoreca.id,
          p_items: [{ product_id: createdProductId, quantity: 1 }],
          p_age_confirmed: true,
        });
        expect(withAge.error).toBeNull();
        expect(withAge.data.requires_age).toBe('18');
        expect(withAge.data.total_cents).toBe(1150);
        createdOrderIds.push(withAge.data.id);

        // 5. §5.2 Afspraak: non-existent service rejected (SERVICE_NOT_FOUND)
        const fakeSvc = await cust1.rpc('create_booking', {
          p_venue_id: isoSalon.id,
          p_kind: 'appointment',
          p_start_at: `${testDate}T10:00:00.000Z`,
          p_service_id: '99999999-9999-4999-8999-999999999999',
        });
        expect(fakeSvc.error).not.toBeNull();
        expect(fakeSvc.error?.message).toContain('SERVICE_NOT_FOUND');

        // 6. §5.2 Afspraak: series decrements remaining_sessions and restores +1 on cancel
        const svcIns = await admin
          .from('services')
          .insert({
            venue_id: isoSalon.id,
            name: `P4 Series Cut ${stamp}`,
            duration_min: 30,
            buffer_min: 10,
            price_cents: 3500,
            active: true,
          })
          .select('id')
          .single();
        expect(svcIns.error).toBeNull();
        createdServiceId = svcIns.data!.id;

        const bunIns = await admin
          .from('bundles')
          .insert({
            venue_id: isoSalon.id,
            name: `P4 5-pack ${stamp}`,
            price_cents: 15000,
            active: true,
          })
          .select('id')
          .single();
        createdBundleId = bunIns.data!.id;

        const serIns = await admin
          .from('customer_series')
          .insert({
            venue_id: isoSalon.id,
            customer_id: cust1Id,
            bundle_id: createdBundleId,
            service_id: createdServiceId,
            total_sessions: 5,
            remaining_sessions: 5,
            status: 'active',
          })
          .select('id')
          .single();
        createdSeriesId = serIns.data!.id;

        const serBk = await cust1.rpc('create_booking', {
          p_venue_id: isoSalon.id,
          p_kind: 'appointment',
          p_start_at: `${testDate}T10:00:00.000Z`,
          p_service_id: createdServiceId,
          p_series_id: createdSeriesId,
        });
        expect(serBk.error).toBeNull();
        createdBookingIds.push(serBk.data.id);

        const afterBook = await admin
          .from('customer_series')
          .select('remaining_sessions')
          .eq('id', createdSeriesId)
          .single();
        expect(afterBook.data?.remaining_sessions).toBe(4);

        const cancelSerBk = await cust1.rpc('update_booking_status', {
          p_booking_id: serBk.data.id,
          p_status: 'cancelled',
        });
        expect(cancelSerBk.error).toBeNull();

        const afterCancel = await admin
          .from('customer_series')
          .select('remaining_sessions')
          .eq('id', createdSeriesId)
          .single();
        expect(afterCancel.data?.remaining_sessions).toBe(5);
      } finally {
        for (const id of createdOrderIds) await admin.from('orders').delete().eq('id', id);
        for (const id of createdBookingIds) await admin.from('bookings').delete().eq('id', id);
        if (createdSeriesId) await admin.from('customer_series').delete().eq('id', createdSeriesId);
        if (createdBundleId) await admin.from('bundles').delete().eq('id', createdBundleId);
        if (createdServiceId) await admin.from('services').delete().eq('id', createdServiceId);
        if (createdProductId) await admin.from('products').delete().eq('id', createdProductId);
        if (createdTableId) await admin.from('resources').delete().eq('id', createdTableId);
        await deleteIsolatedTestVenue(admin, isoHoreca);
        await deleteIsolatedTestVenue(admin, isoSalon);
        for (const uid of createdUserIds) {
          await admin.from('notifications').delete().eq('recipient_user_id', uid);
          await admin.from('audit_log').delete().eq('actor', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 04b live DB verification: tafel=90 books last Saturday of month +2, day 91 refused with OUTSIDE_BOOKING_WINDOW, non-editor blocked',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const stamp = Date.now().toString(36);
      const ownerEmail = `p04b-owner-${stamp}@example.invalid`;
      const custEmail = `p04b-cust-${stamp}@example.invalid`;
      const password = `Primo!${stamp}Zz9`;
      const createdUserIds: string[] = [];
      const createdBookingIds: string[] = [];
      let isoWinVenue: { id: string; slug: string; primoCode: string | null } | null = null;

      const signIn = async (email: string) => {
        const client = createClient(liveUrl!, liveAnon!, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error } = await client.auth.signInWithPassword({ email, password });
        expect(error).toBeNull();
        return client;
      };

      const addDays = (baseYmd: string, offset: number): string => {
        const [y, m, d] = baseYmd.split('-').map(Number);
        return new Date(Date.UTC(y!, m! - 1, d! + offset)).toISOString().slice(0, 10);
      };

      try {
        isoWinVenue = await createIsolatedTestVenue(admin, {
          tag: `p04b-${stamp}`,
          businessType: 'horeca',
          opens: '10:00',
          closes: '23:00',
          withDefaultTable: true,
        });

        const uOwner = await admin.auth.admin.createUser({
          email: ownerEmail,
          password,
          email_confirm: true,
        });
        const uCust = await admin.auth.admin.createUser({
          email: custEmail,
          password,
          email_confirm: true,
        });
        expect(uOwner.error).toBeNull();
        expect(uCust.error).toBeNull();
        const ownerId = uOwner.data.user!.id;
        const custId = uCust.data.user!.id;
        createdUserIds.push(ownerId, custId);

        const staffIns = await admin.from('venue_staff').insert({
          venue_id: isoWinVenue.id,
          user_id: ownerId,
          role: 'owner',
          display_name: 'Owner 04b',
          active: true,
        });
        expect(staffIns.error).toBeNull();

        const owner = await signIn(ownerEmail);
        const cust = await signIn(custEmail);

        // 1. Non-editor customer CANNOT write venue_booking_windows (direct RLS or RPC)
        const directCustWrite = await cust.from('venue_booking_windows').insert({
          venue_id: isoWinVenue.id,
          kind: 'table',
          max_days_ahead: 365,
          min_lead_minutes: 0,
        });
        expect(directCustWrite.error).not.toBeNull();

        const rpcCustWrite = await cust.rpc('save_venue_booking_window', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_max_days_ahead: 365,
          p_min_lead_minutes: 0,
        });
        expect(rpcCustWrite.error).not.toBeNull();

        // 2. Owner sets table window to 90 days (0 min lead) -> audited in audit_log
        const setWin = await owner.rpc('save_venue_booking_window', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_max_days_ahead: 90,
          p_min_lead_minutes: 0,
        });
        expect(setWin.error).toBeNull();
        expect(setWin.data?.max_days_ahead).toBe(90);

        const winCheck = await cust.rpc('booking_window_for', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
        });
        expect(winCheck.error).toBeNull();
        expect(winCheck.data?.[0]?.max_days_ahead).toBe(90);

        // 3. Compute last Saturday of month +2 (within 90 days) in Europe/Brussels
        const todayYmd = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Europe/Brussels',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());
        const maxYmd = addDays(todayYmd, 90);
        const [curY, curM] = todayYmd.split('-').map(Number);
        const totalM = curY! * 12 + (curM! - 1) + 2;
        const targetY = Math.floor(totalM / 12);
        const targetM = (totalM % 12) + 1;
        const lastDom = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
        let targetSat = '';
        for (let d = lastDom; d >= 1; d -= 1) {
          const ymd = `${String(targetY).padStart(4, '0')}-${String(targetM).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          if (ymd <= maxYmd && new Date(`${ymd}T12:00:00Z`).getUTCDay() === 6) {
            targetSat = ymd;
            break;
          }
        }
        expect(targetSat).toBeTruthy();

        // 4. day_availability loads month +2 in one call and enforces 42-day max range
        const monthFrom = `${String(targetY).padStart(4, '0')}-${String(targetM).padStart(2, '0')}-01`;
        const monthTo = `${String(targetY).padStart(4, '0')}-${String(targetM).padStart(2, '0')}-${String(lastDom).padStart(2, '0')}`;
        const dayAvail = await cust.rpc('day_availability', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_from: monthFrom,
          p_to: monthTo,
        });
        expect(dayAvail.error).toBeNull();
        const satRow = (dayAvail.data as Array<{ date: string; status: string }>).find(
          (r) => r.date === targetSat,
        );
        expect(satRow).toBeDefined();
        expect(['plenty', 'busy']).toContain(satRow?.status);

        const tooWide = await cust.rpc('day_availability', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_from: todayYmd,
          p_to: addDays(todayYmd, 45),
        });
        expect(tooWide.error?.message).toContain('RANGE_TOO_LARGE');

        // 5. Book an available slot on that last Saturday of month +2 -> succeeds!
        const satSlots = await cust.rpc('available_slots', {
          p_venue_id: isoWinVenue.id,
          p_service_id: null,
          p_date_from: targetSat,
          p_date_to: targetSat,
          p_party_size: 2,
        });
        expect(satSlots.error).toBeNull();
        expect((satSlots.data as Array<{ slot_start: string }>).length).toBeGreaterThan(0);

        const firstSatSlot = (satSlots.data as Array<{ slot_start: string; slot_end: string }>)[0]!;
        const satBk = await cust.rpc('create_booking', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_start_at: firstSatSlot.slot_start,
          p_end_at: firstSatSlot.slot_end,
          p_party_size: 2,
          p_customer_name: 'Month View Sat Guest',
        });
        expect(satBk.error).toBeNull();
        createdBookingIds.push(satBk.data.id);

        // 6. Day 91 is outside the 90-day window -> available_slots returns 0 & create_booking raises OUTSIDE_BOOKING_WINDOW
        const day91 = addDays(todayYmd, 91);
        const day91Slots = await cust.rpc('available_slots', {
          p_venue_id: isoWinVenue.id,
          p_service_id: null,
          p_date_from: day91,
          p_date_to: day91,
          p_party_size: 2,
        });
        expect(day91Slots.error).toBeNull();
        expect(day91Slots.data).toEqual([]);

        const day91Bk = await cust.rpc('create_booking', {
          p_venue_id: isoWinVenue.id,
          p_kind: 'table',
          p_start_at: `${day91}T18:00:00.000Z`,
          p_party_size: 2,
        });
        expect(day91Bk.error).not.toBeNull();
        expect(day91Bk.error?.message).toContain('OUTSIDE_BOOKING_WINDOW');
      } finally {
        for (const id of createdBookingIds) await admin.from('bookings').delete().eq('id', id);
        await deleteIsolatedTestVenue(admin, isoWinVenue);
        for (const uid of createdUserIds) {
          await admin.from('venue_staff').delete().eq('user_id', uid);
          await admin.from('notifications').delete().eq('recipient_user_id', uid);
          await admin.from('audit_log').delete().eq('actor', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 03b live DB verification: member_codes RLS, cross-venue OTHER_VENUE block, privacy-minimal card & stamp increment',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const stamp = Date.now().toString(36);
      const cust1Email = `p03b-c1-${stamp}@example.invalid`;
      const cust2Email = `p03b-c2-${stamp}@example.invalid`;
      const staffAEmail = `p03b-sa-${stamp}@example.invalid`;
      const staffBEmail = `p03b-sb-${stamp}@example.invalid`;
      const password = `Primo!${stamp}Qr7`;
      const createdUserIds: string[] = [];

      const signIn = async (email: string) => {
        const client = createClient(liveUrl!, liveAnon!, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error } = await client.auth.signInWithPassword({ email, password });
        expect(error).toBeNull();
        return client;
      };

      try {
        const [uC1, uC2, uSA, uSB] = await Promise.all([
          admin.auth.admin.createUser({ email: cust1Email, password, email_confirm: true }),
          admin.auth.admin.createUser({ email: cust2Email, password, email_confirm: true }),
          admin.auth.admin.createUser({ email: staffAEmail, password, email_confirm: true }),
          admin.auth.admin.createUser({ email: staffBEmail, password, email_confirm: true }),
        ]);
        const c1Id = uC1.data.user!.id;
        const c2Id = uC2.data.user!.id;
        const saId = uSA.data.user!.id;
        const sbId = uSB.data.user!.id;
        createdUserIds.push(c1Id, c2Id, saId, sbId);

        await admin.from('profiles').update({ display_name: 'Lotte Peeters' }).eq('id', c1Id);
        await admin.from('venue_staff').insert([
          { venue_id: VENUE_A, user_id: saId, role: 'staff', display_name: 'Staff A', active: true },
          { venue_id: VENUE_B, user_id: sbId, role: 'staff', display_name: 'Staff B', active: true },
        ]);

        const c1 = await signIn(cust1Email);
        const c2 = await signIn(cust2Email);
        const staffA = await signIn(staffAEmail);
        const staffB = await signIn(staffBEmail);

        // 1. Customer 1 gets a stable member code for Venue A
        const mc1 = await c1.rpc('get_or_create_my_member_code', { p_venue_id: VENUE_A });
        expect(mc1.error).toBeNull();
        expect(mc1.data?.token.length).toBeGreaterThanOrEqual(16);
        expect(mc1.data?.short_code.trim().length).toBe(4);

        // Idempotent second call returns identical token & short_code
        const mc1Again = await c1.rpc('get_or_create_my_member_code', { p_venue_id: VENUE_A });
        expect(mc1Again.data?.token).toBe(mc1.data?.token);
        expect(mc1Again.data?.short_code).toBe(mc1.data?.short_code);

        // 2. Customer 2 CANNOT read Customer 1's member_codes row (RLS deny-by-default)
        const c2Read = await c2.from('member_codes').select('*').eq('id', mc1.data.id);
        expect(c2Read.error).toBeNull();
        expect(c2Read.data).toEqual([]);

        // 3. Staff of Venue B CANNOT resolve Venue A's token -> OTHER_VENUE
        const crossVenue = await staffB.rpc('resolve_member_code_for_staff', {
          p_venue_id: VENUE_B,
          p_value: mc1.data.token,
        });
        expect(crossVenue.error).not.toBeNull();
        expect(crossVenue.error?.message).toContain('OTHER_VENUE');

        // 4. Staff of Venue A resolves by short_code -> privacy-minimal first name ONLY ("Lotte", never surname/email)
        const resolved = await staffA.rpc('resolve_member_code_for_staff', {
          p_venue_id: VENUE_A,
          p_value: mc1.data.short_code,
        });
        expect(resolved.error).toBeNull();
        expect(resolved.data?.[0]?.first_name).toBe('Lotte');
        expect(resolved.data?.[0]?.stamps).toBe(0);
        expect(JSON.stringify(resolved.data?.[0])).not.toContain('Peeters');
        expect(JSON.stringify(resolved.data?.[0])).not.toContain(cust1Email);

        // 5. Staff gives a stamp -> increments from 0 to 1
        const stampRes = await staffA.rpc('scan_member_stamp', {
          p_venue_id: VENUE_A,
          p_customer_id: c1Id,
        });
        expect(stampRes.error).toBeNull();
        expect(stampRes.data).toBe(1);
      } finally {
        for (const uid of createdUserIds) {
          await admin.from('member_codes').delete().eq('customer_id', uid);
          await admin.from('loyalty_cards').delete().eq('customer_id', uid);
          await admin.from('venue_staff').delete().eq('user_id', uid);
          await admin.from('audit_log').delete().eq('actor', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 03c live DB verification (§16.7.22): onboarding creates unique code + welcome pack, collision retry, immutability, rename/slug keeps QR working, delete reserves code',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const stamp = Date.now().toString(36);
      const ownerEmail = `p03c-owner-${stamp}@example.invalid`;
      const password = `Primo!${stamp}Pc9`;
      let ownerId: string | null = null;
      let createdVenueId: string | null = null;
      let createdCode: string | null = null;

      try {
        // 1. Existing seeded venues have unique 6-char Crockford codes (no 0/O/1/I/L/U)
        const seededVenues = await admin
          .from('venues')
          .select('id, slug, primo_code')
          .in('id', [VENUE_A, VENUE_B]);
        expect(seededVenues.error).toBeNull();
        expect(seededVenues.data?.length).toBe(2);
        const codeA = seededVenues.data![0]!.primo_code;
        const codeB = seededVenues.data![1]!.primo_code;
        expect(codeA).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
        expect(codeB).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
        expect(codeA).not.toBe(codeB);

        // 2. Collision retry: forcing an already-used code as first candidate retries & returns a fresh unique code
        const retryRes = await admin.rpc('allocate_unique_primo_code', {
          p_forced_first_candidate: codeA,
        });
        expect(retryRes.error).toBeNull();
        expect(retryRes.data).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);
        expect(retryRes.data).not.toBe(codeA);

        // 3. Signup RPC creates venue + permanent primo_code + 'todo' welcome_pack in one transaction
        const uOwner = await admin.auth.admin.createUser({
          email: ownerEmail,
          password,
          email_confirm: true,
        });
        expect(uOwner.error).toBeNull();
        ownerId = uOwner.data.user!.id;

        const ownerClient = createClient(liveUrl!, liveAnon!, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const signInRes = await ownerClient.auth.signInWithPassword({ email: ownerEmail, password });
        expect(signInRes.error).toBeNull();

        const cafeCat = await anon.from('categories').select('id').eq('slug', 'cafe').single();
        expect(cafeCat.error).toBeNull();

        const onboardRes = await ownerClient.rpc('create_venue_onboarding', {
          p_category_id: cafeCat.data!.id,
          p_name: `Bar Primo ${stamp}`,
          p_city: 'Turnhout',
        });
        expect(onboardRes.error).toBeNull();
        createdVenueId = (onboardRes.data as { id: string }).id;
        createdCode = (onboardRes.data as { primo_code: string }).primo_code;
        expect(createdCode).toMatch(/^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/);

        const wpCheck = await admin
          .from('welcome_packs')
          .select('status')
          .eq('venue_id', createdVenueId)
          .single();
        expect(wpCheck.error).toBeNull();
        expect(wpCheck.data?.status).toBe('todo');

        // Non-admin cannot access admin_list_welcome_packs
        const nonAdminPacks = await ownerClient.rpc('admin_list_welcome_packs');
        expect(nonAdminPacks.error).not.toBeNull();

        // 4. Immutability trigger refuses changing venues.primo_code
        const mutateCode = await admin
          .from('venues')
          .update({ primo_code: 'ZZZZZZ' })
          .eq('id', createdVenueId);
        expect(mutateCode.error).not.toBeNull();
        expect(mutateCode.error?.message).toContain('PRIMO_CODE_IMMUTABLE');

        // 5. Publish, rename venue AND change slug -> printed QR (/q/:code) STILL resolves to the new name & slug!
        const renamedSlug = `nieuwe-naam-${stamp}`;
        const renameRes = await admin
          .from('venues')
          .update({ status: 'published', name: `Nieuwe Naam ${stamp}`, slug: renamedSlug })
          .eq('id', createdVenueId)
          .select('primo_code, slug, name')
          .single();
        expect(renameRes.error).toBeNull();
        expect(renameRes.data?.primo_code).toBe(createdCode);

        const resolveActive = await anon.rpc('resolve_primo_code', {
          p_code: `PR ${createdCode.slice(0, 4)} ${createdCode.slice(4, 6)}`,
          p_via: 'raam',
        });
        expect(resolveActive.error).toBeNull();
        expect(resolveActive.data?.state).toBe('active');
        expect(resolveActive.data?.slug).toBe(renamedSlug);
        expect(resolveActive.data?.name).toBe(`Nieuwe Naam ${stamp}`);

        // 6. Deleting the venue reserves its code forever -> /q/:code returns 'inactive' & code cannot be reused
        const delRes = await admin.from('venues').delete().eq('id', createdVenueId);
        expect(delRes.error).toBeNull();
        createdVenueId = null;

        const resolveDeleted = await anon.rpc('resolve_primo_code', { p_code: createdCode });
        expect(resolveDeleted.error).toBeNull();
        expect(resolveDeleted.data?.state).toBe('inactive');

        const reuseAttempt = await admin.from('venues').insert({
          slug: `reuse-${stamp}`,
          name: 'Reuse Attempt',
          business_type: 'horeca',
          primo_code: createdCode,
        });
        expect(reuseAttempt.error).not.toBeNull();
        expect(reuseAttempt.error?.message).toContain('PRIMO_CODE_RESERVED');

        // Unknown code returns 'not_found'
        const unknownRes = await anon.rpc('resolve_primo_code', { p_code: '999999' });
        expect(unknownRes.data?.state).toBe('not_found');
      } finally {
        if (createdVenueId) await admin.from('venues').delete().eq('id', createdVenueId);
        if (createdCode) await admin.from('reserved_primo_codes').delete().eq('code', createdCode);
        if (ownerId) {
          await admin.from('audit_log').delete().eq('actor', ownerId);
          await admin.auth.admin.deleteUser(ownerId);
        }
      }
    },
    30_000,
  );

  it(
    'Phase 03d live DB verification: venue_events append-only RLS, set_crowd -> emit_venue_event in same tx, and venue_public_state',
    async () => {
      const admin = createClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const anon = createClient(liveUrl!, liveAnon!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const stamp = Date.now();
      const pw = `Primo03d!${stamp}`;
      const ownerAEmail = `p03d-owner-a-${stamp}@example.test`;
      const staffBEmail = `p03d-staff-b-${stamp}@example.test`;
      const createdUsers: string[] = [];

      try {
        for (const email of [ownerAEmail, staffBEmail]) {
          const { data, error } = await admin.auth.admin.createUser({
            email,
            password: pw,
            email_confirm: true,
          });
          expect(error).toBeNull();
          createdUsers.push(data.user!.id);
        }
        const [ownerAId, staffBId] = createdUsers as [string, string];

        await admin.from('venue_staff').insert([
          { venue_id: VENUE_A, user_id: ownerAId, role: 'owner', display_name: 'Owner 03d', active: true },
          { venue_id: VENUE_B, user_id: staffBId, role: 'staff', display_name: 'Staff B 03d', active: true },
        ]);

        const ownerA = await signInTestUser(liveUrl!, liveAnon!, ownerAEmail, pw);
        const staffB = await signInTestUser(liveUrl!, liveAnon!, staffBEmail, pw);

        // 1. Anon and cross-tenant staff cannot read Venue A's venue_events
        const anonEv = await anon.from('venue_events').select('id').eq('venue_id', VENUE_A);
        expect(anonEv.data).toEqual([]);

        // 2. Owner A updates crowd meter via set_crowd -> emits venue_events row in same transaction
        const crowdRes = await ownerA.rpc('set_crowd', {
          p_venue_id: VENUE_A,
          p_level: 3,
          p_bubble: `Live test ${stamp}`,
        });
        expect(crowdRes.error).toBeNull();
        expect((crowdRes.data as { crowd_level: number }).crowd_level).toBe(3);

        const ownEvents = await ownerA
          .from('venue_events')
          .select('id, entity, action')
          .eq('venue_id', VENUE_A)
          .eq('entity', 'crowd')
          .order('at', { ascending: false })
          .limit(1);
        expect(ownEvents.error).toBeNull();
        expect(ownEvents.data?.length).toBe(1);
        expect(ownEvents.data?.[0]?.action).toBe('updated');
        const eventId = ownEvents.data![0]!.id;

        // Cross-tenant Staff B sees 0 events for Venue A
        const crossEvents = await staffB.from('venue_events').select('id').eq('venue_id', VENUE_A);
        expect(crossEvents.error).toBeNull();
        expect(crossEvents.data).toEqual([]);

        // 3. Append-only enforcement: authenticated owner CANNOT update or delete venue_events
        const updAttempt = await ownerA
          .from('venue_events')
          .update({ action: 'tampered' })
          .eq('id', eventId);
        expect(updAttempt.error).not.toBeNull();

        const delAttempt = await ownerA.from('venue_events').delete().eq('id', eventId);
        expect(delAttempt.error).not.toBeNull();

        // 4. venue_public_state returns full customer payload including live crowd level
        const pubState = await anon.rpc('venue_public_state', { p_venue_id: VENUE_A });
        expect(pubState.error).toBeNull();
        const st = pubState.data as {
          venue: { slug: string };
          crowd: { level: number; label: string; bubble: string };
          products: unknown[];
        };
        expect(st.venue.slug).toBe('cafe-de-linde');
        expect(st.crowd.level).toBe(3);
        expect(st.crowd.label).toBe('Vol');
        expect(st.crowd.bubble).toBe(`Live test ${stamp}`);
        expect(Array.isArray(st.products)).toBe(true);

        // Restore seeded crowd level to 1 (Gezellig)
        await ownerA.rpc('set_crowd', { p_venue_id: VENUE_A, p_level: 1, p_bubble: '' });
      } finally {
        for (const uid of createdUsers) {
          await admin.from('venue_staff').delete().eq('user_id', uid);
          await admin.auth.admin.deleteUser(uid);
        }
      }
    },
    30_000,
  );
});

describe('Phase 06 — Winkel (Shop) migration RLS & server guardrails (static verification)', () => {
  const phase06Sql = fs.readFileSync(
    path.resolve('supabase/migrations/202612120021_phase06_shop_winkel.sql'),
    'utf8',
  );

  it('enables and forces RLS on every new Phase 06 table and restricts customer_addresses to venue orders', () => {
    for (const table of ['eu_health_claims', 'product_holds']) {
      expect(phase06Sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(phase06Sql).toContain(`ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;`);
      expect(phase06Sql).toContain(`REVOKE INSERT, UPDATE, DELETE ON public.${table} FROM anon, authenticated;`);
    }
    expect(phase06Sql).toContain('CREATE POLICY product_holds_select_own');
    expect(phase06Sql).toContain('CREATE POLICY product_holds_select_staff');
    expect(phase06Sql).toContain('CREATE POLICY customer_addresses_select_order_venue');
  });

  it('enforces §5.4 and §9 acceptance rules server-side in SQL RPCs', () => {
    expect(phase06Sql).toContain('SUPPLEMENT_FORBIDDEN_WORD');
    expect(phase06Sql).toContain('INVALID_SUPPLEMENT_CLAIM');
    expect(phase06Sql).toContain('BELOW_DELIVERY_MINIMUM');
    expect(phase06Sql).toContain('POSTCODE_NOT_IN_AREA');
    expect(phase06Sql).toContain('MIN_QTY_NOT_MET');
    expect(phase06Sql).toContain('OUT_OF_STOCK');
    expect(phase06Sql).toContain('AGE_CONFIRMATION_REQUIRED');
    expect(phase06Sql).toContain('Je %s ligt klaar');
    expect(phase06Sql).toContain('FUNCTION public.get_shop_packing_list');
    expect(phase06Sql).toContain('FUNCTION public.get_shop_delivery_round');
    expect(phase06Sql).toContain('FUNCTION public.reorder_products');
    expect(phase06Sql).toContain('FUNCTION public.save_shop_bundle');
    expect(phase06Sql).toContain('FUNCTION public.seed_algemene_winkel_demo');
  });
});

describe('P13 — Venue business details & venue_billing RLS (static verification)', () => {
  const p13Sql = fs.readFileSync(
    path.resolve('supabase/migrations/202612160026_venue_business_details_and_billing_rls.sql'),
    'utf8',
  );

  it('enables and forces RLS on venue_billing and restricts reads/writes to owner (+ aal2) or admin', () => {
    expect(p13Sql).toContain('ALTER TABLE public.venue_billing ENABLE ROW LEVEL SECURITY;');
    expect(p13Sql).toContain('ALTER TABLE public.venue_billing FORCE ROW LEVEL SECURITY;');
    expect(p13Sql).toContain('CREATE POLICY venue_billing_select_owner_or_admin');
    expect(p13Sql).toContain('USING (public.is_venue_owner(venue_id) OR public.is_platform_admin())');
    expect(p13Sql).toContain('CREATE POLICY venue_billing_insert_owner_aal2');
    expect(p13Sql).toContain('CREATE POLICY venue_billing_update_owner_aal2');
    expect(p13Sql).toContain('public.is_venue_owner_aal2(venue_id)');
  });

  it('supports BE-prefix KBO normalization, enforces aal2 on billing/KBO edits, and exposes kbo_filled in admin_list_venues', () => {
    expect(p13Sql).toContain('FUNCTION public.normalize_kbo');
    expect(p13Sql).toContain("regexp_replace(btrim(p_kbo), '^BE', '', 'i')");
    expect(p13Sql).toContain('FUNCTION public.get_venue_business_details');
    expect(p13Sql).toContain('FUNCTION public.update_venue_business_details');
    expect(p13Sql).toContain("Owner with 2FA (aal2) required");
    expect(p13Sql).toContain('kbo_filled boolean');
  });

  it('clears venue_billing.legal_name to NULL when p_legal_name is emptied (no stale coalesce fallback)', () => {
    expect(p13Sql).toContain("v_legal_name text := nullif(btrim(coalesce(p_legal_name, '')), '');");
    expect(p13Sql).toContain('OR v_legal_name IS DISTINCT FROM v_billing.legal_name');
    expect(p13Sql).toContain('legal_name = EXCLUDED.legal_name,');
    expect(p13Sql).not.toContain('coalesce(EXCLUDED.legal_name');
  });
});
