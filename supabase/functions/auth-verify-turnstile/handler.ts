// Server-side Cloudflare Turnstile verification + verified RPC gateway.
// Kept free of Deno-only globals so both Deno Edge Runtime and Vitest can exercise it directly.
// Secret key TURNSTILE_SECRET_KEY lives ONLY in Supabase Edge Function secrets.

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const CF_TEST_SECRET_PASS = '1x0000000000000000000000000000000AA';
export const CF_TEST_DUMMY_TOKEN_PREFIX = 'XXXX.DUMMY.TOKEN.XXXX';
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export type TurnstileAction =
  | 'auth'
  | 'guest_booking'
  | 'guest_email_code'
  | 'guest_order'
  | 'guest_order_code'
  | 'tip_venue'
  | 'chat_display_name'
  | 'chat_first_message';

const ALLOWED_ACTIONS = new Set<string>([
  'auth',
  'guest_booking',
  'guest_email_code',
  'guest_order',
  'guest_order_code',
  'tip_venue',
  'chat_display_name',
  'chat_first_message',
]);

const GUEST_ONLY_ACTIONS = new Set<TurnstileAction>([
  'guest_booking',
  'guest_email_code',
  'guest_order',
  'guest_order_code',
]);

const AUTH_REQUIRED_ACTIONS = new Set<TurnstileAction>([
  'chat_display_name',
  'chat_first_message',
]);

const FORBIDDEN_IDENTITY_KEYS = new Set<string>([
  'user_id',
  'p_user_id',
  'actor_user_id',
  'p_actor_user_id',
  'customer_id',
  'p_customer_id',
]);

const ALLOWED_PAYLOAD_KEYS: Record<Exclude<TurnstileAction, 'auth'>, readonly string[]> = {
  guest_booking: [
    'p_venue_id',
    'p_kind',
    'p_start_at',
    'p_guest_name',
    'p_guest_email',
    'p_guest_phone',
    'p_end_at',
    'p_party_size',
    'p_service_name',
    'p_notes',
    'p_service_id',
    'p_staff_id',
    'p_resource_id',
    'p_extra_fields',
    'p_place_preference',
    'p_wishes',
    'p_is_group_request',
    'p_duo_booking',
    'p_postcode',
    'p_news_opt_in',
    'p_locale',
  ],
  guest_email_code: ['p_venue_id', 'p_email', 'p_locale'],
  guest_order: [
    'p_venue_id',
    'p_items',
    'p_slot_start',
    'p_guest_name',
    'p_guest_email',
    'p_ticket',
    'p_guest_phone',
    'p_age_confirmed',
    'p_notes',
    'p_news_opt_in',
    'p_locale',
  ],
  guest_order_code: [
    'p_venue_id',
    'p_items',
    'p_arrive_at',
    'p_age_confirmed',
    'p_customer_name',
    'p_notes',
    'p_guest_email',
    'p_guest_phone',
    'p_ticket',
    'p_news_opt_in',
    'p_locale',
  ],
  tip_venue: [
    'p_business_name',
    'p_category_id',
    'p_city',
    'p_contact',
    'p_suggested_by_email',
  ],
  chat_display_name: ['p_name'],
  chat_first_message: ['p_venue_id', 'p_body', 'p_conversation_id', 'p_booking_id', 'p_order_id'],
};

export interface RpcErrorShape {
  message: string;
  code?: string | null;
}

export interface TurnstileRpcClient {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: RpcErrorShape | null }>;
}

export interface TurnstileUserClient extends TurnstileRpcClient {
  auth: {
    getUser: () => Promise<{
      data: { user: { id: string } | null };
      error: { message: string } | null;
    }>;
  };
}

