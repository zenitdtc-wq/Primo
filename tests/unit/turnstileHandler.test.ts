import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CF_TEST_DUMMY_TOKEN_PREFIX,
  CF_TEST_SECRET_PASS,
  extractClientIp,
  handleTurnstileRequest,
  type TurnstileHandlerDeps,
} from '../../supabase/functions/auth-verify-turnstile/handler';

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

function makeDeps(overrides: Partial<TurnstileHandlerDeps> = {}) {
  const adminCalls: Array<{ ip: string; fn: string; args?: Record<string, unknown> }> = [];
  const userCalls: Array<{ authHeader: string; ip: string; fn: string; args?: Record<string, unknown> }> = [];
  let verifiedUserId: string | null = 'user-verified-1';

  const deps: TurnstileHandlerDeps = {
    secret: CF_TEST_SECRET_PASS,
    isConfigured: true,
    anonKey: 'sb_publishable_test_key',
    fetchImpl: vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 })),
    createAdminClient: (clientIp: string) => ({
      rpc: vi.fn(async (fn: string, args?: Record<string, unknown>) => {
        adminCalls.push({ ip: clientIp, fn, args });
        if (fn === 'hit') return { data: true, error: null };
        return { data: { ok: true, fn }, error: null };
      }),
    }),
    createUserClient: (authHeader: string, clientIp: string) => ({
      auth: {
        getUser: vi.fn(async () => ({
          data: { user: verifiedUserId ? { id: verifiedUserId } : null },
          error: verifiedUserId ? null : { message: 'Invalid JWT' },
        })),
      },
      rpc: vi.fn(async (fn: string, args?: Record<string, unknown>) => {
        userCalls.push({ authHeader, ip: clientIp, fn, args });
        return { data: { ok: true, fn }, error: null };
      }),
    }),
    ...overrides,
  };

  return {
    deps,
    adminCalls,
    userCalls,
    setVerifiedUserId: (id: string | null) => {
      verifiedUserId = id;
    },
  };
}

