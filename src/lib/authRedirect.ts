/**
 * Validates that a post-login `next` redirect parameter is a safe same-origin relative path
 * (PRIMO_SPEC.md §3.8). Prevents open redirects.
 */
export function sanitizeNextPath(raw: string | null | undefined, fallback = '/me'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;
  try {
    const parsed = new URL(trimmed, 'https://primoapp.org');
    if (parsed.origin !== 'https://primoapp.org') return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
