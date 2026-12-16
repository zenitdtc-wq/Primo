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
  path.resolve('supabase/migrations/202612160029_p07d_photos_and_popart.sql'),
  'utf8',
);

describe('P07d migration 0029 — posts primeur + image_url, venue_hosts Pop Art 4-vak & venue-media RLS', () => {
  it('contains tightened venue-media SELECT policy, primeur type, and Pop Art columns in SQL', () => {
    expect(migrationSql).toContain("CHECK (type IN ('update', 'offer', 'primeur'))");
    expect(migrationSql).toContain("CHECK (avatar_mode IN ('svg', 'photo_popart', 'photo_cartoon', 'photo_plain'))");
    expect(migrationSql).toContain('avatar_popart_grid_url text');
    expect(migrationSql).toContain('show_popart_grid boolean NOT NULL DEFAULT false');
    expect(migrationSql).toContain("v.status = 'published'");
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase RLS + RPC + Storage verification', () => {
    let admin: SupabaseClient;
    let anon: SupabaseClient;

    beforeAll(() => {
      admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      anon = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    });

    const createdUserIds: string[] = [];
    const createdVenueIds: string[] = [];
    const uploadedPaths: string[] = [];

    afterAll(async () => {
      if (uploadedPaths.length > 0) {
        await admin.storage.from('venue-media').remove(uploadedPaths);
      }
      for (const vid of createdVenueIds) {
        await admin.from('venues').delete().eq('id', vid);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
    });

    async function createSignedInUser(tag: string) {
      const email = `p07d-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@primo.test`;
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

    it('supports primeur posts with validated venue-media image_url, Pop Art 4-vak host, and published-only Storage SELECT', async () => {
      const owner = await createSignedInUser('owner');
      const staff = await createSignedInUser('staff');
      const outsider = await createSignedInUser('outsider');

      const { data: pubVenue, error: vErr } = await admin
        .from('venues')
        .insert({
          slug: `p07d-pub-${Date.now()}`,
          name: 'Bar P07d Pub',
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          status: 'published',
        })
        .select('id')
        .single();
      expect(vErr).toBeNull();
      const pubVenueId = (pubVenue as { id: string }).id;
      createdVenueIds.push(pubVenueId);

      const { data: draftVenue, error: dvErr } = await admin
        .from('venues')
        .insert({
          slug: `p07d-draft-${Date.now()}`,
          name: 'Bar P07d Draft',
          business_type: 'horeca',
          look_slug: 'cartoon',
          accent_color: '#FFCB21',
          status: 'draft',
        })
        .select('id')
        .single();
      expect(dvErr).toBeNull();
      const draftVenueId = (draftVenue as { id: string }).id;
      createdVenueIds.push(draftVenueId);

      await admin.from('venue_staff').insert([
        { venue_id: pubVenueId, user_id: owner.user.id, role: 'owner', display_name: 'Owner', active: true },
        { venue_id: pubVenueId, user_id: staff.user.id, role: 'staff', display_name: 'Staff', active: true },
        { venue_id: draftVenueId, user_id: owner.user.id, role: 'owner', display_name: 'Owner', active: true },
      ]);

      // 1. Storage upload: staff can upload to own venue folder; outsider blocked
      const tinyPng = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      ]);
      const pubFilePath = `${pubVenueId}/post-primeur-test.png`;
      const draftFilePath = `${draftVenueId}/draft-secret.png`;

      const staffUpload = await staff.client.storage
        .from('venue-media')
        .upload(pubFilePath, tinyPng, { contentType: 'image/png', upsert: true });
      expect(staffUpload.error).toBeNull();
      uploadedPaths.push(pubFilePath);

      const outsiderUpload = await outsider.client.storage
        .from('venue-media')
        .upload(`${pubVenueId}/hack.png`, tinyPng, { contentType: 'image/png', upsert: true });
      expect(outsiderUpload.error).not.toBeNull();

      const draftUpload = await owner.client.storage
        .from('venue-media')
        .upload(draftFilePath, tinyPng, { contentType: 'image/png', upsert: true });
      expect(draftUpload.error).toBeNull();
      uploadedPaths.push(draftFilePath);

      // Anon can list published venue folder, NOT draft venue folder
      const anonPubList = await anon.storage.from('venue-media').list(pubVenueId);
      expect(anonPubList.error).toBeNull();
      expect((anonPubList.data ?? []).some((f) => f.name === 'post-primeur-test.png')).toBe(true);

      const anonDraftList = await anon.storage.from('venue-media').list(draftVenueId);
      expect((anonDraftList.data ?? []).some((f) => f.name === 'draft-secret.png')).toBe(false);

      // 2. create_post supports 'primeur' + validated image_url; rejects foreign URL
      const validPostImg = `${liveUrl}/storage/v1/object/public/venue-media/${pubFilePath}`;
      const badPostRes = await staff.client.rpc('create_post', {
        p_venue_id: pubVenueId,
        p_type: 'primeur',
        p_title: 'Bad URL',
        p_body: 'Should fail',
        p_image_url: 'https://evil.example/foreign.webp',
      });
      expect(badPostRes.error).not.toBeNull();

      const okPostRes = await staff.client.rpc('create_post', {
        p_venue_id: pubVenueId,
        p_type: 'primeur',
        p_title: 'Lente Tripel Primeur',
        p_body: 'Eerste vat dit weekend!',
        p_image_url: validPostImg,
      });
      expect(okPostRes.error).toBeNull();
      expect((okPostRes.data as { type: string; image_url: string }).type).toBe('primeur');
      expect((okPostRes.data as { image_url: string }).image_url).toBe(validPostImg);

      // 3. save_venue_host supports 'photo_popart' + avatar_popart_grid_url
      const avatarUrl = `${liveUrl}/storage/v1/object/public/venue-media/${pubVenueId}/host-avatar.webp`;
      const gridUrl = `${liveUrl}/storage/v1/object/public/venue-media/${pubVenueId}/host-popart-grid.webp`;

      const badGrid = await owner.client.rpc('save_venue_host', {
        p_venue_id: pubVenueId,
        p_name: 'Rita',
        p_avatar_mode: 'photo_popart',
        p_avatar_url: avatarUrl,
        p_avatar_popart_grid_url: 'https://evil.example/grid.webp',
        p_show_popart_grid: true,
      });
      expect(badGrid.error).not.toBeNull();

      const okHost = await owner.client.rpc('save_venue_host', {
        p_venue_id: pubVenueId,
        p_name: 'Rita',
        p_avatar_mode: 'photo_popart',
        p_avatar_url: avatarUrl,
        p_avatar_popart_grid_url: gridUrl,
        p_show_popart_grid: true,
        p_published: true,
      });
      expect(okHost.error).toBeNull();

      // 4. venue_public_state returns both post image_url and host Pop Art 4-vak
      const { data: pubState, error: stateErr } = await anon.rpc('venue_public_state', {
        p_venue_id: pubVenueId,
      });
      expect(stateErr).toBeNull();
      const state = pubState as {
        posts: Array<{ type: string; image_url: string | null }>;
        host: { avatar_mode: string; avatar_popart_grid_url: string | null; show_popart_grid: boolean };
      };
      expect(state.posts[0]?.type).toBe('primeur');
      expect(state.posts[0]?.image_url).toBe(validPostImg);
      expect(state.host.avatar_mode).toBe('photo_popart');
      expect(state.host.show_popart_grid).toBe(true);
      expect(state.host.avatar_popart_grid_url).toBe(gridUrl);
    });
  });
});
