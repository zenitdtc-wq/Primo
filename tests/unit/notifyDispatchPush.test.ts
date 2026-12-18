import { describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  buildPushMessage,
  classifyPushResponse,
  dispatchPushBatch,
  isAllowedPushEndpoint,
  sameOriginPath,
  vapidRawToJwk,
  type ClaimedPush,
} from '../../supabase/functions/_shared/push';
import { renderMail, type QueuedNotification } from '../../supabase/functions/_shared/mail';

const FCM = 'https://fcm.googleapis.com/fcm/send/abc123';
const APPLE = 'https://web.push.apple.com/QGx9-token';
const MOZ = 'https://updates.push.services.mozilla.com/wpush/v2/gAAAA';

function claimed(overrides: Partial<ClaimedPush> = {}): ClaimedPush {
  return {
    notification_id: '22222222-0000-4000-8000-000000000001',
    attempt: 1,
    message: {
      title: 'Café De Linde',
      body: 'Nieuwe actie: 2 koffie voor 1',
      post_id: '33333333-0000-4000-8000-000000000001',
      url: '/v/cafe-de-linde?via=push&post=33333333-0000-4000-8000-000000000001',
    },
    subscriptions: [{ endpoint: FCM, p256dh: 'k', auth: 'a' }],
    unread: 3,
    ...overrides,
  };
}

describe('push endpoints and responses (P10 Deel B)', () => {
  it('only allows real push services (same allow-list as the DB), mock hosts only in local test mode', () => {
    expect(isAllowedPushEndpoint(FCM)).toBe(true);
    expect(isAllowedPushEndpoint(APPLE)).toBe(true);
    expect(isAllowedPushEndpoint(MOZ)).toBe(true);
    expect(isAllowedPushEndpoint('https://wns2-db5p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isAllowedPushEndpoint('https://evil.example.com/push')).toBe(false);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(isAllowedPushEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(isAllowedPushEndpoint('http://host.docker.internal:9999/push/1')).toBe(false);
    expect(isAllowedPushEndpoint('http://host.docker.internal:9999/push/1', { allowInsecureTest: true })).toBe(true);
    expect(isAllowedPushEndpoint('not a url')).toBe(false);
  });

  it('classifies push service answers: 2xx ok, 404/410 gone, 429/5xx/network retry, other 4xx fail', () => {
    expect(classifyPushResponse(201)).toBe('ok');
    expect(classifyPushResponse(404)).toBe('gone');
    expect(classifyPushResponse(410)).toBe('gone');
    expect(classifyPushResponse(429)).toBe('retry');
    expect(classifyPushResponse(503)).toBe('retry');
    expect(classifyPushResponse(0)).toBe('retry');
    expect(classifyPushResponse(400)).toBe('fail');
    expect(classifyPushResponse(403)).toBe('fail');
    expect(classifyPushResponse(413)).toBe('fail');
  });

  it('builds the notification with a same-origin deep link only', () => {
    const m = buildPushMessage(claimed());
    expect(m).toMatchObject({
      title: 'Café De Linde',
      body: 'Nieuwe actie: 2 koffie voor 1',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: 'post-33333333-0000-4000-8000-000000000001',
      url: '/v/cafe-de-linde?via=push&post=33333333-0000-4000-8000-000000000001',
      unread: 3,
    });
    expect(sameOriginPath('https://evil.example.com')).toBe('/');
    expect(sameOriginPath('//evil.example.com')).toBe('/');
    expect(sameOriginPath('/\\evil')).toBe('/');
    expect(buildPushMessage(claimed({ message: {}, unread: null })).title).toBe('Primo');
  });
});

describe('VAPID keys from `npx web-push generate-vapid-keys` → JWK', () => {
  it('converts the raw base64url keys into an importable, signing ECDSA P-256 key pair', async () => {
    const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const rawPub = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
    const jwkPriv = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
    const jwk = vapidRawToJwk(rawPub, jwkPriv.d!);
    expect(jwk.publicKey).toMatchObject({ kty: 'EC', crv: 'P-256', x: jwkPriv.x, y: jwkPriv.y });
    expect(jwk.privateKey.d).toBe(jwkPriv.d);

    const priv = await webcrypto.subtle.importKey('jwk', jwk.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const pub = await webcrypto.subtle.importKey('jwk', jwk.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']);
    const data = new TextEncoder().encode('primo');
    const sig = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, data);
    expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, data)).toBe(true);
  });

  it('rejects malformed keys', () => {
    expect(() => vapidRawToJwk('short', 'short')).toThrow();
    expect(() => vapidRawToJwk('a+b/c', 'x')).toThrow('vapid_format');
  });
});

describe('dispatchPushBatch', () => {
  it('reports ok and gone endpoints so 404/410 subscriptions are removed', async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    const send = vi.fn().mockImplementation(async (t: { endpoint: string }) => ({ status: t.endpoint === FCM ? 201 : 410 }));
    const result = await dispatchPushBatch({
      claim: async () => [claimed({ subscriptions: [{ endpoint: FCM, p256dh: 'k', auth: 'a' }, { endpoint: APPLE, p256dh: 'k', auth: 'a' }] })],
      complete,
      send,
      log: () => {},
    });
    expect(result).toEqual({ claimed: 1, sent: 1, gone: 1, retried: 0, failed: 0 });
    expect(complete).toHaveBeenCalledWith('22222222-0000-4000-8000-000000000001', [FCM], [APPLE], false, null);
  });

  it('retries on 5xx/429 when nothing succeeded, and gives up as "gone" when every subscription is gone', async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    await dispatchPushBatch({ claim: async () => [claimed()], complete, send: async () => ({ status: 503 }), log: () => {} });
    expect(complete).toHaveBeenLastCalledWith(expect.any(String), [], [], true, 'retry_503');

    await dispatchPushBatch({ claim: async () => [claimed()], complete, send: async () => ({ status: 404 }), log: () => {} });
    expect(complete).toHaveBeenLastCalledWith(expect.any(String), [], [FCM], false, 'gone');

    await dispatchPushBatch({
      claim: async () => [claimed()],
      complete,
      send: async () => {
        throw new Error('network down');
      },
      log: () => {},
    });
    expect(complete).toHaveBeenLastCalledWith(expect.any(String), [], [], true, 'retry_0');
  });

  it('never posts to an unknown host: such a subscription is dropped without a request', async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    const send = vi.fn();
    await dispatchPushBatch({
      claim: async () => [claimed({ subscriptions: [{ endpoint: 'https://evil.example.com/p', p256dh: 'k', auth: 'a' }] })],
      complete,
      send,
      log: () => {},
    });
    expect(send).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith(expect.any(String), [], ['https://evil.example.com/p'], false, 'gone');
  });

  it('logs only ids, counts and status classes: no endpoints, keys, titles or bodies', async () => {
    const log = vi.fn();
    await dispatchPushBatch({
      claim: async () => [claimed({ subscriptions: [{ endpoint: FCM, p256dh: 'SECRETKEY', auth: 'SECRETAUTH' }] })],
      complete: async () => {},
      send: async () => ({ status: 201 }),
      log,
    });
    const logged = JSON.stringify(log.mock.calls);
    for (const secret of [FCM, 'fcm.googleapis', 'SECRETKEY', 'SECRETAUTH', 'Café De Linde', '2 koffie', 'cafe-de-linde']) {
      expect(logged).not.toContain(secret);
    }
    expect(log).toHaveBeenCalledWith('push_sent', expect.objectContaining({ id: '22222222-0000-4000-8000-000000000001', ok: 1, status_class: '2xx' }));
  });
});

