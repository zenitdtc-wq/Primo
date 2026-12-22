import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const { rpcMock, fromMock, mockAuthState, readPushSupportMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  readPushSupportMock: vi.fn().mockResolvedValue('ready'),
  mockAuthState: {
    loading: false,
    user: { id: 'cust-1', email: 'klant@example.com' } as { id: string; email: string } | null,
    profile: {
      id: 'cust-1',
      display_name: 'Klant',
      phone: null as string | null,
      birth_date: null as string | null,
      birth_date_locked: false,
      locale: 'nl-BE' as const,
      is_admin: false,
    },
    myVenues: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    channel: () => {
      const ch: Record<string, unknown> = {};
      ch.on = () => ch;
      ch.subscribe = () => ch;
      return ch;
    },
    removeChannel: vi.fn(),
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    loading: mockAuthState.loading,
    session: mockAuthState.user ? { user: mockAuthState.user } : null,
    user: mockAuthState.user,
    profile: mockAuthState.profile,
    myVenues: mockAuthState.myVenues,
    myVenuesLoaded: true,
    aal: 'aal1',
    nextAal: 'aal1',
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('@/lib/push/pushClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/push/pushClient')>();
  return {
    ...actual,
    readPushSupport: (...args: Parameters<typeof actual.readPushSupport>) => readPushSupportMock(...args),
  };
});

import { VenueSearchBox } from '@/components/VenueSearchBox';
import { ProfilePage } from '@/pages/ProfilePage';
import { VenueHubPage } from '@/pages/VenueHubPage';

describe('Customer Findability Bundle — VenueSearchBox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('enforces min 2 chars, debounces search_published_venues, and renders name/category/town/Bekijk card', async () => {
    rpcMock.mockImplementation((fn: string, args?: Record<string, unknown>) => {
      if (fn === 'search_published_venues' && args?.p_query === 'moromat') {
        return Promise.resolve({
          data: [
            {
              id: 'v-moromat',
              slug: 'moromat',
              name: 'Moromăt',
              category_id: 'cat-cafe',
              category_slug: 'cafe',
              category_name_nl: 'Café',
              category_name_en: 'Café',
              city: 'Turnhout',
              accent_color: '#E07A5F',
              is_demo: false,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <VenueSearchBox debounceMs={10} />
        </MemoryRouter>
      </LocaleProvider>,
    );

    const input = screen.getByTestId('venue-search-input');
    fireEvent.change(input, { target: { value: 'm' } });
    expect(screen.getByText('Typ minstens 2 tekens om te zoeken.')).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'moromat' } });

    const card = await screen.findByTestId('venue-search-card-moromat');
    expect(card).toHaveTextContent('Moromăt');
    expect(card).toHaveTextContent('Café');
    expect(card).toHaveTextContent('Turnhout');

    const link = screen.getByTestId('venue-search-open-moromat');
    expect(link).toHaveTextContent('Bekijk');
    expect(link).toHaveAttribute('href', '/v/moromat');
  });

  it('renders empty state in English when no published venue matches', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });

    render(
      <LocaleProvider initialLocale="en">
        <MemoryRouter>
          <VenueSearchBox debounceMs={10} />
        </MemoryRouter>
      </LocaleProvider>,
    );

    fireEvent.change(screen.getByTestId('venue-search-input'), { target: { value: 'zzzz' } });

    const empty = await screen.findByTestId('venue-search-empty');
    expect(empty).toHaveTextContent('No published businesses found.');
  });
});

describe('Customer Findability Bundle — ProfilePage Mijn zaken & Meldingen switches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.loading = false;
    mockAuthState.user = { id: 'cust-1', email: 'klant@example.com' };
    mockAuthState.myVenues = [];
    readPushSupportMock.mockResolvedValue('ready');

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'my_bookings_and_orders') {
        return Promise.resolve({ data: { bookings: [], orders: [] }, error: null });
      }
      if (fn === 'set_venue_notifications') {
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    });

    fromMock.mockImplementation((table: string) => {
      if (table === 'follows') {
        return {
          select: () => ({
            eq: () =>
              Promise.resolve({
                data: [
                  {
                    venue_id: 'v-moromat',
                    push_enabled: true,
                    venues: { name: 'Moromăt', slug: 'moromat' },
                  },
                ],
                error: null,
              }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { push_enabled: true }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      };
    });
  });

  it('shows Mijn zaken with Zoek een zaak for customers and real role="switch" toggles in Meldingen', async () => {
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/me']}>
          <Routes>
            <Route path="/me" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByTestId('me-my-venues-section')).toBeInTheDocument();
    expect(screen.getByTestId('venue-search-input')).toBeInTheDocument();

    const deviceState = await screen.findByTestId('me-push-device-state');
    expect(deviceState).toHaveTextContent('Meldingen op dit toestel: uit');

    const globalSwitch = await screen.findByTestId('me-push-global-toggle');
    expect(globalSwitch).toHaveAttribute('role', 'switch');
    expect(globalSwitch).toHaveAttribute('aria-checked', 'false');
    expect(globalSwitch).not.toHaveAttribute('aria-pressed');
    expect(globalSwitch).toHaveTextContent('uit');

    const venueSwitch = await screen.findByTestId('me-venue-notify-toggle');
    expect(venueSwitch).toHaveAttribute('role', 'switch');
    expect(venueSwitch).toHaveAttribute('aria-checked', 'true');
    expect(venueSwitch).not.toHaveAttribute('aria-pressed');
    expect(venueSwitch).toHaveTextContent('aan');
  });
});

