import rawCategoriesCsv from '../../seed/categories.csv?raw';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { SupportedLocale } from '@/i18n/messages';

export type BusinessTypeSlug = 'horeca' | 'appointment' | 'capacity' | 'shop' | 'mobile' | 'quote';
export type CategoryStatus = 'live' | 'coming_soon' | 'later' | 'excluded';
export type CategoryTone = 'normal' | 'sober';
export type PreorderDefault = 'on_timed' | 'option_off' | 'off' | 'n/a';

export interface BusinessTypeRow {
  slug: BusinessTypeSlug;
  name_nl: string;
  name_en: string;
  status: 'live' | 'coming_soon';
  sort_order: number;
}

export interface CategoryLabels {
  your_venue?: {
    nl?: string;
    en?: string;
  };
}

export interface CategoryRow {
  id: string;
  slug: string;
  name_nl: string;
  name_en: string;
  group_nl: string;
  group_en: string;
  business_type: BusinessTypeSlug | null;
  extra_capabilities: string[];
  status: CategoryStatus;
  pitch_nl: string;
  pitch_en: string;
  life_moments: string[];
  attention_nl: string | null;
  attention_verified: boolean;
  starter_allowed: boolean;
  regulated: boolean;
  tone: CategoryTone;
  look_slug: string;
  accent_color: string;
  popup_style: string;
  popup_skin: string | null;
  popup_motifs: string[];
  preorder_default: PreorderDefault;
  labels: CategoryLabels;
  keywords: string[];
  sort_order: number;
}

export interface PublishedCategoryCount {
  category_id: string;
  slug: string;
  name_nl: string;
  name_en: string;
  group_nl: string;
  group_en: string;
  look_slug: string;
  accent_color: string;
  venue_count: number;
}

export interface PublishedVenueSummary {
  id: string;
  slug: string;
  name: string;
  category_id: string | null;
  category_slug?: string | null;
  category_name_nl?: string | null;
  category_name_en?: string | null;
  business_type: BusinessTypeSlug;
  look_slug: string;
  accent_color: string;
  tagline: string;
  city: string | null;
  is_demo: boolean;
}

export interface VenueSearchResult {
  id: string;
  slug: string;
  name: string;
  category_id: string | null;
  category_slug: string | null;
  category_name_nl: string | null;
  category_name_en: string | null;
  city: string | null;
  accent_color: string;
  is_demo: boolean;
}

export interface WaitlistSummaryRow {
  category_id: string;
  slug: string;
  name_nl: string;
  name_en: string;
  group_nl: string;
  status: CategoryStatus;
  waitlist_count: number;
  starter_count: number;
  latest_at: string;
}

export interface WaitlistEntryRow {
  id: string;
  category_id: string;
  category_slug: string;
  category_name_nl: string;
  business_name: string;
  contact_name: string;
  email: string;
  phone: string | null;
  city: string;
  is_starter: boolean;
  created_at: string;
}

export interface VenueSuggestionRow {
  id: string;
  business_name: string;
  category_id: string | null;
  category_slug: string | null;
  category_name_nl: string | null;
  city: string;
  contact: string | null;
  suggested_by_email: string | null;
  created_at: string;
}

export interface CategoryGroup {
  groupKey: string;
  groupLabel: string;
  items: CategoryRow[];
}

export function normalizeSearch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function resolveCategoryName(cat: Pick<CategoryRow, 'name_nl' | 'name_en'>, locale: SupportedLocale): string {
  if (locale === 'en' && cat.name_en.trim()) {
    return cat.name_en;
  }
  return cat.name_nl;
}

export function resolveCategoryGroup(cat: Pick<CategoryRow, 'group_nl' | 'group_en'>, locale: SupportedLocale): string {
  if (locale === 'en' && cat.group_en.trim()) {
    return cat.group_en;
  }
  return cat.group_nl;
}

export function resolveCategoryPitch(cat: Pick<CategoryRow, 'pitch_nl' | 'pitch_en'>, locale: SupportedLocale): string {
  if (locale === 'en' && cat.pitch_en.trim()) {
    return cat.pitch_en;
  }
  return cat.pitch_nl;
}

/**
 * PRIMO_SPEC.md §11.2.1 friendly venue name resolution order:
 * 1) real/demo venue name -> 2) category labels.your_venue -> 3) fallback ("Jouw zaak" / "Your business").
 */
export function resolveYourVenueLabel(
  cat: Pick<CategoryRow, 'labels'> | null | undefined,
  locale: SupportedLocale,
  fallback: string,
  venueName?: string | null,
): string {
  if (venueName && venueName.trim()) {
    return venueName.trim();
  }
  const slot = cat?.labels?.your_venue;
  if (locale === 'en' && slot?.en && slot.en.trim()) {
    return slot.en.trim();
  }
  if (slot?.nl && slot.nl.trim()) {
    return slot.nl.trim();
  }
  return fallback;
}

