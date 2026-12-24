import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { PrimoThemeProvider } from '@/theme/PrimoThemeProvider';

const rpcMock = vi.fn();
const fromMock = vi.fn();
let currentUser: { id: string; email: string } | null = {
  id: 'owner-1',
  email: 'owner@example.test',
};

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
    channel: () => ({
      on: function on() {
        return this;
      },
      subscribe: () => ({ unsubscribe: vi.fn() }),
    }),
    removeChannel: vi.fn(),
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.example.test/${p}` } }),
      }),
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    user: currentUser,
    profile: currentUser
      ? { id: currentUser.id, display_name: 'Rita', locale: 'nl-BE', is_admin: false }
      : null,
    myVenues: [],
    loading: false,
    aal: 'aal2',
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

import { OwnerAppPage } from '@/pages/OwnerAppPage';
import { StudioPage } from '@/pages/StudioPage';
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

function setupVenueMocks(opts?: {
  lookSlug?: string;
  tone?: 'normal' | 'sober';
  staffAvailability?: Array<Record<string, unknown>>;
  isStaff?: boolean;
}) {
  const lookSlug = opts?.lookSlug ?? 'cartoon';
  const tone = opts?.tone ?? 'normal';
  const isStaff = opts?.isStaff ?? true;
  const createdRecent = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

  rpcMock.mockImplementation((fn: string) => {
    if (fn === 'get_venue_bookings_with_meta') {
      return Promise.resolve({
        data: [
          {
            id: 'bk-1',
            venue_id: 'v-1',
            customer_id: 'c-1',
            customer_display_name: 'Lotte',
            customer_no_show_count: 0,
            kind: 'table',
            service_id: null,
            service_name: null,
            staff_id: null,
            staff_name: null,
            resource_id: null,
            resource_name: 'Tafel 1',
            series_id: null,
            series_remaining: null,
            start_at: '2026-12-18T18:30:00.000Z',
            end_at: '2026-12-18T20:00:00.000Z',
            party_size: 4,
            status: 'confirmed',
            notes: null,
            place_preference: null,
            wishes: [],
            is_group_request: false,
            duo_booking: false,
            recurrence_rule: null,
            extra_fields: {},
          },
        ],
        error: null,
      });
    }
    return Promise.resolve({ data: { ok: true }, error: null });
  });

  fromMock.mockImplementation((table: string) => {
    switch (table) {
      case 'venues':
        return makeQueryChain({
          data: {
            id: 'v-1',
            name: 'Café Moromăt',
            slug: 'moromat',
            business_type: 'horeca',
            look_slug: lookSlug,
            accent_color: '#FFCB21',
            tagline: 'Gezellig café in Turnhout.',
            tone,
            plan: 'pro',
            primo_code: '7K4Q2M',
            kbo_number: null,
            pilot_status: 'pilot',
            is_demo: false,
            created_at: createdRecent,
            address: 'Grote Markt 1',
            postcode: '2300',
            city: 'Turnhout',
            show_address: true,
          },
          error: null,
        });
      case 'venue_staff':
        return makeQueryChain({
          data: isStaff
            ? {
                venue_id: 'v-1',
                user_id: 'owner-1',
                role: 'owner',
                display_name: 'Matei',
                active: true,
              }
            : null,
          error: null,
        });
      case 'venue_hosts':
        return makeQueryChain({
          data: {
            name: 'Matei',
            role: 'de zaakvoerder',
            since: 'Sinds 2024',
            hello: 'Kom maar binnen!',
            pick: 'Carolus',
            pick_why: 'Fris getapt.',
            why: 'Warm welkom voor iedereen.',
            note: '',
            facts: [],
            avatar_mode: 'svg',
            avatar_config: {},
            avatar_url: null,
            published: true,
          },
          error: null,
        });
      case 'venue_live':
        return makeQueryChain({
          data: { crowd_level: 1, bubble: '' },
          error: null,
        });
      case 'posts':
        return makeQueryChain({
          data: [
            {
              id: 'post-1',
              type: 'offer',
              title: 'Herfstbier van het vat',
              body: 'Nu vers getapt aan de toog.',
              image_url: null,
              is_sample: false,
              created_at: '2026-12-18T09:00:00.000Z',
            },
          ],
          error: null,
        });
      case 'products':
        return makeQueryChain({
          data: [
            {
              id: 'prod-1',
              venue_id: 'v-1',
              name: 'Carolus Tripel',
              description: 'Fris getapt',
              image_url: null,
              category: 'Bier',
              base_price_cents: 450,
              unit: 'piece',
              stock_mode: 'none',
              stock_qty: 0,
              allergens: [],
              age_restricted: '16',
              allow_prerequest: false,
              featured: true,
              active: true,
              sort_order: 1,
            },
          ],
          error: null,
        });
      case 'orders':
        return makeQueryChain({
          data: [
            {
              id: 'ord-1',
              venue_id: 'v-1',
              customer_id: 'c-1',
              customer_name: 'Sam',
              order_code: '4821',
              fulfilment: 'pickup',
              slot_start: '2026-12-18T17:30:00.000Z',
              slot_end: '2026-12-18T17:45:00.000Z',
              total_cents: 900,
              requires_age: 'none',
              age_confirmed: false,
              age_verified_at_pickup: false,
              status: 'accepted',
              notes: null,
              rejected_reason: null,
              created_at: '2026-12-18T16:00:00.000Z',
              order_items: [],
            },
          ],
          error: null,
        });
      case 'staff_availability':
        return makeQueryChain({
          data: opts?.staffAvailability ?? [],
          error: null,
        });
      case 'opening_hours':
        return makeQueryChain({
          data: [{ id: 'oh-1', venue_id: 'v-1', weekday: 5, opens: '10:00', closes: '23:00' }],
          error: null,
        });
      case 'resources':
        return makeQueryChain({
          data: [
            {
              id: 'res-1',
              venue_id: 'v-1',
              kind: 'table',
              name: 'Tafel 1',
              capacity: 4,
              active: true,
              rentable_to_starters: false,
              sort_order: 1,
            },
          ],
          error: null,
        });
      default:
        return makeQueryChain({ data: [], error: null });
    }
  });
}

describe('P08 Phase B1 — /zaak/:slug OwnerAppPage & Studio Fixes', () => {
  beforeEach(() => {
    currentUser = { id: 'owner-1', email: 'owner@example.test' };
    rpcMock.mockReset();
    fromMock.mockReset();
    window.sessionStorage.clear();
  });

  it('renders demo-matched ownerHome() with real data, hides unbuilt tiles/fake counts, and wires CrowdGauge & OMENU', async () => {
    setupVenueMocks({ lookSlug: 'cartoon' });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <PrimoThemeProvider initialTheme="speels">
          <MemoryRouter initialEntries={['/zaak/moromat?zaak=v2']}>
            <Routes>
              <Route path="/zaak/:slug" element={<OwnerAppPage />} />
              <Route path="/studio/:slug" element={<div data-testid="studio-dest">Studio</div>} />
            </Routes>
          </MemoryRouter>
        </PrimoThemeProvider>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('owner-greeting')).toHaveTextContent('Matei!');
    });

    // Real trial banner rendered; NEVER fake "47 klanten in je cirkel"
    expect(screen.getByTestId('studio-trial-kbo-banner')).toBeInTheDocument();
    expect(screen.queryByText(/47 klanten/i)).not.toBeInTheDocument();

    // Big Scan CTA + real Bookings (1) & Orders (1) tiles
    expect(screen.getByTestId('scan-open')).toBeInTheDocument();
    expect(screen.getByTestId('owner-tile-bookings')).toHaveTextContent('1');
    expect(screen.getByTestId('tile-orders')).toHaveTextContent('1');

    // P15 Chats tile renders with real unread count (0); Aan het werk stays hidden when staff_availability is empty
    expect(screen.getByTestId('tile-chats')).toHaveTextContent('0');
    expect(screen.queryByTestId('owner-tile-staff')).not.toBeInTheDocument();

    // Real customer-mirror Reel shows venue's real post + featured product
    const reelTitles = screen.getAllByTestId('reel-slide-title').map((el) => el.textContent);
    expect(reelTitles).toContain('Herfstbier van het vat');
    expect(reelTitles).toContain('Carolus Tripel');

    // "Vandaag" card shows real booking + open order
    const todayCard = screen.getByTestId('owner-today-card');
    expect(todayCard).toHaveTextContent('Lotte');
    expect(todayCard).toHaveTextContent('Bestelling 4821');

    // Quick tiles show backed features including Spotlight & Live moment (no unbuilt Portaal)
    expect(screen.getByTestId('owner-quick-spot')).toBeInTheDocument();
    expect(screen.getByTestId('owner-quick-live')).toBeInTheDocument();
    expect(screen.getByTestId('owner-quick-promos')).toBeInTheDocument();
    expect(screen.getByTestId('owner-quick-kaart')).toBeInTheDocument();
    expect(screen.getByTestId('owner-quick-pgPreview')).toBeInTheDocument();
    expect(screen.getByTestId('owner-quick-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('owner-quick-portals')).not.toBeInTheDocument();

    // Cartoon Look renders the bottom CounterShelf
    expect(screen.getByTestId('owner-counter-shelf')).toBeInTheDocument();

    // Interactive CrowdGauge calls set_crowd RPC
    fireEvent.click(screen.getByTestId('crowd-level-2'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('set_crowd', {
        p_venue_id: 'v-1',
        p_level: 2,
      });
    });

    // Open PRIMO• menu: shows 5 demo groups, pinned Primo-code & Look quick chips
    fireEvent.click(screen.getByTestId('primo-button'));
    expect(screen.getByTestId('primo-code-pinned')).toBeInTheDocument();
    expect(screen.getByTestId('owner-menu-group-myPage')).toBeInTheDocument();
    expect(screen.getByTestId('owner-menu-group-appearance')).toBeInTheDocument();
    expect(screen.getByTestId('owner-menu-group-promotion')).toBeInTheDocument();
    expect(screen.getByTestId('owner-menu-group-organization')).toBeInTheDocument();
    expect(screen.getByTestId('owner-menu-group-overview')).toBeInTheDocument();

    // Quick Look chip calls save_look RPC
    fireEvent.click(screen.getByTestId('look-chip-strak'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('save_look', {
        p_venue_id: 'v-1',
        p_look_slug: 'strak',
        p_mode: 'publish',
      });
    });
  });

  it('applies non-Cartoon Look (Strak) cleanly without CounterShelf', async () => {
    setupVenueMocks({ lookSlug: 'strak' });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/zaak/moromat?zaak=v2']}>
          <Routes>
            <Route path="/zaak/:slug" element={<OwnerAppPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('owner-app-root')).toHaveAttribute('data-look', 'strak');
    });
    expect(screen.getByTestId('owner-app-root')).toHaveAttribute('data-no-cartoon', 'true');
    expect(screen.queryByTestId('owner-counter-shelf')).not.toBeInTheDocument();
  });

  it('StudioPage places PRIMO• menu cleanly in header bar and marks tab strip for >=1024px hiding', async () => {
    setupVenueMocks({ lookSlug: 'strak' });

    const { container } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/moromat']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('studio-root')).toBeInTheDocument();
    });

    // Horizontal tab strip has .primo-studio-nav-tabs so @media (min-width: 1024px) hides it
    const tabList = container.querySelector('.primo-studio-nav-tabs');
    expect(tabList).not.toBeNull();

    // PRIMO• button lives inside .primo-studio-header-bar (never floating next to tabs)
    const headerBar = container.querySelector('.primo-studio-header-bar');
    expect(headerBar?.querySelector('[data-testid="primo-button"]')).not.toBeNull();
    expect(screen.getByTestId('studio-open-owner-app')).toHaveAttribute(
      'href',
      '/zaak/moromat?zaak=v2',
    );
  });

  it('VenueHubPage shows "Terug naar bewerken" ONLY for venue staff in ?preview=owner mode', async () => {
    setupVenueMocks({ lookSlug: 'cartoon', isStaff: true });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/moromat?preview=owner&from=zaak']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('hub-back-to-edit')).toHaveAttribute(
        'href',
        '/zaak/moromat?zaak=v2',
      );
    });
  });

  it('VenueHubPage hides "Terug naar bewerken" for non-staff visitors even with ?preview=owner', async () => {
    setupVenueMocks({ lookSlug: 'cartoon', isStaff: false });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/moromat?preview=owner&from=zaak']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('hub-root')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('hub-back-to-edit')).not.toBeInTheDocument();
  });
});
