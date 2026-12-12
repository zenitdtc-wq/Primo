import rawDemoTemplates from '../../seed/demo_templates.json';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { SupportedLocale } from '@/i18n/messages';

export interface PublicPlanPricing {
  currency: string;
  excl_vat: boolean;
  provisional: boolean;
  trial_days: number;
  yearly_months_billed: number;
  start_idea_cents: number;
  start_active_cents: number;
  basis_cents: number;
  pro_cents: number;
  founders_cents: number;
  founders_months: number;
  founders_spots: number;
}

export interface PublicCompanyContact {
  trade_name_nl: string;
  trade_name_en: string;
  address: string;
  contact_name: string;
  phone: string;
  vat_number: string;
  contact_email: string | null;
}

export interface DemoHeroPreview {
  slug: string;
  name: string;
  business_type: string;
  category_slug: string | null;
  your_venue_nl: string | null;
  your_venue_en: string | null;
  accent_color: string;
}

/** Fallback values matching PRIMO_SPEC.md §7.9 for prerender & offline previews */
export const DEFAULT_PLAN_PRICING: PublicPlanPricing = {
  currency: 'EUR',
  excl_vat: true,
  provisional: true,
  trial_days: 30,
  yearly_months_billed: 10,
  start_idea_cents: 0,
  start_active_cents: 900,
  basis_cents: 2500,
  pro_cents: 4900,
  founders_cents: 2900,
  founders_months: 24,
  founders_spots: 10,
};

export const DEFAULT_COMPANY_CONTACT: PublicCompanyContact = {
  trade_name_nl: 'Primo is een handelsnaam van OnePigeon',
  trade_name_en: 'Primo is a trade name of OnePigeon',
  address: 'Harmoniestraat 42, 2300 Turnhout',
  contact_name: 'Matei',
  phone: '0483 46 56 70',
  vat_number: 'BE 1038.239.894',
  contact_email: null,
};

const OFFLINE_DEMO_PREVIEWS: Record<string, DemoHeroPreview> = {
  'cafe-de-linde': {
    slug: 'cafe-de-linde',
    name: 'Café De Linde',
    business_type: 'horeca',
    category_slug: 'cafe',
    your_venue_nl: 'Jouw café',
    your_venue_en: 'Your café',
    accent_color: '#E07A5F',
  },
  'salon-velours': {
    slug: 'salon-velours',
    name: 'Salon Velours',
    business_type: 'appointment',
    category_slug: 'kapper',
    your_venue_nl: 'Jouw kapsalon',
    your_venue_en: 'Your hair salon',
    accent_color: '#A35D6A',
  },
};

interface DemoTemplateBucket {
  primeur?: string;
  lastMinute?: string;
  actie?: string;
}

interface DemoTemplatesJson {
  horeca?: DemoTemplateBucket;
  afspraak?: DemoTemplateBucket;
  capaciteit?: DemoTemplateBucket;
  winkel?: DemoTemplateBucket;
  aan_huis?: DemoTemplateBucket;
  aanvraag?: DemoTemplateBucket;
  categories?: Record<string, DemoTemplateBucket>;
}

const DEMO_TEMPLATES = rawDemoTemplates as DemoTemplatesJson;

export function formatWholeEur(cents: number): string {
  const eur = Math.round(cents / 100);
  return `€${eur}`;
}

export async function fetchPublicPlanPricing(): Promise<PublicPlanPricing> {
  if (!isSupabaseConfigured) return DEFAULT_PLAN_PRICING;
  try {
    const { data, error } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'plans_pricing')
      .maybeSingle();
    if (error || !data || typeof data.value !== 'object' || data.value === null) {
      return DEFAULT_PLAN_PRICING;
    }
    return { ...DEFAULT_PLAN_PRICING, ...(data.value as Partial<PublicPlanPricing>) };
  } catch {
    return DEFAULT_PLAN_PRICING;
  }
}

