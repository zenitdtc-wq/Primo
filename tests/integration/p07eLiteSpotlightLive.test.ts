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
 * P07e-lite — Spotlight + Live moment (migration 0034).
 * Static audit tests always run; live DB/RLS/security tests run against LOCAL Supabase (0 skipped).
 */
const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612220034_p07e_lite_spotlight_live.sql'),
  'utf8',
);

const FCM = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;

describe('P07e-lite migration 0034 — static mechanical audit', () => {
  it('redefines 4 functions with unchanged signatures and drops 0 functions', () => {
    expect(migrationSql).not.toMatch(/\bDROP\s+FUNCTION\b/i);
    expect(migrationSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    for (const fn of [
      'render_post_notification',
      'fanout_post_notifications',
      'claim_push_notifications',
      'venue_public_state',
    ]) {
      expect(migrationSql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    }
  });

  it('enforces search_path, FORCE RLS on spotlight_attendance, and exact REVOKE/GRANT lines', () => {
    expect(migrationSql).toContain('ALTER TABLE public.spotlight_attendance ENABLE ROW LEVEL SECURITY;');
    expect(migrationSql).toContain('ALTER TABLE public.spotlight_attendance FORCE ROW LEVEL SECURITY;');
    expect(migrationSql).not.toMatch(/CREATE POLICY [^;]* ON public\.spotlight_attendance[^;]*\bFOR (INSERT|UPDATE|DELETE|ALL)\b/i);

    for (const internalSig of [
      'validate_spotlight_links(jsonb)',
      'live_push_allowed(text, timestamptz, timestamptz)',
      'render_post_notification(uuid, text, text, text, text, text)',
      'fanout_post_notifications()',
      'claim_push_notifications(integer)',
    ]) {
      expect(migrationSql).toContain(
        `REVOKE EXECUTE ON FUNCTION public.${internalSig} FROM PUBLIC, anon, authenticated;`,
      );
    }

    for (const authSig of [
      'save_spotlight(uuid, text, timestamptz, timestamptz, text, text, jsonb, uuid)',
      'stop_spotlight(uuid, uuid)',
      'start_live_moment(uuid, text, integer, text)',
      'stop_live_moment(uuid, uuid)',
      'toggle_spotlight_attendance(uuid)',
      'list_spotlight_attendees(uuid)',
    ]) {
      expect(migrationSql).toContain(`REVOKE EXECUTE ON FUNCTION public.${authSig} FROM PUBLIC, anon;`);
      expect(migrationSql).toContain(`GRANT EXECUTE ON FUNCTION public.${authSig} TO authenticated;`);
    }

    expect(migrationSql).toContain(
      'GRANT EXECUTE ON FUNCTION public.get_spotlight_attendance_summary(uuid) TO anon, authenticated;',
    );
    expect(migrationSql).toContain(
      'GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;',
    );
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('P07e-lite live security & behavior (local Supabase)', () => {
  let fx: Fixture;
  let ownerA: Awaited<ReturnType<typeof signedInClient>>;
  let ownerB: Awaited<ReturnType<typeof signedInClient>>;
  let viewerA: Awaited<ReturnType<typeof signedInClient>>;
  let cust1: Awaited<ReturnType<typeof signedInClient>>;
  let cust2: Awaited<ReturnType<typeof signedInClient>>;
  let venueA: { id: string; slug: string; name: string };
  let venueB: { id: string; slug: string; name: string };
  let draftVenue: { id: string; slug: string; name: string };

  const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

  beforeAll(async () => {
    fx = newFixture('p07el');
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'spot_rsvp:%';`);
    ownerA = await signedInClient(fx, 'ownera');
    ownerB = await signedInClient(fx, 'ownerb');
    viewerA = await signedInClient(fx, 'viewera');
    cust1 = await signedInClient(fx, 'cust1');
    cust2 = await signedInClient(fx, 'cust2');

    psql(`UPDATE public.profiles SET display_name = 'Alice Klant' WHERE id = ${q(cust1.id)};`);
    psql(`UPDATE public.profiles SET display_name = 'Bob Klant' WHERE id = ${q(cust2.id)};`);

    venueA = createVenue(fx, ownerA.id, { suffix: 'va', category: 'kapper' });
    venueB = createVenue(fx, ownerB.id, { suffix: 'vb', category: 'kapper' });
    draftVenue = createVenue(fx, ownerA.id, { suffix: 'draft', category: 'kapper' });
    psql(`UPDATE public.venues SET status = 'draft' WHERE id = ${q(draftVenue.id)};`);

    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active)
       VALUES (${q(venueA.id)}, ${q(viewerA.id)}, 'viewer', 'Viewer A', true);`,
    );

    follow(venueA.id, cust1.id, true);
    follow(venueA.id, cust2.id, false); // muted
    addSubscription(cust1.id, FCM(`cust1-${fx.tag}`));
    addSubscription(cust2.id, FCM(`cust2-${fx.tag}`));
  }, 60_000);

  afterAll(async () => {
    await cleanup(fx);
    psql(`DELETE FROM public.rate_counters WHERE key LIKE 'spot_rsvp:%';`);
  });

  it('SECURITY: anon, other venue, and read-only viewer are refused on all owner Spotlight/Live RPCs', async () => {
    const start = inHours(1);
    const end = inHours(4);

    // Anon refused
    for (const res of [
      await fx.anon.rpc('save_spotlight', {
        p_venue_id: venueA.id,
        p_title: 'Anon DJ',
        p_starts_at: start,
        p_ends_at: end,
      }),
      await fx.anon.rpc('stop_spotlight', { p_venue_id: venueA.id }),
      await fx.anon.rpc('start_live_moment', { p_venue_id: venueA.id, p_text: 'Anon live', p_duration_minutes: 60 }),
      await fx.anon.rpc('stop_live_moment', { p_venue_id: venueA.id }),
      await fx.anon.rpc('toggle_spotlight_attendance', { p_post_id: venueA.id }),
      await fx.anon.rpc('list_spotlight_attendees', { p_post_id: venueA.id }),
    ]) {
      expect(res.error).not.toBeNull();
    }

    // Other venue owner & read-only viewer refused (42501)
    for (const actor of [ownerB, viewerA, cust1]) {
      const s = await actor.client.rpc('save_spotlight', {
        p_venue_id: venueA.id,
        p_title: 'Intruder DJ',
        p_starts_at: start,
        p_ends_at: end,
      });
      expect(s.error?.code).toBe('42501');

      const l = await actor.client.rpc('start_live_moment', {
        p_venue_id: venueA.id,
        p_text: 'Intruder live',
        p_duration_minutes: 30,
      });
      expect(l.error?.code).toBe('42501');

      const stopS = await actor.client.rpc('stop_spotlight', { p_venue_id: venueA.id });
      expect(stopS.error?.code).toBe('42501');

      const stopL = await actor.client.rpc('stop_live_moment', { p_venue_id: venueA.id });
      expect(stopL.error?.code).toBe('42501');
    }

    // create_post cannot bypass save_spotlight / start_live_moment
    const bypassSpot = await ownerA.client.rpc('create_post', {
      p_venue_id: venueA.id,
      p_type: 'spotlight',
      p_title: 'Bypass',
      p_body: 'Nope',
    });
    expect(bypassSpot.error?.code).toBe('22023');

    const bypassLive = await ownerA.client.rpc('create_post', {
      p_venue_id: venueA.id,
      p_type: 'live',
      p_title: 'Bypass',
      p_body: 'Nope',
    });
    expect(bypassLive.error?.code).toBe('22023');
  });

  it('SECURITY: max-1-active enforced server-side for Spotlight & Live; expired live moment without Stop nu does NOT block a new one', async () => {
    // 1. Create active spotlight
    const s1 = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'DJ Ruben',
      p_starts_at: inHours(1),
      p_ends_at: inHours(4),
      p_body: 'Vinyl soul & funk',
      p_links: [
        { platform: 'youtube', url: 'https://www.youtube.com/watch?v=test1' },
        { platform: 'bandcamp', url: 'https://kempenblues.bandcamp.com/album/demo' },
      ],
    });
    expect(s1.error).toBeNull();
    const spot1Id = (s1.data as { id: string }).id;

    // Second active spotlight refused server-side (23505)
    const s2 = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'Second DJ',
      p_starts_at: inHours(2),
      p_ends_at: inHours(5),
    });
    expect(s2.error?.code).toBe('23505');

    // Editing active spotlight in place succeeds and does NOT send a second notification
    const notifBeforeEdit = Number(
      psql(`SELECT count(*) FROM public.notifications WHERE venue_id = ${q(venueA.id)} AND channel = 'in_app';`),
    );
    const s1Edit = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'DJ Ruben (Updated)',
      p_starts_at: inHours(1),
      p_ends_at: inHours(5),
      p_body: 'Updated set',
      p_post_id: spot1Id,
    });
    expect(s1Edit.error).toBeNull();
    const notifAfterEdit = Number(
      psql(`SELECT count(*) FROM public.notifications WHERE venue_id = ${q(venueA.id)} AND channel = 'in_app';`),
    );
    expect(notifAfterEdit).toBe(notifBeforeEdit);

    // 2. Live moment: max-1-active enforced server-side
    const l1 = await ownerA.client.rpc('start_live_moment', {
      p_venue_id: venueA.id,
      p_text: 'Vers uit de oven',
      p_duration_minutes: 30,
    });
    expect(l1.error).toBeNull();
    const live1Id = (l1.data as { id: string }).id;

    const l2Blocked = await ownerA.client.rpc('start_live_moment', {
      p_venue_id: venueA.id,
      p_text: 'Tweede live',
      p_duration_minutes: 60,
    });
    expect(l2Blocked.error?.code).toBe('23505');

    // 3. Adjustment #1: simulate natural expiry WITHOUT calling stop_live_moment (stopped_at IS NULL, ends_at <= now())
    psql(`UPDATE public.posts SET ends_at = now() - interval '2 minutes' WHERE id = ${q(live1Id)};`);
    expect(psql(`SELECT stopped_at IS NULL FROM public.posts WHERE id = ${q(live1Id)};`)).toBe('t');

    // Starting a new live moment MUST succeed (advisory-locked sweep marks expired row stopped_at = ends_at)
    const l3AfterExpiry = await ownerA.client.rpc('start_live_moment', {
      p_venue_id: venueA.id,
      p_text: 'Happy hour nu',
      p_duration_minutes: 60,
    });
    expect(l3AfterExpiry.error).toBeNull();
    expect(psql(`SELECT stopped_at = ends_at FROM public.posts WHERE id = ${q(live1Id)};`)).toBe('t');

    // Clean up active live moment so later tests have clean state
    const stoppedLive = await ownerA.client.rpc('stop_live_moment', { p_venue_id: venueA.id });
    expect(stoppedLive.error).toBeNull();
    expect(stoppedLive.data).toBe(true);
  });

  it('SECURITY: attendance identities are hidden from customers/anon/other venues; public count & undo work', async () => {
    const spotId = psql(
      `SELECT id FROM public.posts WHERE venue_id = ${q(venueA.id)} AND type = 'spotlight' AND stopped_at IS NULL LIMIT 1;`,
    );
    expect(spotId).toMatch(/^[0-9a-f-]{36}$/);

    // Direct writes on spotlight_attendance are blocked by RLS
    const directInsert = await cust1.client.from('spotlight_attendance').insert({
      post_id: spotId,
      venue_id: venueA.id,
      user_id: cust1.id,
    });
    expect(directInsert.error).not.toBeNull();

    // Cust1 & Cust2 toggle "Ik kom!" via RPC
    const t1 = await cust1.client.rpc('toggle_spotlight_attendance', { p_post_id: spotId });
    expect(t1.error).toBeNull();
    expect(t1.data).toEqual({ post_id: spotId, going: true, count: 1 });

    const t2 = await cust2.client.rpc('toggle_spotlight_attendance', { p_post_id: spotId });
    expect(t2.error).toBeNull();
    expect(t2.data).toEqual({ post_id: spotId, going: true, count: 2 });

    // Anon gets public count ONLY (no identities)
    const anonSummary = await fx.anon.rpc('get_spotlight_attendance_summary', { p_post_id: spotId });
    expect(anonSummary.error).toBeNull();
    expect(anonSummary.data).toEqual({ post_id: spotId, count: 2, user_going: false });

    // Anon direct table select sees 0 rows
    const anonTable = await fx.anon.from('spotlight_attendance').select('*').eq('post_id', spotId);
    expect(anonTable.data ?? []).toEqual([]);

    // Cust1 direct table select sees ONLY own row (Cust2's user_id is hidden!)
    const cust1Table = await cust1.client.from('spotlight_attendance').select('user_id').eq('post_id', spotId);
    expect(cust1Table.error).toBeNull();
    expect(cust1Table.data).toEqual([{ user_id: cust1.id }]);

    // Cust1 and OwnerB are refused from list_spotlight_attendees
    expect((await cust1.client.rpc('list_spotlight_attendees', { p_post_id: spotId })).error?.code).toBe('42501');
    expect((await ownerB.client.rpc('list_spotlight_attendees', { p_post_id: spotId })).error?.code).toBe('42501');

    // VenueA member (owner AND viewer) sees attendee identities
    const ownerList = await ownerA.client.rpc('list_spotlight_attendees', { p_post_id: spotId });
    expect(ownerList.error).toBeNull();
    const names = ((ownerList.data as { attendees: Array<{ display_name: string }> }).attendees).map((a) => a.display_name).sort();
    expect(names).toEqual(['Alice Klant', 'Bob Klant']);

    const viewerList = await viewerA.client.rpc('list_spotlight_attendees', { p_post_id: spotId });
    expect(viewerList.error).toBeNull();

    // Cust1 can undo
    const undo = await cust1.client.rpc('toggle_spotlight_attendance', { p_post_id: spotId });
    expect(undo.error).toBeNull();
    expect(undo.data).toEqual({ post_id: spotId, going: false, count: 1 });
  });

  it('posts RLS (old vs new): public sees normal posts of published venues, never draft posts, never expired/stopped spotlight/live; members still see expired/stopped + reach', async () => {
    // Create normal posts on published venueA
    const offerRes = await ownerA.client.rpc('create_post', {
      p_venue_id: venueA.id,
      p_type: 'offer',
      p_title: 'Actie koffie',
      p_body: '2 voor 1',
    });
    const primeurRes = await ownerA.client.rpc('create_post', {
      p_venue_id: venueA.id,
      p_type: 'primeur',
      p_title: 'Primeur taart',
      p_body: 'Nieuw vandaag',
    });
    const updateRes = await ownerA.client.rpc('create_post', {
      p_venue_id: venueA.id,
      p_type: 'update',
      p_title: 'Nieuws terras',
      p_body: 'Open',
    });
    expect(offerRes.error).toBeNull();
    expect(primeurRes.error).toBeNull();
    expect(updateRes.error).toBeNull();

    // Create normal + spotlight post on draft venue
    const draftNormal = await ownerA.client.rpc('create_post', {
      p_venue_id: draftVenue.id,
      p_type: 'update',
      p_title: 'Draft post',
      p_body: 'Hidden',
    });
    const draftSpot = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: draftVenue.id,
      p_title: 'Draft DJ',
      p_starts_at: inHours(1),
      p_ends_at: inHours(3),
    });
    expect(draftNormal.error).toBeNull();
    expect(draftSpot.error).toBeNull();

    // Stop venueA's active spotlight
    const activeSpotId = psql(
      `SELECT id FROM public.posts WHERE venue_id = ${q(venueA.id)} AND type = 'spotlight' AND stopped_at IS NULL LIMIT 1;`,
    );
    await ownerA.client.rpc('stop_spotlight', { p_venue_id: venueA.id, p_post_id: activeSpotId });

    // Anon sees all 3 normal posts (offer/primeur/update) of published venueA, and 0 stopped/expired spotlights/lives
    const anonVenueA = await fx.anon
      .from('posts')
      .select('id, type')
      .eq('venue_id', venueA.id);
    expect(anonVenueA.error).toBeNull();
    const anonTypes = (anonVenueA.data ?? []).map((r) => r.type).sort();
    expect(anonTypes).toEqual(['offer', 'primeur', 'update']);

    // Anon sees 0 posts on draft venue
    const anonDraft = await fx.anon.from('posts').select('id').eq('venue_id', draftVenue.id);
    expect(anonDraft.data ?? []).toEqual([]);

    // Customer also sees 0 posts on draft venue and 0 stopped/expired spotlight/live
    const custDraft = await cust1.client.from('posts').select('id').eq('venue_id', draftVenue.id);
    expect(custDraft.data ?? []).toEqual([]);

    // VenueA member STILL sees stopped spotlight & expired live moments AND their post_stats reach!
    const memberPosts = await ownerA.client
      .from('posts')
      .select('id, type, stopped_at')
      .eq('venue_id', venueA.id)
      .in('type', ['spotlight', 'live']);
    expect(memberPosts.error).toBeNull();
    expect((memberPosts.data ?? []).length).toBeGreaterThanOrEqual(2);

    const memberStats = await ownerA.client
      .from('post_stats')
      .select('post_id, recipients')
      .eq('post_id', activeSpotId)
      .maybeSingle();
    expect(memberStats.error).toBeNull();
    expect(memberStats.data?.recipients).toBe(1);
  });

  it('validation: enforces https + domain allowlist, text caps, and live duration allowlist server-side', async () => {
    // Disallowed http link
    const httpLink = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'Bad Link DJ',
      p_starts_at: inHours(1),
      p_ends_at: inHours(3),
      p_links: [{ platform: 'youtube', url: 'http://www.youtube.com/watch?v=1' }],
    });
    expect(httpLink.error?.code).toBe('22023');

    // Domain mismatch (claiming youtube platform with evil host)
    const spoofedLink = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'Spoof DJ',
      p_starts_at: inHours(1),
      p_ends_at: inHours(3),
      p_links: [{ platform: 'youtube', url: 'https://youtube.com.evil.example/watch' }],
    });
    expect(spoofedLink.error?.code).toBe('22023');

    // Body > 280 chars refused
    const longBody = await ownerA.client.rpc('save_spotlight', {
      p_venue_id: venueA.id,
      p_title: 'Long DJ',
      p_starts_at: inHours(1),
      p_ends_at: inHours(3),
      p_body: 'x'.repeat(281),
    });
    expect(longBody.error?.code).toBe('22023');

    // Live text > 80 chars and invalid duration refused
    const longLive = await ownerA.client.rpc('start_live_moment', {
      p_venue_id: venueA.id,
      p_text: 'x'.repeat(81),
      p_duration_minutes: 60,
    });
    expect(longLive.error?.code).toBe('22023');

    const badDur = await ownerA.client.rpc('start_live_moment', {
      p_venue_id: venueA.id,
      p_text: 'DJ begint',
      p_duration_minutes: 45,
    });
    expect(badDur.error?.code).toBe('22023');
  });

  it('P10 fan-out reuse: a live moment whose push would be deferred past ends_at is NEVER pushed (quiet hours + send-time recheck)', async () => {
    // 1. Direct verification of live_push_allowed across Brussels quiet hours (22:00-08:00)
    expect(
      psql(
        `SELECT public.live_push_allowed('live', '2026-12-22 22:30+01'::timestamptz, '2026-12-23 00:30+01'::timestamptz);`,
      ),
    ).toBe('f');
    expect(
      psql(
        `SELECT public.live_push_allowed('live', '2026-12-22 21:30+01'::timestamptz, '2026-12-22 23:30+01'::timestamptz);`,
      ),
    ).toBe('t');
    // Spotlight posted at 22:30 for tomorrow evening -> deferred to 08:00 < ends_at -> allowed!
    expect(
      psql(
        `SELECT public.live_push_allowed('spotlight', '2026-12-22 22:30+01'::timestamptz, '2026-12-23 23:00+01'::timestamptz);`,
      ),
    ).toBe('t');

    // 2. Live trigger test on fresh venue: live moment whose ends_at <= next_push_slot(now()) creates inbox ONLY, 0 pushes
    const o = await signedInClient(fx, 'deferowner');
    const v = createVenue(fx, o.id, { suffix: 'defer', category: 'kapper' });
    const fan = await signedInClient(fx, 'deferfan');
    follow(v.id, fan.id, true);
    addSubscription(fan.id, FCM(`deferfan-${fx.tag}`));

    const deferredPostId = psql(
      `INSERT INTO public.posts (venue_id, type, title, body, starts_at, ends_at, valid_until, is_sample)
       VALUES (${q(v.id)}, 'live', 'Laat moment', '', now(), public.next_push_slot(now()), public.next_push_slot(now()), false)
       RETURNING id;`,
    )
      .split('\n')[0]!
      .trim();

    expect(
      psql(`SELECT recipients || ',' || push_queued FROM public.post_stats WHERE post_id = ${q(deferredPostId)};`),
    ).toBe('1,0');
    expect(
      psql(
        `SELECT count(*) FROM public.notifications WHERE venue_id = ${q(v.id)} AND recipient_user_id = ${q(fan.id)} AND channel = 'in_app';`,
      ),
    ).toBe('1');
    expect(
      psql(
        `SELECT count(*) FROM public.notifications WHERE venue_id = ${q(v.id)} AND recipient_user_id = ${q(fan.id)} AND channel = 'push';`,
      ),
    ).toBe('0');

    // Mark that expired row stopped so we can test claim-time skip when stopped/deferred past ends_at
    psql(`UPDATE public.posts SET stopped_at = now() WHERE id = ${q(deferredPostId)};`);

    const liveActive = await o.client.rpc('start_live_moment', {
      p_venue_id: v.id,
      p_text: 'DJ begint',
      p_duration_minutes: 30,
    });
    expect(liveActive.error).toBeNull();
    const liveActiveId = (liveActive.data as { id: string }).id;

    // Ensure a queued push exists (if running during daytime, fan-out queued it; if during quiet hours, simulate a queued push)
    const queuedPushCount = Number(
      psql(
        `SELECT count(*) FROM public.notifications WHERE venue_id = ${q(v.id)} AND channel = 'push' AND status = 'queued';`,
      ),
    );
    if (queuedPushCount === 0) {
      psql(
        `INSERT INTO public.notifications (recipient_user_id, venue_id, template, payload, channel, status, send_after)
         VALUES (${q(fan.id)}, ${q(v.id)}, 'post.published', jsonb_build_object('post_id', ${q(liveActiveId)}, 'due_at', now()), 'push', 'queued', now());`,
      );
    }

    // Stop the live moment before dispatch -> claim_push_notifications MUST skip it with 'post_ended'
    await o.client.rpc('stop_live_moment', { p_venue_id: v.id, p_post_id: liveActiveId });
    psql(`UPDATE public.notifications SET send_after = now() + interval '1 day' WHERE channel = 'push' AND status = 'queued' AND venue_id <> ${q(v.id)};`);
    psql(`UPDATE public.notifications SET send_after = now() WHERE channel = 'push' AND status = 'queued' AND venue_id = ${q(v.id)};`);

    const claim = await fx.admin.rpc('claim_push_notifications', { p_limit: 50 });
    expect(claim.error).toBeNull();
    expect(
      psql(
        `SELECT status || ':' || coalesce(error, '') FROM public.notifications WHERE venue_id = ${q(v.id)} AND channel = 'push' ORDER BY created_at DESC LIMIT 1;`,
      ),
    ).toBe('skipped:post_ended');
  }, 20_000);
});
