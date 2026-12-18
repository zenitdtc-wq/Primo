import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addSubscription, cleanup, createVenue, follow, hasLive, liveUrl, newFixture, psql, q, signedInClient, type Fixture } from './p10Helpers';

/**
 * P10 Deel B — local end-to-end delivery (LOCAL Supabase only):
 *  - starts `supabase functions serve notify-dispatch` with throwaway VAPID keys generated in memory
 *    (env file in the OS temp dir, deleted afterwards — never in the repo);
 *  - a mock push service on the host receives the real encrypted Web Push request; the test decrypts it with the
 *    subscriber keys (RFC 8291 / RFC 8188 aes128gcm) and checks title, body and deep link;
 *  - a second subscription answers 410 → the row is deleted;
 *  - the weekly owner digest is queued and delivered to the local Mailpit.
 * This suite fails (it never skips) when the edge runtime cannot start.
 */
const subtle = webcrypto.subtle;
const enc = new TextEncoder();
const MAILPIT = process.env.MAILPIT_URL || 'http://127.0.0.1:54324';

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** RFC 8291 decryption on the user-agent side (single record). */
async function decryptWebPush(body: Uint8Array, uaPrivate: CryptoKey, uaPublicRaw: Uint8Array, authSecret: Uint8Array): Promise<string> {
  const salt = body.subarray(0, 16);
  const idlen = body[20]!;
  const keyid = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const asPublic = await subtle.importKey('raw', keyid, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const ecdhSecret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asPublic }, uaPrivate, 256));
  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode('WebPush: info\0'), uaPublicRaw, keyid), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end -= 1;
  expect(plain[end]).toBe(2); // last-record delimiter
  return new TextDecoder().decode(plain.subarray(0, end));
}

