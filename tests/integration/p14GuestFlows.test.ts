import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

/**
 * P14 — guest flows without login (migration 0031).
 * Static checks always run; live checks run against LOCAL Supabase only (prodGuard refuses production):
 *   SUPABASE_TEST_URL=http://127.0.0.1:54321 SUPABASE_TEST_PUBLISHABLE_KEY=<local anon> SUPABASE_TEST_SERVICE_ROLE_KEY=<local service>
 * plus `docker exec supabase_db_primo psql` for time travel (retention) and fixtures.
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
const anonKey = env('SUPABASE_TEST_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_ANON_KEY');
const serviceKey = env('SUPABASE_TEST_SERVICE_ROLE_KEY');
const hasLive = Boolean(liveUrl && anonKey && serviceKey);

const migrationSql = fs.readFileSync(path.resolve('supabase/migrations/202612180031_p14_guest_flows.sql'), 'utf8');

const CAFE = '11111111-1111-4111-8111-111111111101';
const SALON = '11111111-1111-4111-8111-111111111102';
const CAPPUCCINO = '77777777-7777-4777-8777-777777770101';
const CROQUE = '77777777-7777-4777-8777-777777770102';

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

function fnBlock(name: string): string {
  const m = migrationSql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`));
  expect(m, `function ${name} must be defined in 0031`).not.toBeNull();
  return m![0];
}

describe('P14 migration 0031 — static checks', () => {
  it('redefines the 4 write RPCs with a guest parameter, drops the old signature and keeps anon out', () => {
    for (const [name, param] of [
      ['create_booking', 'p_guest jsonb'],
      ['reschedule_booking', 'p_guest_token text'],
      ['create_order', 'p_guest jsonb'],
      ['create_order_code', 'p_guest jsonb'],
    ] as const) {
      const block = fnBlock(name);
      expect(block).toContain(param);
      expect(block).toContain('v_guest_mode');
      expect(migrationSql).toMatch(new RegExp(`DROP FUNCTION IF EXISTS public\\.${name}\\(`));
      expect(migrationSql).toMatch(new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${name}\\([\\s\\S]*?\\) FROM PUBLIC, anon;`));
    }
    // guest branch only when nobody is signed in
    expect(fnBlock('create_booking')).toContain('v_guest_mode := (v_uid IS NULL AND p_guest IS NOT NULL);');
    // IS DISTINCT FROM fix for bookings without customer
    expect(fnBlock('reschedule_booking')).toContain('v_old.customer_id IS DISTINCT FROM v_uid');
  });

  it('stores only token hashes, enables RLS on new tables and schedules purge + dispatch', () => {
    expect(fnBlock('guest_new_token')).toContain('gen_random_bytes(16)');
    expect(migrationSql).toContain("'token_hash', public.guest_sha256(v_token)");
    for (const t of ['guest_email_codes', 'guest_blocks', 'consents']) {
      expect(migrationSql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
    }
    expect(migrationSql).toContain("cron.schedule('primo-guest-purge'");
    expect(migrationSql).toContain("cron.schedule('primo-notify-dispatch'");
    expect(fnBlock('purge_guest_data')).toContain("interval '90 days'");
    // secrets wiped after sending / giving up
    expect(fnBlock('complete_email_notification')).toContain("payload - 'secret_url' - 'code'");
    expect(fnBlock('complete_email_notification')).toContain('attempts >= 5');
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('P14 live (local Supabase)', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  const createdUsers: string[] = [];
  const tag = `p14-${Date.now()}`;

  const tomorrowAt = (hhmm: string, daysAhead = 2) =>
    psql(
      `SELECT to_char((((now() AT TIME ZONE 'Europe/Brussels')::date + ${daysAhead} + time '${hhmm}') AT TIME ZONE 'Europe/Brussels') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');`,
    );

  async function signedInClient(email: string): Promise<{ client: SupabaseClient; id: string }> {
    const password = `Pw-${tag}-x9!`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();
    createdUsers.push(data.user!.id);
    const client = createSafeTestSupabaseClient(liveUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: signErr } = await client.auth.signInWithPassword({ email, password });
    expect(signErr).toBeNull();
    return { client, id: data.user!.id };
  }

  beforeAll(() => {
    admin = createSafeTestSupabaseClient(liveUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    anon = createSafeTestSupabaseClient(liveUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'guest:%'; DELETE FROM public.guest_blocks;`);
  });

  afterAll(async () => {
    psql(
      `DELETE FROM public.bookings WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
       DELETE FROM public.orders WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
       DELETE FROM public.notifications WHERE recipient_email LIKE '%@${tag}.test';
       DELETE FROM public.venue_staff WHERE display_name = '${tag}';
       UPDATE public.venue_settings SET ordering = ordering - 'guest_preorder_enabled' - 'guest_preorder_max_cents' WHERE venue_id = '${CAFE}';
       DELETE FROM public.rate_counters WHERE key LIKE 'guest:%'; DELETE FROM public.guest_blocks;`,
    );
    for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
  });

  it('anon reads nothing from guest data and cannot call the core write RPCs', async () => {
    for (const table of ['bookings', 'orders', 'guest_email_codes', 'guest_blocks', 'consents', 'notifications']) {
      const { data, error } = await anon.from(table).select('*').limit(5);
      expect(error === null ? data : []).toEqual([]);
    }
    for (const [fn, args] of [
      ['create_booking', { p_venue_id: CAFE, p_kind: 'table', p_start_at: tomorrowAt('19:00') }],
      ['create_order', { p_venue_id: CAFE, p_items: [] }],
      ['create_order_code', { p_venue_id: CAFE, p_items: [] }],
      ['create_guest_booking', { p_venue_id: CAFE, p_kind: 'table', p_start_at: tomorrowAt('19:00'), p_guest_name: 'x', p_guest_email: `x@${tag}.test` }],
      ['request_guest_email_code', { p_venue_id: CAFE, p_email: `x@${tag}.test` }],
      ['create_guest_order', { p_venue_id: CAFE, p_items: [], p_slot_start: tomorrowAt('19:00'), p_guest_name: 'x', p_guest_email: `x@${tag}.test`, p_ticket: 'a'.repeat(32) }],
      ['create_guest_order_code', { p_venue_id: CAFE, p_items: [] }],
      ['claim_email_notifications', { p_limit: 1 }],
      ['purge_guest_data', {}],
      ['claim_guest_records', {}],
    ] as const) {
      const { error } = await anon.rpc(fn, args);
      expect(error, `${fn} must be refused for anon`).not.toBeNull();
    }
  });

  it('books a table as guest, returns a 128-bit token that works, and rejects a wrong token', async () => {
    const { data, error } = await admin.rpc('create_guest_booking', {
      p_venue_id: CAFE,
      p_kind: 'table',
      p_start_at: tomorrowAt('19:00'),
      p_party_size: 2,
      p_guest_name: `${tag} Lotte`,
      p_guest_email: `lotte@${tag}.test`,
      p_guest_phone: '0470 12 34 56',
      p_news_opt_in: true,
    });
    expect(error).toBeNull();
    const token = (data as { token: string }).token;
    expect(token).toMatch(/^[0-9a-f]{32}$/);

    const stored = psql(
      `SELECT guest_token_hash = encode(extensions.digest('${token}', 'sha256'), 'hex'), guest_phone, guest_news_opt_in
         FROM public.bookings WHERE guest_email = 'lotte@${tag}.test';`,
    );
    expect(stored).toBe('t|+32470123456|t');
    expect(psql(`SELECT count(*) FROM public.bookings WHERE guest_token_hash = '${token}';`)).toBe('0');

    const view = await anon.rpc('guest_booking_by_token', { p_token: token });
    expect((view.data as { status: string }).status).toBe('confirmed');
    const wrong = await anon.rpc('guest_booking_by_token', { p_token: '0'.repeat(32) });
    expect(wrong.data).toBeNull();

    // confirmation mail queued with the personal link, consent logged
    expect(psql(`SELECT template || '|' || (payload ? 'secret_url')::text FROM public.notifications WHERE recipient_email = 'lotte@${tag}.test' AND template = 'booking.confirmed';`)).toBe('booking.confirmed|true');
    expect(psql(`SELECT count(*) FROM public.consents WHERE contact_email = 'lotte@${tag}.test' AND purpose = 'marketing' AND granted;`)).toBe('1');

    // expired link → nothing
    psql(`UPDATE public.bookings SET guest_token_expires_at = now() - interval '1 minute' WHERE guest_email = 'lotte@${tag}.test';`);
    const expired = await anon.rpc('guest_booking_by_token', { p_token: token });
    expect(expired.data).toBeNull();
  });

  it('keeps the personal link valid for a booking 30 days ahead, until the booking + 1 day', async () => {
    const start = tomorrowAt('19:00', 30);
    const { data, error } = await admin.rpc('create_guest_booking', {
      p_venue_id: CAFE,
      p_kind: 'table',
      p_start_at: start,
      p_party_size: 2,
      p_guest_name: `${tag} Ver`,
      p_guest_email: `ver@${tag}.test`,
    });
    expect(error).toBeNull();
    expect((data as { error?: string }).error).toBeUndefined();
    const token = (data as { token: string }).token;

    // valid now (created today, 30 days before the date) …
    const now = await anon.rpc('guest_booking_by_token', { p_token: token });
    expect((now.data as { status: string }).status).toBe('confirmed');
    // … and stored expiry = booking time + 1 day (far beyond "8 days after creation", far before 90 days retention)
    expect(
      psql(`SELECT (guest_token_expires_at = start_at + interval '1 day')::text || '|' || (guest_token_expires_at > now() + interval '29 days')::text
              FROM public.bookings WHERE guest_email = 'ver@${tag}.test';`),
    ).toBe('true|true');

    // once the booking + 1 day has passed, the link stops working
    psql(
      `UPDATE public.bookings SET start_at = now() - interval '26 hours', end_at = now() - interval '25 hours',
              guest_token_expires_at = public.guest_token_expiry(now() - interval '26 hours')
         WHERE guest_email = 'ver@${tag}.test';`,
    );
    const later = await anon.rpc('guest_booking_by_token', { p_token: token });
    expect(later.data).toBeNull();
  });

  it('mails the guest a cancellation confirmation (without link) when the booking is cancelled via the link', async () => {
    const email = `annul@${tag}.test`;
    const { data } = await admin.rpc('create_guest_booking', {
      p_venue_id: CAFE,
      p_kind: 'table',
      p_start_at: tomorrowAt('19:30', 4),
      p_party_size: 2,
      p_guest_name: `${tag} Annul`,
      p_guest_email: email,
      p_locale: 'en',
    });
    const token = (data as { token: string }).token;
    const cancelled = await anon.rpc('guest_cancel_booking', { p_token: token });
    expect((cancelled.data as { status: string }).status).toBe('cancelled');
    expect(
      psql(
        `SELECT template || '|' || (payload ? 'secret_url')::text || '|' || (payload ->> 'subject') || '|' || (payload ->> 'locale')
           FROM public.notifications WHERE recipient_email = '${email}' AND template = 'booking.cancelled_by_guest';`,
      ),
    ).toMatch(/^booking\.cancelled_by_guest\|false\|Cancelled: Café De Linde, .+ at 19:30\|en$/);
    // the reminder for that booking is gone
    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_email = '${email}' AND template = 'booking.reminder_24h';`)).toBe('0');
  });

  it('venue staff see their own guest bookings; another venue and other customers do not; nobody else can reschedule them', async () => {
    const { data } = await admin.rpc('create_guest_booking', {
      p_venue_id: CAFE,
      p_kind: 'table',
      p_start_at: tomorrowAt('20:00'),
      p_party_size: 2,
      p_guest_name: `${tag} Rls`,
      p_guest_email: `rls@${tag}.test`,
    });
    const bookingId = (data as { booking: { id: string } }).booking.id;

    const ownerA = await signedInClient(`owner-a@${tag}.test`);
    const ownerB = await signedInClient(`owner-b@${tag}.test`);
    const stranger = await signedInClient(`stranger@${tag}.test`);
    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES
         ('${CAFE}', '${ownerA.id}', 'owner', '${tag}', true),
         ('${SALON}', '${ownerB.id}', 'owner', '${tag}', true);`,
    );

    const a = await ownerA.client.from('bookings').select('id, guest_email').eq('id', bookingId);
    expect(a.data).toEqual([{ id: bookingId, guest_email: `rls@${tag}.test` }]);
    const b = await ownerB.client.from('bookings').select('id').eq('id', bookingId);
    expect(b.data).toEqual([]);
    const s = await stranger.client.from('bookings').select('id').eq('id', bookingId);
    expect(s.data).toEqual([]);

    const resched = await stranger.client.rpc('reschedule_booking', { p_booking_id: bookingId, p_new_start_at: tomorrowAt('21:00') });
    expect(resched.error?.message ?? '').toMatch(/Forbidden/);

    // signed-in users use the normal RPCs; the guest RPC is anon-only
    const asUser = await stranger.client.rpc('create_guest_booking', {
      p_venue_id: CAFE,
      p_kind: 'table',
      p_start_at: tomorrowAt('21:00'),
      p_guest_name: 'x',
      p_guest_email: `x@${tag}.test`,
    });
    expect(asUser.error).not.toBeNull();
  });

  it('pre-order: code required, 1 open order per e-mail, max amount, owner toggle, no-show block', async () => {
    const email = `sam@${tag}.test`;
    const slot = psql(
      `SELECT slot_start FROM public.available_pickup_slots('${CAFE}', ((now() AT TIME ZONE 'Europe/Brussels')::date + 1)) LIMIT 1;`,
    );
    const getCode = () =>
      psql(`SELECT payload ->> 'code' FROM public.notifications WHERE recipient_email = '${email}' AND template = 'guest.email_code' ORDER BY created_at DESC LIMIT 1;`);
    const ticketFor = async () => {
      const req = await admin.rpc('request_guest_email_code', { p_venue_id: CAFE, p_email: email });
      expect(req.error).toBeNull();
      const v = await anon.rpc('verify_guest_email_code', { p_venue_id: CAFE, p_email: email, p_code: getCode() });
      return (v.data as { ticket: string }).ticket;
    };

    // without a verified ticket → refused
    const noTicket = await admin.rpc('create_guest_order', {
      p_venue_id: CAFE, p_items: [{ product_id: CAPPUCCINO, quantity: 1 }], p_slot_start: slot,
      p_guest_name: `${tag} Sam`, p_guest_email: email, p_ticket: 'f'.repeat(32),
    });
    expect((noTicket.data as { error: string }).error).toBe('GUEST_VERIFICATION_REQUIRED');

    // wrong code counts an attempt and does not return a ticket
    await admin.rpc('request_guest_email_code', { p_venue_id: CAFE, p_email: email });
    const bad = await anon.rpc('verify_guest_email_code', { p_venue_id: CAFE, p_email: email, p_code: '000000' === getCode() ? '111111' : '000000' });
    expect(bad.data).toMatchObject({ ok: false, reason: 'invalid' });

    // max amount €5: 2× croque (€19) is refused, and the ticket stays usable afterwards
    psql(`UPDATE public.venue_settings SET ordering = ordering || '{"guest_preorder_max_cents": 500}' WHERE venue_id = '${CAFE}';`);
    const ticket = (await anon.rpc('verify_guest_email_code', { p_venue_id: CAFE, p_email: email, p_code: getCode() })).data as { ticket: string };
    const tooMuch = await admin.rpc('create_guest_order', {
      p_venue_id: CAFE, p_items: [{ product_id: CROQUE, quantity: 2 }], p_slot_start: slot,
      p_guest_name: `${tag} Sam`, p_guest_email: email, p_ticket: ticket.ticket,
    });
    expect((tooMuch.data as { error: string }).error).toBe('GUEST_PREORDER_MAX_AMOUNT');
    psql(`UPDATE public.venue_settings SET ordering = ordering - 'guest_preorder_max_cents' WHERE venue_id = '${CAFE}';`);

    const ok = await admin.rpc('create_guest_order', {
      p_venue_id: CAFE, p_items: [{ product_id: CAPPUCCINO, quantity: 2 }], p_slot_start: slot,
      p_guest_name: `${tag} Sam`, p_guest_email: email, p_ticket: ticket.ticket,
    });
    expect(ok.error).toBeNull();
    const order = ok.data as { order: { id: string; total_cents: number }; token: string };
    expect(order.order.total_cents).toBe(720);

    // cancel + re-order is allowed; the guest gets a cancellation confirmation mail
    const cancelOrder = await anon.rpc('guest_cancel_order', { p_token: order.token });
    expect((cancelOrder.data as { status: string }).status).toBe('cancelled');
    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_email = '${email}' AND template = 'order.cancelled_by_guest' AND NOT (payload ? 'secret_url');`)).toBe('1');
    psql(`UPDATE public.orders SET status = 'placed' WHERE id = '${order.order.id}';`);

    // second open order with a fresh ticket → refused
    const second = await admin.rpc('create_guest_order', {
      p_venue_id: CAFE, p_items: [{ product_id: CAPPUCCINO, quantity: 1 }], p_slot_start: slot,
      p_guest_name: `${tag} Sam`, p_guest_email: email, p_ticket: await ticketFor(),
    });
    expect((second.data as { error: string }).error).toBe('GUEST_ORDER_OPEN');

    // venue marks it "niet afgehaald" → e-mail blocked for pre-orders at this venue, guest gets a mail
    psql(`UPDATE public.orders SET status = 'no_show' WHERE id = '${order.order.id}';`);
    expect(psql(`SELECT count(*) FROM public.guest_blocks WHERE venue_id = '${CAFE}' AND email_hash = encode(extensions.digest('${email}', 'sha256'), 'hex') AND blocked_until > now() + interval '89 days';`)).toBe('1');
    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_email = '${email}' AND template = 'order.no_show';`)).toBe('1');
    const blocked = await admin.rpc('request_guest_email_code', { p_venue_id: CAFE, p_email: email });
    expect(blocked.error?.message).toBe('GUEST_BLOCKED');

    // owner switches guest pre-orders off
    psql(`UPDATE public.venue_settings SET ordering = ordering || '{"guest_preorder_enabled": false}' WHERE venue_id = '${CAFE}';`);
    const off = await admin.rpc('request_guest_email_code', { p_venue_id: CAFE, p_email: `other@${tag}.test` });
    expect(off.error?.message).toBe('GUEST_PREORDER_DISABLED');
    psql(`UPDATE public.venue_settings SET ordering = ordering - 'guest_preorder_enabled' WHERE venue_id = '${CAFE}';`);

    // counter Bestelcode needs no details at all
    const counter = await admin.rpc('create_guest_order_code', { p_venue_id: CAFE, p_items: [{ product_id: CAPPUCCINO, quantity: 1 }] });
    expect((counter.data as { short_code: string }).short_code).toMatch(/^\d{4}$/);
  });

  it('rate-limits e-mail codes per address (3 per 15 min)', async () => {
    const email = `burst@${tag}.test`;
    for (let i = 0; i < 3; i += 1) {
      const r = await admin.rpc('request_guest_email_code', { p_venue_id: SALON, p_email: email });
      expect(r.error).toBeNull();
    }
    const fourth = await admin.rpc('request_guest_email_code', { p_venue_id: SALON, p_email: email });
    expect(fourth.error?.message).toBe('GUEST_RATE_LIMIT');
  });

  it('anonymises guest data 90 days after the date (and keeps 89-day-old data)', () => {
    psql(
      `INSERT INTO public.bookings (venue_id, kind, start_at, end_at, party_size, customer_name, status, guest_email, guest_phone, notes, source)
       VALUES ('${CAFE}', 'table', now() - interval '91 days', now() - interval '91 days' + interval '90 minutes', 2, '${tag} Old', 'done', 'old@${tag}.test', '+32470000000', 'allergie', 'staff'),
              ('${CAFE}', 'table', now() - interval '89 days' - interval '2 hours', now() - interval '89 days', 2, '${tag} Recent', 'done', 'recent@${tag}.test', NULL, NULL, 'staff');`,
    );
    const purged = psql(`SELECT public.purge_guest_data() ->> 'bookings';`);
    expect(Number(purged)).toBeGreaterThanOrEqual(1);
    const lines = psql(
      `SELECT customer_name || '|' || coalesce(guest_email, '-') || '|' || coalesce(guest_phone, '-') || '|' || coalesce(notes, '-') || '|' || (guest_anonymised_at IS NOT NULL)::text
         FROM public.bookings WHERE venue_id = '${CAFE}' AND start_at < now() - interval '80 days'
           AND (customer_name = '${tag} Recent' OR (customer_name = 'Gast' AND guest_anonymised_at > now() - interval '1 minute'))
         ORDER BY start_at;`,
    ).split('\n');
    expect(lines).toContain('Gast|-|-|-|true');
    expect(lines).toContain(`${tag} Recent|recent@${tag}.test|-|-|false`);
    expect(psql(`SELECT status FROM public.job_heartbeats WHERE job_name = 'guest-purge';`)).toBe('ok');
    psql(`DELETE FROM public.bookings WHERE customer_name = 'Gast' AND guest_anonymised_at IS NOT NULL AND start_at < now() - interval '90 days' AND venue_id = '${CAFE}';`);
  });

  it('links guest records to an account only for a verified e-mail and only on request', async () => {
    const email = `claim@${tag}.test`;
    await admin.rpc('create_guest_booking', {
      p_venue_id: CAFE, p_kind: 'table', p_start_at: tomorrowAt('18:30', 3), p_party_size: 2,
      p_guest_name: `${tag} Claim`, p_guest_email: email,
    });

    // An account whose e-mail is not (or no longer) confirmed may not link anything.
    const unverified = await signedInClient(`unverified@${tag}.test`);
    psql(`UPDATE auth.users SET email_confirmed_at = NULL WHERE id = '${unverified.id}';`);
    const u = await unverified.client.rpc('claim_guest_records');
    expect(u.error?.message).toBe('EMAIL_NOT_VERIFIED');
    const up = await unverified.client.rpc('guest_records_to_claim');
    expect(up.data).toMatchObject({ email_verified: false, bookings: 0 });

    const user = await signedInClient(email);
    const preview = await user.client.rpc('guest_records_to_claim');
    expect(preview.data).toMatchObject({ bookings: 1, orders: 0, email_verified: true });
    // nothing linked yet
    expect(psql(`SELECT count(*) FROM public.bookings WHERE customer_id = '${user.id}';`)).toBe('0');

    const claimed = await user.client.rpc('claim_guest_records');
    expect(claimed.data).toMatchObject({ bookings: 1, orders: 0 });
    const mine = await user.client.from('bookings').select('customer_name, guest_email').eq('customer_id', user.id);
    expect(mine.data).toEqual([{ customer_name: `${tag} Claim`, guest_email: null }]);
  });
});
