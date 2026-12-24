import { brusselsLocalToIso, formatBrusselsDate, formatBrusselsTime, PRIMO_TIMEZONE } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';

export type ArtistLinkPlatform =
  | 'youtube'
  | 'spotify'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'soundcloud'
  | 'bandcamp'
  | 'website';

export interface SpotlightLink {
  platform: ArtistLinkPlatform;
  url: string;
}

export interface ArtistPlatformMeta {
  id: ArtistLinkPlatform;
  label: string;
  color: string;
}

export const ARTIST_PLATFORM_META: Readonly<Record<ArtistLinkPlatform, ArtistPlatformMeta>> = {
  youtube: { id: 'youtube', label: 'YouTube', color: '#e0302a' },
  spotify: { id: 'spotify', label: 'Spotify', color: '#1db954' },
  instagram: { id: 'instagram', label: 'Instagram', color: '#c13584' },
  facebook: { id: 'facebook', label: 'Facebook', color: '#1877f2' },
  tiktok: { id: 'tiktok', label: 'TikTok', color: '#10142a' },
  soundcloud: { id: 'soundcloud', label: 'SoundCloud', color: '#ff7a1a' },
  bandcamp: { id: 'bandcamp', label: 'Bandcamp', color: '#1da0c3' },
  website: { id: 'website', label: 'Website', color: '#185fa5' },
};

export const SPOTLIGHT_TITLE_MAX = 80;
export const SPOTLIGHT_BODY_MAX = 280;
export const SPOTLIGHT_MAX_LINKS = 8;
export const LIVE_TEXT_MAX = 80;

export const LIVE_DURATIONS = [30, 60, 120, 240] as const;
export type LiveDurationMinutes = (typeof LIVE_DURATIONS)[number];

export interface LiveTemplateDef {
  id: 'happyHour' | 'lastSpots' | 'freshOven' | 'djStarts';
  testId: string;
  labelId: string;
}

export const LIVE_TEMPLATES: ReadonlyArray<LiveTemplateDef> = [
  { id: 'happyHour', testId: 'live-template-happy-hour', labelId: 'live.templateHappyHour' },
  { id: 'lastSpots', testId: 'live-template-last-spots', labelId: 'live.templateLastSpots' },
  { id: 'freshOven', testId: 'live-template-fresh-oven', labelId: 'live.templateFreshOven' },
  { id: 'djStarts', testId: 'live-template-dj-starts', labelId: 'live.templateDjStarts' },
];

export interface SpotlightAttendanceSummary {
  post_id: string;
  count: number;
  user_going: boolean;
}

export interface SpotlightAttendee {
  user_id: string;
  display_name: string;
  created_at: string;
}

export interface SpotlightAttendeesResponse {
  post_id: string;
  count: number;
  attendees: SpotlightAttendee[];
}

export interface TimedPostFields {
  id: string;
  type: 'update' | 'offer' | 'primeur' | 'spotlight' | 'live' | 'today_deal' | 'tip';
  title: string;
  body: string;
  image_url?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  stopped_at?: string | null;
  valid_until?: string | null;
  links?: SpotlightLink[] | unknown;
  is_sample?: boolean;
  created_at: string;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const SPOTIFY_HOSTS = new Set(['open.spotify.com', 'spotify.com', 'www.spotify.com']);
const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com']);
const FACEBOOK_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com']);
const TIKTOK_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com']);
const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
const BANDCAMP_SUBDOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.bandcamp\.com$/;
const PUBLIC_HOST_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^[0-9.]+$/;
const PRIVATE_SUFFIX_RE = /\.(local|localhost|internal|lan|home|arpa)$/;

export function isHostAllowedForPlatform(host: string, platform: ArtistLinkPlatform): boolean {
  const h = host.toLowerCase();
  switch (platform) {
    case 'youtube':
      return YOUTUBE_HOSTS.has(h);
    case 'spotify':
      return SPOTIFY_HOSTS.has(h);
    case 'instagram':
      return INSTAGRAM_HOSTS.has(h);
    case 'facebook':
      return FACEBOOK_HOSTS.has(h);
    case 'tiktok':
      return TIKTOK_HOSTS.has(h);
    case 'soundcloud':
      return SOUNDCLOUD_HOSTS.has(h);
    case 'bandcamp':
      return h === 'bandcamp.com' || h === 'www.bandcamp.com' || BANDCAMP_SUBDOMAIN_RE.test(h);
    case 'website':
      return (
        PUBLIC_HOST_RE.test(h) &&
        !IPV4_RE.test(h) &&
        h !== 'localhost' &&
        !PRIVATE_SUFFIX_RE.test(h)
      );
  }
}

export function detectPlatformFromHost(host: string): ArtistLinkPlatform | null {
  const h = host.toLowerCase();
  if (YOUTUBE_HOSTS.has(h)) return 'youtube';
  if (SPOTIFY_HOSTS.has(h)) return 'spotify';
  if (INSTAGRAM_HOSTS.has(h)) return 'instagram';
  if (FACEBOOK_HOSTS.has(h)) return 'facebook';
  if (TIKTOK_HOSTS.has(h)) return 'tiktok';
  if (SOUNDCLOUD_HOSTS.has(h)) return 'soundcloud';
  if (h === 'bandcamp.com' || h === 'www.bandcamp.com' || BANDCAMP_SUBDOMAIN_RE.test(h)) {
    return 'bandcamp';
  }
  if (isHostAllowedForPlatform(h, 'website')) return 'website';
  return null;
}

/**
 * Validates a single HTTPS artist link against the domain allowlist.
 * Mirrors public.validate_spotlight_links() in migration 0034.
 */
export function validateArtistLinkUrl(rawUrl: string): SpotlightLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (!/^https:\/\//i.test(trimmed)) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;

  const host = parsed.hostname.toLowerCase();
  const platform = detectPlatformFromHost(host);
  if (!platform) return null;

  // Normalize scheme to lowercase https:// while preserving path/query
  const normalizedUrl = `https://${trimmed.slice('https://'.length)}`;
  if (!isHostAllowedForPlatform(host, platform)) return null;
  return { platform, url: normalizedUrl };
}

export interface ParsedArtistLinks {
  links: SpotlightLink[];
  invalid: string[];
  tooMany: boolean;
}

export function parseAndValidateArtistLinks(rawText: string): ParsedArtistLinks {
  const lines = rawText
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const links: SpotlightLink[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const validated = validateArtistLinkUrl(line);
    if (!validated) {
      invalid.push(line);
      continue;
    }
    if (!seen.has(validated.url)) {
      seen.add(validated.url);
      links.push(validated);
    }
  }

  const tooMany = links.length > SPOTLIGHT_MAX_LINKS;
  return {
    links: tooMany ? links.slice(0, SPOTLIGHT_MAX_LINKS) : links,
    invalid,
    tooMany,
  };
}

export function normalizeSpotlightLinks(raw: unknown): SpotlightLink[] {
  if (!Array.isArray(raw)) return [];
  const out: SpotlightLink[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const url = typeof (item as { url?: unknown }).url === 'string' ? (item as { url: string }).url : '';
    const validated = validateArtistLinkUrl(url);
    if (validated && !seen.has(validated.url)) {
      seen.add(validated.url);
      out.push(validated);
    }
  }
  return out;
}

export function extractDisplayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function isTimedPostActiveNow(
  post: Pick<TimedPostFields, 'stopped_at' | 'ends_at'> | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!post) return false;
  if (post.stopped_at) return false;
  if (!post.ends_at) return false;
  const endsMs = Date.parse(post.ends_at);
  return !Number.isNaN(endsMs) && endsMs > nowMs;
}