interface Captured {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Uint8Array;
}

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('P10 Deel B — local delivery: real Web Push to a mock push service + weekly mail in Mailpit', () => {
  let fx: Fixture;
  let server: http.Server;
  let port = 0;
  const captured: Captured[] = [];
  let serve: ChildProcess | null = null;
  let envFile = '';
  const secret = `p10-dispatch-${Date.now().toString(36)}`;
  let vapidPublic = '';

  async function dispatch(): Promise<Record<string, unknown>> {
    const res = await fetch(`${liveUrl}/functions/v1/notify-dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-dispatch-secret': secret },
      body: '{}',
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Record<string, unknown>;
  }

  beforeAll(async () => {
    fx = newFixture('p10d');

    // 1. Mock push service on the host (the edge runtime container reaches it via host.docker.internal).
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        captured.push({ path: req.url ?? '', headers: req.headers, body: new Uint8Array(Buffer.concat(chunks)) });
        res.statusCode = (req.url ?? '').includes('/gone/') ? 410 : 201;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve));
    port = (server.address() as AddressInfo).port;

    // 2. Throwaway VAPID keys (raw base64url, exactly like `npx web-push generate-vapid-keys`).
    const vapid = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    vapidPublic = Buffer.from(await subtle.exportKey('raw', vapid.publicKey)).toString('base64url');
    const vapidPrivate = (await subtle.exportKey('jwk', vapid.privateKey)).d!;
    envFile = path.join(os.tmpdir(), `primo-p10-${Date.now().toString(36)}.env`);
    fs.writeFileSync(
      envFile,
      [
        `NOTIFY_DISPATCH_SECRET=${secret}`,
        `VAPID_PUBLIC_KEY=${vapidPublic}`,
        `VAPID_PRIVATE_KEY=${vapidPrivate}`,
        'VAPID_SUBJECT=mailto:hallo@primoapp.org',
        'PUSH_TEST_ALLOW_INSECURE=1',
        'MAILPIT_SEND_URL=http://supabase_inbucket_primo:8025/api/v1/send',
      ].join('\n'),
    );

    // 3. Start the edge runtime with notify-dispatch and wait until it answers.
    serve = spawn(`npx supabase functions serve notify-dispatch --env-file "${envFile}" --no-verify-jwt`, {
      shell: true,
      stdio: 'ignore',
    });
    let ready = false;
    for (let i = 0; i < 90 && !ready; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const r = await fetch(`${liveUrl}/functions/v1/notify-dispatch`, { method: 'POST', body: '{}' });
        ready = r.status === 401; // our function answers (secret missing) → runtime is up
      } catch {
        ready = false;
      }
    }
    expect(ready, 'supabase functions serve notify-dispatch must start').toBe(true);

    // Nothing else may be sent to the mock by this run: park unrelated queued pushes.
    psql(`UPDATE public.notifications SET status = 'skipped', error = 'test_parked' WHERE channel = 'push' AND status = 'queued';`);
  }, 180_000);

  afterAll(async () => {
    if (serve?.pid) {
      try {
        if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(serve.pid), '/T', '/F'], { stdio: 'ignore' });
        else serve.kill('SIGTERM');
      } catch {
        // already gone
      }
    }
    try {
      execFileSync('docker', ['stop', 'supabase_edge_runtime_primo'], { stdio: 'ignore' });
    } catch {
      // not running
    }
    if (envFile) fs.rmSync(envFile, { force: true });
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (fx) await cleanup(fx);
  }, 60_000);

  it('delivers an encrypted, VAPID-signed push that decrypts to the post notification; a 410 removes that subscription', async () => {
    const owner = await signedInClient(fx, 'owner');
    const fan = await signedInClient(fx, 'fan');
    const venue = createVenue(fx, owner.id, { suffix: 'deliver', category: 'kapper' });
    follow(venue.id, fan.id);

    // Subscriber (browser) keys
    const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const uaPublicRaw = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
    const authSecret = webcrypto.getRandomValues(new Uint8Array(16));
    const keys = { p256dh: Buffer.from(uaPublicRaw).toString('base64url'), auth: Buffer.from(authSecret).toString('base64url') };
    const okEndpoint = `http://host.docker.internal:${port}/push/ok/${fx.tag}`;
    const goneEndpoint = `http://host.docker.internal:${port}/push/gone/${fx.tag}`;
    addSubscription(fan.id, okEndpoint, keys);
    addSubscription(fan.id, goneEndpoint, keys);

    const { data, error } = await owner.client.rpc('create_post', {
      p_venue_id: venue.id,
      p_type: 'offer',
      p_title: 'Gratis koffie bij elke taart',
      p_body: 'Alleen deze week',
    });
    expect(error).toBeNull();
    const postId = (data as { id: string }).id;
    // Quiet hours are covered elsewhere; deliver now even if this runs at night.
    psql(`UPDATE public.notifications SET send_after = now(), payload = payload - 'due_at' WHERE channel = 'push' AND venue_id = ${q(venue.id)};`);

    const result = await dispatch();
    expect(result.push).toMatchObject({ claimed: 1, sent: 1, gone: 1 });

    const ok = captured.find((c) => c.path.includes('/push/ok/'))!;
    expect(ok, 'mock push service received the push').toBeTruthy();
    expect(ok.headers['content-encoding']).toBe('aes128gcm');
    expect(ok.headers['ttl']).toBe(String(12 * 3600));
    expect(String(ok.headers['authorization'])).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapidPublic}$`));

    const message = JSON.parse(await decryptWebPush(ok.body, ua.privateKey, uaPublicRaw, authSecret));
    expect(message).toMatchObject({
      title: venue.name,
      body: 'Nieuwe actie: Gratis koffie bij elke taart',
      url: `/v/${venue.slug}?via=push&post=${postId}`,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      unread: 1,
    });

    expect(psql(`SELECT count(*) FROM public.push_subscriptions WHERE endpoint = ${q(goneEndpoint)};`)).toBe('0');
    expect(psql(`SELECT last_ok_at IS NOT NULL FROM public.push_subscriptions WHERE endpoint = ${q(okEndpoint)};`)).toBe('t');
    expect(psql(`SELECT status FROM public.notifications WHERE channel = 'push' AND venue_id = ${q(venue.id)};`)).toBe('sent');
    expect(psql(`SELECT push_sent FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');
    expect(psql(`SELECT status FROM public.notifications WHERE channel = 'in_app' AND venue_id = ${q(venue.id)};`)).toBe('sent');
  }, 60_000);

  it('queues the weekly owner digest and delivers it to the local mailbox', async () => {
    const owner = await signedInClient(fx, 'digestowner');
    const venue = createVenue(fx, owner.id, { suffix: 'digest', category: 'kapper' });
    const lastWeek = `(date_trunc('week', now() AT TIME ZONE 'Europe/Brussels') - interval '2 days') AT TIME ZONE 'Europe/Brussels'`;
    for (const name of ['g1', 'g2']) {
      const u = await signedInClient(fx, name);
      psql(`INSERT INTO public.follows (venue_id, customer_id, created_at) VALUES (${q(venue.id)}, ${q(u.id)}, ${lastWeek});`);
    }
    // only this venue's digest goes out in this run
    psql(`UPDATE public.notifications SET status = 'skipped', error = 'test_parked' WHERE channel = 'email' AND status = 'queued';`);
    psql(`SELECT public.enqueue_weekly_digests(true);`);
    psql(
      `UPDATE public.notifications SET status = 'skipped', error = 'test_parked'
       WHERE channel = 'email' AND status = 'queued' AND NOT (template = 'digest.weekly_for_venue' AND venue_id = ${q(venue.id)});`,
    );

    const result = await dispatch();
    expect(result).toMatchObject({ sent: 1, failed: 0 });

    let found: { Subject: string; ID: string } | undefined;
    for (let i = 0; i < 20 && !found; i += 1) {
      const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${owner.email}`)}`);
      const list = (await res.json()) as { messages?: Array<{ Subject: string; ID: string }> };
      found = list.messages?.find((m) => m.Subject === `Je week bij ${venue.name}`);
      if (!found) await new Promise((r) => setTimeout(r, 500));
    }
    expect(found, 'weekly digest in Mailpit').toBeTruthy();
    const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${found!.ID}`)).json()) as { Text: string; HTML: string };
    expect(msg.Text).toContain('- Nieuwe volgers: 2');
    expect(msg.Text).toContain('Tip: je hebt deze week nog geen actie geplaatst.');
    expect(msg.HTML).toContain(`https://primoapp.org/studio/${venue.slug}`);
  }, 60_000);
});
