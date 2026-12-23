import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

/**
 * Cloudflare Turnstile server-side enforcement on P14 guest forms, Tip een zaak,
 * and new-account chat onboarding (migration 0039 + Edge Function auth-verify-turnstile).
 *
 * Runs against LOCAL Supabase only (prodGuard refuses production) with Cloudflare's official
 * Always-Passes test secret (1x0000000000000000000000000000000AA) and dummy token
 * (XXXX.DUMMY.TOKEN.XXXX). Never skips when the local stack is running.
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

const CF_TEST_SECRET_PASS = '1x0000000000000000000000000000000AA';
const CF_TEST_DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

const CAFE = '11111111-1111-4111-8111-111111111101';
const CAPPUCCINO = '77777777-7777-4777-8777-777777770101';

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612250039_turnstile_guest_forms.sql'),
  'utf8',
);
const migration0040Sql = fs.readFileSync(
  path.resolve('supabase/migrations/202612260040_trusted_client_ip.sql'),
  'utf8',
);

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

describe('Migration 0039 — mechanical audit (static)', () => {
  it('revokes anon/authenticated EXECUTE on guest & tip RPCs, sets search_path on all functions, and drops old 5-arg tip overload', () => {
    const fnNames = [...migrationSql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map(
      (m) => m[1]!,
    );
    expect(fnNames).toHaveLength(6);
    const searchPaths = migrationSql.match(/SET search_path = public, pg_temp/g) ?? [];
    expect(searchPaths.length).toBeGreaterThanOrEqual(fnNames.length);
    for (const fn of fnNames) {
      expect(migrationSql).toContain(`REVOKE EXECUTE ON FUNCTION public.${fn}(`);
    }

    expect(migrationSql).toContain('DROP FUNCTION IF EXISTS public.submit_venue_suggestion(text, uuid, text, text, text);');

    for (const rpc of [
      'create_guest_booking',
      'request_guest_email_code',
      'create_guest_order',
      'create_guest_order_code',
      'submit_venue_suggestion',
      'mark_chat_turnstile_verified',
    ]) {
      expect(migrationSql).toMatch(
        new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${rpc}\\([^)]+\\) FROM PUBLIC, anon, authenticated;`),
      );
      expect(migrationSql).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${rpc}\\([^)]+\\) TO service_role;`),
      );
    }

    expect(migration0040Sql).toContain('GRANT EXECUTE ON FUNCTION public.hit(text, integer, integer) TO service_role;');
    expect(migration0040Sql).toContain("WHEN auth.role() = 'service_role' THEN nullif(btrim(v_headers ->> 'x-primo-client-ip'), '')");
    expect(migration0040Sql).toContain('REVOKE EXECUTE ON FUNCTION public.guest_request_ip_hash() FROM PUBLIC, anon, authenticated;');
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('Turnstile guest forms & new-account chat (live local Supabase + Edge Function)', () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let serve: ChildProcess | null = null;
  let envFile = '';
  const createdUsers: string[] = [];
  const tag = `ts${Date.now().toString(36)}`;

  const futureSlot = (hhmm: string, daysAhead = 3) =>
    psql(
      `SELECT to_char((((now() AT TIME ZONE 'Europe/Brussels')::date + ${daysAhead} + time '${hhmm}') AT TIME ZONE 'Europe/Brussels') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');`,
    );

  async function callTurnstile(
    body: Record<string, unknown>,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await fetch(`${liveUrl}/functions/v1/auth-verify-turnstile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey!,
        Authorization: `Bearer ${anonKey!}`,
        ...headers,
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  }

  async function createUserClient(email: string): Promise<{ client: SupabaseClient; id: string; jwt: string }> {
    const password = `Ts!${tag}9a`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();
    createdUsers.push(data.user!.id);
    const client = createSafeTestSupabaseClient(liveUrl!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: signData, error: signErr } = await client.auth.signInWithPassword({ email, password });
    expect(signErr).toBeNull();
    return { client, id: data.user!.id, jwt: signData.session!.access_token };
  }

  beforeAll(async () => {
    admin = createSafeTestSupabaseClient(liveUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } });
    anon = createSafeTestSupabaseClient(liveUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } });

    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'guest:%' OR key LIKE 'turnstile:%' OR key LIKE 'tip:%';`);

    envFile = path.join(os.tmpdir(), `primo-turnstile-${Date.now().toString(36)}.env`);
    fs.writeFileSync(envFile, `TURNSTILE_SECRET_KEY=${CF_TEST_SECRET_PASS}\n`);

    serve = spawn(`npx supabase functions serve auth-verify-turnstile --env-file "${envFile}" --no-verify-jwt`, {
      shell: true,
      stdio: 'ignore',
    });

    let ready = false;
    for (let i = 0; i < 90 && !ready; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const r = await fetch(`${liveUrl}/functions/v1/auth-verify-turnstile`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        ready = r.status === 400; // missing token -> our function is live
      } catch {
        ready = false;
      }
    }
    expect(ready, 'supabase functions serve auth-verify-turnstile must start').toBe(true);
  }, 180_000);

  afterAll(async () => {
    if (serve?.pid) {
      try {
        if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(serve.pid), '/T', '/F'], { stdio: 'ignore' });
        else serve.kill('SIGTERM');
      } catch {
        // already stopped
      }
    }
    try {
      execFileSync('docker', ['stop', 'supabase_edge_runtime_primo'], { stdio: 'ignore' });
    } catch {
      // not running
    }
    if (envFile) fs.rmSync(envFile, { force: true });

    psql(`
      DELETE FROM public.bookings WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
      DELETE FROM public.orders WHERE guest_email LIKE '%@${tag}.test' OR customer_name LIKE '${tag}%';
      DELETE FROM public.notifications WHERE recipient_email LIKE '%@${tag}.test';
      DELETE FROM public.venue_suggestions WHERE business_name LIKE '${tag}%';
      DELETE FROM public.conversations WHERE customer_display_name LIKE '${tag}%';
      DELETE FROM public.rate_counters WHERE key LIKE 'guest:%' OR key LIKE 'turnstile:%' OR key LIKE 'tip:%';
    `);
    for (const uid of createdUsers) {
      await admin.auth.admin.deleteUser(uid);
    }
  }, 60_000);

  it('refuses direct anon RPC bypass on all Turnstile-protected guest & tip RPCs', async () => {
    for (const [fn, args] of [
      ['create_guest_booking', { p_venue_id: CAFE, p_kind: 'table', p_start_at: futureSlot('19:00'), p_guest_name: 'Bot', p_guest_email: `bot@${tag}.test` }],
      ['request_guest_email_code', { p_venue_id: CAFE, p_email: `bot@${tag}.test` }],
      ['create_guest_order', { p_venue_id: CAFE, p_items: [], p_slot_start: futureSlot('12:00'), p_guest_name: 'Bot', p_guest_email: `bot@${tag}.test`, p_ticket: 'a'.repeat(32) }],
      ['create_guest_order_code', { p_venue_id: CAFE, p_items: [{ product_id: CAPPUCCINO, quantity: 1 }] }],
      ['submit_venue_suggestion', { p_business_name: `${tag} Bot`, p_city: 'Turnhout' }],
      ['mark_chat_turnstile_verified', { p_user_id: CAFE }],
    ] as const) {
      const { error } = await anon.rpc(fn, args);
      expect(error, `anon must not execute ${fn} directly`).not.toBeNull();
    }
  });

  it('refuses missing and invalid Turnstile tokens without writing to DB or queuing mail', async () => {
    const email = `blocked@${tag}.test`;
    const missing = await callTurnstile({
      action: 'guest_email_code',
      payload: { p_venue_id: CAFE, p_email: email },
    });
    expect(missing.status).toBe(400);
    expect(missing.json.error).toBe('TURNSTILE_MISSING_TOKEN');

    const invalid = await callTurnstile({
      token: 'forged-invalid-token',
      action: 'guest_email_code',
      payload: { p_venue_id: CAFE, p_email: email },
    });
    expect(invalid.status).toBe(403);
    expect(invalid.json.error).toBe('TURNSTILE_INVALID_TOKEN');

    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_email = '${email}';`)).toBe('0');
  });

  it('accepts valid Cloudflare test token for guest booking, email-code + guest order, and Tip een zaak', async () => {
    // 1. Guest booking
    const bookEmail = `book@${tag}.test`;
    const bk = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_booking',
        payload: {
          p_venue_id: CAFE,
          p_kind: 'table',
          p_start_at: futureSlot('19:00', 4),
          p_party_size: 2,
          p_guest_name: `${tag} Lotte`,
          p_guest_email: bookEmail,
        },
      },
      { 'cf-connecting-ip': '198.51.100.51' },
    );
    expect(bk.status).toBe(200);
    expect((bk.json.data as { token: string }).token).toMatch(/^[0-9a-f]{32}$/);

    // 2. Guest email code -> verify -> guest order
    const ordEmail = `ord@${tag}.test`;
    const reqCode = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_email_code',
        payload: { p_venue_id: CAFE, p_email: ordEmail, p_locale: 'nl-BE' },
      },
      { 'cf-connecting-ip': '198.51.100.52' },
    );
    expect(reqCode.status).toBe(200);

    const code = psql(
      `SELECT payload ->> 'code' FROM public.notifications WHERE recipient_email = '${ordEmail}' AND template = 'guest.email_code' ORDER BY created_at DESC LIMIT 1;`,
    );
    expect(code).toMatch(/^\d{6}$/);

    const verify = await anon.rpc('verify_guest_email_code', { p_venue_id: CAFE, p_email: ordEmail, p_code: code });
    const ticket = (verify.data as { ticket: string }).ticket;
    expect(ticket).toMatch(/^[0-9a-f]{32}$/);

    const pickupSlot = psql(
      `SELECT slot_start FROM public.available_pickup_slots('${CAFE}', ((now() AT TIME ZONE 'Europe/Brussels')::date + 1)) LIMIT 1;`,
    );
    const ord = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_order',
        payload: {
          p_venue_id: CAFE,
          p_items: [{ product_id: CAPPUCCINO, quantity: 1 }],
          p_slot_start: pickupSlot,
          p_guest_name: `${tag} Sam`,
          p_guest_email: ordEmail,
          p_ticket: ticket,
        },
      },
      { 'cf-connecting-ip': '198.51.100.52' },
    );
    expect(ord.status).toBe(200);
    expect((ord.json.data as { token: string }).token).toMatch(/^[0-9a-f]{32}$/);

    // 3. Zaak voorstellen (TipVenueForm)
    const tip = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'tip_venue',
        payload: {
          p_business_name: `${tag} Bakkerij De Zon`,
          p_city: 'Turnhout',
          p_suggested_by_email: `tip@${tag}.test`,
        },
      },
      { 'cf-connecting-ip': '198.51.100.53' },
    );
    expect(tip.status).toBe(200);
    expect((tip.json.data as { id: string }).id).toBeTruthy();
  }, 30_000);

  it('forwards real client IP so two different client IPs get separate P14 rate-limit buckets', async () => {
    const ipA = '198.51.100.91';
    const ipB = '203.0.113.92';
    const ipC = '203.0.113.93';

    // Counter Bestelcode limit is 6 per 15 min per IP + venue (code:ip-venue:<ip_hash>:<venue>)
    for (let i = 0; i < 6; i += 1) {
      const ok = await callTurnstile(
        {
          token: CF_TEST_DUMMY_TOKEN,
          action: 'guest_order_code',
          payload: {
            p_venue_id: CAFE,
            p_items: [{ product_id: CAPPUCCINO, quantity: 1 }],
            p_customer_name: `${tag} IP-A-${i}`,
          },
        },
        { 'cf-connecting-ip': ipA },
      );
      expect(ok.status, `attempt ${i + 1} for IP A should succeed`).toBe(200);
      expect((ok.json.data as { short_code: string }).short_code).toMatch(/^\d{4}$/);
    }

    // 7th request from IP A must hit GUEST_RATE_LIMIT
    const seventhA = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_order_code',
        payload: {
          p_venue_id: CAFE,
          p_items: [{ product_id: CAPPUCCINO, quantity: 1 }],
          p_customer_name: `${tag} IP-A-7`,
        },
      },
      { 'cf-connecting-ip': ipA },
    );
    expect(seventhA.status).toBe(429);
    expect(seventhA.json.error).toBe('GUEST_RATE_LIMIT');

    // Different client IP via cf-connecting-ip MUST still succeed (separate bucket!)
    const firstB = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_order_code',
        payload: {
          p_venue_id: CAFE,
          p_items: [{ product_id: CAPPUCCINO, quantity: 1 }],
          p_customer_name: `${tag} IP-B-1`,
        },
      },
      { 'cf-connecting-ip': ipB },
    );
    expect(firstB.status).toBe(200);
    expect((firstB.json.data as { short_code: string }).short_code).toMatch(/^\d{4}$/);

    // Different client IP via x-forwarded-for (first hop) MUST also succeed
    const firstC = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'guest_order_code',
        payload: {
          p_venue_id: CAFE,
          p_items: [{ product_id: CAPPUCCINO, quantity: 1 }],
          p_customer_name: `${tag} IP-C-1`,
        },
      },
      { 'x-forwarded-for': `${ipC}, 10.0.0.1` },
    );
    expect(firstC.status).toBe(200);
    expect((firstC.json.data as { short_code: string }).short_code).toMatch(/^\d{4}$/);
  }, 30_000);

  it('enforces Turnstile on new-account chat display name & first message, refuses forged user_id, and unlocks subsequent calls', async () => {
    const newUser = await createUserClient(`newchat@${tag}.test`);
    const victimUser = await createUserClient(`victim@${tag}.test`);

    // 1. Brand-new account calling set_chat_display_name directly -> TURNSTILE_REQUIRED
    const directName = await newUser.client.rpc('set_chat_display_name', { p_name: `${tag} New` });
    expect(directName.error?.message).toContain('TURNSTILE_REQUIRED');

    // 2. Direct client attempt to tamper with profiles.chat_turnstile_verified_at -> refused by guard_profile_updates
    const tamper = await newUser.client
      .from('profiles')
      .update({ chat_turnstile_verified_at: new Date().toISOString() })
      .eq('id', newUser.id);
    expect(tamper.error?.message).toContain('Cannot modify turnstile verification state');

    // 3. Forged user_id in request body -> refused (400) and victim stays unverified
    const forged = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'chat_display_name',
        payload: { p_name: `${tag} Spoof`, p_user_id: victimUser.id },
      },
      { Authorization: `Bearer ${newUser.jwt}` },
    );
    expect(forged.status).toBe(400);
    expect(forged.json.error).toBe('FORBIDDEN_IDENTITY_FIELD');
    expect(psql(`SELECT chat_turnstile_verified_at IS NULL FROM public.profiles WHERE id = '${victimUser.id}';`)).toBe('t');

    // 4. Valid Turnstile + verified JWT -> stamps verified user & sets display name
    const verified = await callTurnstile(
      {
        token: CF_TEST_DUMMY_TOKEN,
        action: 'chat_display_name',
        payload: { p_name: `${tag} Lotte` },
      },
      { Authorization: `Bearer ${newUser.jwt}` },
    );
    expect(verified.status).toBe(200);
    expect(verified.json.data).toBe(`${tag} Lotte`);
    expect(psql(`SELECT chat_turnstile_verified_at IS NOT NULL FROM public.profiles WHERE id = '${newUser.id}';`)).toBe('t');

    // 5. Victim still cannot call send_chat_message directly without Turnstile
    psql(`UPDATE public.venue_settings SET chat = jsonb_set(coalesce(chat, '{}'::jsonb), '{mode}', '"open"') WHERE venue_id = '${CAFE}';`);
    const victimDirectMsg = await victimUser.client.rpc('send_chat_message', {
      p_venue_id: CAFE,
      p_body: 'Direct bot spam',
    });
    expect(victimDirectMsg.error?.message).toContain('TURNSTILE_REQUIRED');

    // 6. Once verified via display-name step, newUser can send chat messages directly without re-challenging
    const directMsg = await newUser.client.rpc('send_chat_message', {
      p_venue_id: CAFE,
      p_body: 'Hoi, hebben jullie nog plek?',
    });
    expect(directMsg.error).toBeNull();
    expect((directMsg.data as { conversation_id: string }).conversation_id).toBeTruthy();

    // 7. Accounts older than 24h are not gated
    const oldUser = await createUserClient(`oldchat@${tag}.test`);
    psql(`UPDATE public.profiles SET created_at = now() - interval '48 hours' WHERE id = '${oldUser.id}';`);
    const oldName = await oldUser.client.rpc('set_chat_display_name', { p_name: `${tag} Oud` });
    expect(oldName.error).toBeNull();
  }, 30_000);

  it('grants hit() to service_role and prevents non-service_role callers from spoofing x-primo-client-ip', async () => {
    // 1. service_role can execute public.hit() directly
    const hitKey = `turnstile:test:${tag}`;
    const hitRes = await admin.rpc('hit', { p_key: hitKey, p_max: 5, p_window_seconds: 60 });
    expect(hitRes.error).toBeNull();
    expect(hitRes.data).toBe(true);

    // 2. Non-service_role callers (anon & authenticated) CANNOT spoof x-primo-client-ip;
    //    only auth.role() = 'service_role' trusts x-primo-client-ip.
    const spoofedIp = '1.2.3.4';
    const realIp = '9.8.7.6';
    const headersJson = JSON.stringify({
      'x-primo-client-ip': spoofedIp,
      'x-forwarded-for': `${realIp}, 10.0.0.1`,
    });

    const expectedRealHash = psql(`SELECT public.guest_sha256('primo-ip-v1:${realIp}');`);
    const expectedSpoofHash = psql(`SELECT public.guest_sha256('primo-ip-v1:${spoofedIp}');`);
    expect(expectedRealHash).not.toBe(expectedSpoofHash);

    const asAnon = psql(`
      BEGIN;
      SELECT set_config('request.headers', '${headersJson}', true),
             set_config('request.jwt.claims', '{"role":"anon"}', true);
      SELECT public.guest_request_ip_hash();
      COMMIT;
    `).split('\n').filter((l) => /^[0-9a-f]{64}$/.test(l.trim())).pop()!.trim();
    expect(asAnon).toBe(expectedRealHash);

    const asAuth = psql(`
      BEGIN;
      SELECT set_config('request.headers', '${headersJson}', true),
             set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}', true);
      SELECT public.guest_request_ip_hash();
      COMMIT;
    `).split('\n').filter((l) => /^[0-9a-f]{64}$/.test(l.trim())).pop()!.trim();
    expect(asAuth).toBe(expectedRealHash);

    const asService = psql(`
      BEGIN;
      SELECT set_config('request.headers', '${headersJson}', true),
             set_config('request.jwt.claims', '{"role":"service_role"}', true);
      SELECT public.guest_request_ip_hash();
      COMMIT;
    `).split('\n').filter((l) => /^[0-9a-f]{64}$/.test(l.trim())).pop()!.trim();
    expect(asService).toBe(expectedSpoofHash);
  });
});
