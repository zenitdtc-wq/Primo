import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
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
  path.resolve('supabase/migrations/202612230037_p07d2_feature_image_and_bg_modes.sql'),
  'utf8',
);

async function createAuthedClient(
  admin: SupabaseClient,
  email: string,
  createdUserIds: string[],
): Promise<{ client: SupabaseClient; userId: string }> {
  const password = `P07d2Test!${Date.now()}Aa`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created.user) {
    throw new Error(`createUser failed: ${createErr?.message}`);
  }
  createdUserIds.push(created.user.id);

  const client = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) {
    throw new Error(`signIn failed: ${signInErr.message}`);
  }
  return { client, userId: created.user.id };
}

describe('P07d2 Part 2 migration 0037 — featured image, background modes & security', () => {
  it('enforces constraints, idempotent backfill notice, permissions, and exact GRANT/REVOKE in SQL', () => {
    expect(migrationSql).toContain('venue_hosts_feature_consent_check');
    expect(migrationSql).toContain('venue_hosts_feature_url_check');
    expect(migrationSql).toContain('RAISE NOTICE');
    expect(migrationSql).toContain('public.is_venue_owner(p_venue_id)');
    expect(migrationSql).toContain('public.is_venue_editor(p_venue_id)');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.save_venue_host(');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.save_look(');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.venue_public_state(uuid) FROM PUBLIC;');
    expect(migrationSql).toContain('GRANT EXECUTE ON FUNCTION public.venue_public_state(uuid) TO anon, authenticated;');
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase security & RPC verification', () => {
    let admin: SupabaseClient;
    let anon: SupabaseClient;
    let ownerClient: SupabaseClient;
    let staffClient: SupabaseClient;
    let ownerId: string;
    let staffId: string;
    let publishedVenueId: string;
    let draftVenueId: string;
    let otherVenueId: string;
    const createdUserIds: string[] = [];
    const createdVenueIds: string[] = [];

    beforeAll(async () => {
      admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      anon = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const owner = await createAuthedClient(admin, `p07d2-owner-${stamp}@test.local`, createdUserIds);
      const staff = await createAuthedClient(admin, `p07d2-staff-${stamp}@test.local`, createdUserIds);
      ownerClient = owner.client;
      staffClient = staff.client;
      ownerId = owner.userId;
      staffId = staff.userId;

      const { data: cat } = await admin.from('categories').select('id').limit(1).single();
      const categoryId = (cat as { id: string }).id;

      const createVenue = async (slugSuffix: string, status: 'published' | 'draft') => {
        const { data, error } = await admin
          .from('venues')
          .insert({
            slug: `p07d2-${slugSuffix}-${stamp}`,
            name: `P07d2 ${slugSuffix}`,
            business_type: 'horeca',
            category_id: categoryId,
            city: 'Turnhout',
            status,
            look_slug: 'strak',
          })
          .select('id')
          .single();
        if (error || !data) throw new Error(`venue insert failed: ${error?.message}`);
        const id = (data as { id: string }).id;
        createdVenueIds.push(id);
        return id;
      };

      publishedVenueId = await createVenue('pub', 'published');
      draftVenueId = await createVenue('draft', 'draft');
      otherVenueId = await createVenue('other', 'published');

      const { error: staffErr } = await admin.from('venue_staff').insert([
        { venue_id: publishedVenueId, user_id: ownerId, role: 'owner', active: true },
        { venue_id: publishedVenueId, user_id: staffId, role: 'staff', active: true },
        { venue_id: draftVenueId, user_id: ownerId, role: 'owner', active: true },
      ]);
      if (staffErr) throw new Error(`venue_staff insert failed: ${staffErr.message}`);
    });

    afterAll(async () => {
      if (createdVenueIds.length > 0) {
        await admin.from('venues').delete().in('id', createdVenueIds);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
    });

    it('save_venue_host refuses cross-venue feature_image_url', async () => {
      const crossVenueUrl = `https://cdn.example.com/storage/v1/object/public/venue-media/${otherVenueId}/feature.webp`;
      const { error } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_feature_image_url: crossVenueUrl,
        p_feature_image_mode: 'photo_plain',
        p_feature_layout: 'single',
        p_show_feature: true,
      });
      expect(error).not.toBeNull();
      expect(error?.message).toMatch(/venue media folder/i);
    });

    it('save_venue_host refuses path traversal (.. and %2e) and non-https external URL', async () => {
      const traversalUrl = `https://cdn.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/../${otherVenueId}/evil.webp`;
      const { error: err1 } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_feature_image_url: traversalUrl,
        p_feature_image_mode: 'photo_plain',
        p_show_feature: true,
      });
      expect(err1).not.toBeNull();

      const encodedTraversal = `https://cdn.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/%2e%2e/evil.webp`;
      const { error: err2 } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_feature_image_url: encodedTraversal,
        p_feature_image_mode: 'photo_plain',
        p_show_feature: true,
      });
      expect(err2).not.toBeNull();

      const httpExternal = `http://evil.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/a.webp`;
      const { error: err3 } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_feature_image_url: httpExternal,
        p_feature_image_mode: 'photo_plain',
        p_show_feature: true,
      });
      expect(err3).not.toBeNull();
      expect(err3?.message).toMatch(/https/i);
    });

    it('save_venue_host enforces people consent when feature_has_people is true', async () => {
      const validUrl = `https://cdn.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/team.webp`;
      const { error: missingConsent } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_feature_image_url: validUrl,
        p_feature_image_mode: 'photo_popart',
        p_feature_layout: 'grid',
        p_feature_caption: 'Ons team in de werkplaats',
        p_show_feature: true,
        p_feature_has_people: true,
        p_feature_people_consent: false,
      });
      expect(missingConsent).not.toBeNull();
      expect(missingConsent?.message).toMatch(/consent/i);

      const { data: saved, error: okErr } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Matei',
        p_since: '2016',
        p_feature_image_url: validUrl,
        p_feature_image_mode: 'photo_popart',
        p_feature_layout: 'grid',
        p_feature_caption: 'Ons team in de werkplaats',
        p_show_feature: true,
        p_feature_has_people: true,
        p_feature_people_consent: true,
      });
      expect(okErr).toBeNull();
      const row = saved as Record<string, unknown>;
      expect(row.feature_image_url).toBe(validUrl);
      expect(row.feature_layout).toBe('grid');
      expect(row.feature_consent_at).toBeTruthy();
    });

    it('save_venue_host remains owner-only while save_look allows venue editor (staff)', async () => {
      const { error: staffHostErr } = await staffClient.rpc('save_venue_host', {
        p_venue_id: publishedVenueId,
        p_name: 'Staff Attempt',
      });
      expect(staffHostErr).not.toBeNull();
      expect(staffHostErr?.message).toMatch(/owner/i);

      const validBgUrl = `https://cdn.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/look-bg-1280.webp`;
      const { data: lookSaved, error: staffLookErr } = await staffClient.rpc('save_look', {
        p_venue_id: publishedVenueId,
        p_look_slug: 'strak',
        p_background: 'foto',
        p_bg_mode: 'duidelijk',
        p_bg_image_url: validBgUrl,
        p_bg_focal_x: 0.4,
        p_bg_focal_y: 0.6,
        p_mode: 'publish',
      });
      expect(staffLookErr).toBeNull();
      const lookObj = lookSaved as Record<string, unknown>;
      expect(lookObj.bg_mode).toBe('duidelijk');
      expect(lookObj.bg_image_url).toBe(validBgUrl);
    });

    it('save_look refuses cross-venue bg_image_url, traversal, and non-https external URL', async () => {
      const crossBg = `https://cdn.example.com/storage/v1/object/public/venue-media/${otherVenueId}/look-bg-1280.webp`;
      const { error: e1 } = await ownerClient.rpc('save_look', {
        p_venue_id: publishedVenueId,
        p_bg_image_url: crossBg,
        p_mode: 'publish',
      });
      expect(e1).not.toBeNull();

      const travBg = `https://cdn.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/../x.webp`;
      const { error: e2 } = await ownerClient.rpc('save_look', {
        p_venue_id: publishedVenueId,
        p_bg_image_url: travBg,
        p_mode: 'publish',
      });
      expect(e2).not.toBeNull();

      const httpBg = `http://insecure.example.com/storage/v1/object/public/venue-media/${publishedVenueId}/x.webp`;
      const { error: e3 } = await ownerClient.rpc('save_look', {
        p_venue_id: publishedVenueId,
        p_bg_image_url: httpBg,
        p_mode: 'publish',
      });
      expect(e3).not.toBeNull();
    });

    it('venue_public_state hides draft venue feature image from anon and exposes published venue feature + bg_mode', async () => {
      const draftFeatureUrl = `https://cdn.example.com/storage/v1/object/public/venue-media/${draftVenueId}/secret-team.webp`;
      const { error: draftSaveErr } = await ownerClient.rpc('save_venue_host', {
        p_venue_id: draftVenueId,
        p_name: 'Draft Owner',
        p_feature_image_url: draftFeatureUrl,
        p_feature_image_mode: 'photo_plain',
        p_show_feature: true,
      });
      expect(draftSaveErr).toBeNull();

      // Anon cannot read draft venue state or venue_hosts row
      const { data: anonDraftState } = await anon.rpc('venue_public_state', {
        p_venue_id: draftVenueId,
      });
      expect(anonDraftState).toBeNull();

      const { data: anonDraftHostRows } = await anon
        .from('venue_hosts')
        .select('feature_image_url')
        .eq('venue_id', draftVenueId);
      expect(anonDraftHostRows ?? []).toHaveLength(0);

      // Anon CAN read published venue feature image and bg_mode
      const { data: pubState, error: pubErr } = await anon.rpc('venue_public_state', {
        p_venue_id: publishedVenueId,
      });
      expect(pubErr).toBeNull();
      const state = pubState as {
        host: Record<string, unknown>;
        look: Record<string, unknown>;
      };
      expect(state.host.show_feature).toBe(true);
      expect(state.host.feature_image_url).toContain(`/venue-media/${publishedVenueId}/team.webp`);
      expect(state.host.feature_layout).toBe('grid');
      expect(state.look.bg_mode).toBe('duidelijk');
      expect(state.look.bg_image_url).toContain(`/venue-media/${publishedVenueId}/look-bg-1280.webp`);
    });
  });
});
