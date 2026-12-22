import { supabase } from '@/lib/supabase';
import type { UserProfile } from '@/auth/AuthProvider';

export type TurnstileAction =
  | 'auth'
  | 'guest_booking'
  | 'guest_email_code'
  | 'guest_order'
  | 'guest_order_code'
  | 'tip_venue'
  | 'chat_display_name'
  | 'chat_first_message';

export interface TurnstileActionError {
  message: string;
  code?: string | null;
  maxCents?: number | null;
  status?: number;
}

const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Mirrors SQL public.is_chat_turnstile_required(p_user_id) for client-side UX.
 * Server-side RPCs (set_chat_display_name & send_chat_message) enforce this authoritatively.
 */
export function isNewAccountNeedingChatTurnstile(
  profile: Pick<UserProfile, 'created_at' | 'chat_turnstile_verified_at' | 'is_admin'> | null | undefined,
  venueCount: number,
  nowMs = Date.now(),
): boolean {
  if (!profile) return false;
  if (profile.chat_turnstile_verified_at) return false;
  if (profile.is_admin) return false;
  if (venueCount > 0) return false;
  if (!profile.created_at) return false;
  const createdMs = Date.parse(profile.created_at);
  if (Number.isNaN(createdMs)) return false;
  return nowMs - createdMs < NEW_ACCOUNT_WINDOW_MS;
}

export function mapTurnstileErrorToI18nKey(
  err: { message?: string | null } | null | undefined,
): string | null {
  const upper = (err?.message ?? '').toUpperCase();
  if (upper.includes('TURNSTILE_MISSING_TOKEN') || upper.includes('TURNSTILE_REQUIRED')) {
    return 'turnstile.required';
  }
  if (upper.includes('TURNSTILE_INVALID_TOKEN') || upper.includes('TURNSTILE_ACTION_MISMATCH')) {
    return 'turnstile.failed';
  }
  if (upper.includes('TURNSTILE_UNAVAILABLE') || upper.includes('TURNSTILE_NOT_CONFIGURED')) {
    return 'turnstile.unavailable';
  }
  return null;
}

/**
 * Invokes `supabase/functions/auth-verify-turnstile` so Turnstile verification and
 * the target RPC execute atomically on the server (never trusting the client).
 */
export async function invokeTurnstileAction<T>(
  action: Exclude<TurnstileAction, 'auth'>,
  token: string | null | undefined,
  payload: Record<string, unknown>,
): Promise<{ data: T | null; error: TurnstileActionError | null }> {
  const cleanedToken = (token ?? '').trim();
  if (!cleanedToken) {
    return {
      data: null,
      error: { message: 'TURNSTILE_MISSING_TOKEN', code: 'TURNSTILE_MISSING_TOKEN', status: 400 },
    };
  }

  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const supabaseKey = (
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
      | string
      | undefined
  )?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return {
      data: null,
      error: { message: 'TURNSTILE_UNAVAILABLE', code: 'TURNSTILE_UNAVAILABLE', status: 503 },
    };
  }

  let accessToken: string | null = null;
  try {
    const authObj = supabase.auth as {
      getSession?: () => Promise<{ data?: { session?: { access_token?: string } | null } }>;
    };
    if (typeof authObj?.getSession === 'function') {
      const { data } = await authObj.getSession();
      accessToken = data?.session?.access_token ?? null;
    }
  } catch {
    accessToken = null;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseKey,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  } else {
    headers.Authorization = `Bearer ${supabaseKey}`;
  }

  try {
    const resp = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/auth-verify-turnstile`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        token: cleanedToken,
        action,
        payload,
      }),
    });

    const parsed = (await resp.json().catch(() => null)) as
      | { ok?: boolean; data?: unknown; error?: string; code?: string | null }
      | null;

    if (!resp.ok || !parsed?.ok) {
      return {
        data: null,
        error: {
          message: parsed?.error ?? `HTTP_${resp.status}`,
          code: parsed?.code ?? null,
          status: resp.status,
        },
      };
    }

    const inner = parsed.data;
    if (inner && typeof inner === 'object' && !Array.isArray(inner) && 'error' in (inner as Record<string, unknown>)) {
      const d = inner as { error?: unknown; code?: unknown; max_cents?: unknown };
      return {
        data: null,
        error: {
          message: String(d.error ?? ''),
          code: typeof d.code === 'string' ? d.code : null,
          maxCents: typeof d.max_cents === 'number' ? d.max_cents : null,
          status: resp.status,
        },
      };
    }

    return { data: (inner as T) ?? null, error: null };
  } catch {
    return {
      data: null,
      error: { message: 'TURNSTILE_UNAVAILABLE', code: 'NETWORK_ERROR', status: 503 },
    };
  }
}
