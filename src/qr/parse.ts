/**
 * Shared Primo QR parser (§16.7.19, §5.4.1, §16.7.22).
 *
 * Accepts ONLY:
 * - Primo URLs: primoapp.org/c/{token}, primoapp.org/m/{code}, primoapp.org/q/{code}[?via=…&i=…]
 *   (also primoapp.org/v/{slug} as a venue link)
 * - Short codes:
 *   - 4 digits -> order Bestelcode (unless context.preferKind === 'member')
 *   - 4 Crockford base32 chars -> member card code
 *   - 6 Crockford base32 chars (with optional "PR" prefix & spaces/hyphens, e.g. "PR 7K4Q 2M") -> venue Primo-code
 *
 * Rejects foreign URLs, unsafe schemes, unknown paths, and mismatched venues with exact i18n error keys.
 * Never opens a scanned URL automatically.
 */

export type ParsedQrKind = 'order' | 'member' | 'venue';

export type QrParseErrorKey =
  | 'qr.scan.notPrimo'
  | 'qr.scan.otherVenue'
  | 'qr.scan.tableForCustomer';

export interface ParsedPrimoQr {
  ok: true;
  kind: ParsedQrKind;
  value: string;
  venue?: string;
  via?: string;
  invite?: string;
}

export interface ParsedPrimoQrError {
  ok: false;
  errorKey: QrParseErrorKey;
}

export type ParsePrimoQrResult = ParsedPrimoQr | ParsedPrimoQrError;

export interface ParsePrimoQrContext {
  /** Staff vs customer side (scanning own venue Primo-code on staff side returns tableForCustomer). */
  side?: 'staff' | 'customer';
  /** Expected venue's 6-char Primo-code (when known). */
  expectedVenueCode?: string | null;
  /** Expected venue's slug (when known). */
  expectedVenueSlug?: string | null;
  /** Disambiguate a 4-digit code if the flow specifically expects a member code. */
  preferKind?: ParsedQrKind;
}

