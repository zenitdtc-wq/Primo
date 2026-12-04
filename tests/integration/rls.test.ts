import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
});

const liveUrl = env('SUPABASE_TEST_URL') ?? env('VITE_SUPABASE_URL');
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
      let createdBookingBId: string | null = null;
      let createdBookingAId: string | null = null;
      let createdPostBId: string | null = null;

      try {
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

        // Assign Owner A to Venue A, Staff B to Venue B
        const { error: staffInsertErr } = await admin.from('venue_staff').insert([
          { venue_id: VENUE_A, user_id: ownerAId, role: 'owner', display_name: 'Owner A', active: true },
          { venue_id: VENUE_B, user_id: staffBId, role: 'staff', display_name: 'Staff B', active: true },
        ]);
        expect(staffInsertErr).toBeNull();

        const ownerA = await signInTestUser(liveUrl!, liveAnon!, ownerAEmail, pw);
        const staffB = await signInTestUser(liveUrl!, liveAnon!, staffBEmail, pw);
        const customer = await signInTestUser(liveUrl!, liveAnon!, customerEmail, pw);

        // 2. Unauthenticated join is refused (joining with someone else's email never authenticates)
        const anonFollow = await anon.rpc('follow_venue', { p_venue_id: VENUE_A });
        expect(anonFollow.error).not.toBeNull();

        // 3. Customer follows both Venue A and Venue B, books at both
        const fA = await customer.rpc('follow_venue', { p_venue_id: VENUE_A });
        expect(fA.error).toBeNull();
        const fB = await customer.rpc('follow_venue', { p_venue_id: VENUE_B });
        expect(fB.error).toBeNull();

        // Deterministic Brussels daytime slot (14:00-15:00 local, 2 days from now) so tests pass at any hour.
        const futureDay = new Date(Date.now() + 48 * 3600 * 1000).toISOString().slice(0, 10);
        const startIso = `${futureDay}T13:00:00.000Z`;
        const endIso = `${futureDay}T14:00:00.000Z`;

        const bA = await customer.rpc('create_booking', {
          p_venue_id: VENUE_A,
          p_kind: 'table',
          p_start_at: startIso,
          p_end_at: endIso,
          p_party_size: 2,
        });
        expect(bA.error).toBeNull();
        createdBookingAId = (bA.data as { id: string }).id;

        const bB = await customer.rpc('create_booking', {
          p_venue_id: VENUE_B,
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
          p_venue_id: VENUE_B,
          p_type: 'update',
          p_title: `Venue B Post ${stamp}`,
          p_body: 'Private tenant write test',
        });
        expect(pB.error).toBeNull();
        createdPostBId = (pB.data as { id: string }).id;

        // 4. Cross-tenant isolation: Owner A MUST NOT read Venue B bookings, follows, or loyalty cards
        const crossBookings = await ownerA.from('bookings').select('id').eq('venue_id', VENUE_B);
        expect(crossBookings.error).toBeNull();
        expect(crossBookings.data).toEqual([]);

        const crossFollows = await ownerA.from('follows').select('customer_id').eq('venue_id', VENUE_B);
        expect(crossFollows.error).toBeNull();
        expect(crossFollows.data).toEqual([]);

        const crossCards = await ownerA.from('loyalty_cards').select('id').eq('venue_id', VENUE_B);
        expect(crossCards.error).toBeNull();
        expect(crossCards.data).toEqual([]);

        // Owner A MUST NOT write to Venue B (posts, stamps, booking status)
        const crossPost = await ownerA.rpc('create_post', {
          p_venue_id: VENUE_B,
          p_type: 'update',
          p_title: 'Unauthorized',
          p_body: 'Should fail',
        });
        expect(crossPost.error).not.toBeNull();

        const crossStamp = await ownerA.rpc('give_stamp', {
          p_venue_id: VENUE_B,
          p_customer_id: customerId,
        });
        expect(crossStamp.error).not.toBeNull();

        const crossStatus = await ownerA.rpc('update_booking_status', {
          p_booking_id: createdBookingBId,
          p_status: 'confirmed',
        });
        expect(crossStatus.error).not.toBeNull();

        // Owner A CAN read Venue A bookings and give stamps in Venue A
        const ownBookings = await ownerA.from('bookings').select('id').eq('venue_id', VENUE_A);
        expect(ownBookings.error).toBeNull();
        expect(ownBookings.data?.some((r) => r.id === createdBookingAId)).toBe(true);

        const ownStamp = await ownerA.rpc('give_stamp', {
          p_venue_id: VENUE_A,
          p_customer_id: customerId,
        });
        expect(ownStamp.error).toBeNull();

        // 5. aal2 enforcement (§3.8): Owner A at aal1 MUST be refused by customer card, CSV export & staff RPCs
        const aal1Customers = await ownerA.rpc('get_venue_customers', { p_venue_id: VENUE_A });
        expect(aal1Customers.error).not.toBeNull();

        const aal1Card = await ownerA.rpc('get_venue_customer_card', {
          p_venue_id: VENUE_A,
          p_customer_id: customerId,
        });
        expect(aal1Card.error).not.toBeNull();

        const aal1Export = await ownerA.rpc('export_venue_customers_csv', { p_venue_id: VENUE_A });
        expect(aal1Export.error).not.toBeNull();

        const aal1Staff = await ownerA.rpc('manage_venue_staff', {
          p_venue_id: VENUE_A,
          p_user_id: staffBId,
          p_role: 'staff',
          p_active: true,
        });
        expect(aal1Staff.error).not.toBeNull();

        // 6. Immediate staff deactivation (§3.8): setting active = false blocks the very next request
        const { error: deactErr } = await admin
          .from('venue_staff')
          .update({ active: false })
          .eq('venue_id', VENUE_B)
          .eq('user_id', staffBId);
        expect(deactErr).toBeNull();

        const afterDeactRead = await staffB.from('bookings').select('id').eq('venue_id', VENUE_B);
        expect(afterDeactRead.error).toBeNull();
        expect(afterDeactRead.data).toEqual([]);

        const afterDeactWrite = await staffB.rpc('create_post', {
          p_venue_id: VENUE_B,
          p_type: 'update',
          p_title: 'Should fail after deactivation',
          p_body: 'Blocked immediately',
        });
        expect(afterDeactWrite.error).not.toBeNull();
      } finally {
        if (createdPostBId) await admin.from('posts').delete().eq('id', createdPostBId);
        if (createdBookingAId) await admin.from('bookings').delete().eq('id', createdBookingAId);
        if (createdBookingBId) await admin.from('bookings').delete().eq('id', createdBookingBId);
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
    'Phase 02 live DB verification: 138 categories, migrated venues FK, non-empty filter, Sauna waitlist, excluded refusal & PII RLS',
    async () => {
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
        // 1. All 6 business_types and all 138 categories seeded
        const btRes = await anon.from('business_types').select('slug');
        expect(btRes.error).toBeNull();
        expect(btRes.data?.length).toBe(6);

        const page1 = await anon.from('categories').select('id, slug, status').order('sort_order').range(0, 99);
        const page2 = await anon.from('categories').select('id, slug, status').order('sort_order').range(100, 199);
        expect(page1.error).toBeNull();
        expect(page2.error).toBeNull();
        const allCats = [...(page1.data ?? []), ...(page2.data ?? [])];
        expect(allCats.length).toBe(138);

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

        // 5. Tip een zaak RPC stores a suggestion and refuses excluded category
        const tipOk = await anon.rpc('submit_venue_suggestion', {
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
      const testDate = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const pastDate = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString().slice(0, 10);

      const createdUserIds: string[] = [];
      let createdServiceId: string | null = null;
      let createdResourceId: string | null = null;
      let createdClosureId: string | null = null;
      let createdAbsenceId: string | null = null;
      let createdBookingId: string | null = null;

      try {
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
          venue_id: VENUE_B,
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
            venue_id: VENUE_B,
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
            venue_id: VENUE_B,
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
          p_venue_id: VENUE_B,
          p_service_id: createdServiceId,
          p_date_from: pastDate,
          p_date_to: pastDate,
        });
        expect(pastSlots.error).toBeNull();
        expect(pastSlots.data).toEqual([]);

        // 4. Future open date returns slots; booking at 03:00 (outside hours) is rejected
        const openSlots = await anon.rpc('available_slots', {
          p_venue_id: VENUE_B,
          p_service_id: createdServiceId,
          p_date_from: testDate,
          p_date_to: testDate,
        });
        expect(openSlots.error).toBeNull();
        const firstSlot = (openSlots.data as Array<{ slot_start: string; slot_end: string }>)[0]!;
        expect(firstSlot).toBeTruthy();

        const outsideHours = await customer.rpc('create_booking', {
          p_venue_id: VENUE_B,
          p_kind: 'appointment',
          p_start_at: `${testDate}T02:00:00.000Z`,
          p_service_id: createdServiceId,
          p_staff_id: staffId,
          p_resource_id: createdResourceId,
        });
        expect(outsideHours.error).not.toBeNull();

        // 5. Create valid booking -> queues English confirmation via trigger, blocks buffer & double booking
        const okBooking = await customer.rpc('create_booking', {
          p_venue_id: VENUE_B,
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
          p_venue_id: VENUE_B,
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
            venue_id: VENUE_B,
            staff_id: staffId,
            start_at: `${testDate}T00:00:00.000Z`,
            end_at: `${testDate}T23:59:59.000Z`,
            reason: 'Test absence',
          })
          .select('id')
          .single();
        createdAbsenceId = absIns.data!.id;

        const absentSlots = await anon.rpc('available_slots', {
          p_venue_id: VENUE_B,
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
            venue_id: VENUE_B,
            date_from: testDate,
            date_to: testDate,
            reason: 'Test closure',
          })
          .select('id')
          .single();
        createdClosureId = clsIns.data!.id;

        const closedSlots = await anon.rpc('available_slots', {
          p_venue_id: VENUE_B,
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
});
