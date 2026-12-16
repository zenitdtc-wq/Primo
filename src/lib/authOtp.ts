import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const PENDING_AUTH_EMAIL_KEY = 'primo:pending-auth-email';

export const OTP_MIN_LENGTH = 6;
export const OTP_MAX_LENGTH = 10;
export const RESEND_COOLDOWN_SECONDS = 60;

export type ConfirmOtpType = 'email' | 'signup' | 'magiclink';

export function resolveConfirmOtpType(raw: string | null | undefined): ConfirmOtpType {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'signup' || normalized === 'magiclink') {
    return normalized;
  }
  return 'email';
}

export interface SupabaseErrorSummary {
  code: string | null;
  status: number | null;
  message: string;
}

export interface AuthUrlError {
  error: string;
  errorCode: string | null;
  errorDescription: string | null;
}

/**
 * Strips whitespace and non-digit characters from an email OTP input without
 * truncating to 6 digits (Supabase can issue 6–10 digit codes).
 */
export function normalizeOtpCode(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/\D+/g, '');
}

export function isValidOtpCode(raw: string): boolean {
  const cleaned = normalizeOtpCode(raw);
  return cleaned.length >= OTP_MIN_LENGTH && cleaned.length <= OTP_MAX_LENGTH;
}

/**
 * Stores only the pending email address in sessionStorage (never tokens or codes)
 * so AuthCallbackPage can skip re-asking for it in the same browser.
 */
export function rememberPendingAuthEmail(email: string): void {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return;
  try {
    window.sessionStorage.setItem(PENDING_AUTH_EMAIL_KEY, normalized);
  } catch {
    // Ignore storage failures in restricted browser modes.
  }
}

export function readPendingAuthEmail(): string {
  try {
    return (window.sessionStorage.getItem(PENDING_AUTH_EMAIL_KEY) ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function clearPendingAuthEmail(): void {
  try {
    window.sessionStorage.removeItem(PENDING_AUTH_EMAIL_KEY);
  } catch {
    // Ignore storage failures in restricted browser modes.
  }
}

export function extractSupabaseErrorInfo(err: unknown): SupabaseErrorSummary {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const code = typeof rec.code === 'string' && rec.code.trim() ? rec.code.trim() : null;
    const status = typeof rec.status === 'number' && Number.isFinite(rec.status) ? rec.status : null;
    const message =
      typeof rec.message === 'string' && rec.message.trim()
        ? rec.message.trim()
        : err instanceof Error
          ? err.message
          : 'Unknown auth error';
    return { code, status, message };
  }
  return {
    code: null,
    status: null,
    message: typeof err === 'string' && err.trim() ? err.trim() : 'Unknown auth error',
  };
}

/**
 * Logs only Supabase error code, HTTP status, and message to console.error.
 * Never logs email addresses, OTP codes, or URLs containing ?code=.
 */
export function logAuthError(context: string, err: unknown): void {
  const info = extractSupabaseErrorInfo(err);
  console.error('[Primo auth]', context, {
    code: info.code,
    status: info.status,
    message: info.message,
  });
}

export function extractAuthUrlError(search: string, hash: string): AuthUrlError | null {
  const queryParams = new URLSearchParams(search);
  const hashClean = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashClean);

  const error = queryParams.get('error') ?? hashParams.get('error');
  const errorCode = queryParams.get('error_code') ?? hashParams.get('error_code');
  const errorDescription = queryParams.get('error_description') ?? hashParams.get('error_description');

  if (!error && !errorCode && !errorDescription) {
    return null;
  }

  return {
    error: error ?? errorCode ?? 'auth_error',
    errorCode: errorCode ?? null,
    errorDescription: errorDescription ?? null,
  };
}

/**
 * Removes sensitive auth query/hash parameters (?code=, token_hash, type, redirect_to,
 * error, error_code, error_description) from the browser address bar while preserving
 * safe parameters such as ?next=.
 */
export function stripAuthParamsFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    const hadSensitiveQuery =
      url.searchParams.has('code') ||
      url.searchParams.has('token_hash') ||
      url.searchParams.has('type') ||
      url.searchParams.has('redirect_to') ||
      url.searchParams.has('error') ||
      url.searchParams.has('error_code') ||
      url.searchParams.has('error_description');
    const hadHash = Boolean(url.hash);

    if (!hadSensitiveQuery && !hadHash) return;

    url.searchParams.delete('code');
    url.searchParams.delete('token_hash');
    url.searchParams.delete('type');
    url.searchParams.delete('redirect_to');
    url.searchParams.delete('error');
    url.searchParams.delete('error_code');
    url.searchParams.delete('error_description');
    url.hash = '';

    const cleanPath = `${url.pathname}${url.search}`;
    window.history.replaceState(null, '', cleanPath);
  } catch {
    // Ignore history API errors in non-browser environments.
  }
}

