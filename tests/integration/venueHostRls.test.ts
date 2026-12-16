import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createSafeTestSupabaseClient,
  resolveSafeLiveSupabaseUrl,
} from './prodGuard';

function loadLocalEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const filename of ['.env.local', '.env.test']) {
    const fullPath = path.resolve(filename);
    if (!fs.existsSync(fullPath)) continue;
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) merged[key] = val;
    }
  }
  return merged;
}

const fileEnv = loadLocalEnvFiles();
const env = (key: string): string | undefined => process.env[key] || fileEnv[key] || undefined;

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
const liveAnonKey =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const hasLiveLocalSupabase = Boolean(liveUrl && liveAnonKey && liveServiceRole);

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612160028_venue_host_and_look_motifs.sql'),
  'utf8',
);

describe('P07c migration 0028 — venue_hosts schema, RLS & save_venue_host RPC', () => {
  it('enforces RLS, owner-only writes, 600-char story cap, and motifs support in SQL', () => {
    expect(migrationSql).toContain('ALTER TABLE public.venue_hosts ENABLE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('ALTER TABLE public.venue_hosts FORCE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('public.is_venue_owner(p_venue_id)');
    expect(migrationSql).toContain('char_length(v_why) > 600');
    expect(migrationSql).toContain('p_motifs boolean DEFAULT NULL');
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase RLS + RPC verification', () => {
    const admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anon = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const createdUserIds: string[] = [];
    const createdVenueIds: string[] = [];

    afterAll(async () => {
      for (const vid of createdVenueIds) {
        await admin.from('venues').delete().eq('id', vid);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
    });

    async function createSignedInUser(tag: string) {
      const email = `p07c-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@primo.test`;
      const password = 'TestPassword123!';
      const { data: created, error: cErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (cErr || !created.user) throw cErr ?? new Error('Failed to create test user');
      createdUserIds.push(created.user.id);

      const client = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error: sErr } = await client.auth.signInWithPassword({ email, password });
      if (sErr) throw sErr;
      return { user: created.user, client };
    }

    it('allows only venue owner to write host profile, exposes published fields publicly, and supports save_look p_motifs', async () => {
      const owner = await createSignedInUser('owner');
      const staff = await createSignedInUser('staff');
      const outsider = await createSignedInUser('outsider');

      const slug = `p07c-test-${Date.now()}`;
      const { data: venue, error: vErr } = await admin
        .from('venues')
        .insert({
          slug,
          name: 'Bar P07c Test',
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          status: 'published',
        })
        .select('id')
        .single();
      expect(vErr).toBeNull();
      const venueId = (venue as { id: string }).id;
      createdVenueIds.push(venueId);

      await admin.from('venue_staff').insert([
        { venue_id: venueId, user_id: owner.user.id, role: 'owner', display_name: 'Owner', active: true },
        { venue_id: venueId, user_id: staff.user.id, role: 'staff', display_name: 'Staff', active: true },
      ]);

      // 1. Staff and outsider cannot save host
      const staffRes = await staff.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'StaffTry',
      });
      expect(staffRes.error).not.toBeNull();

      const outRes = await outsider.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'OutTry',
      });
      expect(outRes.error).not.toBeNull();

      // 2. Direct anon write blocked by RLS
      const directInsert = await anon
        .from('venue_hosts')
        .insert({ venue_id: venueId, name: 'Hack' });
      expect(directInsert.error).not.toBeNull();

      // 3. Owner rejects >600 char story and foreign avatar URL
      const tooLong = await owner.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'Matei',
        p_why: 'a'.repeat(601),
      });
      expect(tooLong.error).not.toBeNull();

      const badUrl = await owner.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'Matei',
        p_avatar_mode: 'photo_cartoon',
        p_avatar_url: 'https://evil.example/other.webp',
      });
      expect(badUrl.error).not.toBeNull();

      // 4. Owner saves valid published host profile
      const saveOk = await owner.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'Matei',
        p_role: 'de bartender',
        p_since: 'Sinds 2024',
        p_hello: 'Welkom aan de toog!',
        p_pick: 'Smoked Negroni',
        p_pick_why: 'Vers gemixt',
        p_why: 'Verhaal van de zaak',
        p_note: 'Vrijdag vinylavond',
        p_facts: ['Feit 1', '', 'Feit 2', 'Feit 3', 'Feit 4'],
        p_avatar_mode: 'svg',
        p_avatar_config: { hairStyle: 'curly', defaultMood: 'lach', greyStreaks: true },
        p_published: true,
      });
      expect(saveOk.error).toBeNull();
      expect((saveOk.data as { facts: string[] }).facts).toEqual(['Feit 1', 'Feit 2', 'Feit 3']);

      // 5. Public anon reads published host + venue_public_state returns host
      const { data: pubHost, error: pubErr } = await anon
        .from('venue_hosts')
        .select('name, why, avatar_mode')
        .eq('venue_id', venueId)
        .single();
      expect(pubErr).toBeNull();
      expect(pubHost).toMatchObject({ name: 'Matei', why: 'Verhaal van de zaak', avatar_mode: 'svg' });

      const { data: pubState, error: stateErr } = await anon.rpc('venue_public_state', {
        p_venue_id: venueId,
      });
      expect(stateErr).toBeNull();
      expect((pubState as { host: { name: string } }).host.name).toBe('Matei');
      expect((pubState as { look: { motifs: boolean } }).look.motifs).toBe(true);

      // 6. save_look p_motifs = false persists & appears in venue_public_state
      const lookRes = await owner.client.rpc('save_look', {
        p_venue_id: venueId,
        p_look_slug: 'cartoon',
        p_motifs: false,
        p_mode: 'publish',
      });
      expect(lookRes.error).toBeNull();
      const { data: pubStateAfter } = await anon.rpc('venue_public_state', {
        p_venue_id: venueId,
      });
      expect((pubStateAfter as { look: { motifs: boolean } }).look.motifs).toBe(false);

      // 7. Unpublishing hides host from anon while keeping it readable to venue members
      const unpub = await owner.client.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: 'Matei',
        p_published: false,
      });
      expect(unpub.error).toBeNull();
      const { data: hiddenFromAnon } = await anon
        .from('venue_hosts')
        .select('name')
        .eq('venue_id', venueId)
        .maybeSingle();
      expect(hiddenFromAnon).toBeNull();

      const { data: visibleToStaff } = await staff.client
        .from('venue_hosts')
        .select('name')
        .eq('venue_id', venueId)
        .maybeSingle();
      expect(visibleToStaff?.name).toBe('Matei');
    });
  });
});
