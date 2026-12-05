import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import type { CategoryRow } from '@/lib/categories';
import { buildCategoryPreviewData } from '@/lib/categoryPreview';
import { LookProvider } from '@/components/looks/LookProvider';
import { LookHubRenderer } from '@/components/looks/LookHubRenderer';

export interface CategoryHubPreviewProps {
  category: CategoryRow;
  customBusinessName?: string | null;
  loadFonts?: boolean;
  testId?: string;
}

/**
 * Phone-frame hub preview for any non-excluded category (§14.5).
 * Used on /sectoren/:slug, /signup onboarding, and /admin Looks overzicht.
 */
export function CategoryHubPreview({
  category,
  customBusinessName,
  loadFonts = true,
  testId,
}: CategoryHubPreviewProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const fallbackYourVenue = intl.formatMessage({ id: 'common.yourVenue' });

  const model = useMemo(
    () => buildCategoryPreviewData(category, locale, fallbackYourVenue, customBusinessName),
    [category, locale, fallbackYourVenue, customBusinessName],
  );

  return (
    <div className="primo-phone-frame" data-testid={testId}>
      <LookProvider
        lookSlug={model.effectiveLookSlug}
        accentColor={model.accentColor}
        policy={{ tone: category.tone }}
        embedded
        loadFonts={loadFonts}
        testId={testId ? `${testId}-root` : undefined}
      >
        <LookHubRenderer
          venueName={model.venueName}
          categoryLabel={model.categoryLabel}
          tagline={model.tagline}
          isDemo
          hideHeader
          primaryCtaLabel={intl.formatMessage({ id: model.primaryCtaKey })}
          secondaryCtaLabel={intl.formatMessage({ id: model.secondaryCtaKey })}
          primeur={model.primeur}
          listTitle={intl.formatMessage({ id: 'looks.sampleListTitle' })}
          listRows={model.listRows}
          infoParts={model.infoParts}
        />
      </LookProvider>
    </div>
  );
}
