/**
 * Fixed allowlist of origins accepted in Supabase's `redirect_to` query parameter
 * on `/auth/confirm`. Never accept arbitrary external origins.
 */
export const ALLOWED_REDIRECT_ORIGINS: ReadonlySet<string> = new Set([
  'https://primoapp.org',
  'https://www.primoapp.org',
  'https://primo.zenit-dtc.workers.dev',
  'http://localhost:5173',
]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;

/**
 * Validates that a post-login `next` redirect parameter is a safe same-origin relative path
 * (PRIMO_SPEC.md §3.8). Prevents open redirects.
 */
export function sanitizeNextPath(raw: string | null | undefined, fallback = '/me'): string {
  if (!raw) return fallback;
  if (CONTROL_CHARS_RE.test(raw)) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  try {
    const parsed = new URL(trimmed, 'https://primoapp.org');
    if (parsed.origin !== 'https://primoapp.org') return fallback;
    if (parsed.pathname.startsWith('//')) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Extracts and validates a safe internal target path from `/auth/confirm`'s
 * `next` or `redirect_to` query parameters.
 *
 * - Returns `null` when neither `next` nor `redirect_to` specifies a destination
 *   (or when `redirect_to` is an allowed-origin `/auth/callback` or `/auth/confirm`
 *   URL without a `next` parameter), so callers can apply the normal post-login
 *   redirect (`resolvePostLoginPath`, e.g. owner straight to their venue).
 * - Returns `'/'` when a provided `next` or `redirect_to` is invalid or has a
 *   disallowed origin.
 */
export function resolveConfirmTargetPath(
  rawNext: string | null | undefined,
  rawRedirectTo?: string | null | undefined,
): string | null {
  if (rawNext && CONTROL_CHARS_RE.test(rawNext)) {
    return '/';
  }
  const trimmedNext = rawNext?.trim() ?? '';
  if (trimmedNext) {
    return sanitizeNextPath(trimmedNext, '/');
  }

  if (rawRedirectTo && CONTROL_CHARS_RE.test(rawRedirectTo)) {
    return '/';
  }
  const trimmedRedirectTo = rawRedirectTo?.trim() ?? '';
  if (!trimmedRedirectTo) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmedRedirectTo);
  } catch {
    return '/';
  }

  if (!ALLOWED_REDIRECT_ORIGINS.has(parsed.origin)) {
    return '/';
  }

  const nestedNext = parsed.searchParams.get('next')?.trim() ?? '';
  if (nestedNext) {
    return sanitizeNextPath(nestedNext, '/');
  }

  if (parsed.pathname === '/auth/callback' || parsed.pathname === '/auth/confirm') {
    return null;
  }

  const candidate = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  return sanitizeNextPath(candidate, '/');
}
