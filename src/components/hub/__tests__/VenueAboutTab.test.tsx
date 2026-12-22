import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { LookProvider } from '@/components/looks/LookProvider';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { VenueAboutTab, type VenueAboutTabProps } from '@/components/hub/VenueAboutTab';
import { EMPTY_HOST_PROFILE } from '@/lib/hostProfile';
import nlMessages from '../../../../i18n/nl.json';

function flattenMessages(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenMessages(v as Record<string, unknown>, key));
    } else if (typeof v === 'string') {
      out[key] = v;
    }
  }
  return out;
}

const flatNl = flattenMessages(nlMessages as Record<string, unknown>);

function renderTab(props: Partial<VenueAboutTabProps> = {}, lookSlug = 'cartoon') {
  const baseProps: VenueAboutTabProps = {
    venueName: 'Café Moromăt',
    categoryLabel: 'Café',
    categorySlug: 'cafe',
    businessType: 'horeca',
    tagline: 'Gezellig café in Turnhout',
    bannerSticker: 'Sinds 1987',
    primaryCtaLabel: 'Reserveer',
    secondaryCtaLabel: 'Bekijk de kaart',
    onPrimaryCta: vi.fn(),
    onSecondaryCta: vi.fn(),
    host: {
      ...EMPTY_HOST_PROFILE,
      name: 'Rita',
      role: 'de bazin',
      since: 'Achter de toog sinds 1987',
      hello: 'Zet je erbij, de eerste ronde is warm.',
      why: 'Al bijna veertig jaar onze huiskamer op de Grote Markt.',
      pick: 'Huisbier',
      pick_why: 'Vers van het vat',
      note: 'Vrijdag live muziek!',
      facts: ['Eigen terras', '40 speciaalbieren'],
    },
    features: ['speciaalbier', 'terras', 'payconiq'],
    galleryPhotos: [
      {
        id: 'p1',
        venue_id: 'v1',
        image_url: 'https://example.test/venue-media/v1/gallery-1.webp',
        storage_path: 'v1/gallery-1.webp',
        caption: 'Ons zonnige terras',
        sort_order: 0,
        has_people: false,
        people_consent_confirmed: false,
        created_at: '2026-12-22T10:00:00Z',
      },
      {
        id: 'p2',
        venue_id: 'v1',
        image_url: 'https://example.test/venue-media/v1/gallery-2.webp',
        storage_path: 'v1/gallery-2.webp',
        caption: 'Zonder toestemming',
        sort_order: 1,
        has_people: true,
        people_consent_confirmed: false,
        created_at: '2026-12-22T10:01:00Z',
      },
    ],
    address: 'Grote Markt 1, 2300 Turnhout',
    city: 'Turnhout',
    showAddress: true,
    phone: '014 00 00 00',
    whatsapp: '+32470112233',
    todayStatusLabel: 'Open tot 1u',
    weeklyHours: [
      { weekday: 1, dayKey: 'days.mon', isToday: false, slots: [] },
      { weekday: 2, dayKey: 'days.tue', isToday: true, slots: [{ opens: '10u', closes: '1u' }] },
    ],
    offeringRows: [
      { id: 'o1', name: 'Cappuccino', price: '€3,50' },
      { id: 'o2', name: 'Tripel Karmeliet', price: '€4,80' },
    ],
    ...props,
  };

  return render(
    <LocaleProvider>
      <IntlProvider locale="nl-BE" messages={flatNl}>
        <LookProvider lookSlug={lookSlug}>
          <VenueAboutTab {...baseProps} />
        </LookProvider>
      </IntlProvider>
    </LocaleProvider>,
  );
}

describe('VenueAboutTab', () => {
  it('renders all sections in exact demo order with one source per text and filters unconsented people photos', () => {
    renderTab();

    const root = screen.getByTestId('page-about');
    const order = [
      'about-hero-banner',
      'about-intro',
      'about-story-card',
      'host-about-card',
      'about-gallery-card',
      'about-features-card',
      'about-more-card',
      'about-practical-card',
      'about-counter-shelf',
    ].map((id) => root.querySelector(`[data-testid="${id}"]`));

    for (let i = 0; i < order.length; i += 1) {
      expect(order[i]).not.toBeNull();
      if (i > 0) {
        expect(
          order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
    }

    // Sticker burst & host greeting quote
    expect(screen.getByTestId('about-sticker-burst')).toHaveTextContent('Sinds 1987');
    expect(screen.getByTestId('about-host-quote')).toHaveTextContent(
      '“Zet je erbij, de eerste ronde is warm.” · Rita',
    );

    // Host story appears ONCE (in about-story-card, NOT duplicated in host-about-card)
    const stories = screen.getAllByText('Al bijna veertig jaar onze huiskamer op de Grote Markt.');
    expect(stories).toHaveLength(1);

    // Gallery shows only consented/non-people photo (p1), hides unconsented people photo (p2)
    expect(screen.getAllByTestId('about-gallery-item')).toHaveLength(1);
    expect(screen.queryByText('Zonder toestemming')).not.toBeInTheDocument();

    // Feature chips rendered via i18n
    const chips = screen.getAllByTestId('about-feature-chip').map((el) => el.textContent);
    expect(chips).toEqual(['Speciaalbier', 'Terras', 'Payconiq']);
  });

  it('omits empty sections cleanly and never renders placeholder text', () => {
    renderTab({
      bannerSticker: '',
      tagline: '',
      host: null,
      features: [],
      galleryPhotos: [],
      offeringRows: [],
    });

    expect(screen.queryByTestId('about-sticker-burst')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-tagline')).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-host-quote')).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-story-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('host-about-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-gallery-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-features-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('about-more-card')).not.toBeInTheDocument();
    // Facts strip adapts to 2 columns (Address + Today) without Sinds placeholder
    expect(screen.getByTestId('about-facts')).toHaveAttribute('data-cols', '2');
  });

  it('shows "Vraag het aan de zaak" when search yields 0 results and triggers onAskVenue', () => {
    const onAskVenue = vi.fn();
    renderTab({ onAskVenue });

    const search = screen.getByTestId('about-offering-search');
    fireEvent.change(search, { target: { value: 'Matcha latte' } });

    const askBtn = screen.getByTestId('about-ask-venue-btn');
    expect(askBtn).toBeVisible();
    fireEvent.click(askBtn);
    expect(onAskVenue).toHaveBeenCalledWith('Matcha latte');
  });

  it('omits CounterShelf in non-Speels (refined) Looks', () => {
    renderTab({}, 'strak');
    expect(screen.queryByTestId('about-counter-shelf')).not.toBeInTheDocument();
  });
});
