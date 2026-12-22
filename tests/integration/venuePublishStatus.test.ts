import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

/**
 * Venue publish / unpublish workflow (migration 0033).
 * Static checks always run; live checks run against LOCAL Supabase only (prodGuard refuses production):
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_PUBLISHABLE_KEY=<local anon> SUPABASE_TEST_SERVICE_ROLE_KEY=<local service>
 * plus `docker exec supabase_db_primo psql` for simulating aal2 JWT claims and inspecting audit_log/notifications.
 */

function loadLocalEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const filename of ['.env.local', '.env.test']) {
    const fullPath = path.resolve(filename);
    if (!fs.existsSync(fullPath)) continue;
    for (const raw of fs.readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      merged[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return merged;
}

const fileEnv = loadLocalEnvFiles();
const env = (key: string): string | undefined => process.env[key] || fileEnv[key] || undefined;
const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
const anonKey =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const serviceKey = env('SUPABASE_TEST_SERVICE_ROLE_KEY');
const hasLive = Boolean(liveUrl && anonKey && serviceKey);

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612220033_venue_publish_status.sql'),
  'utf8',
);

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-q', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

function fnBlock(name: string): string {
  const m = migrationSql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`));
  expect(m, `function ${name} must be defined in 0033`).not.toBeNull();
  return m![0];
}

describe('Migration 0033 — static security & audit checks', () => {
  it('enforces is_venue_owner + aal2, server-side prerequisites, no suspended, and audit_log inside set_venue_status', () => {
    const body = fnBlock('set_venue_status');
    expect(body).toContain('SECURITY DEFINER');
    expect(body).toContain('SET search_path = public, pg_temp');
    expect(body).toContain("v_next_status NOT IN ('published', 'draft')");
    expect(body).toContain('public.is_venue_owner(p_venue_id)');
    expect(body).toContain('public.is_venue_owner_aal2(p_venue_id)');
    expect(body).toContain("v_venue.status = 'suspended'");
    expect(body).toContain('PUBLISH_PREREQUISITES_MISSING:');
    expect(body).toContain('public.write_audit_log(');
    expect(body).not.toContain('enqueue_notification');
    expect(migrationSql).toContain(
      'REVOKE ALL ON FUNCTION public.set_venue_status(uuid, text, boolean) FROM PUBLIC;',
    );
    expect(migrationSql).toContain(
      'REVOKE ALL ON FUNCTION public.set_venue_status(uuid, text, boolean) FROM anon;',
    );
    expect(migrationSql).not.toMatch(/\b(CREATE|ALTER|DROP)\s+POLICY\b/i);
  });

  it('scopes check_venue_public_status to { state } only and revokes my_bookings_and_orders from anon', () => {
    const statusBody = fnBlock('check_venue_public_status');
    expect(statusBody).toContain('SECURITY DEFINER');
    expect(statusBody).toContain('SET search_path = public, pg_temp');
    expect(statusBody).not.toContain('v.name');
    expect(statusBody).not.toContain('v.address');
    expect(statusBody).not.toContain('v.city');
    expect(migrationSql).toContain(
      'REVOKE ALL ON FUNCTION public.check_venue_public_status(text) FROM PUBLIC;',
    );

    const mineBody = fnBlock('my_bookings_and_orders');
    expect(mineBody).toContain('SECURITY DEFINER');
    expect(mineBody).toContain('SET search_path = public, pg_temp');
    expect(mineBody).toContain('b.customer_id = v_uid');
    expect(mineBody).toContain('o.customer_id = v_uid');
    expect(mineBody).not.toContain('guest_email');
    expect(mineBody).not.toContain('guest_phone');
    expect(mineBody).not.toContain('guest_token_hash');
    expect(migrationSql).toContain(
      'REVOKE ALL ON FUNCTION public.my_bookings_and_orders(text) FROM PUBLIC;',
    );
    expect(migrationSql).toContain(
      'REVOKE ALL ON FUNCTION public.my_bookings_and_orders(text) FROM anon;',
    );
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('Migration 0033 live (local Supabase)', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let ownerA: { client: SupabaseClient; id: string };
  let staffA: { client: SupabaseClient; id: string };
  let ownerB: { client: SupabaseClient; id: string };
  let custA: { client: SupabaseClient; id: string };
  let custB: { client: SupabaseClient; id: string };
  let categoryId = '';
  let venueId = '';
  let venueSlug = '';
  let venueBId = '';
  let guestBookingToken = '';
  let bookingAId = '';
  let bookingBId = '';
  let orderAId = '';

  const createdUsers: string[] = [];
  const createdVenues: string[] = [];
  const tag = `pub-${Date.now()}`;

  const futureSlotIso = (hhmm: string, daysAhead = 3) =>
    psql(
      `SELECT to_char((((now() AT TIME ZONE 'Europe/Brussels')::date + ${daysAhead} + time '${hhmm}') AT TIME ZONE 'Europe/Brussels') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');`,
    );

  async function createUserClient(email: string): Promise<{ client: SupabaseClient; id: string }> {
    const password = `Pw-${tag}-x9!`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    expect(error).toBeNull();
    const id = data.user!.id;
    createdUsers.push(id);
    const client = createSafeTestSupabaseClient(liveUrl!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signErr } = await client.auth.signInWithPassword({ email, password });
    expect(signErr).toBeNull();
    return { client, id };
  }

  function callSetVenueStatusAsJwt(params: {
    userId: string;
    aal: 'aal1' | 'aal2';
    venueId: string;
    status: string;
    hoursUnknownOk?: boolean;
  }): { ok: boolean; result: string } {
    const sql = `
      BEGIN;
      SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claims', jsonb_build_object(
        'sub', '${params.userId}',
        'role', 'authenticated',
        'aal', '${params.aal}'
      )::text, true);
      SELECT public.set_venue_status(
        '${params.venueId}'::uuid,
        '${params.status}',
        ${params.hoursUnknownOk ? 'true' : 'false'}
      )::text;
      COMMIT;
    `;
    try {
      const out = psql(sql);
      return { ok: true, result: out };
    } catch (e: unknown) {
      const err = e as { stderr?: string; message?: string };
      return { ok: false, result: String(err.stderr || err.message || '') };
    }
  }

  beforeAll(async () => {
    admin = createSafeTestSupabaseClient(liveUrl!, serviceKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    anon = createSafeTestSupabaseClient(liveUrl!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    ownerA = await createUserClient(`owner-a-${tag}@example.test`);
    staffA = await createUserClient(`staff-a-${tag}@example.test`);
    ownerB = await createUserClient(`owner-b-${tag}@example.test`);
    custA = await createUserClient(`cust-a-${tag}@example.test`);
    custB = await createUserClient(`cust-b-${tag}@example.test`);

    const { data: catRow, error: catErr } = await admin
      .from('categories')
      .select('id')
      .eq('slug', 'cafe')
      .single();
    expect(catErr).toBeNull();
    categoryId = catRow!.id;

    const { data: created, error: createErr } = await ownerA.client.rpc('create_venue_onboarding', {
      p_category_id: categoryId,
      p_name: `Café PubTest ${tag}`,
      p_city: 'Turnhout',
    });
    expect(createErr).toBeNull();
    venueId = (created as { id: string }).id;
    venueSlug = (created as { slug: string }).slug;
    expect((created as { status: string }).status).toBe('draft');
    createdVenues.push(venueId);

    await admin.from('venue_staff').insert({
      venue_id: venueId,
      user_id: staffA.id,
      role: 'staff',
      display_name: 'Medewerker',
      active: true,
    });

    const { data: createdB } = await ownerB.client.rpc('create_venue_onboarding', {
      p_category_id: categoryId,
      p_name: `Café Other ${tag}`,
      p_city: 'Turnhout',
    });
    venueBId = (createdB as { id: string }).id;
    createdVenues.push(venueBId);
  }, 30000);

  afterAll(async () => {
    for (const vid of createdVenues) {
      await admin.from('venues').delete().eq('id', vid);
    }
    for (const uid of createdUsers) {
      await admin.auth.admin.deleteUser(uid);
    }
  });

  it('refuses anon calling set_venue_status and my_bookings_and_orders, and hides draft venues behind { state: "offline" } only', async () => {
    const { error: anonSetErr } = await anon.rpc('set_venue_status', {
      p_venue_id: venueId,
      p_status: 'published',
      p_hours_unknown_ok: true,
    });
    expect(anonSetErr).not.toBeNull();

    const { error: anonMineErr } = await anon.rpc('my_bookings_and_orders');
    expect(anonMineErr).not.toBeNull();

    const { data: anonReadDraft } = await anon
      .from('venues')
      .select('id')
      .eq('slug', venueSlug)
      .maybeSingle();
    expect(anonReadDraft).toBeNull();

    const { data: custReadDraft } = await custA.client
      .from('venues')
      .select('id')
      .eq('slug', venueSlug)
      .maybeSingle();
    expect(custReadDraft).toBeNull();

    const { data: statusDraft, error: stErr } = await anon.rpc('check_venue_public_status', {
      p_slug: venueSlug,
    });
    expect(stErr).toBeNull();
    expect(statusDraft).toEqual({ state: 'offline' });
    expect(Object.keys(statusDraft as Record<string, unknown>)).toEqual(['state']);

    const { data: statusUnknown } = await anon.rpc('check_venue_public_status', {
      p_slug: `does-not-exist-${tag}`,
    });
    expect(statusUnknown).toEqual({ state: 'not_found' });

    const { error: followDraftErr } = await custA.client.rpc('follow_venue', {
      p_venue_id: venueId,
    });
    expect(followDraftErr).not.toBeNull();

    const { data: guestBookDraftData, error: guestBookDraftErr } = await admin.rpc(
      'create_guest_booking',
      {
        p_venue_id: venueId,
        p_kind: 'table',
        p_start_at: futureSlotIso('18:00', 3),
        p_party_size: 2,
        p_guest_name: 'Gast Draft',
        p_guest_email: `gast-draft-${tag}@example.test`,
      },
    );
    expect(
      Boolean(guestBookDraftErr) ||
        Boolean((guestBookDraftData as { error?: string } | null)?.error),
    ).toBe(true);
  }, 15000);

  it('refuses owner at aal1, staff member at aal2, and another venue owner at aal2', async () => {
    const { error: aal1Err } = await ownerA.client.rpc('set_venue_status', {
      p_venue_id: venueId,
      p_status: 'published',
      p_hours_unknown_ok: true,
    });
    expect(aal1Err).not.toBeNull();
    expect(aal1Err!.message).toContain('2FA');

    const staffTry = callSetVenueStatusAsJwt({
      userId: staffA.id,
      aal: 'aal2',
      venueId,
      status: 'published',
      hoursUnknownOk: true,
    });
    expect(staffTry.ok).toBe(false);
    expect(staffTry.result).toContain('Forbidden');

    const otherOwnerTry = callSetVenueStatusAsJwt({
      userId: ownerB.id,
      aal: 'aal2',
      venueId,
      status: 'published',
      hoursUnknownOk: true,
    });
    expect(otherOwnerTry.ok).toBe(false);
    expect(otherOwnerTry.result).toContain('Forbidden');
  }, 15000);

  it('refuses publish when prerequisites are missing with exact PUBLISH_PREREQUISITES_MISSING error codes', async () => {
    // Missing opening_hours only
    const missingHours = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'published',
      hoursUnknownOk: false,
    });
    expect(missingHours.ok).toBe(false);
    expect(missingHours.result).toContain('PUBLISH_PREREQUISITES_MISSING:opening_hours');

    // Missing all four: name, category, opening_hours, location
    await admin
      .from('venues')
      .update({ name: ' ', category_id: null, city: null, address: null })
      .eq('id', venueId);
    const missingAll = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'published',
      hoursUnknownOk: false,
    });
    expect(missingAll.ok).toBe(false);
    expect(missingAll.result).toContain(
      'PUBLISH_PREREQUISITES_MISSING:name,category,opening_hours,location',
    );

    // Restore name, category, and city (address remains null -> address OR city satisfied)
    await admin
      .from('venues')
      .update({ name: `Café PubTest ${tag}`, category_id: categoryId, city: 'Turnhout' })
      .eq('id', venueId);
  }, 15000);

  it('owner at aal2 publishes -> anon and customer see page, follow and guest booking succeed, and audit_log records venue_publish', async () => {
    const pubWithAck = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'published',
      hoursUnknownOk: true,
    });
    expect(pubWithAck.ok).toBe(true);

    const auditPubCount = Number(
      psql(
        `SELECT count(*) FROM public.audit_log WHERE venue_id = '${venueId}'::uuid AND action = 'venue_publish';`,
      ),
    );
    expect(auditPubCount).toBe(1);

    // Anon and customer now see the published venue directly
    const { data: anonReadPub } = await anon
      .from('venues')
      .select('id, status')
      .eq('slug', venueSlug)
      .maybeSingle();
    expect(anonReadPub?.id).toBe(venueId);
    expect(anonReadPub?.status).toBe('published');

    const { data: custReadPub } = await custA.client
      .from('venues')
      .select('id, status')
      .eq('slug', venueSlug)
      .maybeSingle();
    expect(custReadPub?.id).toBe(venueId);
    expect(custReadPub?.status).toBe('published');

    const { data: statusPub } = await anon.rpc('check_venue_public_status', {
      p_slug: venueSlug,
    });
    expect(statusPub).toEqual({ state: 'published' });

    const { error: followPubErr } = await custA.client.rpc('follow_venue', {
      p_venue_id: venueId,
    });
    expect(followPubErr).toBeNull();

    // Seed hours, tables and product so guest & customer bookings/orders succeed
    await admin.from('opening_hours').insert(
      [0, 1, 2, 3, 4, 5, 6].map((wd) => ({
        venue_id: venueId,
        weekday: wd,
        opens: '09:00',
        closes: '23:00',
      })),
    );
    await admin.from('resources').insert([
      { venue_id: venueId, kind: 'table', name: 'Tafel 1', capacity: 6, active: true },
      { venue_id: venueId, kind: 'table', name: 'Tafel 2', capacity: 6, active: true },
    ]);
    const { data: prodRow } = await admin
      .from('products')
      .insert({ venue_id: venueId, name: 'Koffie', base_price_cents: 350, active: true })
      .select('id')
      .single();

    const { data: guestBookData, error: guestBookErr } = await admin.rpc('create_guest_booking', {
      p_venue_id: venueId,
      p_kind: 'table',
      p_start_at: futureSlotIso('18:00', 3),
      p_party_size: 2,
      p_guest_name: 'Sofie Gast',
      p_guest_email: `gast-ok-${tag}@example.test`,
    });
    expect(guestBookErr).toBeNull();
    guestBookingToken = (guestBookData as { token: string }).token;
    expect(guestBookingToken).toBeTruthy();

    const { data: bkA, error: bkAErr } = await custA.client.rpc('create_booking', {
      p_venue_id: venueId,
      p_kind: 'table',
      p_start_at: futureSlotIso('19:00', 4),
      p_party_size: 2,
    });
    expect(bkAErr).toBeNull();
    bookingAId = (bkA as { id: string }).id;

    const { data: bkB, error: bkBErr } = await custB.client.rpc('create_booking', {
      p_venue_id: venueId,
      p_kind: 'table',
      p_start_at: futureSlotIso('19:00', 5),
      p_party_size: 2,
    });
    expect(bkBErr).toBeNull();
    bookingBId = (bkB as { id: string }).id;

    const { data: ordA, error: ordAErr } = await custA.client.rpc('create_order', {
      p_venue_id: venueId,
      p_items: [{ product_id: prodRow!.id, quantity: 1 }],
      p_slot_start: futureSlotIso('12:00', 4),
      p_customer_name: 'Klant A',
    });
    expect(ordAErr).toBeNull();
    orderAId = (ordA as { id: string }).id;
  }, 20000);

  it('owner at aal2 unpublishes -> anon gets { state: "offline" } only, followers are not notified, and audit_log records venue_unpublish', async () => {
    const notifCountBefore = Number(
      psql(
        `SELECT count(*) FROM public.notifications WHERE recipient_user_id = '${custA.id}'::uuid AND venue_id = '${venueId}'::uuid;`,
      ),
    );

    const unpub = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'draft',
    });
    expect(unpub.ok).toBe(true);

    const auditUnpubCount = Number(
      psql(
        `SELECT count(*) FROM public.audit_log WHERE venue_id = '${venueId}'::uuid AND action = 'venue_unpublish';`,
      ),
    );
    expect(auditUnpubCount).toBe(1);

    const notifCountAfter = Number(
      psql(
        `SELECT count(*) FROM public.notifications WHERE recipient_user_id = '${custA.id}'::uuid AND venue_id = '${venueId}'::uuid;`,
      ),
    );
    expect(notifCountAfter).toBe(notifCountBefore);

    const { data: anonAfterUnpub } = await anon
      .from('venues')
      .select('id')
      .eq('slug', venueSlug)
      .maybeSingle();
    expect(anonAfterUnpub).toBeNull();

    const { data: statusAfterUnpub } = await anon.rpc('check_venue_public_status', {
      p_slug: venueSlug,
    });
    expect(statusAfterUnpub).toEqual({ state: 'offline' });
    expect(Object.keys(statusAfterUnpub as Record<string, unknown>)).toEqual(['state']);
  }, 15000);

  it('unpublishing preserves guest links and existing bookings/orders, and my_bookings_and_orders isolates customer A from customer B', async () => {
    const { data: guestView, error: gvErr } = await anon.rpc('guest_booking_by_token', {
      p_token: guestBookingToken,
    });
    expect(gvErr).toBeNull();
    expect((guestView as { status: string }).status).not.toBe('cancelled');

    const { data: guestCancelRes, error: gcErr } = await anon.rpc('guest_cancel_booking', {
      p_token: guestBookingToken,
    });
    expect(gcErr).toBeNull();
    expect((guestCancelRes as { status: string }).status).toBe('cancelled');

    const { data: mineA, error: mineAErr } = await custA.client.rpc('my_bookings_and_orders', {
      p_venue_slug: venueSlug,
    });
    expect(mineAErr).toBeNull();
    const aBookings = (
      mineA as { bookings: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> }
    ).bookings;
    const aOrders = (
      mineA as { bookings: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> }
    ).orders;
    expect(aBookings.map((b) => b.id)).toEqual([bookingAId]);
    expect(aBookings[0].venue_status).toBe('draft');
    expect(aBookings[0].status).not.toBe('cancelled');
    expect(aOrders.map((o) => o.id)).toEqual([orderAId]);
    expect(aOrders[0].venue_status).toBe('draft');

    const serializedA = JSON.stringify(mineA);
    expect(serializedA).not.toContain(bookingBId);
    expect(serializedA).not.toContain('guest_email');
    expect(serializedA).not.toContain('guest_phone');
    expect(serializedA).not.toContain('guest_token_hash');

    const { data: mineB, error: mineBErr } = await custB.client.rpc('my_bookings_and_orders', {
      p_venue_slug: venueSlug,
    });
    expect(mineBErr).toBeNull();
    const bBookings = (
      mineB as { bookings: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> }
    ).bookings;
    const bOrders = (
      mineB as { bookings: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> }
    ).orders;
    expect(bBookings.map((b) => b.id)).toEqual([bookingBId]);
    expect(bOrders).toEqual([]);
    expect(JSON.stringify(mineB)).not.toContain(bookingAId);
    expect(JSON.stringify(mineB)).not.toContain(orderAId);

    const { data: cancelledA, error: cancelAErr } = await custA.client.rpc(
      'update_booking_status',
      {
        p_booking_id: bookingAId,
        p_status: 'cancelled',
        p_reason: 'Klant annuleert',
      },
    );
    expect(cancelAErr).toBeNull();
    expect((cancelledA as { status: string }).status).toBe('cancelled');
  }, 15000);

  it('refuses suspended as target status and blocks owner from unsuspending a platform-suspended venue', async () => {
    const suspendTry = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'suspended',
    });
    expect(suspendTry.ok).toBe(false);
    expect(suspendTry.result).toContain('INVALID_VENUE_STATUS');

    await admin.from('venues').update({ status: 'suspended' }).eq('id', venueId);
    const unsuspendTry = callSetVenueStatusAsJwt({
      userId: ownerA.id,
      aal: 'aal2',
      venueId,
      status: 'published',
    });
    expect(unsuspendTry.ok).toBe(false);
    expect(unsuspendTry.result).toContain('VENUE_SUSPENDED');

    const { data: statusSusp } = await anon.rpc('check_venue_public_status', {
      p_slug: venueSlug,
    });
    expect(statusSusp).toEqual({ state: 'offline' });
    expect(Object.keys(statusSusp as Record<string, unknown>)).toEqual(['state']);
  }, 15000);
});
