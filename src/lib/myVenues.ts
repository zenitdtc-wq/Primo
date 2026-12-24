import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { sanitizeNextPath } from '@/lib/authRedirect';

export interface MyVenueSummary {
  venue_id: string;
  role: 'owner' | 'manager' | 'staff' | 'viewer' | string;
  name: string;
  slug: string;
  primo_code: string;
  look_slug: string;
  accent_color: string;
  logo_url?: string | null;
  status: string;
  pilot_status: string;
  sector_name_nl: string;
  sector_name_en: string;
  category_id: string | null;
  business_type: string;
  created_at: string;
}

export async function fetchMyVenues(): Promise<MyVenueSummary[]> {
  if (!isSupabaseConfigured || typeof supabase.rpc !== 'function') {
    return [];
  }
  try {
    const res = await supabase.rpc('my_venues');
    if (res?.error || !Array.isArray(res?.data)) {
      return [];
    }
    const base = (res.data as Array<Record<string, unknown>>).map((row) => ({
      venue_id: String(row.venue_id ?? ''),
      role: String(row.role ?? 'staff'),
      name: String(row.name ?? ''),
      slug: String(row.slug ?? ''),
      primo_code: String(row.primo_code ?? '').trim().toUpperCase(),
      look_slug: String(row.look_slug ?? 'bistro'),
      accent_color: String(row.accent_color ?? '#E07A5F'),
      logo_url: typeof row.logo_url === 'string' && row.logo_url.trim() ? row.logo_url.trim() : null,
      status: String(row.status ?? 'draft'),
      pilot_status: String(row.pilot_status ?? 'pilot'),
      sector_name_nl: String(row.sector_name_nl ?? ''),
      sector_name_en: String(row.sector_name_en ?? ''),
      category_id: row.category_id ? String(row.category_id) : null,
      business_type: String(row.business_type ?? 'horeca'),
      created_at: String(row.created_at ?? ''),
    }));

    // Enrich logo_url from existing venues.logo_url column (zero migration; RLS allows staff/owner read).
    const missingLogoIds = base.filter((v) => !v.logo_url && v.venue_id).map((v) => v.venue_id);
    if (missingLogoIds.length > 0 && typeof supabase.from === 'function') {
      try {
        const logoRes = await supabase
          .from('venues')
          .select('id, logo_url')
          .in('id', missingLogoIds);
        if (!logoRes?.error && Array.isArray(logoRes?.data)) {
          const logoById = new Map<string, string>();
          for (const item of logoRes.data as Array<{ id?: string; logo_url?: string | null }>) {
            if (item.id && typeof item.logo_url === 'string' && item.logo_url.trim()) {
              logoById.set(item.id, item.logo_url.trim());
            }
          }
          if (logoById.size > 0) {
            return base.map((v) => ({
              ...v,
              logo_url: v.logo_url ?? logoById.get(v.venue_id) ?? null,
            }));
          }
        }
      } catch {
        // Ignore enrichment errors (e.g. partial unit-test mocks).
      }
    }

    return base;
  } catch {
    return [];
  }
}

/**
 * Resolves where a user lands after login:
 * - If an explicit `next` param was provided, honor it (sanitized to same-origin).
 * - Otherwise, if the user has exactly one active (non-paused) venue, go straight to /studio/{slug}.
 * - If the user has multiple venues or zero venues, go to /me.
 */
export function resolvePostLoginPath(
  rawNext: string | null | undefined,
  myVenues: MyVenueSummary[],
): string {
  if (rawNext && rawNext.trim() !== '') {
    return sanitizeNextPath(rawNext, '/me');
  }

  const nonPaused = myVenues.filter((v) => v.pilot_status !== 'paused');
  const candidates = nonPaused.length > 0 ? nonPaused : myVenues;

  if (candidates.length === 1 && candidates[0]?.slug) {
    return `/studio/${candidates[0].slug}`;
  }
  return '/me';
}
