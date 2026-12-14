import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  assertNotProductionSupabaseUrl,
  createSafeTestSupabaseClient,
  isProductionSupabaseUrl,
  resolveSafeLiveSupabaseUrl,
} from './prodGuard';
import {
  handleAccountDelete,
  type AccountDeleteAdminClient,
  type AccountDeleteUserClient,
} from '../../supabase/functions/account-delete/handler';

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
  path.resolve('supabase/migrations/202612150024_backfill_missing_profiles.sql'),
  'utf8',
);

describe('Production Supabase guard (tests/integration/prodGuard.ts)', () => {
  it('detects and refuses production project rwjqiouoltgaxpnubito', () => {
    const prodUrl = 'https://rwjqiouoltgaxpnubito.supabase.co';
    expect(isProductionSupabaseUrl(prodUrl)).toBe(true);
    expect(isProductionSupabaseUrl('HTTPS://RWJQIOUOLTGAXPNUBITO.SUPABASE.CO/rest/v1')).toBe(true);
    expect(() => assertNotProductionSupabaseUrl(prodUrl)).toThrow(/rwjqiouoltgaxpnubito/i);

    expect(() =>
      resolveSafeLiveSupabaseUrl({}, { SUPABASE_TEST_URL: prodUrl }),
    ).toThrow(/rwjqiouoltgaxpnubito/i);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fromEnvFile = resolveSafeLiveSupabaseUrl({ VITE_SUPABASE_URL: prodUrl }, {});
    expect(fromEnvFile).toEqual({ liveUrl: undefined, blockedProduction: true });
    warnSpy.mockRestore();
  });

  it('allows local Supabase URLs for live integration tests', () => {
    const localUrl = 'http://127.0.0.1:54321';
    expect(isProductionSupabaseUrl(localUrl)).toBe(false);
    expect(() => assertNotProductionSupabaseUrl(localUrl)).not.toThrow();
    expect(resolveSafeLiveSupabaseUrl({}, { SUPABASE_TEST_URL: localUrl })).toEqual({
      liveUrl: localUrl,
      blockedProduction: false,
    });
  });
});

describe('Migration 202612150024 static contract checks', () => {
  it('re-asserts handle_new_user + trigger, backfills missing profiles with is_admin=false, and keeps public.profiles in anonymize_my_account', () => {
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.handle_new_user()');
    expect(migrationSql).toContain('CREATE TRIGGER on_auth_user_created');
    expect(migrationSql).toContain('CREATE OR REPLACE FUNCTION public.backfill_missing_profiles()');
    expect(migrationSql).toContain('LEFT JOIN public.profiles p ON p.id = u.id');
    expect(migrationSql).toContain('ON CONFLICT (id) DO NOTHING');
    expect(migrationSql).toContain('REVOKE ALL ON FUNCTION public.backfill_missing_profiles() FROM PUBLIC, anon, authenticated');

    const anonIdx = migrationSql.indexOf('CREATE OR REPLACE FUNCTION public.anonymize_my_account()');
    expect(anonIdx).toBeGreaterThan(-1);
    const anonBody = migrationSql.slice(anonIdx);
    expect(anonBody).toContain('is_admin = true');
    expect(anonBody).not.toMatch(/DELETE\s+FROM\s+public\.profiles/i);
  });
});

