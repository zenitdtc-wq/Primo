import rawDemoTemplates from '../../seed/demo_templates.json';
import type { SupportedLocale } from '@/i18n/messages';
import {
  resolveCategoryGroup,
  resolveCategoryName,
  resolveCategoryPitch,
  resolveYourVenueLabel,
  type BusinessTypeSlug,
  type CategoryRow,
} from '@/lib/categories';
import { formatPriceCents } from '@/lib/bookingCore';
import {
  WCAG_AA_NORMAL,
  computeOnAccent,
  contrastRatio,
  isValidCustomAccent,
  normalizeHex,
} from '@/lib/contrast';
import {
  getLookBySlug,
  resolveBusinessTypeCtas,
  resolveEffectiveLookSlug,
  type NormalizedLook,
} from '@/lib/looks';
import type { HubInfoPart, HubListRow, HubPrimeurSummary } from '@/components/looks/LookHubRenderer';

interface DemoTemplateBucket {
  items?: Array<Array<string | number>>;
  primeur?: string;
  lastMinute?: string;
}

interface DemoTemplatesFile {
  horeca?: DemoTemplateBucket;
  afspraak?: DemoTemplateBucket;
  capaciteit?: DemoTemplateBucket;
  winkel?: DemoTemplateBucket;
  aan_huis?: DemoTemplateBucket;
  aanvraag?: DemoTemplateBucket;
  categories?: Record<string, DemoTemplateBucket>;
}

const DEMO_TEMPLATES = rawDemoTemplates as DemoTemplatesFile;

function demoBucketForCategory(cat: CategoryRow): DemoTemplateBucket {
  const bySlug = DEMO_TEMPLATES.categories?.[cat.slug];
  if (bySlug && Array.isArray(bySlug.items) && bySlug.items.length > 0) {
    return bySlug;
  }
  const typeKey: Record<BusinessTypeSlug, keyof DemoTemplatesFile> = {
    horeca: 'horeca',
    appointment: 'afspraak',
    capacity: 'capaciteit',
    shop: 'winkel',
    mobile: 'aan_huis',
    quote: 'aanvraag',
  };
  const key = cat.business_type ? typeKey[cat.business_type] : 'horeca';
  return (DEMO_TEMPLATES[key] as DemoTemplateBucket | undefined) ?? DEMO_TEMPLATES.horeca ?? {};
}

export interface CategoryPreviewModel {
  categorySlug: string;
  look: NormalizedLook;
  effectiveLookSlug: string;
  accentColor: string;
  venueName: string;
  categoryLabel: string;
  tagline: string;
  primaryCtaKey: string;
  secondaryCtaKey: string;
  primeur: HubPrimeurSummary | null;
  listRows: HubListRow[];
  infoParts: HubInfoPart[];
  contrast: {
    textOnBg: number;
    textOnSurface: number;
    mutedOnBg: number;
    mutedOnSurface: number;
    onAccentRatio: number;
    pass: boolean;
  };
}

/**
 * Generates a finished hub preview for any non-excluded category (PRIMO_SPEC.md §14.5 & §11.2.1).
 * Uses friendly venue names via resolveYourVenueLabel() (never bracket placeholders).
 */
export function buildCategoryPreviewData(
  cat: CategoryRow,
  locale: SupportedLocale,
  fallbackYourVenue: string,
  customBusinessName?: string | null,
): CategoryPreviewModel {
  const policy = { tone: cat.tone };
  const effectiveLookSlug = resolveEffectiveLookSlug(cat.look_slug, policy);
  const look = getLookBySlug(effectiveLookSlug);

  const rawCatAccent = normalizeHex(cat.accent_color);
  const accentColor =
    !look.premium && rawCatAccent && isValidCustomAccent(rawCatAccent)
      ? rawCatAccent
      : look.accentDefault;

  const venueName = resolveYourVenueLabel(cat, locale, fallbackYourVenue, customBusinessName);
  const categoryLabel = resolveCategoryName(cat, locale);
  const pitch = resolveCategoryPitch(cat, locale).trim();
  const tagline = pitch || resolveCategoryGroup(cat, locale) || categoryLabel;

  const ctas = resolveBusinessTypeCtas(cat.business_type, policy);
  const bucket = demoBucketForCategory(cat);
  const showPrimeurs = look.rules.showPrimeurs && cat.tone !== 'sober';

  const listRows: HubListRow[] = (bucket.items ?? []).slice(0, 3).map((row, idx) => {
    const itemName = String(row[0] ?? '');
    const eur = Number(row[1] ?? 0);
    return {
      id: `${cat.slug}-item-${idx}`,
      name: itemName,
      price: eur > 0 ? formatPriceCents(Math.round(eur * 100), locale) : undefined,
    };
  });

  const primeur: HubPrimeurSummary | null =
    showPrimeurs && bucket.primeur
      ? {
          kicker: locale === 'en' ? 'Preview' : 'Voorbeeld',
          title: bucket.primeur,
          meta: bucket.lastMinute || tagline,
          progressPct: 68,
        }
      : null;

  const infoParts: HubInfoPart[] = [
    {
      label: 'Look',
      value: look.name,
    },
    ...(bucket.lastMinute && showPrimeurs
      ? [
          {
            label: locale === 'en' ? 'Update' : 'Tip',
            value: bucket.lastMinute,
          },
        ]
      : []),
  ];

  const textOnBg = contrastRatio(look.tokens.text, look.tokens.bg);
  const textOnSurface = contrastRatio(look.tokens.text, look.tokens.surface);
  const mutedOnBg = contrastRatio(look.tokens.muted, look.tokens.bg);
  const mutedOnSurface = contrastRatio(look.tokens.muted, look.tokens.surface);
  const onAccentRatio = computeOnAccent(accentColor).ratio;
  const pass =
    textOnBg >= WCAG_AA_NORMAL &&
    textOnSurface >= WCAG_AA_NORMAL &&
    mutedOnBg >= WCAG_AA_NORMAL &&
    mutedOnSurface >= WCAG_AA_NORMAL &&
    onAccentRatio >= WCAG_AA_NORMAL;

  return {
    categorySlug: cat.slug,
    look,
    effectiveLookSlug,
    accentColor,
    venueName,
    categoryLabel,
    tagline,
    primaryCtaKey: ctas.primaryKey,
    secondaryCtaKey: ctas.secondaryKey,
    primeur,
    listRows,
    infoParts,
    contrast: {
      textOnBg,
      textOnSurface,
      mutedOnBg,
      mutedOnSurface,
      onAccentRatio,
      pass,
    },
  };
}
