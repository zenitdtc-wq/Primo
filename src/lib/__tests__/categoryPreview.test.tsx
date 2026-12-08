import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { getLocalSeedCategories } from '@/lib/categories';
import { buildCategoryPreviewData } from '@/lib/categoryPreview';
import { isValidLookSlug } from '@/lib/looks';
import { CategoryHubPreview } from '@/components/looks/CategoryHubPreview';
import { AdminLooksOverviewPanel } from '@/components/admin/AdminLooksOverviewPanel';

describe('Phase 05 Step E — 135 non-excluded category previews', () => {
  const allCategories = getLocalSeedCategories();
  const nonExcluded = allCategories.filter((c) => c.status !== 'excluded');

  it('generates a complete, high-contrast, placeholder-free preview for EVERY non-excluded category', () => {
    expect(nonExcluded.length).toBeGreaterThanOrEqual(121);

    for (const cat of nonExcluded) {
      const preview = buildCategoryPreviewData(cat, 'nl-BE', 'Jouw zaak');

      expect(isValidLookSlug(preview.effectiveLookSlug), `${cat.slug} look`).toBe(true);
      expect(preview.look.googleFamilies.length, `${cat.slug} fonts`).toBeGreaterThanOrEqual(1);
      expect(preview.venueName.trim().length, `${cat.slug} venueName`).toBeGreaterThan(2);
      expect(preview.venueName, `${cat.slug} no bracket placeholder`).not.toMatch(/\[.*\]/);
      expect(preview.tagline.trim().length, `${cat.slug} tagline`).toBeGreaterThan(2);
      expect(preview.primaryCtaKey).toBeTruthy();
      expect(preview.secondaryCtaKey).toBeTruthy();
      expect(preview.listRows.length, `${cat.slug} default rows`).toBeGreaterThanOrEqual(1);
      expect(
        preview.contrast.pass,
        `${cat.slug} (${preview.effectiveLookSlug}, ${preview.accentColor}) contrast failed`,
      ).toBe(true);

      if (cat.tone === 'sober' || preview.effectiveLookSlug === 'sereen') {
        expect(preview.primeur, `${cat.slug} sober must hide primeur`).toBeNull();
        expect(['sereen', 'atelier']).toContain(preview.effectiveLookSlug);
      }
    }
  });

  it('renders CategoryHubPreview in a phone frame with friendly name and live custom name override', () => {
    const bakker = nonExcluded.find((c) => c.slug === 'bakker') ?? nonExcluded[0]!;
    const { rerender } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <CategoryHubPreview category={bakker} testId="sector-phone-preview" />
        </MemoryRouter>
      </LocaleProvider>,
    );

    const frame = screen.getByTestId('sector-phone-preview');
    expect(frame).toBeInTheDocument();
    expect(frame.textContent).not.toMatch(/\[Naam/i);
    expect(screen.getByTestId('hub-name')).toHaveTextContent(/Jouw/i);
    expect(screen.getByTestId('hub-demo-badge')).toHaveTextContent('Voorbeeld');

    rerender(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <CategoryHubPreview
            category={bakker}
            customBusinessName="Bakkerij De Molen"
            testId="onboarding-phone-preview"
          />
        </MemoryRouter>
      </LocaleProvider>,
    );
    expect(screen.getByTestId('hub-name')).toHaveTextContent('Bakkerij De Molen');
  });

  it('AdminLooksOverviewPanel lists all non-excluded categories and filters by Look', () => {
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route path="/admin" element={<AdminLooksOverviewPanel categories={allCategories} />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByTestId('admin-looks-grid')).toBeInTheDocument();
    expect(screen.getByText(`${nonExcluded.length} categorie-voorbeelden`)).toBeInTheDocument();

    // Filter to Sereen -> shows sober categories without primeurs
    fireEvent.change(screen.getByLabelText('Filter op Look'), { target: { value: 'sereen' } });
    const sereenCount = nonExcluded.filter((c) => c.look_slug === 'sereen').length;
    expect(sereenCount).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(new RegExp(`${sereenCount} categorie-voorbeelden`))).toBeInTheDocument();
  });
});