function postReq(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/functions/v1/auth-verify-turnstile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('auth-verify-turnstile handler (unit)', () => {
  it('extracts real client IP with cf-connecting-ip > first x-forwarded-for > x-real-ip > unknown', () => {
    expect(extractClientIp(new Headers({ 'cf-connecting-ip': '198.51.100.7', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))).toBe('198.51.100.7');
    expect(extractClientIp(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))).toBe('203.0.113.9');
    expect(extractClientIp(new Headers({ 'x-real-ip': '192.0.2.5' }))).toBe('192.0.2.5');
    expect(extractClientIp(new Headers())).toBe('unknown');
  });

  it('refuses misconfigured server (500), missing token (400), and invalid action (400)', async () => {
    const { deps: unconf } = makeDeps({ secret: undefined });
    expect((await handleTurnstileRequest(postReq({ token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'auth' }), unconf)).status).toBe(500);

    const { deps } = makeDeps();
    expect((await handleTurnstileRequest(postReq({ action: 'guest_booking', payload: {} }), deps)).status).toBe(400);
    expect((await handleTurnstileRequest(postReq({ token: '   ', action: 'guest_booking', payload: {} }), deps)).status).toBe(400);
    expect((await handleTurnstileRequest(postReq({ token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'drop_table', payload: {} }), deps)).status).toBe(400);
  });

  it('strictly refuses invalid tokens even when configured with Cloudflare always-pass test secret', async () => {
    const { deps, adminCalls } = makeDeps();
    const res = await handleTurnstileRequest(
      postReq({ token: 'not-a-valid-token', action: 'guest_booking', payload: { p_venue_id: 'v1' } }),
      deps,
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ ok: false, error: 'TURNSTILE_INVALID_TOKEN' });
    // Only the pre-verification rate-limit `hit` ran — never the target RPC
    expect(adminCalls.map((c) => c.fn)).toEqual(['hit']);
  });

  it('refuses forged identity fields (user_id, p_user_id, p_actor_user_id) in request payload', async () => {
    const { deps, adminCalls } = makeDeps();
    const jwt = makeJwt({ sub: 'user-verified-1', role: 'authenticated' });
    for (const key of ['user_id', 'p_user_id', 'p_actor_user_id', 'actor_user_id', 'customer_id']) {
      const res = await handleTurnstileRequest(
        postReq(
          {
            token: CF_TEST_DUMMY_TOKEN_PREFIX,
            action: 'chat_display_name',
            payload: { p_name: 'Lotte', [key]: 'victim-user-id' },
          },
          { Authorization: `Bearer ${jwt}` },
        ),
        deps,
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ ok: false, error: 'FORBIDDEN_IDENTITY_FIELD' });
    }
    expect(adminCalls).toHaveLength(0);
  });

  it('requires valid user JWT for chat actions and stamps only verified JWT user id', async () => {
    const { deps, adminCalls, userCalls } = makeDeps();

    // Missing JWT -> 401
    const noAuth = await handleTurnstileRequest(
      postReq({ token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'chat_display_name', payload: { p_name: 'Lotte' } }),
      deps,
    );
    expect(noAuth.status).toBe(401);

    // Valid JWT -> stamps verified user id and executes set_chat_display_name as that user
    const jwt = makeJwt({ sub: 'user-verified-1', role: 'authenticated' });
    const ok = await handleTurnstileRequest(
      postReq(
        { token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'chat_display_name', payload: { p_name: 'Lotte', extra_junk: 1 } },
        { Authorization: `Bearer ${jwt}`, 'cf-connecting-ip': '198.51.100.42' },
      ),
      deps,
    );
    expect(ok.status).toBe(200);
    expect(adminCalls.find((c) => c.fn === 'mark_chat_turnstile_verified')).toMatchObject({
      ip: '198.51.100.42',
      args: { p_user_id: 'user-verified-1' },
    });
    expect(userCalls.find((c) => c.fn === 'set_chat_display_name')?.args).toEqual({ p_name: 'Lotte' });
  });

  it('forwards real client IP to admin RPC client for guest actions and rejects signed-in user JWT on guest actions', async () => {
    const { deps, adminCalls } = makeDeps();

    // Signed-in user calling guest_booking -> 403 USE_ACCOUNT
    const jwt = makeJwt({ sub: 'user-verified-1', role: 'authenticated' });
    const asUser = await handleTurnstileRequest(
      postReq(
        { token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'guest_booking', payload: { p_venue_id: 'v1' } },
        { Authorization: `Bearer ${jwt}` },
      ),
      deps,
    );
    expect(asUser.status).toBe(403);
    expect(await asUser.json()).toMatchObject({ ok: false, error: 'USE_ACCOUNT' });

    // Anonymous guest with cf-connecting-ip -> forwarded to admin client
    const ok = await handleTurnstileRequest(
      postReq(
        { token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'guest_booking', payload: { p_venue_id: 'v1', unknown_field: 'x' } },
        { 'cf-connecting-ip': '203.0.113.88' },
      ),
      deps,
    );
    expect(ok.status).toBe(200);
    const rpcCall = adminCalls.find((c) => c.fn === 'create_guest_booking');
    expect(rpcCall?.ip).toBe('203.0.113.88');
    expect(rpcCall?.args).toEqual({ p_venue_id: 'v1' });
  });

  it('refuses Cloudflare siteverify failure (403), action mismatch (403), and Cloudflare outage (503)', async () => {
    const { deps: failDeps } = makeDeps({
      secret: 'real-secret-key',
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ success: false, 'error-codes': ['timeout-or-duplicate'] }), { status: 200 })),
    });
    expect((await handleTurnstileRequest(postReq({ token: 'tok', action: 'guest_booking', payload: {} }), failDeps)).status).toBe(403);

    const { deps: mismatchDeps } = makeDeps({
      secret: 'real-secret-key',
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({ success: true, action: 'tip_venue' }), { status: 200 })),
    });
    const mm = await handleTurnstileRequest(postReq({ token: 'tok', action: 'guest_booking', payload: {} }), mismatchDeps);
    expect(mm.status).toBe(403);
    expect(await mm.json()).toMatchObject({ error: 'TURNSTILE_ACTION_MISMATCH' });

    const { deps: outageDeps } = makeDeps({
      secret: 'real-secret-key',
      fetchImpl: vi.fn(async () => {
        throw new Error('network down');
      }),
    });
    expect((await handleTurnstileRequest(postReq({ token: 'tok', action: 'guest_booking', payload: {} }), outageDeps)).status).toBe(503);
  });

  it('returns 503 TURNSTILE_UNAVAILABLE on hit() RPC error and 429 GUEST_RATE_LIMIT only when rate limit is exceeded', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { deps: errDeps } = makeDeps({
        createAdminClient: () => ({
          rpc: vi.fn(async () => ({ data: null, error: { message: '403 Cloudflare 1000', code: '403' } })),
        }),
      });
      const errRes = await handleTurnstileRequest(
        postReq({ token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'guest_booking', payload: {} }),
        errDeps,
      );
      expect(errRes.status).toBe(503);
      expect(await errRes.json()).toMatchObject({ ok: false, error: 'TURNSTILE_UNAVAILABLE' });
      expect(errSpy).toHaveBeenCalled();

      const { deps: limitDeps } = makeDeps({
        createAdminClient: () => ({
          rpc: vi.fn(async () => ({ data: false, error: null })),
        }),
      });
      const limitRes = await handleTurnstileRequest(
        postReq({ token: CF_TEST_DUMMY_TOKEN_PREFIX, action: 'guest_booking', payload: {} }),
        limitDeps,
      );
      expect(limitRes.status).toBe(429);
      expect(await limitRes.json()).toMatchObject({ ok: false, error: 'GUEST_RATE_LIMIT' });
    } finally {
      errSpy.mockRestore();
    }
  });

  it('index.ts never forwards cf-connecting-ip or x-real-ip, uses x-primo-client-ip on admin client, and Authorization only on user client', () => {
    const indexSrc = fs.readFileSync(
      path.resolve('supabase/functions/auth-verify-turnstile/index.ts'),
      'utf8',
    );
    expect(indexSrc).not.toContain('cf-connecting-ip');
    expect(indexSrc).not.toContain('x-real-ip');
    expect(indexSrc).toContain("'x-primo-client-ip': clientIp");
    const userClientBlock = indexSrc.slice(indexSrc.indexOf('createUserClient'));
    expect(userClientBlock).toContain('Authorization: authHeader');
    expect(userClientBlock).not.toContain('x-primo-client-ip');
  });
});