describe('account-delete Edge Function handler', () => {
  function makeDeps(overrides?: {
    isAdmin?: boolean;
    lookupErr?: string | null;
    anonErr?: string | null;
    deleteErr?: string | null;
  }) {
    const callOrder: string[] = [];
    const userClient: AccountDeleteUserClient = {
      auth: {
        getUser: vi.fn(async () => {
          callOrder.push('getUser');
          return { data: { user: { id: 'uid-test-1' } }, error: null };
        }),
      },
      rpc: vi.fn(async (fn: string) => {
        callOrder.push(`rpc:${fn}`);
        return { error: overrides?.anonErr ? { message: overrides.anonErr } : null };
      }),
    };

    const adminClient: AccountDeleteAdminClient = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              callOrder.push('checkProfileAdmin');
              return { data: { is_admin: overrides?.isAdmin ?? false }, error: null };
            },
          }),
        }),
      })),
      auth: {
        admin: {
          getUserById: vi.fn(async () => {
            callOrder.push('preflightGetUserById');
            return overrides?.lookupErr
              ? { data: null, error: { message: overrides.lookupErr } }
              : { data: { user: { id: 'uid-test-1' } }, error: null };
          }),
          deleteUser: vi.fn(async () => {
            callOrder.push('deleteUser');
            return { error: overrides?.deleteErr ? { message: overrides.deleteErr } : null };
          }),
        },
      },
    };

    return {
      callOrder,
      userClient,
      adminClient,
      deps: {
        isConfigured: true,
        createUserClient: () => userClient,
        createAdminClient: () => adminClient,
      },
    };
  }

  it('anonymizes then deletes auth user as the last step on success', async () => {
    const { deps, callOrder } = makeDeps();
    const req = new Request('http://localhost/account-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt' },
    });

    const res = await handleAccountDelete(req, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(callOrder).toEqual([
      'getUser',
      'checkProfileAdmin',
      'preflightGetUserById',
      'rpc:anonymize_my_account',
      'deleteUser',
    ]);
  });

  it('refuses platform admins with 403 without touching any records', async () => {
    const { deps, callOrder } = makeDeps({ isAdmin: true });
    const req = new Request('http://localhost/account-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer admin-jwt' },
    });

    const res = await handleAccountDelete(req, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'admin_cannot_self_delete' });
    expect(callOrder).toEqual(['getUser', 'checkProfileAdmin']);
  });

  it('fails early with zero DB mutations when Auth Admin preflight fails', async () => {
    const { deps, callOrder } = makeDeps({ lookupErr: 'service role invalid' });
    const req = new Request('http://localhost/account-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt' },
    });

    const res = await handleAccountDelete(req, deps);
    expect(res.status).toBe(500);
    expect(callOrder).toEqual(['getUser', 'checkProfileAdmin', 'preflightGetUserById']);
  });

  it('returns 500 when deleteUser fails as the last step', async () => {
    const { deps, callOrder } = makeDeps({ deleteErr: 'auth delete failed' });
    const req = new Request('http://localhost/account-delete', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-jwt' },
    });

    const res = await handleAccountDelete(req, deps);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'auth delete failed' });
    expect(callOrder.at(-1)).toBe('deleteUser');
  });
});

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv);
const liveAnon =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const describeLiveLocal = liveUrl && liveAnon && liveServiceRole ? describe : describe.skip;