describe('Customer Findability Bundle — VenueHubPage skeleton & persistent Follow button', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    try {
      window.localStorage.removeItem('primo:push_offer_later_until');
    } catch {
      // jsdom without --localstorage-file
    }
    mockAuthState.loading = false;
    mockAuthState.user = { id: 'cust-1', email: 'klant@example.com' };
    readPushSupportMock.mockResolvedValue('ready');
  });

  it('renders loading skeleton while authLoading is true (no CTA flash)', () => {
    mockAuthState.loading = true;
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/moromat']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(screen.getByTestId('hub-loading-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('hub-cta-primary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-follow-btn')).not.toBeInTheDocument();
  });

  it('renders persistent Follow button in header, toggles to "Je volgt deze zaak ✓", and offers P10 push soft-ask once', async () => {
    let isFollowing = false;

    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'follow_venue') {
        isFollowing = true;
        return Promise.resolve({ data: null, error: null });
      }
      if (fn === 'unfollow_venue') {
        isFollowing = false;
        return Promise.resolve({ data: null, error: null });
      }
      if (fn === 'get_venue_bookable_staff') {
        return Promise.resolve({ data: [], error: null });
      }
      if (fn === 'unread_count') {
        return Promise.resolve({ data: 0, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    const emptyChain = () => {
      const chain: Record<string, unknown> = {};
      const res = Promise.resolve({ data: [], error: null });
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.order = () => chain;
      chain.limit = () => res;
      chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
      chain.then = res.then.bind(res);
      return chain;
    };

    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: 'v-moromat',
                    slug: 'moromat',
                    name: 'Moromăt',
                    category_id: 'cat-cafe',
                    business_type: 'horeca',
                    look_slug: 'cartoon',
                    accent_color: '#E07A5F',
                    tagline: '',
                    address: 'Grote Markt 1',
                    postcode: '2300',
                    city: 'Turnhout',
                    show_address: true,
                    status: 'published',
                    is_demo: false,
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === 'follows') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: isFollowing ? { venue_id: 'v-moromat', push_enabled: true } : null,
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      if (table === 'categories') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { slug: 'cafe', name_nl: 'Café', name_en: 'Café', tone: 'normal', extra_capabilities: [] },
                  error: null,
                }),
            }),
          }),
        };
      }
      return emptyChain();
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/moromat']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const followBtn = await screen.findByTestId('hub-follow-btn');
    expect(followBtn).toHaveTextContent('Volgen');
    expect(followBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('push-permission-prompt')).not.toBeInTheDocument();

    fireEvent.click(followBtn);

    await waitFor(() => {
      expect(screen.getByTestId('hub-follow-btn')).toHaveTextContent('Je volgt deze zaak ✓');
      expect(screen.getByTestId('hub-follow-btn')).toHaveAttribute('aria-pressed', 'true');
    });

    const prompt = await screen.findByTestId('push-permission-prompt');
    expect(prompt).toHaveTextContent('Moromăt');

    // Dismiss and verify unfollow + re-follow does not re-open the soft-ask in the same session
    fireEvent.click(screen.getByTestId('push-permission-later'));
    expect(screen.queryByTestId('push-permission-prompt')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('hub-follow-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-follow-btn')).toHaveTextContent('Volgen');
    });

    fireEvent.click(screen.getByTestId('hub-follow-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('hub-follow-btn')).toHaveTextContent('Je volgt deze zaak ✓');
    });
    expect(screen.queryByTestId('push-permission-prompt')).not.toBeInTheDocument();
  });
});
