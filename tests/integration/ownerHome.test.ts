import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612150025_owner_home_and_venue_idempotency.sql'),
  'utf8',
);
const cleanupSql = fs.readFileSync(
  path.resolve('scripts/cleanup_duplicate_test_venues.sql'),
  'utf8',
);

describe('Phase 05d static migration & cleanup script checks', () => {
  it('defines my_venues(), idempotent 24h-guarded create_venue_onboarding(), and hardened admin_list_venues()', () => {
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.my_venues()');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.my_venues() FROM PUBLIC;');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.my_venues() FROM anon;');
    expect(migrationSql).toContain('GRANT EXECUTE ON FUNCTION public.my_venues() TO authenticated;');
    expect(migrationSql).toContain('ADD COLUMN IF NOT EXISTS idempotency_key text');
    expect(migrationSql).toContain('pg_advisory_xact_lock');
    expect(migrationSql).toContain("interval '24 hours'");
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.admin_list_venues()');
  });

  it('cleanup_duplicate_test_venues.sql has read-only SELECT first, only pauses duplicates, and never deletes venues', () => {
    expect(cleanupSql).toContain("pilot_status = 'paused'");
    expect(cleanupSql).toContain('ROW_NUMBER() OVER');
    expect(cleanupSql).not.toMatch(/DELETE\s+FROM\s+public\.venues/i);
  });
});

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv);
const liveAnon =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const describeLiveLocal = liveUrl && liveAnon && liveServiceRole ? describe : describe.skip;

describeLiveLocal('Live non-production DB verification — Phase 05d my_venues & onboarding idempotency', () => {
  it(
    'my_venues() returns active staff venues; double submit & same-name within 24h return the exact same venue and Primo-code',
    async () => {
      const stamp = Date.now();
      const email = `owner-05d-${stamp}@example.com`;
      const pw = `Primo05d!${stamp}`;
      const createdVenueIds: string[] = [];
      let ownerId: string | null = null;

      const admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      try {
        const created = await admin.auth.admin.createUser({
          email,
          password: pw,
          email_confirm: true,
          user_metadata: { display_name: 'Owner 05d', locale: 'nl-BE' },
        });
        expect(created.error).toBeNull();
        ownerId = created.data.user!.id;

        const ownerClient = createSafeTestSupabaseClient(liveUrl!, liveAnon!, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const signIn = await ownerClient.auth.signInWithPassword({ email, password: pw });
        expect(signIn.error).toBeNull();

        // Pick a live category (cafe)
        const catRes = await admin
          .from('categories')
          .select('id')
          .eq('status', 'live')
          .limit(1)
          .single();
        expect(catRes.error).toBeNull();
        const categoryId = catRes.data!.id as string;

        const idemKey = `idem-test-${stamp}`;
        const venueName = `Marichon Test ${stamp}`;

        // 1. Concurrent double-submit with same idempotency key must produce exactly ONE venue
        const [first, second] = await Promise.all([
          ownerClient.rpc('create_venue_onboarding', {
            p_category_id: categoryId,
            p_name: venueName,
            p_city: 'Turnhout',
            p_idempotency_key: idemKey,
          }),
          ownerClient.rpc('create_venue_onboarding', {
            p_category_id: categoryId,
            p_name: venueName,
            p_city: 'Turnhout',
            p_idempotency_key: idemKey,
          }),
        ]);

        expect(first.error).toBeNull();
        expect(second.error).toBeNull();
        expect(first.data.id).toBe(second.data.id);
        expect(first.data.slug).toBe(second.data.slug);
        expect(first.data.primo_code).toBe(second.data.primo_code);
        createdVenueIds.push(first.data.id);

        // 2. Different idempotency key but SAME venue name within 24h returns existing venue (no duplicate!)
        const third = await ownerClient.rpc('create_venue_onboarding', {
          p_category_id: categoryId,
          p_name: `  ${venueName.toLowerCase()}  `,
          p_city: 'Turnhout',
          p_idempotency_key: `idem-other-${stamp}`,
        });
        expect(third.error).toBeNull();
        expect(third.data.id).toBe(first.data.id);
        expect(third.data.primo_code).toBe(first.data.primo_code);
        expect(third.data.existing).toBe(true);

        // 3. my_venues() returns exactly that 1 venue with role, slug, primo_code, look_slug, accent_color
        const myVenuesRes = await ownerClient.rpc('my_venues');
        expect(myVenuesRes.error).toBeNull();
        expect(myVenuesRes.data).toHaveLength(1);
        expect(myVenuesRes.data[0].venue_id).toBe(first.data.id);
        expect(myVenuesRes.data[0].role).toBe('owner');
        expect(myVenuesRes.data[0].slug).toBe(first.data.slug);
        expect(myVenuesRes.data[0].primo_code).toBe(first.data.primo_code);
        expect(typeof myVenuesRes.data[0].look_slug).toBe('string');
        expect(typeof myVenuesRes.data[0].accent_color).toBe('string');
      } finally {
        for (const vid of createdVenueIds) {
          await admin.from('venues').delete().eq('id', vid);
        }
        if (ownerId) {
          await admin.auth.admin.deleteUser(ownerId).catch(() => {});
        }
      }
    },
    30_000,
  );
});
