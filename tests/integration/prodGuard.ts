import { createClient, type SupabaseClient, type SupabaseClientOptions } from '@supabase/supabase-js';

/**
 * Known production Supabase project refs that live integration tests must NEVER target.
 * Project "Primo" (rwjqiouoltgaxpnubito) is production (confirmed 14 Dec 2026).
 */
export const PRODUCTION_SUPABASE_PROJECT_REFS = ['rwjqiouoltgaxpnubito'] as const;

export function isProductionSupabaseUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim().toLowerCase();
  if (!trimmed) return false;

  let hostname = trimmed;
  try {
    hostname = new URL(trimmed).hostname.toLowerCase();
  } catch {
    // Fall back to raw string check if malformed URL still embeds a prod ref.
  }

  return PRODUCTION_SUPABASE_PROJECT_REFS.some(
    (ref) => hostname === `${ref}.supabase.co` || hostname.includes(ref) || trimmed.includes(ref),
  );
}

/**
 * Throws immediately if the given Supabase URL targets a production project.
 */
export function assertNotProductionSupabaseUrl(rawUrl: string | undefined | null, source = 'Supabase URL'): void {
  if (isProductionSupabaseUrl(rawUrl)) {
    throw new Error(
      `Refusing to run live integration tests against production Supabase project (${PRODUCTION_SUPABASE_PROJECT_REFS.join(', ')}) via ${source}. Point SUPABASE_TEST_URL to local Supabase (e.g. http://127.0.0.1:54321) or a dedicated non-production project.`,
    );
  }
}

export interface LiveEnvResolution {
  liveUrl: string | undefined;
  blockedProduction: boolean;
}

/**
 * Resolves the Supabase URL for live integration tests while refusing production:
 * - If process.env.SUPABASE_TEST_URL explicitly targets production, throws immediately.
 * - If local .env files (.env.local / .env.test) point at production, refuses to run live tests
 *   (returns liveUrl: undefined, blockedProduction: true) and logs a clear refusal message.
 */
export function resolveSafeLiveSupabaseUrl(
  fileEnv: Record<string, string>,
  procEnv: Record<string, string | undefined> = process.env,
): LiveEnvResolution {
  const explicitProcessTestUrl = procEnv.SUPABASE_TEST_URL;
  if (explicitProcessTestUrl) {
    assertNotProductionSupabaseUrl(explicitProcessTestUrl, 'process.env.SUPABASE_TEST_URL');
    return { liveUrl: explicitProcessTestUrl, blockedProduction: false };
  }

  const candidate = fileEnv.SUPABASE_TEST_URL ?? procEnv.VITE_SUPABASE_URL ?? fileEnv.VITE_SUPABASE_URL;
  if (!candidate) {
    return { liveUrl: undefined, blockedProduction: false };
  }

  if (isProductionSupabaseUrl(candidate)) {
    console.warn(
      `[tests/integration] Refusing to run live tests against production Supabase project (${PRODUCTION_SUPABASE_PROJECT_REFS.join(', ')}). Live integration suites skipped; set SUPABASE_TEST_URL to a local or non-production instance to run them.`,
    );
    return { liveUrl: undefined, blockedProduction: true };
  }

  return { liveUrl: candidate, blockedProduction: false };
}

/**
 * Safe wrapper around createClient() for tests/integration/* that always asserts
 * the target URL is NOT production before creating a client.
 */
export function createSafeTestSupabaseClient(
  url: string,
  key: string,
  options?: SupabaseClientOptions<'public'>,
): SupabaseClient {
  assertNotProductionSupabaseUrl(url, 'createSafeTestSupabaseClient');
  return createClient(url, key, options);
}
