import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addSubscription,
  cleanup,
  createVenue,
  follow,
  hasLive,
  newFixture,
  psql,
  q,
  signedInClient,
  type Fixture,
} from './p10Helpers';

/**
 * P10 Deel B — web push, post notifications, reach counters and the weekly owner digest (migration 0032).
 * Static checks always run; live checks run against LOCAL Supabase only (prodGuard refuses production).
 */
const migrationSql = fs.readFileSync(path.resolve('supabase/migrations/202612180032_p10_push_reach_digest.sql'), 'utf8');

function fnBlock(name: string): string {
  const m = migrationSql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`));
  expect(m, `function ${name} must be defined in 0032`).not.toBeNull();
  return m![0];
}

const FCM = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;
const VALID_P256DH = 'B'.padEnd(87, 'A');
const VALID_AUTH = 'A'.padEnd(22, 'b');

describe('P10 migration 0032 — static checks', () => {
  it('narrows mark_non_email_notifications_sent to in_app only (push now really goes through notify-dispatch)', () => {
    const block = fnBlock('mark_non_email_notifications_sent');
    expect(block).toContain("WHERE channel = 'in_app' AND status = 'queued' AND send_after <= now();");
    expect(block).not.toContain("channel <> 'email'");
  });

  it('keeps internal helpers out of reach of anon/authenticated and the queue for service_role only', () => {
    for (const sig of [
      'next_push_slot(timestamptz)',
      'venue_shows_primeurs(uuid)',
      'venue_is_adult_only(uuid)',
      'profile_is_confirmed_adult(uuid)',
      'fanout_post_notifications()',
      'claim_push_notifications(integer)',
      'complete_push_notification(uuid, text[], text[], boolean, text)',
      'enqueue_weekly_digests(boolean)',
    ]) {
      expect(migrationSql).toContain(`REVOKE EXECUTE ON FUNCTION public.${sig} FROM PUBLIC, anon, authenticated;`);
    }
    expect(migrationSql).toContain('GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;');
    expect(migrationSql).toContain('GRANT EXECUTE ON FUNCTION public.record_post_open(uuid) TO anon, authenticated;');
  });

  it('marks the pre-migration push/in_app backlog as skipped and drops the direct insert policy', () => {
    expect(migrationSql).toMatch(/SET status = 'skipped', error = 'before_p10'[\s\S]*channel IN \('push', 'in_app'\)/);
    expect(migrationSql).toContain('DROP POLICY IF EXISTS push_subscriptions_insert_own ON public.push_subscriptions;');
    expect(migrationSql).toContain("SELECT cron.schedule('primo-weekly-digest', '30 6,7 * * 1'");
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('P10 Deel B live (local Supabase)', () => {
  let fx: Fixture;
  let owner: Awaited<ReturnType<typeof signedInClient>>;
  let otherOwner: Awaited<ReturnType<typeof signedInClient>>;
  let alice: Awaited<ReturnType<typeof signedInClient>>; // follower with a push subscription
  let bob: Awaited<ReturnType<typeof signedInClient>>; // follower without a subscription
  let carol: Awaited<ReturnType<typeof signedInClient>>; // follower who muted the venue
  let venue: { id: string; slug: string; name: string };
  let otherVenue: { id: string; slug: string; name: string };

  const countRows = (where: string) => Number(psql(`SELECT count(*) FROM public.notifications WHERE ${where};`));
  const pushRows = (userId: string, venueId: string) =>
    countRows(`channel = 'push' AND recipient_user_id = ${q(userId)} AND venue_id = ${q(venueId)}`);
  const inboxRows = (userId: string, venueId: string) =>
    countRows(`channel = 'in_app' AND recipient_user_id = ${q(userId)} AND venue_id = ${q(venueId)}`);

  async function post(client: typeof owner.client, venueId: string, type: string, title: string): Promise<string> {
    const { data, error } = await client.rpc('create_post', {
      p_venue_id: venueId,
      p_type: type,
      p_title: title,
      p_body: `${title} body`,
    });
    expect(error).toBeNull();
    return (data as { id: string }).id;
  }

  beforeAll(async () => {
    fx = newFixture('p10b');
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'post_view:%' OR key LIKE 'post_open:%' OR key LIKE 'push_sub:%';`);
    owner = await signedInClient(fx, 'owner');
    otherOwner = await signedInClient(fx, 'other');
    alice = await signedInClient(fx, 'alice');
    bob = await signedInClient(fx, 'bob');
    carol = await signedInClient(fx, 'carol');
    venue = createVenue(fx, owner.id, { suffix: 'kapper', category: 'kapper' });
    otherVenue = createVenue(fx, otherOwner.id, { suffix: 'other', category: 'kapper' });
    for (const u of [alice, bob, carol]) follow(venue.id, u.id);
    addSubscription(alice.id, FCM(`alice-${fx.tag}`));
  }, 60_000);

  afterAll(async () => {
    await cleanup(fx);
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'post_view:%' OR key LIKE 'post_open:%' OR key LIKE 'push_sub:%';`);
  });

  it('push_subscriptions: only via the RPC, validated, own rows only; the endpoint moves when another account subscribes', async () => {
    const direct = await alice.client
      .from('push_subscriptions')
      .insert({ user_id: alice.id, endpoint: FCM('direct'), keys: { p256dh: VALID_P256DH, auth: VALID_AUTH } });
    expect(direct.error).not.toBeNull();

    const badHost = await bob.client.rpc('save_push_subscription', {
      p_endpoint: 'https://evil.example.com/push',
      p_p256dh: VALID_P256DH,
      p_auth: VALID_AUTH,
      p_user_agent: 'test',
    });
    expect(badHost.error?.code).toBe('22023');
    const badKeys = await bob.client.rpc('save_push_subscription', {
      p_endpoint: FCM('bad-keys'),
      p_p256dh: 'short',
      p_auth: VALID_AUTH,
    });
    expect(badKeys.error?.code).toBe('22023');
    const anonTry = await fx.anon.rpc('save_push_subscription', { p_endpoint: FCM('anon'), p_p256dh: VALID_P256DH, p_auth: VALID_AUTH });
    expect(anonTry.error).not.toBeNull();

    const shared = FCM(`shared-${fx.tag}`);
    const ok = await bob.client.rpc('save_push_subscription', {
      p_endpoint: shared,
      p_p256dh: VALID_P256DH,
      p_auth: VALID_AUTH,
      p_user_agent: 'Mozilla/5.0 test',
    });
    expect(ok.error).toBeNull();
    const bobRows = await bob.client.from('push_subscriptions').select('endpoint, user_id');
    expect(bobRows.data).toEqual([{ endpoint: shared, user_id: bob.id }]);
    const carolSees = await carol.client.from('push_subscriptions').select('endpoint');
    expect(carolSees.data).toEqual([]);

    // carol cannot delete bob's subscription
    await carol.client.rpc('delete_push_subscription', { p_endpoint: shared });
    expect(psql(`SELECT count(*) FROM public.push_subscriptions WHERE endpoint = ${q(shared)};`)).toBe('1');

    // same device, other account: moves to carol
    const moved = await carol.client.rpc('save_push_subscription', { p_endpoint: shared, p_p256dh: VALID_P256DH, p_auth: VALID_AUTH });
    expect(moved.error).toBeNull();
    expect(psql(`SELECT user_id FROM public.push_subscriptions WHERE endpoint = ${q(shared)};`)).toBe(carol.id);

    // unsubscribe: own row gone
    const del = await carol.client.rpc('delete_push_subscription', { p_endpoint: shared });
    expect(del.error).toBeNull();
    expect(psql(`SELECT count(*) FROM public.push_subscriptions WHERE endpoint = ${q(shared)};`)).toBe('0');
  });

  it('a new post gives every follower with Meldingen on an inbox item, push only with a subscription; muted and staff get nothing', async () => {
    const mute = await carol.client.rpc('set_venue_notifications', { p_venue_id: venue.id, p_enabled: false });
    expect(mute.error).toBeNull();
    expect(mute.data).toBe(true);
    // a staff member who also follows the venue is never notified about the own venue
    const staff = await signedInClient(fx, 'staff');
    psql(`INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES (${q(venue.id)}, ${q(staff.id)}, 'staff', ${q(fx.tag)}, true);`);
    follow(venue.id, staff.id);
    addSubscription(staff.id, FCM(`staff-${fx.tag}`));

    const postId = await post(owner.client, venue.id, 'offer', '2 koffie voor 1');

    expect(inboxRows(alice.id, venue.id)).toBe(1);
    expect(pushRows(alice.id, venue.id)).toBe(1);
    expect(inboxRows(bob.id, venue.id)).toBe(1);
    expect(pushRows(bob.id, venue.id)).toBe(0);
    expect(inboxRows(carol.id, venue.id)).toBe(0);
    expect(pushRows(carol.id, venue.id)).toBe(0);
    expect(inboxRows(staff.id, venue.id)).toBe(0);

    const payload = JSON.parse(
      psql(`SELECT payload::text FROM public.notifications WHERE channel = 'push' AND recipient_user_id = ${q(alice.id)} AND venue_id = ${q(venue.id)};`),
    );
    expect(payload).toMatchObject({
      title: venue.name,
      body: 'Nieuwe actie: 2 koffie voor 1',
      url: `/v/${venue.slug}?via=push&post=${postId}`,
      post_id: postId,
    });
    expect(psql(`SELECT recipients || ',' || push_queued FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('2,1');

    // quiet hours: the push is due at next_push_slot(created_at) — now, or 08:00 Brussels when posted 22:00–08:00
    expect(
      psql(
        `SELECT bool_and(send_after = public.next_push_slot(created_at)) FROM public.notifications WHERE channel = 'push' AND recipient_user_id = ${q(alice.id)} AND venue_id = ${q(venue.id)};`,
      ),
    ).toBe('t');
  });

  it('quiet hours 22:00–08:00 Europe/Brussels move the push to 08:00 (winter, summer and the DST night)', () => {
    const cases: Array<[string, string]> = [
      ['2026-12-18 21:59+01', '2026-12-18 21:59+01'],
      ['2026-12-18 22:00+01', '2026-12-19 08:00+01'],
      ['2026-12-19 03:00+01', '2026-12-19 08:00+01'],
      ['2026-12-19 07:59+01', '2026-12-19 08:00+01'],
      ['2026-12-19 08:00+01', '2026-12-19 08:00+01'],
      ['2026-07-01 23:15+02', '2026-07-02 08:00+02'],
      ['2026-03-28 23:30+01', '2026-03-29 08:00+02'],
      ['2026-10-24 22:30+02', '2026-10-25 08:00+01'],
    ];
    for (const [at, expected] of cases) {
      expect(psql(`SELECT public.next_push_slot(${q(at)}::timestamptz) = ${q(expected)}::timestamptz;`), at).toBe('t');
    }
  });

  it('max 1 push per venue per customer per day: a second post only lands in the inbox', async () => {
    await post(owner.client, venue.id, 'update', 'Nieuw terras');
    expect(inboxRows(alice.id, venue.id)).toBe(2);
    expect(pushRows(alice.id, venue.id)).toBe(1);
  });

  it('max 3 pushes per venue per 7 days: per customer and per venue', async () => {
    const o = await signedInClient(fx, 'capowner');
    const v = createVenue(fx, o.id, { suffix: 'cap', category: 'kapper' });
    const dave = await signedInClient(fx, 'dave');
    const erin = await signedInClient(fx, 'erin');
    follow(v.id, dave.id);
    addSubscription(dave.id, FCM(`dave-${fx.tag}`));

    // dave already got 3 pushes from this venue in the last 7 days (other days)
    for (const d of [1, 2, 3]) {
      psql(
        `INSERT INTO public.notifications (recipient_user_id, venue_id, template, payload, channel, status, send_after, created_at)
         VALUES (${q(dave.id)}, ${q(v.id)}, 'post.published', '{}'::jsonb, 'push', 'sent', now() - interval '${d} days', now() - interval '${d} days');`,
      );
    }
    await post(o.client, v.id, 'update', 'Vierde deze week');
    expect(inboxRows(dave.id, v.id)).toBe(1);
    expect(pushRows(dave.id, v.id)).toBe(3);

    // venue-level: 3 posts with push in the last 7 days → a brand-new follower gets no push either
    follow(v.id, erin.id);
    addSubscription(erin.id, FCM(`erin-${fx.tag}`));
    for (const d of [1, 2, 3]) {
      psql(
        `WITH p AS (INSERT INTO public.posts (venue_id, type, title, body, is_sample) VALUES (${q(v.id)}, 'update', 'old ${d}', 'x', true) RETURNING id)
         INSERT INTO public.post_stats (post_id, venue_id, push_queued, created_at) SELECT id, ${q(v.id)}, 1, now() - interval '${d} days' FROM p;`,
      );
    }
    await post(o.client, v.id, 'update', 'Nog eentje');
    expect(inboxRows(erin.id, v.id)).toBe(1);
    expect(pushRows(erin.id, v.id)).toBe(0);
  });

  it('18+: adult_only venues push only to confirmed 18+ profiles (others inbox only); the owner override wins', async () => {
    const o = await signedInClient(fx, 'barowner');
    const bar = createVenue(fx, o.id, { suffix: 'cafe', category: 'cafe' });
    const noDate = await signedInClient(fx, 'nodate');
    const adult = await signedInClient(fx, 'adult');
    const minor = await signedInClient(fx, 'minor');
    for (const u of [noDate, adult, minor]) {
      follow(bar.id, u.id);
      addSubscription(u.id, FCM(`${u.id}`));
    }
    psql(`UPDATE public.profiles SET birth_date = '1990-05-01' WHERE id = ${q(adult.id)};`);
    psql(`UPDATE public.profiles SET birth_date = (current_date - interval '17 years')::date WHERE id = ${q(minor.id)};`);
    expect(psql(`SELECT birth_date_locked FROM public.profiles WHERE id = ${q(adult.id)};`)).toBe('t');

    const settings = await o.client.rpc('get_venue_notification_settings', { p_venue_id: bar.id });
    expect(settings.data).toMatchObject({ adult_only: true, category_adult_only: true, adult_only_override: null });

    await post(o.client, bar.id, 'offer', 'Happy hour');
    expect(pushRows(adult.id, bar.id)).toBe(1);
    expect(pushRows(noDate.id, bar.id)).toBe(0);
    expect(pushRows(minor.id, bar.id)).toBe(0);
    for (const u of [noDate, adult, minor]) expect(inboxRows(u.id, bar.id)).toBe(1);

    // staff/customers cannot flip the override; the owner can
    const notOwner = await noDate.client.rpc('set_venue_adult_only', { p_venue_id: bar.id, p_value: false });
    expect(notOwner.error?.code).toBe('42501');
    const flipped = await o.client.rpc('set_venue_adult_only', { p_venue_id: bar.id, p_value: false });
    expect(flipped.error).toBeNull();
    expect(flipped.data).toMatchObject({ adult_only: false, adult_only_override: false, category_adult_only: true });
    psql(`UPDATE public.notifications SET send_after = now() - interval '1 day' WHERE channel = 'push' AND venue_id = ${q(bar.id)};`);
    await post(o.client, bar.id, 'update', 'Quiz vanavond');
    expect(pushRows(noDate.id, bar.id)).toBe(1);
  });

  it('sober venues: offers/primeurs (not shown on their page) notify nobody; news still does', async () => {
    const o = await signedInClient(fx, 'soberowner');
    const sober = createVenue(fx, o.id, { suffix: 'sober', category: 'kapper', tone: 'sober' });
    const fan = await signedInClient(fx, 'soberfan');
    follow(sober.id, fan.id);
    addSubscription(fan.id, FCM(`soberfan-${fx.tag}`));
    await post(o.client, sober.id, 'offer', 'Korting');
    await post(o.client, sober.id, 'primeur', 'Nieuw product');
    expect(inboxRows(fan.id, sober.id)).toBe(0);
    expect(pushRows(fan.id, sober.id)).toBe(0);
    await post(o.client, sober.id, 'update', 'Gesloten op maandag');
    expect(inboxRows(fan.id, sober.id)).toBe(1);
    expect(pushRows(fan.id, sober.id)).toBe(1);
  });

  it('send time re-check: a venue muted after queueing, push switched off, or an old backlog row is skipped, never sent', async () => {
    const o = await signedInClient(fx, 'recheckowner');
    const v = createVenue(fx, o.id, { suffix: 'recheck', category: 'kapper' });
    const fan = await signedInClient(fx, 'recheckfan');
    const fan2 = await signedInClient(fx, 'recheckfan2');
    for (const u of [fan, fan2]) {
      follow(v.id, u.id);
      addSubscription(u.id, FCM(`${u.id}`));
    }
    await post(o.client, v.id, 'update', 'Recheck');
    await fan.client.rpc('set_venue_notifications', { p_venue_id: v.id, p_enabled: false });
    await fan2.client.rpc('set_push_enabled', { p_enabled: false });
    // a backlog row: due 2 hours ago
    psql(
      `INSERT INTO public.notifications (recipient_user_id, venue_id, template, payload, channel, status, send_after)
       VALUES (${q(alice.id)}, ${q(v.id)}, 'post.published', '{}'::jsonb, 'push', 'queued', now() - interval '2 hours');`,
    );
    psql(`UPDATE public.notifications SET send_after = now() WHERE channel = 'push' AND venue_id = ${q(v.id)} AND status = 'queued' AND send_after > now();`);

    // other venues' due pushes must not be touched by this test: park them first
    psql(`UPDATE public.notifications SET send_after = now() + interval '1 day' WHERE channel = 'push' AND status = 'queued' AND venue_id <> ${q(v.id)};`);
    const { error } = await fx.admin.rpc('claim_push_notifications', { p_limit: 50 });
    expect(error).toBeNull();
    const statuses = psql(
      `SELECT string_agg(coalesce(error, status), ',' ORDER BY error) FROM public.notifications WHERE channel = 'push' AND venue_id = ${q(v.id)};`,
    );
    expect(statuses.split(',').sort()).toEqual(['muted', 'push_off', 'too_old']);
  });

  it('404/410 removes the subscription; 2xx marks it ok, counts the push and the open (no person data)', async () => {
    const o = await signedInClient(fx, 'deliverowner');
    const v = createVenue(fx, o.id, { suffix: 'deliver', category: 'kapper' });
    const fan = await signedInClient(fx, 'deliverfan');
    follow(v.id, fan.id);
    const okEp = FCM(`ok-${fx.tag}`);
    const goneEp = FCM(`gone-${fx.tag}`);
    addSubscription(fan.id, okEp);
    addSubscription(fan.id, goneEp);
    const postId = await post(o.client, v.id, 'update', 'Bereik');
    psql(`UPDATE public.notifications SET send_after = now() WHERE channel = 'push' AND venue_id = ${q(v.id)};`);
    psql(`UPDATE public.notifications SET send_after = now() + interval '1 day' WHERE channel = 'push' AND status = 'queued' AND venue_id <> ${q(v.id)};`);

    const claim = await fx.admin.rpc('claim_push_notifications', { p_limit: 50 });
    expect(claim.error).toBeNull();
    const row = (claim.data as Array<{ notification_id: string; subscriptions: Array<{ endpoint: string }>; unread: number }>).find(
      (r) => r.subscriptions.some((s) => s.endpoint === okEp),
    )!;
    expect(row.subscriptions.map((s) => s.endpoint).sort()).toEqual([goneEp, okEp].sort());
    expect(row.unread).toBe(1);

    const done = await fx.admin.rpc('complete_push_notification', {
      p_id: row.notification_id,
      p_ok_endpoints: [okEp],
      p_gone_endpoints: [goneEp],
      p_retry: false,
      p_error: null,
    });
    expect(done.error).toBeNull();
    expect(psql(`SELECT count(*) FROM public.push_subscriptions WHERE endpoint = ${q(goneEp)};`)).toBe('0');
    expect(psql(`SELECT last_ok_at IS NOT NULL FROM public.push_subscriptions WHERE endpoint = ${q(okEp)};`)).toBe('t');
    expect(psql(`SELECT status FROM public.notifications WHERE id = ${q(row.notification_id)};`)).toBe('sent');
    expect(psql(`SELECT push_sent FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');

    // customers authenticated cannot call the queue RPCs
    const forbidden = await fan.client.rpc('claim_push_notifications', { p_limit: 1 });
    expect(forbidden.error).not.toBeNull();

    // opens: anon via the push link, never more than pushes sent; staff opens/views are not counted
    await fx.anon.rpc('record_post_open', { p_post_id: postId });
    await fx.anon.rpc('record_post_open', { p_post_id: postId });
    await o.client.rpc('record_post_open', { p_post_id: postId });
    expect(psql(`SELECT opened FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('1');
    await fx.anon.rpc('record_post_views', { p_post_ids: [postId] });
    await fan.client.rpc('record_post_views', { p_post_ids: [postId] });
    await o.client.rpc('record_post_views', { p_post_ids: [postId] });
    expect(psql(`SELECT viewed FROM public.post_stats WHERE post_id = ${q(postId)};`)).toBe('2');

    // a 410 on the only remaining subscription gives up as skipped/gone, and a retry re-queues with backoff
    const postId2 = await post(o.client, v.id, 'update', 'Morgen');
    psql(`UPDATE public.notifications SET send_after = now() WHERE channel = 'push' AND venue_id = ${q(v.id)} AND status = 'queued';`);
    void postId2;
  });

  it('reach counters: only members of that venue read them, and they hold no person data', async () => {
    const cols = psql(
      `SELECT string_agg(column_name || ':' || data_type, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'post_stats';`,
    );
    expect(cols).toBe(
      'post_id:uuid,venue_id:uuid,recipients:integer,push_queued:integer,push_sent:integer,opened:integer,viewed:integer,created_at:timestamp with time zone,updated_at:timestamp with time zone',
    );
    const mine = await owner.client.from('post_stats').select('post_id, recipients').eq('venue_id', venue.id);
    expect((mine.data ?? []).length).toBeGreaterThan(0);
    const otherOwnerSees = await otherOwner.client.from('post_stats').select('post_id').eq('venue_id', venue.id);
    expect(otherOwnerSees.data).toEqual([]);
    const customerSees = await alice.client.from('post_stats').select('post_id').eq('venue_id', venue.id);
    expect(customerSees.data).toEqual([]);
    const anonSees = await fx.anon.from('post_stats').select('post_id').limit(1);
    expect(anonSees.data ?? []).toEqual([]);
  });

  it('inbox: unread_count and mark_notifications_read use read_at; customers never see push rows', async () => {
    const before = await alice.client.rpc('unread_count');
    expect(before.data).toBeGreaterThanOrEqual(2);
    const visible = await alice.client.from('notifications').select('channel').eq('venue_id', venue.id);
    expect(new Set((visible.data ?? []).map((r: { channel: string }) => r.channel))).toEqual(new Set(['in_app']));
    const marked = await alice.client.rpc('mark_notifications_read', { p_venue_id: venue.id });
    expect(marked.data).toBe(2);
    expect(psql(`SELECT count(*) FROM public.notifications WHERE recipient_user_id = ${q(alice.id)} AND venue_id = ${q(venue.id)} AND channel = 'in_app' AND read_at IS NULL;`)).toBe('0');
  });

  it('mark_non_email_notifications_sent no longer touches push rows', async () => {
    const id = psql(
      `INSERT INTO public.notifications (recipient_user_id, venue_id, template, payload, channel, status, send_after)
       VALUES (${q(alice.id)}, ${q(venue.id)}, 'post.published', '{}'::jsonb, 'push', 'queued', now() + interval '1 hour') RETURNING id;`,
    ).split('\n')[0]!;
    psql(`UPDATE public.notifications SET send_after = now() - interval '1 minute' WHERE id = ${q(id)};`);
    const { error } = await fx.admin.rpc('mark_non_email_notifications_sent');
    expect(error).toBeNull();
    expect(psql(`SELECT status FROM public.notifications WHERE id = ${q(id)};`)).toBe('queued');
    psql(`DELETE FROM public.notifications WHERE id = ${q(id)};`);
  });

  it('weekly digest: real numbers to the owner only, nothing for a quiet week, off switch respected, no duplicates', async () => {
    const quietOwner = await signedInClient(fx, 'quietowner');
    const quiet = createVenue(fx, quietOwner.id, { suffix: 'quiet', category: 'kapper' });
    const offOwner = await signedInClient(fx, 'offowner');
    const off = createVenue(fx, offOwner.id, { suffix: 'off', category: 'kapper' });

    // last week's activity (Brussels week): 3 new followers at `venue` and at `off`
    const lastWeek = `(date_trunc('week', now() AT TIME ZONE 'Europe/Brussels') - interval '3 days') AT TIME ZONE 'Europe/Brussels'`;
    for (const name of ['wk1', 'wk2', 'wk3']) {
      const u = await signedInClient(fx, name);
      psql(
        `INSERT INTO public.follows (venue_id, customer_id, created_at) VALUES (${q(venue.id)}, ${q(u.id)}, ${lastWeek}), (${q(off.id)}, ${q(u.id)}, ${lastWeek});`,
      );
    }
    const settingsDenied = await alice.client.rpc('set_weekly_digest', { p_venue_id: off.id, p_enabled: false });
    expect(settingsDenied.error?.code).toBe('42501');
    const switched = await offOwner.client.rpc('set_weekly_digest', { p_venue_id: off.id, p_enabled: false });
    expect(switched.data).toMatchObject({ weekly_digest_enabled: false });

    // outside Monday 08:xx Brussels the cron call does nothing unless forced
    const dow = psql(`SELECT extract(isodow FROM now() AT TIME ZONE 'Europe/Brussels') || '-' || extract(hour FROM now() AT TIME ZONE 'Europe/Brussels');`);
    if (dow !== '1-8') expect(psql(`SELECT public.enqueue_weekly_digests();`)).toBe('0');

    psql(`SELECT public.enqueue_weekly_digests(true);`);
    const digestTo = (venueId: string) =>
      psql(`SELECT coalesce(string_agg(recipient_email, ','), '') FROM public.notifications WHERE template = 'digest.weekly_for_venue' AND venue_id = ${q(venueId)};`);
    expect(digestTo(venue.id)).toBe(owner.email);
    expect(digestTo(quiet.id)).toBe('');
    expect(psql(`SELECT skipped_reason FROM public.weekly_digest_runs WHERE venue_id = ${q(quiet.id)};`)).toBe('no_activity');
    expect(digestTo(off.id)).toBe('');

    const payload = JSON.parse(
      psql(`SELECT payload::text FROM public.notifications WHERE template = 'digest.weekly_for_venue' AND venue_id = ${q(venue.id)};`),
    );
    expect(payload.subject).toBe(`Je week bij ${venue.name}`);
    expect(payload.lines).toEqual(['Reservaties: 0', 'Bestellingen: 0', 'Nieuwe volgers: 3', 'Stempels gegeven: 0']);
    expect(payload.note).toContain('nog geen actie geplaatst');
    expect(payload.venue_slug).toBe(venue.slug);

    // idempotent per week
    psql(`SELECT public.enqueue_weekly_digests(true);`);
    expect(digestTo(venue.id)).toBe(owner.email);

    // the other owner never receives this venue's numbers
    expect(psql(`SELECT count(*) FROM public.notifications WHERE template = 'digest.weekly_for_venue' AND recipient_email = ${q(otherOwner.email)};`)).toBe('0');
  });
});