export function filterCategories(categories: CategoryRow[], query: string): CategoryRow[] {
  const q = normalizeSearch(query);
  if (!q) return categories;
  const terms = q.split(/\s+/).filter(Boolean);

  return categories.filter((cat) => {
    const haystack = normalizeSearch(
      [
        cat.name_nl,
        cat.name_en,
        cat.group_nl,
        cat.group_en,
        cat.slug,
        cat.pitch_nl,
        cat.pitch_en,
        ...(cat.keywords ?? []),
      ].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
}

export function groupCategoriesByLocale(categories: CategoryRow[], locale: SupportedLocale): CategoryGroup[] {
  const map = new Map<string, CategoryGroup>();
  for (const cat of categories) {
    const key = cat.group_nl;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(cat);
    } else {
      map.set(key, {
        groupKey: key,
        groupLabel: resolveCategoryGroup(cat, locale),
        items: [cat],
      });
    }
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Offline CSV parser fallback (used ONLY when Supabase env is not configured)
// ---------------------------------------------------------------------------
function parseCsvRows(src: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i] ?? '';
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      // skip
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

const FALLBACK_TYPE_MAP: Record<string, BusinessTypeSlug> = {
  horeca: 'horeca',
  afspraak: 'appointment',
  capaciteit: 'capacity',
  winkel: 'shop',
  'aan huis': 'mobile',
  offerte: 'quote',
  'aanvraag + offerte': 'quote',
};

let cachedFallbackCategories: CategoryRow[] | null = null;

export function getLocalSeedCategories(): CategoryRow[] {
  if (cachedFallbackCategories) return cachedFallbackCategories;
  const rows = parseCsvRows(rawCategoriesCsv).slice(1);
  cachedFallbackCategories = rows.map((r, index): CategoryRow => {
    const get = (i: number) => (r[i] ?? '').trim();
    const slug = get(8).toLowerCase();
    const statusRaw = get(3).toLowerCase();
    const status: CategoryStatus =
      statusRaw === 'live'
        ? 'live'
        : statusRaw === 'binnenkort'
          ? 'coming_soon'
          : statusRaw === 'later'
            ? 'later'
            : 'excluded';
    const typeRaw = get(2);
    const firstToken = /^aanvraag\s*\+\s*offerte/i.test(typeRaw)
      ? 'aanvraag + offerte'
      : (typeRaw.split('+')[0] ?? '').trim().toLowerCase();
    const businessType: BusinessTypeSlug | null = status === 'excluded' ? null : (FALLBACK_TYPE_MAP[firstToken] ?? 'horeca');
    const nameNl = slug === 'wellnessmassage' ? 'Wellness- en therapeutische massage' : get(1);
    const groupNl = get(0);
    const hoofdfunctie = get(4) === '—' ? '' : get(4);
    const starterRaw = get(7).toLowerCase();
    const yourVenueNl = get(14) && get(14) !== '—' ? get(14) : 'Jouw zaak';
    const lookSlug = get(9) ? get(9).toLowerCase() : 'bistro';
    const tone: CategoryTone = get(15).toLowerCase() === 'sereen' || lookSlug === 'sereen' ? 'sober' : 'normal';
    const accent = /^#[0-9a-fA-F]{6}$/.test(get(10)) ? get(10).toUpperCase() : '#E07A5F';
    const preorderRaw = get(18).toLowerCase();
    const preorder: PreorderDefault = preorderRaw.startsWith('aan')
      ? 'on_timed'
      : preorderRaw.startsWith('optie')
        ? 'option_off'
        : preorderRaw === 'uit'
          ? 'off'
          : 'n/a';

    return {
      id: `local-${slug}`,
      slug,
      name_nl: nameNl,
      name_en: nameNl,
      group_nl: groupNl,
      group_en: groupNl,
      business_type: businessType,
      extra_capabilities: [],
      status,
      pitch_nl: status === 'excluded' ? '' : hoofdfunctie ? `${yourVenueNl} op Primo: ${hoofdfunctie}.` : `${yourVenueNl} op Primo.`,
      pitch_en: status === 'excluded' ? '' : hoofdfunctie ? `${yourVenueNl} on Primo: ${hoofdfunctie}.` : `${yourVenueNl} on Primo.`,
      life_moments: get(5) && get(5) !== '—' ? get(5).split(',').map((s) => s.trim()).filter(Boolean) : [],
      attention_nl: get(6) && get(6) !== '—' ? get(6) : null,
      attention_verified: false,
      starter_allowed: status !== 'excluded' && starterRaw.startsWith('ja'),
      regulated: status !== 'excluded' && (starterRaw.includes('vergunning') || groupNl.toLowerCase().startsWith('zorg')),
      tone,
      look_slug: lookSlug,
      accent_color: accent,
      popup_style: get(15) && get(15) !== '—' ? get(15) : 'Vakwerk',
      popup_skin: get(17) && get(17) !== '—' ? get(17) : null,
      popup_motifs: get(16) && get(16) !== '—' ? get(16).split(',').map((s) => s.trim()).filter(Boolean) : [],
      preorder_default: preorder,
      labels: { your_venue: { nl: yourVenueNl, en: yourVenueNl } },
      keywords: normalizeSearch(`${slug} ${nameNl} ${groupNl} ${hoofdfunctie}`).split(/[^a-z0-9]+/).filter((t) => t.length >= 2),
      sort_order: index + 1,
    };
  });
  return cachedFallbackCategories;
}

const CATEGORY_SELECT_COLUMNS =
  'id, slug, name_nl, name_en, group_nl, group_en, business_type, extra_capabilities, status, pitch_nl, pitch_en, life_moments, attention_nl, attention_verified, starter_allowed, regulated, tone, look_slug, accent_color, popup_style, popup_skin, popup_motifs, preorder_default, labels, keywords, sort_order';

/**
 * Fetches all categories from Supabase using paginated .range() calls so PostgREST
 * max_rows caps never truncate the 138+ row catalog.
 */
export async function fetchAllCategories(): Promise<CategoryRow[]> {
  if (!isSupabaseConfigured) {
    return getLocalSeedCategories();
  }

  const all: CategoryRow[] = [];
  const pageSize = 100;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('categories')
      .select(CATEGORY_SELECT_COLUMNS)
      .order('sort_order', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      throw error;
    }

    const batch = (data as CategoryRow[] | null) ?? [];
    all.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return all;
}

export async function fetchCategoryBySlug(slug: string): Promise<CategoryRow | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  if (!isSupabaseConfigured) {
    return getLocalSeedCategories().find((c) => c.slug === cleanSlug) ?? null;
  }

  const { data, error } = await supabase
    .from('categories')
    .select(CATEGORY_SELECT_COLUMNS)
    .eq('slug', cleanSlug)
    .maybeSingle();

  if (error) {
    throw error;
  }
  return (data as CategoryRow | null) ?? null;
}

export async function fetchPublishedCategoryCounts(): Promise<PublishedCategoryCount[]> {
  if (!isSupabaseConfigured) {
    return [];
  }

  const { data, error } = await supabase.rpc('get_published_category_counts');
  if (error) {
    throw error;
  }

  return ((data as Array<Record<string, unknown>> | null) ?? []).map((row) => ({
    category_id: String(row.category_id),
    slug: String(row.slug),
    name_nl: String(row.name_nl),
    name_en: String(row.name_en ?? ''),
    group_nl: String(row.group_nl),
    group_en: String(row.group_en ?? ''),
    look_slug: String(row.look_slug ?? 'bistro'),
    accent_color: String(row.accent_color ?? '#E07A5F'),
    venue_count: Number(row.venue_count ?? 0),
  }));
}

export async function fetchPublishedVenues(options?: {
  categoryId?: string | null;
  limit?: number;
}): Promise<PublishedVenueSummary[]> {
  if (!isSupabaseConfigured) {
    return [];
  }

  let query = supabase
    .from('venues')
    .select('id, slug, name, category_id, business_type, look_slug, accent_color, tagline, city, is_demo')
    .eq('status', 'published')
    .order('name', { ascending: true })
    .limit(Math.min(options?.limit ?? 20, 20));

  if (options?.categoryId) {
    query = query.eq('category_id', options.categoryId);
  }

  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return (data as PublishedVenueSummary[] | null) ?? [];
}

/**
 * Case- and accent-insensitive search over published venues only (name + town,
 * min 2 chars, max 20 results) via public.search_published_venues RPC.
 * Returns null when Supabase is not configured or the RPC is unavailable/unmocked,
 * allowing callers to fall back to client-side normalized filtering.
 */
export async function searchPublishedVenues(options: {
  query?: string;
  town?: string;
  categoryId?: string | null;
  limit?: number;
}): Promise<VenueSearchResult[] | null> {
  const cleanQuery = (options.query ?? '').trim();
  const cleanTown = (options.town ?? '').trim();
  if (cleanQuery.length < 2 && cleanTown.length < 2) {
    return [];
  }
  if (!isSupabaseConfigured || typeof supabase.rpc !== 'function') {
    return null;
  }

  const { data, error } = await supabase.rpc('search_published_venues', {
    p_query: cleanQuery,
    p_town: cleanTown || null,
    p_category_id: options.categoryId ?? null,
    p_limit: Math.min(Math.max(options.limit ?? 20, 1), 20),
  });

  if (error || !Array.isArray(data)) {
    return null;
  }

  return (data as Array<Record<string, unknown>>).slice(0, 20).map((row) => ({
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    category_id: row.category_id ? String(row.category_id) : null,
    category_slug: row.category_slug ? String(row.category_slug) : null,
    category_name_nl: row.category_name_nl ? String(row.category_name_nl) : null,
    category_name_en: row.category_name_en ? String(row.category_name_en) : null,
    city: row.city ? String(row.city) : null,
    accent_color: String(row.accent_color ?? '#E07A5F'),
    is_demo: Boolean(row.is_demo),
  }));
}
