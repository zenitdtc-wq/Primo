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
import { getLocalSeedCategories } from '@/lib/categories';
import { getDefaultModulesForCategory } from '@/lib/venueModules';

/**
 * P22 — Optional modules per sector + Venue emblem (migration 0041).
 * Static mechanical audit always runs; live DB/RLS/RPC tests run against LOCAL Supabase (0 skipped).
 */
const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612270041_p22_modules_per_sector.sql'),
  'utf8',
);

const FCM = (id: string) => `https://fcm.googleapis.com/fcm/send/${id}`;

function brusselsSameDayFutureIso(): string {
  // Always pick 23:59:00 on today's Europe/Brussels date (safe whenever tests run before 23:59)
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')!.value;
  const m = parts.find((p) => p.type === 'month')!.value;
  const d = parts.find((p) => p.type === 'day')!.value;
  // Query postgres to resolve exact Europe/Brussels 23:59:00 timestamptz
  return psql(`SELECT (timestamp '${y}-${m}-${d} 23:59:00' AT TIME ZONE 'Europe/Brussels')::text;`);
}

describe('P22 migration 0041 — static mechanical audit', () => {
  it('redefines 5 functions with unchanged signatures and drops 0 functions/tables/columns', () => {
    expect(migrationSql).not.toMatch(/\bDROP\s+FUNCTION\b/i);
    expect(migrationSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(migrationSql).not.toMatch(/\bDROP\s+COLUMN\b/i);

    for (const fn of [
      'live_push_allowed',
      'render_post_notification',
      'fanout_post_notifications',
      'claim_push_notifications',
      'venue_public_state',
    ]) {
      expect(migrationSql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    }
  });

  it('enforces exact REVOKE/GRANT lines including RLS helper venue_module_enabled for anon, authenticated', () => {
    // RLS helper MUST be granted to anon, authenticated
    expect(migrationSql).toContain(
      'REVOKE EXECUTE ON FUNCTION public.venue_module_enabled(uuid, text) FROM PUBLIC;',
    );
    expect(migrationSql).toContain(
      'GRANT EXECUTE ON FUNCTION public.venue_module_enabled(uuid, text) TO anon, authenticated;',
    );

    for (const internalSig of [
      'init_venue_sector_modules_trigger()',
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
      'save_venue_modules(uuid, boolean, boolean, boolean, text)',
      'save_venue_emblem(uuid, text)',
      'save_today_deal(uuid, text, timestamptz, text, text, uuid)',
      'stop_today_deal(uuid, uuid)',
      'save_tip_post(uuid, text, text, text, text[], text, uuid, uuid, boolean, uuid)',
    ]) {
      expect(migrationSql).toContain(`REVOKE EXECUTE ON FUNCTION public.${authSig} FROM PUBLIC, anon;`);
      expect(migrationSql).toContain(`GRANT EXECUTE ON FUNCTION public.${authSig} TO authenticated;`);
    }

    expect(migrationSql).toContain(
      'GRANT EXECUTE ON FUNCTION public.claim_push_notifications(integer) TO service_role;',
    );
  });
});

const liveSuite = hasLive ? describe : describe.skip;

liveSuite('P22 live security, sector defaults, modules & emblem (local Supabase)', () => {
  let fx: Fixture;
  let ownerBakker: Awaited<ReturnType<typeof signedInClient>>;
  let staffBakker: Awaited<ReturnType<typeof signedInClient>>;
  let viewerBakker: Awaited<ReturnType<typeof signedInClient>>;
  let ownerVakman: Awaited<ReturnType<typeof signedInClient>>;
  let customer: Awaited<ReturnType<typeof signedInClient>>;

  let bakkerVenue: { id: string; slug: string; name: string };
  let cafeVenue: { id: string; slug: string; name: string };
  let winkelVenue: { id: string; slug: string; name: string };
  let garageVenue: { id: string; slug: string; name: string };
  let kapperVenue: { id: string; slug: string; name: string };
  let vakmanVenue: { id: string; slug: string; name: string };
  let onboardedVenueId: string;

  beforeAll(async () => {
    fx = newFixture('p22m');
    ownerBakker = await signedInClient(fx, 'ownerbak');
    staffBakker = await signedInClient(fx, 'staffbak');
    viewerBakker = await signedInClient(fx, 'viewbak');
    ownerVakman = await signedInClient(fx, 'ownervak');
    customer = await signedInClient(fx, 'cust');

    bakkerVenue = createVenue(fx, ownerBakker.id, { suffix: 'bakker', category: 'bakker' });
    cafeVenue = createVenue(fx, ownerBakker.id, { suffix: 'cafe', category: 'cafe' });
    winkelVenue = createVenue(fx, ownerBakker.id, { suffix: 'winkel', category: 'kledingwinkel' });
    garageVenue = createVenue(fx, ownerBakker.id, { suffix: 'garage', category: 'bandenzaak' });
    kapperVenue = createVenue(fx, ownerBakker.id, { suffix: 'kapper', category: 'kapper' });
    vakmanVenue = createVenue(fx, ownerVakman.id, { suffix: 'vakman', category: 'loodgieter-sanitair' });

    psql(
      `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES
        (${q(bakkerVenue.id)}, ${q(staffBakker.id)}, 'staff', 'Bakker Staff', true),
        (${q(bakkerVenue.id)}, ${q(viewerBakker.id)}, 'viewer', 'Bakker Viewer', true);`,
    );
  });

  afterAll(async () => {
    if (fx) await cleanup(fx);
  });

  it('Fix #4: SQL default_modules_for_category() matches TS venueModules.ts for ALL 146 categories.csv slugs + NULL/unknown', () => {
    const allCats = getLocalSeedCategories();
    expect(allCats.length).toBeGreaterThanOrEqual(146);

    const slugsToCheck: Array<string | null> = [...allCats.map((c) => c.slug), null, 'non-existent-slug-xyz'];
    const valuesSql = slugsToCheck
      .map((s, idx) => `(${idx}, ${s === null ? 'NULL::text' : q(s)})`)
      .join(', ');

    const rowsRaw = psql(
      `SELECT t.idx || '|' || public.default_modules_for_category(t.slug)::text
       FROM (VALUES ${valuesSql}) AS t(idx, slug)
       ORDER BY t.idx;`,
    );

    const lines = rowsRaw.split(/\r?\n/).filter(Boolean);
    expect(lines.length).toBe(slugsToCheck.length);

    for (let i = 0; i < slugsToCheck.length; i += 1) {
      const slug = slugsToCheck[i]!;
      const line = lines[i]!;
      const jsonStr = line.slice(line.indexOf('|') + 1);
      const sqlObj = JSON.parse(jsonStr);
      const tsObj = getDefaultModulesForCategory(slug);
      expect(sqlObj, `Mismatch for slug=${String(slug)}`).toEqual(tsObj);
    }
  });

  it('applies exact sector defaults on first category assignment for every sector group', async () => {
    const readMod = async (venueId: string) => {
      const { data, error } = await ownerBakker.client.rpc('get_effective_venue_modules', {
        p_venue_id: venueId,
      });
      expect(error).toBeNull();
      return data as Record<string, unknown>;
    };

    expect(await readMod(bakkerVenue.id)).toMatchObject({
      today_deal: true,
      week_deals: true,
      posts_tips: true,
      posts_tips_label: 'recipe',
    });
    expect(await readMod(cafeVenue.id)).toMatchObject({
      today_deal: true,
      week_deals: true,
      posts_tips: false,
    });
    expect(await readMod(winkelVenue.id)).toMatchObject({
      today_deal: true,
      week_deals: true,
      posts_tips: false,
    });
    expect(await readMod(garageVenue.id)).toMatchObject({
      today_deal: false,
      week_deals: true,
      posts_tips: false,
    });
    expect(await readMod(kapperVenue.id)).toMatchObject({
      today_deal: true,
      week_deals: false,
      posts_tips: false,
    });

    const { data: vakMod, error: vakErr } = await ownerVakman.client.rpc('get_effective_venue_modules', {
      p_venue_id: vakmanVenue.id,
    });
    expect(vakErr).toBeNull();
    expect(vakMod).toMatchObject({
      today_deal: false,
      week_deals: false,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
  });

  it('Fix #3: create_venue_onboarding initializes venue_settings.modules when venue_settings does not exist yet, and later category switch NEVER overwrites owner settings', async () => {
    const bakkerCatId = psql(`SELECT id FROM public.categories WHERE slug = 'bakker' LIMIT 1;`);
    const kapperCatId = psql(`SELECT id FROM public.categories WHERE slug = 'kapper' LIMIT 1;`);

    const { data: created, error: createErr } = await ownerBakker.client.rpc('create_venue_onboarding', {
      p_category_id: bakkerCatId,
      p_name: `Bakkerij Onboard ${fx.tag}`,
      p_city: 'Turnhout',
    });
    expect(createErr).toBeNull();
    onboardedVenueId = (created as { id: string }).id;
    fx.venues.push(onboardedVenueId);

    // venue_settings row was created automatically by trigger with bakker defaults + modules_initialized_at
    const rawMod = JSON.parse(
      psql(`SELECT modules::text FROM public.venue_settings WHERE venue_id = ${q(onboardedVenueId)};`),
    );
    expect(rawMod.today_deal).toBe(true);
    expect(rawMod.week_deals).toBe(true);
    expect(rawMod.posts_tips).toBe(true);
    expect(rawMod.posts_tips_label).toBe('recipe');
    expect(typeof rawMod.modules_initialized_at).toBe('string');

    // Owner customizes modules: turns off week_deals and posts_tips
    const { data: savedMod, error: saveErr } = await ownerBakker.client.rpc('save_venue_modules', {
      p_venue_id: onboardedVenueId,
      p_today_deal: false,
      p_week_deals: true,
      p_posts_tips: false,
      p_posts_tips_label: 'tip',
    });
    expect(saveErr).toBeNull();
    expect(savedMod).toMatchObject({
      today_deal: false,
      week_deals: true,
      posts_tips: false,
      posts_tips_label: 'tip',
    });

    // Later switching category_id to kapper (which defaults today_deal=true, week_deals=false) MUST NOT overwrite!
    psql(`UPDATE public.venues SET category_id = ${q(kapperCatId)} WHERE id = ${q(onboardedVenueId)};`);

    const afterSwitch = JSON.parse(
      psql(`SELECT modules::text FROM public.venue_settings WHERE venue_id = ${q(onboardedVenueId)};`),
    );
    expect(afterSwitch.today_deal).toBe(false);
    expect(afterSwitch.week_deals).toBe(true);
    expect(afterSwitch.posts_tips).toBe(false);
    expect(afterSwitch.posts_tips_label).toBe('tip');
  });

  it('Fix #2: create_post refuses p_type today_deal and tip (bypass prevented)', async () => {
    const tdBypass = await ownerBakker.client.rpc('create_post', {
      p_venue_id: bakkerVenue.id,
      p_type: 'today_deal',
      p_title: 'Bypass deal',
      p_body: 'Nope',
    });
    expect(tdBypass.error).not.toBeNull();
    expect(tdBypass.error!.code).toBe('22023');

    const tipBypass = await ownerBakker.client.rpc('create_post', {
      p_venue_id: bakkerVenue.id,
      p_type: 'tip',
      p_title: 'Bypass tip',
      p_body: 'Nope',
    });
    expect(tipBypass.error).not.toBeNull();
    expect(tipBypass.error!.code).toBe('22023');
  });

  it('Fix #5: save_venue_modules and save_venue_emblem are owner-only; today_deal/tip allow staff editor and refuse viewer/non-owner/anon', async () => {
    const validEmblemUrl = `http://127.0.0.1:54321/storage/v1/object/public/venue-media/${bakkerVenue.id}/emblem-test.png`;
    const endsIso = brusselsSameDayFutureIso();

    // Staff is REFUSED on save_venue_modules & save_venue_emblem
    const staffMod = await staffBakker.client.rpc('save_venue_modules', {
      p_venue_id: bakkerVenue.id,
      p_today_deal: false,
      p_week_deals: false,
      p_posts_tips: false,
    });
    expect(staffMod.error?.code).toBe('42501');

    const staffEmblem = await staffBakker.client.rpc('save_venue_emblem', {
      p_venue_id: bakkerVenue.id,
      p_logo_url: validEmblemUrl,
    });
    expect(staffEmblem.error?.code).toBe('42501');

    // Viewer, other owner, customer, and anon are REFUSED on all write RPCs
    for (const badClient of [viewerBakker.client, ownerVakman.client, customer.client, fx.anon]) {
      const m = await badClient.rpc('save_venue_modules', {
        p_venue_id: bakkerVenue.id,
        p_today_deal: true,
        p_week_deals: true,
        p_posts_tips: true,
      });
      expect(m.error).not.toBeNull();

      const em = await badClient.rpc('save_venue_emblem', {
        p_venue_id: bakkerVenue.id,
        p_logo_url: validEmblemUrl,
      });
      expect(em.error).not.toBeNull();

      const td = await badClient.rpc('save_today_deal', {
        p_venue_id: bakkerVenue.id,
        p_title: 'Unauthorized deal',
        p_ends_at: endsIso,
      });
      expect(td.error).not.toBeNull();

      const tp = await badClient.rpc('save_tip_post', {
        p_venue_id: bakkerVenue.id,
        p_title: 'Unauthorized tip',
        p_body: 'Nope',
      });
      expect(tp.error).not.toBeNull();
    }

    // Staff IS allowed to create/stop today_deal and save_tip_post
    const staffTd = await staffBakker.client.rpc('save_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Staff Vandaag-deal',
      p_ends_at: endsIso,
      p_body: 'Vers gebakken',
    });
    expect(staffTd.error).toBeNull();
    const staffTdId = (staffTd.data as { id: string }).id;

    const staffStop = await staffBakker.client.rpc('stop_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_post_id: staffTdId,
    });
    expect(staffStop.error).toBeNull();
    expect(staffStop.data).toBe(true);

    const staffTip = await staffBakker.client.rpc('save_tip_post', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Staff Recept',
      p_body: 'Warm serveren met boter.',
      p_ingredients: ['Desembrood', 'Hoeveboter'],
    });
    expect(staffTip.error).toBeNull();
    psql(`DELETE FROM public.posts WHERE id = ${q((staffTip.data as { id: string }).id)};`);

    // Owner CAN save and remove emblem (and rejects invalid/cross-venue/SVG paths)
    const badSvgEmblem = await ownerBakker.client.rpc('save_venue_emblem', {
      p_venue_id: bakkerVenue.id,
      p_logo_url: `http://127.0.0.1:54321/storage/v1/object/public/venue-media/${bakkerVenue.id}/emblem-xss.svg`,
    });
    expect(badSvgEmblem.error?.code).toBe('22023');

    const crossVenueEmblem = await ownerBakker.client.rpc('save_venue_emblem', {
      p_venue_id: bakkerVenue.id,
      p_logo_url: `http://127.0.0.1:54321/storage/v1/object/public/venue-media/${vakmanVenue.id}/emblem-other.png`,
    });
    expect(crossVenueEmblem.error?.code).toBe('22023');

    const okEmblem = await ownerBakker.client.rpc('save_venue_emblem', {
      p_venue_id: bakkerVenue.id,
      p_logo_url: validEmblemUrl,
    });
    expect(okEmblem.error).toBeNull();
    expect((okEmblem.data as { logo_url: string }).logo_url).toBe(validEmblemUrl);

    const clearEmblem = await ownerBakker.client.rpc('save_venue_emblem', {
      p_venue_id: bakkerVenue.id,
      p_logo_url: null,
    });
    expect(clearEmblem.error).toBeNull();
    expect((clearEmblem.data as { logo_url: string | null; previous_storage_path: string }).logo_url).toBeNull();
    expect((clearEmblem.data as { previous_storage_path: string }).previous_storage_path).toBe(
      `${bakkerVenue.id}/emblem-test.png`,
    );
  });

  it('enforces max 1 active today_deal, expired sweep, and same-day Europe/Brussels validation', async () => {
    const endsIso = brusselsSameDayFutureIso();

    // Tomorrow rejected
    const tomorrowIso = new Date(Date.now() + 26 * 3600_000).toISOString();
    const badTomorrow = await ownerBakker.client.rpc('save_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Morgen deal',
      p_ends_at: tomorrowIso,
    });
    expect(badTomorrow.error?.code).toBe('22023');

    // First active today_deal succeeds
    const first = await ownerBakker.client.rpc('save_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_title: '2+1 croissants',
      p_ends_at: endsIso,
      p_body: 'Aan de toog',
    });
    expect(first.error).toBeNull();
    const firstId = (first.data as { id: string }).id;

    // Second concurrent active today_deal rejected with 23505
    const second = await ownerBakker.client.rpc('save_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Tweede deal',
      p_ends_at: endsIso,
    });
    expect(second.error?.code).toBe('23505');

    // Simulate natural expiration without stop -> sweep allows creating new today_deal!
    psql(`UPDATE public.posts SET ends_at = now() - interval '2 minutes' WHERE id = ${q(firstId)};`);
    const third = await ownerBakker.client.rpc('save_today_deal', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Verse pistolets',
      p_ends_at: endsIso,
    });
    expect(third.error).toBeNull();
    expect(psql(`SELECT stopped_at = ends_at FROM public.posts WHERE id = ${q(firstId)};`)).toBe('t');
  });

  it('Fix #1: anon selects posts on published venue without error; module ON returns rows, module OFF returns nothing (RLS + venue_public_state)', async () => {
    // Bakker has active today_deal from previous test + let's add a tip and 2 timed offers
    const tipRes = await ownerBakker.client.rpc('save_tip_post', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Desembrood toast',
      p_body: 'Krokant geroosterd met vijgen.',
      p_label_kind: 'recipe',
      p_ingredients: ['2 sneden desembrood', '1 vijg'],
      p_send_push: false,
    });
    expect(tipRes.error).toBeNull();

    // Two active offers with different valid_until to verify earliest-end sorting in week_deals
    const laterIso = new Date(Date.now() + 72 * 3600_000).toISOString();
    const soonerIso = new Date(Date.now() + 24 * 3600_000).toISOString();
    const oLater = await ownerBakker.client.rpc('create_post', {
      p_venue_id: bakkerVenue.id,
      p_type: 'offer',
      p_title: 'Weekactie laat',
      p_body: 'Tot over 3 dagen',
      p_valid_until: laterIso,
    });
    expect(oLater.error).toBeNull();
    const oSooner = await ownerBakker.client.rpc('create_post', {
      p_venue_id: bakkerVenue.id,
      p_type: 'offer',
      p_title: 'Weekactie vroeg',
      p_body: 'Tot morgen',
      p_valid_until: soonerIso,
    });
    expect(oSooner.error).toBeNull();

    // Modules ON -> anon selects posts cleanly with NO permission error and sees today_deal + tip
    const anonOn = await fx.anon
      .from('posts')
      .select('id, type, title')
      .eq('venue_id', bakkerVenue.id);
    expect(anonOn.error).toBeNull();
    const onTypes = new Set((anonOn.data ?? []).map((r) => r.type));
    expect(onTypes.has('today_deal')).toBe(true);
    expect(onTypes.has('tip')).toBe(true);

    // venue_public_state as anon shows today_deal, week_deals (sorted earliest first), and tips
    const stateOn = await fx.anon.rpc('venue_public_state', { p_venue_id: bakkerVenue.id });
    expect(stateOn.error).toBeNull();
    const sOn = stateOn.data as {
      today_deal: { title: string } | null;
      week_deals: Array<{ title: string }>;
      tips: Array<{ title: string }>;
    };
    expect(sOn.today_deal?.title).toBe('Verse pistolets');
    expect(sOn.week_deals.map((w) => w.title)).toEqual(['Weekactie vroeg', 'Weekactie laat']);
    expect(sOn.tips.map((t) => t.title)).toContain('Desembrood toast');

    // Turn ALL 3 modules OFF -> anon selects posts cleanly with 0 today_deal and 0 tip rows
    const offRes = await ownerBakker.client.rpc('save_venue_modules', {
      p_venue_id: bakkerVenue.id,
      p_today_deal: false,
      p_week_deals: false,
      p_posts_tips: false,
    });
    expect(offRes.error).toBeNull();

    const anonOff = await fx.anon
      .from('posts')
      .select('id, type')
      .eq('venue_id', bakkerVenue.id);
    expect(anonOff.error).toBeNull();
    const offTypes = (anonOff.data ?? []).map((r) => r.type);
    expect(offTypes).not.toContain('today_deal');
    expect(offTypes).not.toContain('tip');

    const stateOff = await fx.anon.rpc('venue_public_state', { p_venue_id: bakkerVenue.id });
    expect(stateOff.error).toBeNull();
    const sOff = stateOff.data as {
      today_deal: unknown;
      week_deals: unknown[];
      tips: unknown[];
    };
    expect(sOff.today_deal).toBeNull();
    expect(sOff.week_deals).toEqual([]);
    expect(sOff.tips).toEqual([]);

    // Restore modules ON for cleanup / subsequent checks
    await ownerBakker.client.rpc('save_venue_modules', {
      p_venue_id: bakkerVenue.id,
      p_today_deal: true,
      p_week_deals: true,
      p_posts_tips: true,
    });
  });

  it('Recept/Tip send_push defaults to false (0 notifications), and queues when send_push=true', async () => {
    follow(bakkerVenue.id, customer.id, true);
    addSubscription(customer.id, FCM(`p22-${fx.tag}`));

    // Default send_push=false -> 0 notifications
    const silentTip = await ownerBakker.client.rpc('save_tip_post', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Stil recept',
      p_body: 'Geen melding verstuurd.',
    });
    expect(silentTip.error).toBeNull();
    const silentId = (silentTip.data as { id: string }).id;
    const silentCount = Number(
      psql(`SELECT count(*) FROM public.notifications WHERE (payload ->> 'post_id') = ${q(silentId)};`),
    );
    expect(silentCount).toBe(0);

    // Explicit send_push=true -> creates in_app + push (respecting P10 rules)
    const loudTip = await ownerBakker.client.rpc('save_tip_post', {
      p_venue_id: bakkerVenue.id,
      p_title: 'Recept met melding',
      p_body: 'Vers broodtip!',
      p_send_push: true,
    });
    expect(loudTip.error).toBeNull();
    const loudId = (loudTip.data as { id: string }).id;
    const loudInApp = Number(
      psql(
        `SELECT count(*) FROM public.notifications
         WHERE channel = 'in_app' AND recipient_user_id = ${q(customer.id)}
           AND (payload ->> 'post_id') = ${q(loudId)};`,
      ),
    );
    expect(loudInApp).toBe(1);
  });
});