export interface TurnstileHandlerDeps {
  secret: string | undefined;
  isConfigured: boolean;
  anonKey?: string;
  createAdminClient: (clientIp: string) => TurnstileRpcClient;
  createUserClient: (authHeader: string, clientIp: string) => TurnstileUserClient;
  fetchImpl: typeof fetch;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Extracts the real caller IP from Cloudflare / proxy headers:
 * cf-connecting-ip -> first x-forwarded-for -> x-real-ip -> 'unknown'.
 */
export function extractClientIp(headers: Headers): string {
  const cf = headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractBearerToken(headers: Headers): string | null {
  const raw = headers.get('authorization') ?? headers.get('Authorization');
  if (!raw) return null;
  const m = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return m?.[1]?.trim() || null;
}

function looksLikeUserJwt(bearer: string | null, anonKey?: string): boolean {
  if (!bearer) return false;
  if (anonKey && bearer === anonKey) return false;
  if (bearer.startsWith('sb_publishable_') || bearer.startsWith('sb_anon_')) return false;
  // Standard JWT has 3 base64url segments
  const parts = bearer.split('.');
  if (parts.length !== 3) return false;
  try {
    const payloadB64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = payloadB64 + '='.repeat((4 - (payloadB64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { role?: string; sub?: string };
    return Boolean(decoded.sub) && decoded.role !== 'anon';
  } catch {
    return false;
  }
}

function pickAllowedPayload(
  action: Exclude<TurnstileAction, 'auth'>,
  rawPayload: Record<string, unknown>,
): Record<string, unknown> {
  const allowed = ALLOWED_PAYLOAD_KEYS[action];
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(rawPayload, key) && rawPayload[key] !== undefined) {
      out[key] = rawPayload[key];
    }
  }
  return out;
}

function mapRpcErrorStatus(err: RpcErrorShape): number {
  const msg = err.message ?? '';
  const code = err.code ?? '';
  if (
    msg.includes('RATE_LIMIT') ||
    msg.includes('Rate limit') ||
    msg.includes('Daily suggestion limit')
  ) {
    return 429;
  }
  if (code === '42501' || msg.includes('Forbidden') || msg.includes('USE_ACCOUNT')) {
    return 403;
  }
  if (code === 'P0002' || msg.includes('not found')) {
    return 404;
  }
  return 400;
}

export async function handleTurnstileRequest(
  req: Request,
  deps: TurnstileHandlerDeps,
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  if (!deps.secret || !deps.isConfigured) {
    return jsonResponse({ ok: false, error: 'TURNSTILE_NOT_CONFIGURED' }, 500);
  }

  const rawBody = await req.json().catch(() => null);
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
  }

  const body = rawBody as {
    token?: unknown;
    action?: unknown;
    payload?: unknown;
  };

  const actionStr = typeof body.action === 'string' && body.action.trim() ? body.action.trim() : 'auth';
  if (!ALLOWED_ACTIONS.has(actionStr)) {
    return jsonResponse({ ok: false, error: 'TURNSTILE_INVALID_ACTION' }, 400);
  }
  const action = actionStr as TurnstileAction;

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!token || token.length > 2048) {
    return jsonResponse({ ok: false, error: 'TURNSTILE_MISSING_TOKEN' }, 400);
  }

  // Validate payload object & reject any client-supplied identity spoofing fields.
  const hasPayload = body.payload !== undefined && body.payload !== null;
  if (action !== 'auth') {
    if (!hasPayload || typeof body.payload !== 'object' || Array.isArray(body.payload)) {
      return jsonResponse({ ok: false, error: 'Invalid payload' }, 400);
    }
  }
  const rawPayload = (hasPayload && typeof body.payload === 'object' && !Array.isArray(body.payload)
    ? (body.payload as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  for (const key of Object.keys(rawPayload)) {
    if (FORBIDDEN_IDENTITY_KEYS.has(key.toLowerCase())) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_IDENTITY_FIELD' }, 400);
    }
  }

  const clientIp = extractClientIp(req.headers);
  const ipHash = await sha256Hex(`primo-turnstile-ip-v1:${clientIp}`);
  const admin = deps.createAdminClient(clientIp);

  // Pre-verification rate limit (per action + hashed real client IP)
  const { data: allowed, error: rateErr } = await admin.rpc('hit', {
    p_key: `turnstile:${action}:${ipHash}`,
    p_max: 20,
    p_window_seconds: 300,
  });

  if (rateErr) {
    console.error('[auth-verify-turnstile] hit() failed', rateErr);
    return jsonResponse({ ok: false, error: 'TURNSTILE_UNAVAILABLE' }, 503);
  }

  if (!allowed) {
    return jsonResponse({ ok: false, error: 'GUEST_RATE_LIMIT' }, 429);
  }

  // Verify user JWT BEFORE spending Turnstile token where identity is required or forbidden.
  const bearer = extractBearerToken(req.headers);
  const hasUserJwt = looksLikeUserJwt(bearer, deps.anonKey);
  let verifiedUserId: string | null = null;
  let userClient: TurnstileUserClient | null = null;

  if (AUTH_REQUIRED_ACTIONS.has(action)) {
    if (!bearer || !hasUserJwt) {
      return jsonResponse({ ok: false, error: 'Authentication required' }, 401);
    }
    userClient = deps.createUserClient(`Bearer ${bearer}`, clientIp);
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user?.id) {
      return jsonResponse({ ok: false, error: 'Authentication required' }, 401);
    }
    verifiedUserId = userData.user.id;
  } else if (GUEST_ONLY_ACTIONS.has(action)) {
    if (bearer && hasUserJwt) {
      const probe = deps.createUserClient(`Bearer ${bearer}`, clientIp);
      const { data: userData } = await probe.auth.getUser();
      if (userData?.user?.id) {
        return jsonResponse({ ok: false, error: 'USE_ACCOUNT' }, 403);
      }
    }
  } else if (action === 'tip_venue' && bearer && hasUserJwt) {
    const probe = deps.createUserClient(`Bearer ${bearer}`, clientIp);
    const { data: userData } = await probe.auth.getUser();
    verifiedUserId = userData?.user?.id ?? null;
  }

  // Strict test-secret check: Cloudflare's official Always-Passes test secret accepts any non-empty
  // string at siteverify, so we explicitly refuse anything other than Cloudflare's dummy test token.
  if (deps.secret === CF_TEST_SECRET_PASS && !token.startsWith(CF_TEST_DUMMY_TOKEN_PREFIX)) {
    return jsonResponse(
      { ok: false, error: 'TURNSTILE_INVALID_TOKEN', codes: ['invalid-input-response'] },
      403,
    );
  }

  // Server-side Cloudflare Turnstile verification (never trust the client)
  const form = new FormData();
  form.append('secret', deps.secret);
  form.append('response', token);
  if (clientIp !== 'unknown') {
    form.append('remoteip', clientIp);
  }

  let outcome: { success?: boolean; action?: string; 'error-codes'?: string[] };
  try {
    const verifyResp = await deps.fetchImpl(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
    });
    if (!verifyResp.ok) {
      return jsonResponse({ ok: false, error: 'TURNSTILE_UNAVAILABLE' }, 503);
    }
    outcome = (await verifyResp.json()) as {
      success?: boolean;
      action?: string;
      'error-codes'?: string[];
    };
  } catch {
    return jsonResponse({ ok: false, error: 'TURNSTILE_UNAVAILABLE' }, 503);
  }