describe('weekly owner digest e-mail rendering', () => {
  const digest: QueuedNotification = {
    id: '44444444-0000-4000-8000-000000000001',
    template: 'digest.weekly_for_venue',
    channel: 'email',
    recipient_email: 'rita@example.com',
    payload: {
      locale: 'nl-BE',
      venue_name: 'Café De Linde',
      venue_slug: 'cafe-de-linde',
      subject: 'Je week bij Café De Linde',
      body: 'Dit gebeurde er van 07/12 – 13/12:',
      lines: ['Reservaties: 12', 'Bestellingen: 3', 'Nieuwe volgers: 4', 'Stempels gegeven: 20', '<script>x</script>'],
      note: 'Tip: je hebt deze week nog geen actie geplaatst.',
      footer: 'Je krijgt dit omdat je eigenaar bent van Café De Linde op Primo.',
    },
  };

  it('renders the real numbers as a list, the tip and a link to Studio (escaped)', () => {
    const mail = renderMail(digest)!;
    expect(mail.subject).toBe('Je week bij Café De Linde');
    expect(mail.html).toContain('<li>Reservaties: 12</li>');
    expect(mail.html).toContain('<li>Stempels gegeven: 20</li>');
    expect(mail.html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(mail.html).not.toContain('<script>x');
    expect(mail.html).toContain('Tip: je hebt deze week nog geen actie geplaatst.');
    expect(mail.html).toContain('https://primoapp.org/studio/cafe-de-linde');
    expect(mail.text).toContain('- Nieuwe volgers: 4');
    expect(mail.text).toContain('Tip: je hebt deze week nog geen actie geplaatst.');
  });
});
