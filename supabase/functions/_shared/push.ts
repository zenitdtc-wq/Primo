// Pure helpers for the push channel of notify-dispatch (P10 Deel B). No Deno globals and no network here:
// unit-tested with Vitest (tests/unit/notifyDispatchPush.test.ts). The actual Web Push encryption + VAPID signing
// happens in index.ts with jsr:@negrel/webpush (MIT); this file only prepares, classifies and orchestrates.
// Never log endpoints, keys, titles or bodies: only notification ids, status classes and counts.

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface ClaimedPush {
  notification_id: string;
  attempt: number;
  message: Record<string, unknown> | null;
  subscriptions: PushTarget[] | null;
  unread: number | null;
}

export interface PushMessage {
  title: string;
  body: string;
  icon: string;
  badge: string;
  tag: string;
  url: string;
  unread: number;
}

export type PushOutcome = 'ok' | 'gone' | 'retry' | 'fail';

export interface SendPushResult {
  status: number; // 0 = network error / exception before a response
}

const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;

/** Same allow-list as public.save_push_subscription. Local mock endpoints only with allowInsecureTest. */
export function isAllowedPushEndpoint(raw: string, opts: { allowInsecureTest?: boolean } = {}): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname.toLowerCase())) return true;
  if (opts.allowInsecureTest && u.protocol === 'http:' && ['host.docker.internal', '127.0.0.1', 'localhost'].includes(u.hostname)) {
    return true;
  }
  return false;
}

/** 2xx ok · 404/410 subscription gone · 429/5xx/network retry · other 4xx give up. */
export function classifyPushResponse(status: number): PushOutcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 404 || status === 410) return 'gone';
  if (status === 0 || status === 429 || status >= 500) return 'retry';
  return 'fail';
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** Only same-origin app paths may be opened from a notification. */
export function sameOriginPath(raw: unknown): string {
  const s = str(raw).trim();
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return '/';
  return s.slice(0, 300);
}

export function buildPushMessage(row: ClaimedPush): PushMessage {
  const m = (row.message ?? {}) as Record<string, unknown>;
  const postId = str(m.post_id);
  return {
    title: (str(m.title).trim() || 'Primo').slice(0, 80),
    body: str(m.body).trim().slice(0, 160),
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: postId ? `post-${postId}` : `n-${row.notification_id}`,
    url: sameOriginPath(m.url),
    unread: Math.max(0, Math.trunc(Number(row.unread ?? 0)) || 0),
  };
}

const B64URL = /^[A-Za-z0-9_-]+=*$/;

function b64urlToBytes(value: string): Uint8Array {
  const clean = value.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface VapidJwkPair {
  publicKey: JsonWebKey;
  privateKey: JsonWebKey;
}

/**
 * Converts the keys printed by `npx web-push generate-vapid-keys` (base64url: 65-byte uncompressed P-256 point and
 * 32-byte private scalar) into the JWK pair that @negrel/webpush's importVapidKeys() expects.
 */
export function vapidRawToJwk(publicB64url: string, privateB64url: string): VapidJwkPair {
  if (!B64URL.test(publicB64url) || !B64URL.test(privateB64url)) throw new Error('vapid_format');
  const pub = b64urlToBytes(publicB64url);
  const priv = b64urlToBytes(privateB64url);
  if (pub.length !== 65 || pub[0] !== 0x04 || priv.length !== 32) throw new Error('vapid_length');
  const x = bytesToB64url(pub.slice(1, 33));
  const y = bytesToB64url(pub.slice(33, 65));
  const d = bytesToB64url(priv);
  return {
    publicKey: { kty: 'EC', crv: 'P-256', x, y, ext: true },
    privateKey: { kty: 'EC', crv: 'P-256', x, y, d, ext: true },
  };
}

export interface PushDispatchDeps {
  claim: (limit: number) => Promise<ClaimedPush[]>;
  complete: (id: string, okEndpoints: string[], goneEndpoints: string[], retry: boolean, error: string | null) => Promise<void>;
  send: (target: PushTarget, message: PushMessage, ctx: { notificationId: string }) => Promise<SendPushResult>;
  allowInsecureTest?: boolean;
  log: (event: string, data: Record<string, string | number | boolean | null>) => void;
}

export interface PushBatchResult {
  claimed: number;
  sent: number;
  gone: number;
  retried: number;
  failed: number;
}

export async function dispatchPushBatch(deps: PushDispatchDeps, limit = 50): Promise<PushBatchResult> {
  const batch = await deps.claim(limit);
  const result: PushBatchResult = { claimed: batch.length, sent: 0, gone: 0, retried: 0, failed: 0 };

  for (const row of batch) {
    const message = buildPushMessage(row);
    const ok: string[] = [];
    const gone: string[] = [];
    let transient = false;
    let lastStatus = 0;

    for (const target of row.subscriptions ?? []) {
      if (!isAllowedPushEndpoint(target.endpoint, { allowInsecureTest: deps.allowInsecureTest })) {
        gone.push(target.endpoint); // never post to an unknown host; drop the subscription
        continue;
      }
      let status = 0;
      try {
        status = (await deps.send(target, message, { notificationId: row.notification_id })).status;
      } catch {
        status = 0;
      }
      lastStatus = status;
      const outcome = classifyPushResponse(status);
      if (outcome === 'ok') ok.push(target.endpoint);
      else if (outcome === 'gone') gone.push(target.endpoint);
      else if (outcome === 'retry') transient = true;
    }

    const retry = ok.length === 0 && transient;
    const error = ok.length > 0 ? null : retry ? `retry_${lastStatus}` : gone.length > 0 ? 'gone' : `push_${lastStatus}`;
    await deps.complete(row.notification_id, ok, gone, retry, error);

    if (ok.length > 0) result.sent += 1;
    else if (retry) result.retried += 1;
    else result.failed += 1;
    result.gone += gone.length;

    deps.log(ok.length > 0 ? 'push_sent' : retry ? 'push_retry' : 'push_failed', {
      id: row.notification_id,
      targets: (row.subscriptions ?? []).length,
      ok: ok.length,
      gone: gone.length,
      status_class: lastStatus === 0 ? 'none' : `${Math.floor(lastStatus / 100)}xx`,
    });
  }

  return result;
}