  if (!outcome.success) {
    return jsonResponse(
      { ok: false, error: 'TURNSTILE_INVALID_TOKEN', codes: outcome['error-codes'] ?? [] },
      403,
    );
  }

  // When Cloudflare echoes an action (real keys), enforce exact match to prevent cross-form token reuse.
  if (typeof outcome.action === 'string' && outcome.action.trim() !== '' && outcome.action !== action) {
    return jsonResponse({ ok: false, error: 'TURNSTILE_ACTION_MISMATCH' }, 403);
  }

  // Legacy verify-only mode
  if (action === 'auth') {
    return jsonResponse({ ok: true, codes: [] }, 200);
  }

  const sanitizedArgs = pickAllowedPayload(action, rawPayload);

  if (action === 'guest_booking') {
    const { data, error } = await admin.rpc('create_guest_booking', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  if (action === 'guest_email_code') {
    const { data, error } = await admin.rpc('request_guest_email_code', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  if (action === 'guest_order') {
    const { data, error } = await admin.rpc('create_guest_order', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  if (action === 'guest_order_code') {
    const { data, error } = await admin.rpc('create_guest_order_code', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  if (action === 'tip_venue') {
    const { data, error } = await admin.rpc('submit_venue_suggestion', {
      ...sanitizedArgs,
      p_actor_user_id: verifiedUserId,
    });
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  // Authenticated chat actions: stamp Turnstile verification for verified JWT user, then execute as user.
  const { error: markErr } = await admin.rpc('mark_chat_turnstile_verified', {
    p_user_id: verifiedUserId,
  });
  if (markErr) {
    return jsonResponse({ ok: false, error: markErr.message, code: markErr.code ?? null }, 500);
  }

  if (action === 'chat_display_name') {
    const { data, error } = await userClient!.rpc('set_chat_display_name', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  if (action === 'chat_first_message') {
    const { data, error } = await userClient!.rpc('send_chat_message', sanitizedArgs);
    if (error) return jsonResponse({ ok: false, error: error.message, code: error.code ?? null }, mapRpcErrorStatus(error));
    return jsonResponse({ ok: true, data }, 200);
  }

  return jsonResponse({ ok: false, error: 'Unsupported action' }, 400);
}