export function isOtpServerError(err: unknown): boolean {
  const info = extractSupabaseErrorInfo(err);
  return info.status !== null && info.status >= 500;
}

export function isInvalidOrExpiredOtpError(err: unknown): boolean {
  const info = extractSupabaseErrorInfo(err);
  if (info.status !== null && info.status >= 500) return false;
  const code = (info.code ?? '').toLowerCase();
  const msg = info.message.toLowerCase();
  return code === 'otp_expired' || /invalid|expired/.test(msg);
}

export async function sendEmailOtpCode(
  email: string,
  options: { redirectUrl: string; captchaToken?: string | null },
): Promise<{ ok: true } | { ok: false; serverError: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();
  try {
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: options.redirectUrl,
        ...(options.captchaToken ? { captchaToken: options.captchaToken } : {}),
      },
    });

    if (error) {
      logAuthError('signInWithOtp', error);
      return { ok: false, serverError: isOtpServerError(error) };
    }

    rememberPendingAuthEmail(normalizedEmail);
    return { ok: true };
  } catch (err) {
    logAuthError('signInWithOtp', err);
    return { ok: false, serverError: isOtpServerError(err) };
  }
}

/**
 * Verifies an email OTP code: tries type 'email' first, and ONLY on an
 * "invalid or expired" error retries once with type 'signup' (never more than 1 retry).
 */
export async function verifyEmailOtpCode(
  email: string,
  rawCode: string,
): Promise<{ ok: true } | { ok: false }> {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanedCode = normalizeOtpCode(rawCode);
  if (!normalizedEmail || !isValidOtpCode(cleanedCode)) {
    return { ok: false };
  }

  let firstError: unknown = null;
  try {
    const { error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: cleanedCode,
      type: 'email',
    });
    if (!error) {
      return { ok: true };
    }
    firstError = error;
    logAuthError('verifyOtp:email', error);
  } catch (err) {
    firstError = err;
    logAuthError('verifyOtp:email', err);
  }

  if (!isInvalidOrExpiredOtpError(firstError)) {
    return { ok: false };
  }

  try {
    const { error: signupError } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: cleanedCode,
      type: 'signup',
    });
    if (!signupError) {
      return { ok: true };
    }
    logAuthError('verifyOtp:signup', signupError);
    return { ok: false };
  } catch (err) {
    logAuthError('verifyOtp:signup', err);
    return { ok: false };
  }
}

/**
 * Verifies a cross-browser `token_hash` link using Supabase `verifyOtp({ token_hash, type })`.
 * Logs only error metadata, never the token_hash itself.
 */
export async function verifyTokenHash(
  tokenHash: string,
  type: ConfirmOtpType,
): Promise<{ ok: true } | { ok: false }> {
  const cleanedHash = tokenHash.trim();
  if (!cleanedHash) {
    return { ok: false };
  }

  try {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: cleanedHash,
      type,
    });
    if (!error) {
      return { ok: true };
    }
    logAuthError(`verifyOtp:token_hash:${type}`, error);
    return { ok: false };
  } catch (err) {
    logAuthError(`verifyOtp:token_hash:${type}`, err);
    return { ok: false };
  }
}

export function useResendCooldown(initialSeconds = 0) {
  const [remaining, setRemaining] = useState(initialSeconds);
  const active = remaining > 0;

  useEffect(() => {
    if (!active) return;
    const timer = globalThis.setInterval(() => {
      setRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [active]);

  const start = useCallback((seconds = RESEND_COOLDOWN_SECONDS) => {
    setRemaining(seconds);
  }, []);

  const reset = useCallback(() => {
    setRemaining(0);
  }, []);

  return { remaining, start, reset };
}