describeLiveLocal('Live non-production DB verification — account delete & profile backfill', () => {
  async function createSignedInUser(email: string, password: string) {
    const admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: 'Test Klant', locale: 'nl-BE' },
    });
    expect(created.error).toBeNull();
    const uid = created.data.user!.id;

    const userClient = createSafeTestSupabaseClient(liveUrl!, liveAnon!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signedIn = await userClient.auth.signInWithPassword({ email, password });
    expect(signedIn.error).toBeNull();
    return { admin, userClient, uid };
  }

  it(
    'delete flow removes both auth.users and public.profiles; failure path leaves both intact; admin is refused; backfill is idempotent',
    async () => {
      const stamp = Date.now();
      const pw = `PrimoDel!${stamp}`;
      const createdIds: string[] = [];

      const admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      try {
        // 1. Success flow: anonymize_my_account() + admin.auth.admin.deleteUser() removes BOTH auth.users and public.profiles
        const u1 = await createSignedInUser(`del-ok-${stamp}@example.com`, pw);
        createdIds.push(u1.uid);

        const profBefore1 = await admin.from('profiles').select('id, is_admin').eq('id', u1.uid).maybeSingle();
        expect(profBefore1.data?.id).toBe(u1.uid);
        expect(profBefore1.data?.is_admin).toBe(false);

        const anon1 = await u1.userClient.rpc('anonymize_my_account');
        expect(anon1.error).toBeNull();

        // Profile MUST still exist after anonymize_my_account() alone (failure-safe!)
        const profMid1 = await admin.from('profiles').select('id').eq('id', u1.uid).maybeSingle();
        expect(profMid1.data?.id).toBe(u1.uid);

        // Final step: delete auth user -> profiles disappears via ON DELETE CASCADE
        const del1 = await admin.auth.admin.deleteUser(u1.uid);
        expect(del1.error).toBeNull();

        const authAfter1 = await admin.auth.admin.getUserById(u1.uid);
        expect(authAfter1.data.user).toBeNull();
        const profAfter1 = await admin.from('profiles').select('id').eq('id', u1.uid).maybeSingle();
        expect(profAfter1.data).toBeNull();

        // 2. Failure path (deleteUser fails or Edge Function fails): both auth.users and public.profiles remain intact
        const u2 = await createSignedInUser(`del-fail-${stamp}@example.com`, pw);
        createdIds.push(u2.uid);

        const failingReq = new Request('http://localhost/account-delete', {
          method: 'POST',
          headers: { Authorization: 'Bearer test-token' },
        });
        const failRes = await handleAccountDelete(failingReq, {
          isConfigured: true,
          createUserClient: () => ({
            auth: { getUser: async () => ({ data: { user: { id: u2.uid } }, error: null }) },
            rpc: async (fn: string) => {
              const r = await u2.userClient.rpc(fn);
              return { error: r.error ? { message: r.error.message } : null };
            },
          }),
          createAdminClient: () => ({
            from: () => ({
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => {
                    const r = await admin.from('profiles').select('is_admin').eq('id', u2.uid).maybeSingle();
                    return { data: r.data, error: r.error ? { message: r.error.message } : null };
                  },
                }),
              }),
            }),
            auth: {
              admin: {
                getUserById: async (id: string) => {
                  const r = await admin.auth.admin.getUserById(id);
                  return { data: { user: r.data.user }, error: r.error ? { message: r.error.message } : null };
                },
                deleteUser: async () => ({ error: { message: 'Simulated GoTrue deleteUser failure' } }),
              },
            },
          }),
        });
        expect(failRes.status).toBe(500);

        const authAfterFail = await admin.auth.admin.getUserById(u2.uid);
        expect(authAfterFail.data.user?.id).toBe(u2.uid);
        const profAfterFail = await admin.from('profiles').select('id').eq('id', u2.uid).maybeSingle();
        expect(profAfterFail.data?.id).toBe(u2.uid);

        // 3. Platform admin cannot self-delete via anonymize_my_account()
        const uAdmin = await createSignedInUser(`del-admin-${stamp}@example.com`, pw);
        createdIds.push(uAdmin.uid);
        const promote = await admin.from('profiles').update({ is_admin: true }).eq('id', uAdmin.uid);
        expect(promote.error).toBeNull();

        const adminAnon = await uAdmin.userClient.rpc('anonymize_my_account');
        expect(adminAnon.error).not.toBeNull();
        const adminProfAfter = await admin.from('profiles').select('id, is_admin').eq('id', uAdmin.uid).maybeSingle();
        expect(adminProfAfter.data).toEqual({ id: uAdmin.uid, is_admin: true });

        // 4. Backfill is idempotent and always sets is_admin = false
        const uOrphan = await createSignedInUser(`orphan-${stamp}@example.com`, pw);
        createdIds.push(uOrphan.uid);

        // Simulate orphan auth user (missing profile row)
        const removeProf = await admin.from('profiles').delete().eq('id', uOrphan.uid);
        expect(removeProf.error).toBeNull();
        const missingCheck = await admin.from('profiles').select('id').eq('id', uOrphan.uid).maybeSingle();
        expect(missingCheck.data).toBeNull();

        // First backfill inserts 1 row with is_admin = false
        const bf1 = await admin.rpc('backfill_missing_profiles');
        expect(bf1.error).toBeNull();
        expect(bf1.data).toBeGreaterThanOrEqual(1);

        const restored = await admin.from('profiles').select('id, is_admin, display_name').eq('id', uOrphan.uid).maybeSingle();
        expect(restored.data).toEqual({
          id: uOrphan.uid,
          is_admin: false,
          display_name: 'Test Klant',
        });

        // Second backfill is idempotent (0 rows inserted)
        const bf2 = await admin.rpc('backfill_missing_profiles');
        expect(bf2.error).toBeNull();
        expect(bf2.data).toBe(0);
      } finally {
        for (const id of createdIds) {
          await admin.auth.admin.deleteUser(id).catch(() => {});
        }
      }
    },
    30_000,
  );
});
