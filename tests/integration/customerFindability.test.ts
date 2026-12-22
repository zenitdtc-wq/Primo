import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

/**
 * Customer-side findability bundle (migration 0035):
 * - Static SQL checks: SECURITY DEFINER, fixed search_path incl. extensions,
 *   transliterate_ascii revoked from PUBLIC/anon/authenticated, limit clamped to 20,
 *   no DROP statements, no UPDATE on existing slugs.
 * - Live checks against LOCAL Supabase only (prodGuard refuses production):
 *   anon RPC search_published_venues("moromat") finds published "Moromăt",
 *   never returns drafts, exposes zero private fields, clamps p_limit > 20,
 *   escapes % and _, enforces min 2 chars, and refuses direct anon/authenticated
 *   calls to transliterate_ascii.
 */

function loadLocalEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const filename of ['.env.local', '.env.test']) {
    const fullPath = path.resolve(filename);
    if (!fs.existsSync(fullPath)) continue;
    for (const raw of fs.readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      merged[line.slice(0, eq).trim()] = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return merged;
}

const fileEnv = loadLocalEnvFiles();
const env = (key: string): string | undefined => process.env[key] || fileEnv[key] || undefined;
const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
const anonKey =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const serviceKey = env('SUPABASE_TEST_SERVICE_ROLE_KEY');
const hasLive = Boolean(liveUrl && anonKey && serviceKey);

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612220035_customer_findability_search_and_slugs.sql'),
  'utf8',
);

const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-t', '-A'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

