import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES, type SupportedLocale } from '@/i18n/messages';
import { LookProvider } from '@/components/looks/LookProvider';
import { HostCard } from '@/components/hub/HostCard';
import { LoyaltyPortalCard } from '@/components/hub/LoyaltyPortalCard';
import { CrowdGauge } from '@/components/hub/CrowdGauge';
import { DEFAULT_HOST_AVATAR_CONFIG, type VenueHostProfile } from '@/lib/hostProfile';
import { resolveCustomerLevel } from '@/lib/customerLevelsAndCrowd';

function wrap(ui: React.ReactNode, locale: SupportedLocale = 'nl-BE', lookSlug = 'cartoon') {
  return (
    <IntlProvider locale={locale} messages={MESSAGES[locale]}>
      <LookProvider lookSlug={lookSlug} scheme="mango" loadFonts={false}>
        {ui}
      </LookProvider>
    </IntlProvider>
  );
}

const SAMPLE_HOST: VenueHostProfile = {
  name: 'Rita',
  role: 'de bazin',
  since: 'Sinds 1987',
  hello: 'Zet je waar je wil.',
  pick: '',
  pick_why: '',
  why: '',
  note: '',
  facts: [],
  avatar_mode: 'svg',
  avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG },
  avatar_url: null,
  published: true,
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('P07f — HostCard & LoyaltyPortalCard customer level messages', () => {
  it('shows Stamgast badge and personal message for logged-in customer with 20 stamps', () => {
    const level = resolveCustomerLevel(20, 'normal');
    render(
      wrap(
        <>
          <HostCard
            host={SAMPLE_HOST}
            venueName="Café De Kroon"
            customerLevel={level}
            isLoggedIn
            now={new Date('2026-12-22T09:00:00Z')}
          />
          <LoyaltyPortalCard
            stamps={0}
            totalStamps={20}
            stampsRequired={10}
            rewardText="Gratis koffie"
            venueName="Café De Kroon"
            isLoggedIn
            onOpenCard={vi.fn()}
          />
        </>,
      ),
    );

    expect(screen.getByTestId('host-level-badge')).toHaveTextContent('Stamgast');
    expect(screen.getByTestId('host-level-message')).toHaveTextContent(
      'Jij bent al bijna deel van het meubilair.',
    );
    expect(screen.getByTestId('loyalty-level-badge')).toHaveTextContent('Stamgast');
    expect(screen.getByTestId('loyalty-level-next')).toHaveTextContent(
      'Nog 20 stempels tot Huisvriend',
    );
    expect(screen.getByTestId('loyalty-level-message')).toHaveTextContent(
      'Jij bent al bijna deel van het meubilair.',
    );
  });

  it('shows Nieuwkomer + Begin met sparen for guests without leaking personal stamps', () => {
    const guestLevel = resolveCustomerLevel(0, 'normal');
    render(
      wrap(
        <>
          <HostCard
            host={SAMPLE_HOST}
            venueName="Café De Kroon"
            customerLevel={guestLevel}
            isLoggedIn={false}
          />
          <LoyaltyPortalCard
            stamps={9}
            totalStamps={25}
            stampsRequired={10}
            rewardText="Gratis koffie"
            venueName="Café De Kroon"
            isLoggedIn={false}
            onOpenCard={vi.fn()}
          />
        </>,
      ),
    );

    expect(screen.queryByTestId('host-level-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('host-level-message')).toHaveTextContent(
      'Welkom! Fijn dat je ons gevonden hebt.',
    );
    expect(screen.getByTestId('loyalty-level-badge')).toHaveTextContent('Nieuwkomer');
    expect(screen.getByTestId('loyalty-level-next')).toHaveTextContent(
      'Begin met sparen om jouw niveau op te bouwen',
    );
    expect(screen.getByTestId('hub-loyalty-cta')).toHaveTextContent('Begin met sparen');
  });

  it('shows neutral welcome message without playful badge on sober venues', () => {
    const soberLevel = resolveCustomerLevel(20, 'sober');
    render(
      wrap(
        <HostCard
          host={SAMPLE_HOST}
          venueName="Apotheek De Markt"
          customerLevel={soberLevel}
          isLoggedIn
          isSober
        />,
        'nl-BE',
        'sereen',
      ),
    );

    expect(screen.queryByTestId('host-level-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('host-level-message')).toHaveTextContent(
      'Bedankt voor uw vaste vertrouwen in Apotheek De Markt.',
    );
  });

  it('renders idiomatic English level messages and honest stamp wording under en locale', () => {
    const level = resolveCustomerLevel(40, 'normal');
    render(
      wrap(
        <>
          <HostCard
            host={SAMPLE_HOST}
            venueName="The Crown"
            customerLevel={level}
            isLoggedIn
          />
          <LoyaltyPortalCard
            stamps={0}
            totalStamps={40}
            stampsRequired={10}
            rewardText="Free coffee"
            venueName="The Crown"
            isLoggedIn
            onOpenCard={vi.fn()}
          />
        </>,
        'en',
      ),
    );

    expect(screen.getByTestId('host-level-badge')).toHaveTextContent('House friend');
    expect(screen.getByTestId('host-level-message')).toHaveTextContent(
      "Your seat's always warm here. What would we do without you?",
    );
    expect(screen.getByTestId('loyalty-level-next')).toHaveTextContent('Top level reached');
  });
});

describe('P07f — CrowdGauge rotating bubbles, tap-to-cycle, and prefers-reduced-motion', () => {
  it('rotates between default bubbles automatically and cycles on tap', () => {
    vi.useFakeTimers();
    render(
      wrap(
        <CrowdGauge
          level={0}
          bubbles={['Drie man en een paardenkop', 'Er is hier geen kat']}
          rotationMs={4000}
        />,
      ),
    );

    const bubble = screen.getByTestId('crowd-bubble');
    expect(bubble).toHaveTextContent('Drie man en een paardenkop');

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByTestId('crowd-bubble')).toHaveTextContent('Er is hier geen kat');

    fireEvent.click(screen.getByTestId('crowd-bubble'));
    expect(screen.getByTestId('crowd-bubble')).toHaveTextContent('Drie man en een paardenkop');
  });

  it('does not auto-rotate when prefers-reduced-motion is enabled, but still cycles on tap', () => {
    vi.useFakeTimers();
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(
        wrap(
          <CrowdGauge
            level={0}
            bubbles={['Drie man en een paardenkop', 'Er is hier geen kat']}
            rotationMs={2000}
          />,
        ),
      );

      expect(screen.getByTestId('crowd-bubble')).toHaveTextContent('Drie man en een paardenkop');
      act(() => {
        vi.advanceTimersByTime(10000);
      });
      expect(screen.getByTestId('crowd-bubble')).toHaveTextContent('Drie man en een paardenkop');

      fireEvent.click(screen.getByTestId('crowd-bubble'));
      expect(screen.getByTestId('crowd-bubble')).toHaveTextContent('Er is hier geen kat');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
