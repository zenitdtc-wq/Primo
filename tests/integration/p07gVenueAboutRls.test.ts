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
  path.resolve('supabase/migrations/202612220036_p07g_venue_about_gallery_features.sql'),
  'utf8',
);

async function createAuthedClient(
  admin: SupabaseClient,
  email: string,
  createdUserIds: string[],
): Promise<{ client: SupabaseClient; userId: string }> {
  const password = `P07gTest!${Date.now()}Aa`;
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

describe('P07g migration 0036 — banner_sticker, validated feature keys & venue_gallery_photos RLS/RPCs', () => {
  it('enforces constraints, RLS, is_venue_editor, and explicit GRANT/REVOKE in SQL', () => {
    expect(migrationSql).toContain('char_length(banner_sticker) <= 20');
    expect(migrationSql).toContain('public.is_valid_venue_feature_keys(features)');
    expect(migrationSql).toContain('ALTER TABLE public.venue_gallery_photos ENABLE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('ALTER TABLE public.venue_gallery_photos FORCE ROW LEVEL SECURITY');
    expect(migrationSql).toContain('public.is_venue_editor(p_venue_id)');
    expect(migrationSql).toContain('RETURN v_row.storage_path');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.update_venue_about(uuid, text, text[]) FROM anon');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.add_venue_gallery_photo(uuid, text, text, boolean, boolean) FROM anon');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.delete_venue_gallery_photo(uuid) FROM anon');
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase security & RPC verification', () => {
    let admin: SupabaseClient;
    let anon: SupabaseClient;
    let ownerA: SupabaseClient;
    let ownerB: SupabaseClient;
    let viewerA: SupabaseClient;
    let venueAId: string;
    let venueBId: string;

    const createdUserIds: string[] = [];
    const createdVenueIds: string[] = [];
    const uploadedPaths: string[] = [];

    beforeAll(async () => {
      admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      anon = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const uA = await createAuthedClient(admin, `p07g-owner-a-${stamp}@primo.test`, createdUserIds);
      const uB = await createAuthedClient(admin, `p07g-owner-b-${stamp}@primo.test`, createdUserIds);
      const uV = await createAuthedClient(admin, `p07g-viewer-a-${stamp}@primo.test`, createdUserIds);
      ownerA = uA.client;
      ownerB = uB.client;
      viewerA = uV.client;

      const { data: vA, error: vAErr } = await admin
        .from('venues')
        .insert({
          slug: `p07g-venue-a-${stamp}`,
          name: 'P07g Venue A',
          business_type: 'horeca',
          status: 'draft',
        })
        .select('id')
        .single();
      if (vAErr || !vA) throw new Error(`insert venue A failed: ${vAErr?.message}`);
      venueAId = vA.id;
      createdVenueIds.push(venueAId);

      const { data: vB, error: vBErr } = await admin
        .from('venues')
        .insert({
          slug: `p07g-venue-b-${stamp}`,
          name: 'P07g Venue B',
          business_type: 'horeca',
          status: 'published',
        })
        .select('id')
        .single();
      if (vBErr || !vB) throw new Error(`insert venue B failed: ${vBErr?.message}`);
      venueBId = vB.id;
      createdVenueIds.push(venueBId);

      await admin.from('venue_staff').insert([
        { venue_id: venueAId, user_id: uA.userId, role: 'owner', active: true },
        { venue_id: venueAId, user_id: uV.userId, role: 'viewer', active: true },
        { venue_id: venueBId, user_id: uB.userId, role: 'owner', active: true },
      ]);
    });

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

    it('refuses anon, other-venue editor, and read-only viewer on update_venue_about and gallery writes', async () => {
      const anonAbout = await anon.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: 'Sinds 1987',
        p_features: ['terras'],
      });
      expect(anonAbout.error).toBeTruthy();

      const otherAbout = await ownerB.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: 'Sinds 1987',
        p_features: ['terras'],
      });
      expect(otherAbout.error).toBeTruthy();

      const viewerAbout = await viewerA.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: 'Sinds 1987',
        p_features: ['terras'],
      });
      expect(viewerAbout.error).toBeTruthy();

      const otherPhoto = await ownerB.rpc('add_venue_gallery_photo', {
        p_venue_id: venueAId,
        p_image_url: `${liveUrl}/storage/v1/object/public/venue-media/${venueAId}/gallery-x.webp`,
        p_caption: 'Unauthorized',
      });
      expect(otherPhoto.error).toBeTruthy();
    });

    it('validates banner_sticker <= 20 chars, no URLs, and rejects free-text feature keys', async () => {
      const tooLong = await ownerA.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: '123456789012345678901',
      });
      expect(tooLong.error).toBeTruthy();

      const withUrl = await ownerA.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: 'https://foo.be',
      });
      expect(withUrl.error).toBeTruthy();

      const freeTextFeature = await ownerA.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_features: ['petanquebaan_vrij'],
      });
      expect(freeTextFeature.error).toBeTruthy();

      const valid = await ownerA.rpc('update_venue_about', {
        p_venue_id: venueAId,
        p_banner_sticker: 'Sinds 1987',
        p_features: ['speciaalbier', 'terras', 'payconiq'],
      });
      expect(valid.error).toBeNull();
      expect(valid.data.banner_sticker).toBe('Sinds 1987');
      expect(valid.data.features).toEqual(['speciaalbier', 'terras', 'payconiq']);
    });

    it('refuses path from another venue and enforces people consent flag', async () => {
      const crossPath = await ownerA.rpc('add_venue_gallery_photo', {
        p_venue_id: venueAId,
        p_image_url: `${liveUrl}/storage/v1/object/public/venue-media/${venueBId}/gallery-stolen.webp`,
        p_caption: 'Stolen path',
      });
      expect(crossPath.error).toBeTruthy();

      const noConsent = await ownerA.rpc('add_venue_gallery_photo', {
        p_venue_id: venueAId,
        p_image_url: `${liveUrl}/storage/v1/object/public/venue-media/${venueAId}/gallery-people.webp`,
        p_caption: 'Mensen zonder ok',
        p_has_people: true,
        p_people_consent_confirmed: false,
      });
      expect(noConsent.error).toBeTruthy();
    });

    it('keeps draft venue gallery invisible to anon, exposes it when published, refuses 13th photo, and deletes storage object on delete', async () => {
      // Upload a real tiny object to venue-media for venueA so we can verify storage deletion
      const storagePath = `${venueAId}/gallery-real-0.webp`;
      const { error: upErr } = await admin.storage
        .from('venue-media')
        .upload(storagePath, new Uint8Array([82, 73, 70, 70]), {
          contentType: 'image/webp',
          upsert: true,
        });
      expect(upErr).toBeNull();
      uploadedPaths.push(storagePath);

      const addedIds: string[] = [];
      for (let i = 0; i < 12; i += 1) {
        const pathI = i === 0 ? storagePath : `${venueAId}/gallery-${i}.webp`;
        const res = await ownerA.rpc('add_venue_gallery_photo', {
          p_venue_id: venueAId,
          p_image_url: `${liveUrl}/storage/v1/object/public/venue-media/${pathI}`,
          p_caption: `Foto ${i + 1}`,
          p_has_people: i === 0,
          p_people_consent_confirmed: i === 0,
        });
        expect(res.error).toBeNull();
        addedIds.push(res.data.id);
      }

      // 13th photo MUST be refused
      const thirteenth = await ownerA.rpc('add_venue_gallery_photo', {
        p_venue_id: venueAId,
        p_image_url: `${liveUrl}/storage/v1/object/public/venue-media/${venueAId}/gallery-13.webp`,
        p_caption: 'Foto 13',
      });
      expect(thirteenth.error).toBeTruthy();

      // Draft venue's gallery MUST be invisible to anon
      const draftRead = await anon
        .from('venue_gallery_photos')
        .select('id')
        .eq('venue_id', venueAId);
      expect(draftRead.error).toBeNull();
      expect(draftRead.data).toEqual([]);

      // Publish venueA -> anon can now read all 12 photos
      await admin.from('venues').update({ status: 'published' }).eq('id', venueAId);
      const pubRead = await anon
        .from('venue_gallery_photos')
        .select('id')
        .eq('venue_id', venueAId);
      expect(pubRead.error).toBeNull();
      expect(pubRead.data).toHaveLength(12);

      // Reorder works for editor
      const reversed = [...addedIds].reverse();
      const reorderRes = await ownerA.rpc('reorder_venue_gallery_photos', {
        p_venue_id: venueAId,
        p_photo_ids: reversed,
      });
      expect(reorderRes.error).toBeNull();
      expect(reorderRes.data[0].id).toBe(reversed[0]);

      // Delete first photo (with real storage object) -> RPC returns storage_path, editor deletes storage object via Storage API
      const delRes = await ownerA.rpc('delete_venue_gallery_photo', {
        p_photo_id: addedIds[0],
      });
      expect(delRes.error).toBeNull();
      expect(delRes.data).toBe(storagePath);

      const { error: rmErr } = await ownerA.storage.from('venue-media').remove([delRes.data]);
      expect(rmErr).toBeNull();

      const { data: listed } = await admin.storage.from('venue-media').list(venueAId);
      expect((listed ?? []).some((obj) => obj.name === 'gallery-real-0.webp')).toBe(false);
    });
  });
});