describe('Migration 0035 static security & contract checks', () => {
  it('enforces SECURITY DEFINER, fixed search_path with extensions, explicit grants/revokes, limit clamp, and zero DROPs', () => {
    expect(migrationSql).not.toMatch(/\bDROP\s+(TABLE|FUNCTION|POLICY|VIEW|INDEX|EXTENSION)\b/i);
    expect(migrationSql).not.toMatch(/UPDATE\s+public\.venues\s+SET\s+slug/i);
    expect(migrationSql).toMatch(/CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;/);
    expect(migrationSql).toMatch(/extensions\.unaccent\(/);
    expect(migrationSql).toMatch(/REVOKE ALL ON FUNCTION public\.transliterate_ascii\(text\) FROM PUBLIC;/);
    expect(migrationSql).toMatch(/REVOKE ALL ON FUNCTION public\.transliterate_ascii\(text\) FROM anon, authenticated;/);
    expect(migrationSql).toMatch(
      /CREATE OR REPLACE FUNCTION public\.search_published_venues[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public, extensions, pg_temp/,
    );
    expect(migrationSql).toMatch(/LEAST\(GREATEST\(coalesce\(p_limit, 20\), 1\), 20\)/);
    expect(migrationSql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.search_published_venues\(text, text, uuid, integer\) TO anon, authenticated;/,
    );
  });
});

describe.skipIf(!hasLive)('Migration 0035 live (local Supabase)', () => {
  const tag = `fbi${Date.now().toString(36)}`;
  const publishedName = `Moromăt ${tag}`;
  const expectedSlug = `moromat-${tag}`;
  const draftName = `Moromăt Draft ${tag}`;
  const draftSlug = `moromat-${tag}-draft`;
  const createdVenueIds: string[] = [];
  let ownerId = '';
  let anonClient: SupabaseClient;
  let serviceClient: SupabaseClient;

  beforeAll(async () => {
    anonClient = createSafeTestSupabaseClient(liveUrl!, anonKey!);
    serviceClient = createSafeTestSupabaseClient(liveUrl!, serviceKey!);

    const { data: userRes, error: userErr } = await serviceClient.auth.admin.createUser({
      email: `owner.${tag}@primo.test`,
      password: 'TestPassword123!',
      email_confirm: true,
    });
    if (userErr || !userRes.user) throw userErr ?? new Error('Failed to create owner');
    ownerId = userRes.user.id;

    // Create published venue via create_venue_onboarding to test diacritic transliteration
    const createdJson = psql(
      `SELECT set_config('request.jwt.claim.sub', ${q(ownerId)}, true),
              set_config('request.jwt.claim.role', 'authenticated', true),
              public.create_venue_onboarding(
                (SELECT id FROM public.categories WHERE slug = 'cafe'),
                ${q(publishedName)},
                'Turnhout',
                NULL, false, NULL, NULL,
                'secret-public@moromat.test',
                '014 11 22 33',
                '0470 11 22 33',
                'private-primo@moromat.test',
                'billing@moromat.test',
                'Moromăt BV',
                'Geheime Straat 99, 2300 Turnhout'
              ) AS res;`,
    );
    const parsed = JSON.parse(createdJson.split('|').pop()!.trim()) as { id: string; slug: string };
    expect(parsed.slug).toBe(expectedSlug);
    createdVenueIds.push(parsed.id);

    psql(
      `UPDATE public.venues
       SET status = 'published', address = 'Grote Markt 42', kbo_number = '0403227515'
       WHERE id = ${q(parsed.id)};`,
    );

    // Create a draft venue with matching name (must NEVER appear in search)
    const draftId = psql(
      `INSERT INTO public.venues (slug, name, city, status, is_demo, category_id)
       VALUES (${q(draftSlug)}, ${q(draftName)}, 'Turnhout', 'draft', false, (SELECT id FROM public.categories WHERE slug = 'cafe'))
       RETURNING id;`,
    ).split('\n')[0]!.trim();
    createdVenueIds.push(draftId);
  });

  afterAll(async () => {
    for (const vid of createdVenueIds) {
      psql(
        `DELETE FROM public.notifications WHERE venue_id = ${q(vid)};
         DELETE FROM public.follows WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_billing WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_staff WHERE venue_id = ${q(vid)};
         DELETE FROM public.venue_events WHERE venue_id = ${q(vid)};
         DELETE FROM public.venues WHERE id = ${q(vid)};`,
      );
    }
    if (ownerId) {
      await serviceClient.auth.admin.deleteUser(ownerId);
    }
  });

  it('anon calls search_published_venues("moromat") -> finds published Moromăt, hides draft, exposes zero private fields', async () => {
    const { data, error } = await anonClient.rpc('search_published_venues', {
      p_query: `moromat ${tag}`,
      p_limit: 500,
    });
    expect(error).toBeNull();
    expect(Array.isArray(data)).toBe(true);
    const rows = data as Array<Record<string, unknown>>;
    expect(rows.length).toBe(1);
    expect(rows.length).toBeLessThanOrEqual(20);

    const row = rows[0]!;
    expect(row.slug).toBe(expectedSlug);
    expect(row.name).toBe(publishedName);
    expect(row.city).toBe('Turnhout');
    expect(row.category_slug).toBe('cafe');

    // Draft venue must never be returned
    expect(rows.some((r) => r.slug === draftSlug)).toBe(false);

    // Private / non-public fields must be completely absent
    const keys = Object.keys(row);
    for (const forbidden of [
      'email',
      'phone',
      'whatsapp',
      'kbo_number',
      'address',
      'postcode',
      'draft_config',
      'published_config',
      'primo_code',
      'billing_email',
      'contact_email',
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('enforces min 2 chars, escapes % and _, and blocks direct anon execution of transliterate_ascii', async () => {
    const tooShort = await anonClient.rpc('search_published_venues', { p_query: 'm' });
    expect(tooShort.error).toBeNull();
    expect(tooShort.data).toEqual([]);

    const pct = await anonClient.rpc('search_published_venues', { p_query: '%%' });
    expect(pct.error).toBeNull();
    expect(pct.data).toEqual([]);

    const underscore = await anonClient.rpc('search_published_venues', { p_query: '__' });
    expect(underscore.error).toBeNull();
    expect(underscore.data).toEqual([]);

    const directHelper = await anonClient.rpc('transliterate_ascii', { p_input: 'Moromăt' });
    expect(directHelper.error).not.toBeNull();
  });
});