const ALLOWED_HOSTS = new Set(['primoapp.org', 'www.primoapp.org']);
// Crockford base32 without look-alikes (no 0, O, 1, I, L, U)
const CROCKFORD_4_RE = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{4}$/;
const CROCKFORD_6_RE = /^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{6}$/;
const DIGITS_4_RE = /^\d{4}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{4,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;

function normalizeVenueCode(raw: string | null | undefined): string {
  const clean = (raw ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if (clean.startsWith('PR') && clean.length === 8) {
    return clean.slice(2);
  }
  return clean;
}

function applyVenueChecks(
  parsed: ParsedPrimoQr,
  context?: ParsePrimoQrContext,
): ParsePrimoQrResult {
  if (!context) return parsed;

  const expectedCode = context.expectedVenueCode
    ? normalizeVenueCode(context.expectedVenueCode)
    : '';
  const expectedSlug = (context.expectedVenueSlug ?? '').trim().toLowerCase();

  if (parsed.venue && expectedSlug && parsed.venue.toLowerCase() !== expectedSlug) {
    return { ok: false, errorKey: 'qr.scan.otherVenue' };
  }

  if (parsed.kind === 'venue') {
    const scannedCode = normalizeVenueCode(parsed.value);
    if (context.side === 'staff') {
      if (expectedCode && scannedCode === expectedCode) {
        return { ok: false, errorKey: 'qr.scan.tableForCustomer' };
      }
      if (expectedSlug && parsed.venue && parsed.venue.toLowerCase() === expectedSlug) {
        return { ok: false, errorKey: 'qr.scan.tableForCustomer' };
      }
      return { ok: false, errorKey: 'qr.scan.otherVenue' };
    }
  }

  return parsed;
}

function tryParsePrimoUrl(trimmed: string): ParsedPrimoQr | null | 'FOREIGN_URL' {
  const looksLikeScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const looksLikeHost = /^(www\.)?primoapp\.org(\/|$)/i.test(trimmed);
  const looksLikeForeignDomain = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/|$)/.test(trimmed);

  if (!looksLikeScheme && !looksLikeHost) {
    if (looksLikeForeignDomain) return 'FOREIGN_URL';
    return null;
  }

  let url: URL;
  try {
    url = new URL(looksLikeScheme ? trimmed : `https://${trimmed}`);
  } catch {
    return 'FOREIGN_URL';
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'FOREIGN_URL';
  }

  const host = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return 'FOREIGN_URL';
  }

  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length < 2) {
    return 'FOREIGN_URL';
  }

  const prefix = segments[0]!.toLowerCase();
  const rawToken = decodeURIComponent(segments[1]!);
  const venueParam = url.searchParams.get('venue')?.trim().toLowerCase() || undefined;
  const via = url.searchParams.get('via')?.trim() || undefined;
  const invite = url.searchParams.get('i')?.trim() || undefined;

  if (prefix === 'c') {
    if (!TOKEN_RE.test(rawToken)) return 'FOREIGN_URL';
    return {
      ok: true,
      kind: 'order',
      value: rawToken,
      ...(venueParam ? { venue: venueParam } : {}),
    };
  }

  if (prefix === 'm') {
    if (!TOKEN_RE.test(rawToken)) return 'FOREIGN_URL';
    return {
      ok: true,
      kind: 'member',
      value: rawToken,
      ...(venueParam ? { venue: venueParam } : {}),
    };
  }

  if (prefix === 'q') {
    const code = normalizeVenueCode(rawToken);
    if (!CROCKFORD_6_RE.test(code)) return 'FOREIGN_URL';
    return {
      ok: true,
      kind: 'venue',
      value: code,
      ...(venueParam ? { venue: venueParam } : {}),
      ...(via ? { via } : {}),
      ...(invite ? { invite } : {}),
    };
  }

  if (prefix === 'v') {
    const slug = rawToken.toLowerCase();
    if (!SLUG_RE.test(slug)) return 'FOREIGN_URL';
    return {
      ok: true,
      kind: 'venue',
      venue: slug,
      value: slug,
      ...(via ? { via } : {}),
    };
  }

  return 'FOREIGN_URL';
}

export function parsePrimoQr(
  rawInput: string | null | undefined,
  context?: ParsePrimoQrContext,
): ParsePrimoQrResult {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return { ok: false, errorKey: 'qr.scan.notPrimo' };
  }

  // 1) Try Primo URL (rejects foreign hosts, javascript:, unknown paths)
  const urlParsed = tryParsePrimoUrl(trimmed);
  if (urlParsed === 'FOREIGN_URL') {
    return { ok: false, errorKey: 'qr.scan.notPrimo' };
  }
  if (urlParsed) {
    return applyVenueChecks(urlParsed, context);
  }

  // 2) Short codes (strip spaces & hyphens, uppercase)
  const compact = trimmed.replace(/[\s-]+/g, '').toUpperCase();

  // 4-digit Bestelcode (or member if explicitly preferred)
  if (DIGITS_4_RE.test(compact)) {
    const kind: ParsedQrKind = context?.preferKind === 'member' ? 'member' : 'order';
    return applyVenueChecks({ ok: true, kind, value: compact }, context);
  }

  // 4-char Crockford member card short code (contains at least one letter)
  if (CROCKFORD_4_RE.test(compact)) {
    return applyVenueChecks({ ok: true, kind: 'member', value: compact }, context);
  }

  // 6-char venue Primo-code (with optional "PR" prefix, e.g. "PR 7K4Q 2M" or "7K4Q2M")
  const maybeSix =
    compact.startsWith('PR') && compact.length === 8 ? compact.slice(2) : compact;
  if (CROCKFORD_6_RE.test(maybeSix)) {
    return applyVenueChecks({ ok: true, kind: 'venue', value: maybeSix }, context);
  }

  return { ok: false, errorKey: 'qr.scan.notPrimo' };
}