export function getBrusselsDateYmd(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PRIMO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function getBrusselsTimeHm(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PRIMO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '20';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hh === '24' ? '00' : hh}:${mm}`;
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Resolves a Brussels local date + start/end HH:MM into UTC ISO timestamps.
 * If endHm <= startHm (e.g. 22:00 to 02:00), rolls end date to the next calendar day.
 */
export function resolveSpotlightWindow(
  dateYmd: string,
  startHm: string,
  endHm: string,
): { startsAtIso: string; endsAtIso: string; rollsOverMidnight: boolean } {
  const rollsOverMidnight = endHm <= startHm;
  const endDateYmd = rollsOverMidnight ? addDaysToYmd(dateYmd, 1) : dateYmd;
  return {
    startsAtIso: brusselsLocalToIso(dateYmd, startHm),
    endsAtIso: brusselsLocalToIso(endDateYmd, endHm),
    rollsOverMidnight,
  };
}

export function formatSpotlightSchedule(
  startsAtIso: string | null | undefined,
  endsAtIso: string | null | undefined,
  locale: SupportedLocale = 'nl-BE',
): string {
  if (!startsAtIso) return '';
  const datePart = formatBrusselsDate(startsAtIso, locale);
  const startTime = formatBrusselsTime(startsAtIso, locale);
  if (!endsAtIso) return `${datePart} · ${startTime}`;
  const endTime = formatBrusselsTime(endsAtIso, locale);
  return `${datePart} · ${startTime}–${endTime}`;
}

export interface LiveRemainingParts {
  expired: boolean;
  hours: number;
  minutes: number;
  seconds: number;
  totalMinutes: number;
}

export function computeLiveRemaining(
  endsAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): LiveRemainingParts {
  if (!endsAtIso) {
    return { expired: true, hours: 0, minutes: 0, seconds: 0, totalMinutes: 0 };
  }
  const diffMs = Date.parse(endsAtIso) - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return { expired: true, hours: 0, minutes: 0, seconds: 0, totalMinutes: 0 };
  }
  const totalSeconds = Math.ceil(diffMs / 1000);
  const totalMinutes = Math.ceil(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    expired: false,
    hours,
    minutes,
    seconds: totalSeconds,
    totalMinutes,
  };
}

/**
 * Mirrors public.live_push_allowed('live', now, now + duration) in Europe/Brussels:
 * quiet hours 22:00-08:00 defer push to 08:00; if 08:00 >= ends_at, push is never sent.
 */
export function willLivePushBeDeferredPastEnd(
  durationMinutes: number,
  now: Date = new Date(),
): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: PRIMO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  const hour = rawHour === 24 ? 0 : rawHour;
  if (hour >= 8 && hour < 22) return false;

  const todayYmd = getBrusselsDateYmd(now);
  const nextMorningYmd = hour >= 22 ? addDaysToYmd(todayYmd, 1) : todayYmd;
  const nextSlotMs = Date.parse(brusselsLocalToIso(nextMorningYmd, '08:00'));
  const endsAtMs = now.getTime() + durationMinutes * 60_000;
  return nextSlotMs >= endsAtMs;
}
