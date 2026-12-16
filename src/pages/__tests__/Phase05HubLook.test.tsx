import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: null,
    profile: null,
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

function renderHub(path = '/v/cafe-de-linde') {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/v/:slug" element={<VenueHubPage />} />
        </Routes>
      </MemoryRouter>
    </LocaleProvider>,
  );
}

describe('Phase 05 Step B — Hub renderer on Looks', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    rpcMock.mockResolvedValue({ data: [], error: null });
  });

  it('renders §14.3 section order on --p-* tokens and switches to a premium Look keeping all content', async () => {
    const setupVenue = (lookSlug: string, scheme?: string) => {
      fromMock.mockImplementation((table: string) => {
        switch (table) {
          case 'venues':
            return makeQueryChain({
              data: {
                id: 'v-1',
                slug: 'cafe-de-linde',
                name: 'Café De Linde',
                business_type: 'horeca',
                look_slug: lookSlug,
                accent_color: '#E07A5F',
                tone: 'normal',
                tagline: 'Koffie, lunch en terras.',
                address: 'Grote Markt 12',
                postcode: '2300',
                city: 'Turnhout',
                show_address: true,
                is_demo: true,
              },
              error: null,
            });
          case 'venue_settings':
            return makeQueryChain({
              data: { booking: {}, look: scheme ? { scheme } : {} },
              error: null,
            });
          case 'posts':
            return makeQueryChain({
              data: [
                {
                  id: 'p-1',
                  type: 'offer',
                  title: 'Speculoos Sour',
                  body: 'Nieuw deze week',
                  valid_until: '2027-01-20T18:00:00Z',
                  is_sample: true,
                  created_at: '2026-12-05T10:00:00Z',
                },
              ],
              error: null,
            });
          case 'loyalty_programs':
            return makeQueryChain({
              data: { stamps_required: 10, reward_text: 'Gratis koffie' },
              error: null,
            });
          case 'products':
            return makeQueryChain({
              data: [
                {
                  id: 'prod-1',
                  venue_id: 'v-1',
                  name: 'Croque De Linde',
                  description: 'met huisgemaakte ham',
                  image_url: null,
                  category: 'Lunch',
                  base_price_cents: 1350,
                  unit: 'piece',
                  stock_mode: 'none',
                  stock_qty: 0,
                  allergens: [],
                  age_restricted: 'none',
                  allow_prerequest: false,
                  active: true,
                  sort_order: 1,
                },
              ],
              error: null,
            });
          default:
            return makeQueryChain({ data: [], error: null });
        }
      });
    };

    setupVenue('bistro', 'lagune');
    const { unmount } = renderHub();

    await waitFor(() => {
      expect(screen.getByTestId('hub-name')).toHaveTextContent('Café De Linde');
    });
    expect(screen.getByTestId('hub-root')).toHaveAttribute('data-look', 'bistro');
    expect(screen.getByTestId('hub-root').style.getPropertyValue('--p-header')).toBe('#00A6A6');
    expect(screen.getByTestId('header')).toBeInTheDocument();
    expect(screen.getByTestId('hub-cover')).toBeInTheDocument();
    expect(screen.getByTestId('hub-primeur-card')).toHaveTextContent('Speculoos Sour');
    expect(screen.getByTestId('hub-stamp-card')).toBeInTheDocument();
    expect(screen.getByTestId('hub-main-list')).toHaveTextContent('Croque De Linde');
    expect(screen.getByTestId('hub-cta-primary')).toHaveTextContent('Reserveer een tafel');

    unmount();

    // Switch Look to premium "couture" -> keeps all content, activates no-cartoon mode
    setupVenue('couture');
    renderHub();

    await waitFor(() => {
      expect(screen.getByTestId('hub-root')).toHaveAttribute('data-look', 'couture');
    });
    expect(screen.getByTestId('hub-root')).toHaveAttribute('data-th', 'couture');
    expect(screen.getByTestId('hub-root')).toHaveAttribute('data-no-cartoon', 'true');
    expect(screen.getByTestId('hub-name')).toHaveTextContent('Café De Linde');
    expect(screen.getByTestId('hub-main-list')).toHaveTextContent('Croque De Linde');
    expect(screen.getByTestId('hub-primeur-card')).toHaveTextContent('Speculoos Sour');
  });

  it('Sereen & sober venues NEVER render primeurs, offers, stamp cards or countdowns (§14.3)', async () => {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'v-sober',
              slug: 'uitvaart-verhoeven',
              name: 'Uitvaartzorg Verhoeven',
              business_type: 'appointment',
              look_slug: 'rosso', // deliberately invalid for sober -> forced to sereen
              accent_color: '#4A6274',
              tone: 'sober',
              tagline: 'We staan dag en nacht voor u klaar.',
              address: 'Kerkstraat 4',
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
                id: 'offer-1',
                type: 'offer',
                title: 'Verborgen actie',
                body: 'Mag niet getoond worden',
                valid_until: '2027-01-20T18:00:00Z',
                is_sample: false,
                created_at: '2026-12-05T10:00:00Z',
              },
            ],
            error: null,
          });
        case 'loyalty_programs':
          return makeQueryChain({
            data: { stamps_required: 10, reward_text: 'Mag niet getoond worden' },
            error: null,
          });
        default:
          return makeQueryChain({ data: [], error: null });
      }
    });

    renderHub('/v/uitvaart-verhoeven');

    await waitFor(() => {
      expect(screen.getByTestId('hub-name')).toHaveTextContent('Uitvaartzorg Verhoeven');
    });

    expect(screen.getByTestId('hub-root')).toHaveAttribute('data-look', 'sereen');
    expect(screen.queryByTestId('hub-primeur-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-stamp-card')).not.toBeInTheDocument();
    expect(screen.queryByText('Verborgen actie')).not.toBeInTheDocument();
    expect(screen.getByTestId('hub-cta-primary')).toHaveTextContent('Bel ons: dag en nacht');
  });

  it('starter venue in idea/practice phase uses Start Look with starter badge (§14.3)', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-start',
            slug: 'nails-by-yasmine',
            name: 'Nails by Yasmine',
            business_type: 'appointment',
            look_slug: 'salon',
            accent_color: '#5B3DF5',
            plan: 'start',
            draft_config: { is_starter: true, starter_phase: 'idea' },
            tagline: 'Ik start binnenkort.',
            address: null,
            postcode: null,
            city: 'Turnhout',
            show_address: false,
            is_demo: false,
          },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    renderHub('/v/nails-by-yasmine');

    await waitFor(() => {
      expect(screen.getByTestId('hub-name')).toHaveTextContent('Nails by Yasmine');
    });

    expect(screen.getByTestId('hub-root')).toHaveAttribute('data-look', 'start');
    expect(screen.getByTestId('hub-starter-badge')).toHaveTextContent(
      'Nog niet gestart · wachtlijst open',
    );
    expect(screen.getByTestId('hub-cta-primary')).toHaveTextContent('Laat me weten als je start');
  });

  it('P07a: defaults new/unconfigured non-sober venue to Cartoon with shards backdrop and Mango header', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-new',
            slug: 'de-kroon',
            name: 'Café De Kroon',
            business_type: 'horeca',
            look_slug: null,
            accent_color: '#FFCB21',
            tone: 'normal',
            tagline: 'Gezellig op de Grote Markt.',
            address: 'Grote Markt 1',
            postcode: '2300',
            city: 'Turnhout',
            show_address: true,
            is_demo: false,
          },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    renderHub('/v/de-kroon');

    await waitFor(() => {
      expect(screen.getByTestId('hub-name')).toHaveTextContent('Café De Kroon');
    });

    const root = screen.getByTestId('hub-root');
    expect(root).toHaveAttribute('data-look', 'cartoon');
    expect(root).not.toHaveAttribute('data-th');
    expect(root.style.getPropertyValue('--p-header')).toBe('#FFB627');
    expect(root.querySelector('.primo-cartoon-bg')).toBeTruthy();
  });
});
