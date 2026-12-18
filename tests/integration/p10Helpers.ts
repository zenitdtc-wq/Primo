import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

/**
 * Shared fixtures for the P10 Deel B live tests (LOCAL Supabase only; prodGuard refuses production).
 * Env: SUPABASE_TEST_URL=http://127.0.0.1:54321, SUPABASE_TEST_PUBLISHABLE_KEY, SUPABASE_TEST_SERVICE_ROLE_KEY.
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
export const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
export const anonKey = env('SUPABASE_TEST_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_ANON_KEY');
export const serviceKey = env('SUPABASE_TEST_SERVICE_ROLE_KEY');
export const hasLive = Boolean(liveUrl && anonKey && serviceKey);

export function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

export const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

export interface Fixture {
  admin: SupabaseClient;
  anon: SupabaseClient;
  tag: string;
  users: string[];
  venues: string[];
}

export function newFixture(prefix: string): Fixture {
  return {
    admin: createSafeTestSupabaseClient(liveUrl!, serviceKey!, { auth: { persistSession: false, autoRefreshToken: false } }),
    anon: createSafeTestSupabaseClient(liveUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } }),
    tag: `${prefix}${Date.now().toString(36)}`,
    users: [],
    venues: [],
  };
}

export async function signedInClient(fx: Fixture, name: string): Promise<{ client: SupabaseClient; id: string; email: string }> {
  const email = `${name}.${fx.tag}@primo.test`;
  const password = `Pw-${fx.tag}-x9!`;
  const { data, error } = await fx.admin.auth.admin.createUser({ email, password, email_confirm: true });
  expect(error).toBeNull();
  fx.users.push(data.user!.id);
  const client = createSafeTestSupabaseClient(liveUrl!, anonKey!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: signErr } = await client.auth.signInWithPassword({ email, password });
  expect(signErr).toBeNull();
  return { client, id: data.user!.id, email };
}

/** A fresh published (non-demo) venue with the given owner; category slug decides adult_only by default. */
export function createVenue(
  fx: Fixture,
  ownerId: string,
  opts: { suffix: string; category?: string; tone?: 'normal' | 'sober' } = { suffix: 'v' },
): { id: string; slug: string; name: string } {
  const slug = `${fx.tag}-${opts.suffix}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const name = `P10 ${opts.suffix} ${fx.tag}`;
  const id = psql(
    `INSERT INTO public.venues (slug, name, status, is_demo, tone, category_id)
     VALUES (${q(slug)}, ${q(name)}, 'published', false, ${q(opts.tone ?? 'normal')},
             (SELECT id FROM public.categories WHERE slug = ${q(opts.category ?? 'kapper')}))
     RETURNING id;`,
  )
    .split('\n')[0]!
    .trim();
  psql(
    `INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active) VALUES (${q(id)}, ${q(ownerId)}, 'owner', ${q(fx.tag)}, true);`,
  );
  fx.venues.push(id);
  return { id, slug, name };
}

export function follow(venueId: string, userId: string, pushEnabled = true) {
  psql(
    `INSERT INTO public.follows (venue_id, customer_id, push_enabled) VALUES (${q(venueId)}, ${q(userId)}, ${pushEnabled})
     ON CONFLICT (venue_id, customer_id) DO UPDATE SET push_enabled = EXCLUDED.push_enabled;`,
  );
}

/** Direct insert (bypasses the RPC allow-list on purpose; tests only). */
export function addSubscription(userId: string, endpoint: string, keys = { p256dh: 'k', auth: 'a' }) {
  psql(
    `INSERT INTO public.push_subscriptions (user_id, endpoint, keys) VALUES (${q(userId)}, ${q(endpoint)}, ${q(JSON.stringify(keys))}::jsonb)
     ON CONFLICT (user_id, endpoint) DO NOTHING;`,
  );
}

export async function cleanup(fx: Fixture) {
  if (fx.venues.length > 0) {
    const ids = fx.venues.map(q).join(',');
    psql(
      `DELETE FROM public.notifications WHERE venue_id IN (${ids});
       DELETE FROM public.weekly_digest_runs WHERE venue_id IN (${ids});
       DELETE FROM public.posts WHERE venue_id IN (${ids});
       DELETE FROM public.follows WHERE venue_id IN (${ids});
       DELETE FROM public.loyalty_cards WHERE venue_id IN (${ids});
       DELETE FROM public.venue_settings WHERE venue_id IN (${ids});
       DELETE FROM public.venue_staff WHERE venue_id IN (${ids});
       DELETE FROM public.venue_events WHERE venue_id IN (${ids});
       DELETE FROM public.venues WHERE id IN (${ids});
       DELETE FROM public.venue_events WHERE venue_id IN (${ids});`,
    );
  }
  for (const id of fx.users) await fx.admin.auth.admin.deleteUser(id);
}