export async function fetchPublicCompanyContact(): Promise<PublicCompanyContact> {
  if (!isSupabaseConfigured) return DEFAULT_COMPANY_CONTACT;
  try {
    const { data, error } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'company_contact')
      .maybeSingle();
    if (error || !data || typeof data.value !== 'object' || data.value === null) {
      return DEFAULT_COMPANY_CONTACT;
    }
    const raw = data.value as Partial<PublicCompanyContact>;
    const cleanEmail =
      typeof raw.contact_email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw.contact_email.trim())
        ? raw.contact_email.trim()
        : null;
    return {
      ...DEFAULT_COMPANY_CONTACT,
      ...raw,
      contact_email: cleanEmail,
    };
  } catch {
    return DEFAULT_COMPANY_CONTACT;
  }
}

export async function fetchDemoHeroPreview(slug: string): Promise<DemoHeroPreview | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;

  if (!isSupabaseConfigured) {
    return OFFLINE_DEMO_PREVIEWS[clean] ?? null;
  }

  try {
    const { data, error } = await supabase.rpc('get_demo_hero_preview', { p_slug: clean });
    if (error || !data || typeof data !== 'object') {
      return null;
    }
    const row = data as Partial<DemoHeroPreview>;
    if (!row.name || !row.slug) return null;
    return {
      slug: row.slug,
      name: row.name,
      business_type: row.business_type ?? 'horeca',
      category_slug: row.category_slug ?? null,
      your_venue_nl: row.your_venue_nl ?? null,
      your_venue_en: row.your_venue_en ?? null,
      accent_color: row.accent_color ?? '#C2551F',
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the hero stamgast card's venue label & message (PRIMO_SPEC.md §11.2.1):
 * - Default: "Jouw bakkerij" / "Your bakery" + default bakery message.
 * - With active ?demo={slug}: demo venue's real name + message from seed/demo_templates.json.
 * - Unknown or claimed slug: silent fallback to defaults, never an error or placeholder.
 */
export function resolveHeroCardContent(
  demo: DemoHeroPreview | null,
  locale: SupportedLocale,
  defaults: { venueLabel: string; message: string },
): { venueLabel: string; message: string } {
  if (!demo) {
    return defaults;
  }

  const venueLabel =
    demo.name.trim() ||
    (locale === 'en' ? demo.your_venue_en : demo.your_venue_nl) ||
    defaults.venueLabel;

  const byCategory = demo.category_slug ? DEMO_TEMPLATES.categories?.[demo.category_slug] : undefined;
  const typeMap: Record<string, keyof DemoTemplatesJson> = {
    horeca: 'horeca',
    appointment: 'afspraak',
    capacity: 'capaciteit',
    shop: 'winkel',
    mobile: 'aan_huis',
    quote: 'aanvraag',
  };
  const bucketKey = typeMap[demo.business_type] ?? 'winkel';
  const bucket = byCategory ?? (DEMO_TEMPLATES[bucketKey] as DemoTemplateBucket | undefined);
  const templateMsg = bucket?.lastMinute || bucket?.primeur || bucket?.actie;

  return {
    venueLabel,
    message: templateMsg || defaults.message,
  };
}

export async function submitDemoRequest(input: {
  contactName: string;
  venueName: string;
  contact: string;
  notes?: string;
}): Promise<{ ok: true; id: string } | { ok: false; code: 'invalid' | 'rate_limit' | 'error' }> {
  const contactName = input.contactName.trim();
  const venueName = input.venueName.trim();
  const contact = input.contact.trim();

  const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact);
  const digitsOnly = contact.replace(/[^0-9]/g, '');
  const isPhone = digitsOnly.length >= 7 && digitsOnly.length <= 15;

  if (contactName.length < 2 || venueName.length < 2 || (!isEmail && !isPhone)) {
    return { ok: false, code: 'invalid' };
  }

  if (!isSupabaseConfigured) {
    return { ok: true, id: `local-demo-${Date.now()}` };
  }

  const { data, error } = await supabase.rpc('request_demo', {
    p_contact_name: contactName,
    p_venue_name: venueName,
    p_contact: contact,
    p_notes: input.notes?.trim() || null,
  });

  if (error) {
    if (error.code === '42501') return { ok: false, code: 'rate_limit' };
    if (error.code === '22023') return { ok: false, code: 'invalid' };
    return { ok: false, code: 'error' };
  }

  const id = (data as { id?: string } | null)?.id ?? 'ok';
  return { ok: true, id };
}
