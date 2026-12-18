import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { computeOpeningStatus, formatCompactHour } from '@/lib/openingHoursStatus';

const rpcMock = vi.fn();
const fromMock = vi.fn();
let mockAuthState: {
  user: { id: string; email: string } | null;
  profile: { id: string; display_name: string; locale: string } | null;
} = {
  user: null,
  profile: null,
};

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    ...mockAuthState,
    loading: false,
    aal: 'aal1',
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

import { VenueHubPage } from '@/pages/VenueHubPage';

function makeQueryChain(result: { data: unknown; error: null }) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.select = self;
  chain.eq = self;
  chain.order = self;
  chain.limit = () => Promise.resolve(result);
  chain.maybeSingle = () => Promise.resolve(result);
  chain.then = (resolve: (val: unknown) => void) => resolve(result);
  return chain;
}

function renderHub(path = '/v/moromat') {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/v/:slug" element={<VenueHubPage />} />
          <Route path="/login" element={<div data-testid="login-screen">Login</div>} />
        </Routes>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('P07b — Demo-matched Customer Hub (/v/:slug)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    rpcMock.mockResolvedValue({ data: [], error: null });
    mockAuthState = { user: null, profile: null };
  });

  it('renders kopbalk, Nu-default tabs, crowd gauge, empty-state reel, guest stamp card ("Begin met sparen"), and opens Booking in a sheet', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'v-moro',
              slug: 'moromat',
              name: 'Moromăt',
              business_type: 'horeca',
              look_slug: 'cartoon',
              accent_color: '#FFCB21',
              tone: 'normal',
              tagline: 'Cocktails en bar in hartje Turnhout.',
              address: 'Grote Markt 5',
              postcode: '2300',
              city: 'Turnhout',
              phone: '014 11 22 33',
              show_address: true,
              is_demo: false,
            },
            error: null,
          });
        case 'venue_live':
          return makeQueryChain({
            data: { crowd_level: 1, bubble: 'Het borrelt hier' },
            error: null,
          });
        case 'loyalty_programs':
          return makeQueryChain({
            data: { stamps_required: 10, reward_text: 'Gratis huiscocktail' },
            error: null,
          });
        case 'resources':
          return makeQueryChain({
            data: [{ id: 'tbl-1', kind: 'table', capacity: 4, active: true }],
            error: null,
          });
        case 'opening_hours':
          return makeQueryChain({
            data: [0, 1, 2, 3, 4, 5, 6].map((wd) => ({
              id: `oh-${wd}`,
              venue_id: 'v-moro',
              weekday: wd,
              opens: '00:00',
              closes: '23:59',
            })),
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    renderHub('/v/moromat');

    // 1. Header with initials, name, status, bell, PRIMO button
    await waitFor(() => {
      expect(screen.getByTestId('header-status')).toHaveTextContent('Moromăt');
    });
    expect(screen.getByTestId('header-status')).toHaveTextContent('Gezellig druk');
    expect(screen.getByTestId('inbox-bell')).toBeInTheDocument();
    expect(screen.getByTestId('primo-button')).toBeInTheDocument();

    // 2. Tabs Over ons / Nu with Nu selected by default
    expect(screen.getByTestId('page-tab-now')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('page-tab-about')).toHaveAttribute('aria-selected', 'false');

    // 3. Empty-state Spotlight Reel shows colorful placeholder (not empty white box)
    expect(screen.getByTestId('hub-reel')).toBeInTheDocument();
    expect(screen.getByTestId('reel-slide-title')).toHaveTextContent('Welkom bij Moromăt');

    // 4. Guest Stamp Card shows same colored card with "Begin met sparen" (P14)
    expect(screen.getByTestId('hub-stamp-card')).toHaveTextContent('Nog 10 bezoeken tot Gratis huiscocktail');
    expect(screen.getByTestId('hub-loyalty-cta')).toHaveTextContent('Begin met sparen');

    // Clicking "Begin met sparen" opens Stamp Card sheet with P14 prompt (no instant redirect wall)
    fireEvent.click(screen.getByTestId('hub-loyalty-cta'));
    expect(await screen.findByTestId('drawer-stamps-panel')).toBeInTheDocument();
    expect(screen.getByText(/Vul je e-mail in/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('detail-close'));

    // 5. Crowd gauge with needle + label + bubble
    expect(screen.getByTestId('hub-crowd-gauge')).toHaveTextContent('Gezellig druk');
    expect(screen.getByTestId('hub-crowd-gauge')).toHaveTextContent('Het borrelt hier');

    // 6. Booking form is NOT rendered inline on main page — opens in sheet via top CTA
    expect(screen.queryByTestId('book-name')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('hub-cta-primary'));
    expect(await screen.findByTestId('detail')).toBeInTheDocument();
    expect(await screen.findByTestId('book-name')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('detail-close'));

    // 7. Bell opens calm notification inbox sheet for guests
    fireEvent.click(screen.getByTestId('inbox-bell'));
    expect(await screen.findByTestId('hub-inbox-list')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('detail-close'));

    // 8. Switching to Over ons tab renders about page with weekly hours & contact
    fireEvent.click(screen.getByTestId('page-tab-about'));
    expect(screen.getByTestId('page-tab-about')).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('page-about')).toHaveTextContent('Grote Markt 5');
    expect(screen.queryByTestId('hub-reel')).not.toBeInTheDocument();
  });

  it('shows "Bekijk kaart" for logged-in members and multi-slide reel with dot indicators', async () => {
    mockAuthState = {
      user: { id: 'u-1', email: 'sam@example.test' },
      profile: { id: 'u-1', display_name: 'Sam', locale: 'nl-BE' },
    };

    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'v-1',
              slug: 'de-kroon',
              name: 'Café De Kroon',
              business_type: 'horeca',
              look_slug: 'wabi',
              tone: 'normal',
              tagline: 'Sinds 1987 op de Grote Markt.',
              address: 'Grote Markt 1',
              postcode: '2300',
              city: 'Turnhout',
              show_address: true,
              is_demo: false,
            },
            error: null,
          });
        case 'posts':
          return makeQueryChain({
            data: [
              {
                id: 'p-1',
                type: 'offer',
                title: 'Herfstbier 2+1',
                body: 'Heel de week van het vat',
                valid_until: null,
                is_sample: false,
                created_at: '2026-12-10T10:00:00Z',
              },
              {
                id: 'p-2',
                type: 'update',
                title: 'Terras open',
                body: 'Met dekentjes tot 22u',
                valid_until: null,
                is_sample: false,
                created_at: '2026-12-09T10:00:00Z',
              },
            ],
            error: null,
          });
        case 'loyalty_programs':
          return makeQueryChain({
            data: { stamps_required: 10, reward_text: 'Gratis koffie' },
            error: null,
          });
        case 'loyalty_cards':
          return makeQueryChain({
            data: { stamps: 8 },
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    renderHub('/v/de-kroon');

    await waitFor(() => {
      expect(screen.getByTestId('hub-root')).toHaveAttribute('data-look', 'wabi');
    });

    // Multi-slide reel with dot controls
    const titles = screen.getAllByTestId('reel-slide-title');
    expect(titles).toHaveLength(2);
    expect(titles[0]).toHaveTextContent('Herfstbier 2+1');
    expect(titles[1]).toHaveTextContent('Terras open');
    expect(screen.getByTestId('hub-reel-dot-0')).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByTestId('hub-reel-dot-1'));
    expect(screen.getByTestId('hub-reel-dot-1')).toHaveAttribute('aria-selected', 'true');

    // Logged-in member sees real remaining count ("Nog 2 bezoeken tot Gratis koffie") & "Bekijk kaart"
    expect(screen.getByTestId('hub-stamp-card')).toHaveTextContent('Nog 2 bezoeken tot Gratis koffie');
    expect(screen.getByTestId('hub-loyalty-cta')).toHaveTextContent('Bekijk kaart');
  });

  it('openingHoursStatus formats compact Dutch & English hours accurately', () => {
    expect(formatCompactHour('01:00:00', 'nl-BE')).toBe('1u');
    expect(formatCompactHour('18:30:00', 'nl-BE')).toBe('18u30');
    expect(formatCompactHour('18:30:00', 'en')).toBe('18:30');

    const status = computeOpeningStatus(
      [{ weekday: 3, opens: '10:00', closes: '23:00' }],
      'nl-BE',
      new Date('2026-12-16T14:00:00+01:00'), // Wednesday 14:00 Brussels
    );
    expect(status.hasHours).toBe(true);
    expect(status.isOpen).toBe(true);
    expect(status.closesAt).toBe('23u');
  });
});
