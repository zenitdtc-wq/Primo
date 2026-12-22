import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { VenuePublishPanel } from '@/components/studio/VenuePublishPanel';

const rpcMock = vi.fn();
const fromMock = vi.fn();
const refreshAuthMock = vi.fn().mockResolvedValue(undefined);
const signOutMock = vi.fn().mockResolvedValue(undefined);

const authState = {
  user: { id: 'owner-1', email: 'owner@example.test' } as { id: string; email: string } | null,
  profile: {
    id: 'owner-1',
    display_name: 'Rita',
    phone: null as string | null,
    birth_date: null as string | null,
    birth_date_locked: false,
    locale: 'nl-BE' as const,
    is_admin: false,
  },
  myVenues: [] as Array<Record<string, unknown>>,
  loading: false,
  aal: 'aal2' as 'aal1' | 'aal2',
  nextAal: 'aal2' as 'aal1' | 'aal2',
  refreshAuth: refreshAuthMock,
  signOut: signOutMock,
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
    auth: {
      signOut: (...args: unknown[]) => signOutMock(...args),
      mfa: {
        listFactors: vi.fn().mockResolvedValue({ data: { totp: [] }, error: null }),
        getAuthenticatorAssuranceLevel: vi
          .fn()
          .mockResolvedValue({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }),
      },
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => authState,
}));

import { StudioPage } from '@/pages/StudioPage';
import { OwnerAppPage } from '@/pages/OwnerAppPage';
import { VenueHubPage } from '@/pages/VenueHubPage';
import { ProfilePage } from '@/pages/ProfilePage';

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

describe('Venue publish / unpublish UI flows', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    refreshAuthMock.mockClear();
    rpcMock.mockResolvedValue({ data: [], error: null });
    authState.user = { id: 'owner-1', email: 'owner@example.test' };
    authState.aal = 'aal2';
    authState.myVenues = [];
  });

  it('shows checklist, requires hours or acknowledgment, enforces inline 2FA at aal1, and calls set_venue_status at aal2', async () => {
    const onStatusChanged = vi.fn().mockResolvedValue(undefined);
    rpcMock.mockResolvedValue({
      data: { venue_id: 'v-1', slug: 'de-zon', status: 'published', old_status: 'draft' },
      error: null,
    });

    const { rerender } = render(
      <LocaleProvider>
        <VenuePublishPanel
          venueId="v-1"
          venueName="Café De Zon"
          status="draft"
          categoryId="cat-1"
          address={null}
          city="Turnhout"
          openingHoursCount={0}
          hoursUnknownAcknowledged={false}
          isOwner
          onStatusChanged={onStatusChanged}
        />
      </LocaleProvider>,
    );

    const publishBtn = screen.getByTestId('venue-publish-btn');
    expect(publishBtn).toBeDisabled();
    expect(screen.getByTestId('publish-checklist-opening-hours')).toHaveAttribute('data-ok', 'false');
    expect(screen.getByTestId('publish-checklist-location')).toHaveAttribute('data-ok', 'true');

    // Acknowledge "Uren nog niet bekend"
    fireEvent.click(screen.getByTestId('publish-hours-unknown-ack'));
    expect(screen.getByTestId('publish-checklist-opening-hours')).toHaveAttribute('data-ok', 'true');
    expect(publishBtn).not.toBeDisabled();

    // At aal1, clicking opens inline MfaGate instead of calling RPC
    authState.aal = 'aal1';
    rerender(
      <LocaleProvider>
        <VenuePublishPanel
          venueId="v-1"
          venueName="Café De Zon"
          status="draft"
          categoryId="cat-1"
          address={null}
          city="Turnhout"
          openingHoursCount={0}
          hoursUnknownAcknowledged={true}
          isOwner
          onStatusChanged={onStatusChanged}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId('venue-publish-btn'));
    expect(screen.getByTestId('venue-publish-mfa-gate')).toBeInTheDocument();
    expect(rpcMock).not.toHaveBeenCalled();

    // At aal2, clicking calls set_venue_status
    authState.aal = 'aal2';
    rerender(
      <LocaleProvider>
        <VenuePublishPanel
          venueId="v-1"
          venueName="Café De Zon"
          status="draft"
          categoryId="cat-1"
          address={null}
          city="Turnhout"
          openingHoursCount={0}
          hoursUnknownAcknowledged={true}
          isOwner
          onStatusChanged={onStatusChanged}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId('venue-publish-btn'));
    await waitFor(() =>
      expect(rpcMock).toHaveBeenCalledWith('set_venue_status', {
        p_venue_id: 'v-1',
        p_status: 'published',
        p_hours_unknown_ok: true,
      }),
    );
    expect(onStatusChanged).toHaveBeenCalled();
  });

  it('shows Studio header status badge, trial checklist publish CTA, and Gegevens publish panel', async () => {
    const createdRecent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-draft',
            name: 'Café Concept',
            slug: 'cafe-concept',
            category_id: 'cat-1',
            business_type: 'horeca',
            look_slug: 'cartoon',
            status: 'draft',
            address: null,
            postcode: '2300',
            city: 'Turnhout',
            hours_unknown_acknowledged: false,
            pilot_status: 'pilot',
            is_demo: false,
            created_at: createdRecent,
          },
          error: null,
        });
      }
      if (table === 'venue_staff') {
        return makeQueryChain({
          data: { venue_id: 'v-draft', user_id: 'owner-1', role: 'owner', display_name: 'Rita', active: true },
          error: null,
        });
      }
      if (table === 'opening_hours') {
        return makeQueryChain({
          data: [{ id: 'oh-1', venue_id: 'v-draft', weekday: 1, opens: '10:00', closes: '22:00' }],
          error: null,
        });
      }
      if (table === 'resources') {
        return makeQueryChain({
          data: [{ id: 'r-1', venue_id: 'v-draft', kind: 'table', name: 'Tafel 1', capacity: 4, active: true }],
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    render(
      <LocaleProvider>
        <MemoryRouter initialEntries={['/studio/cafe-concept']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const badge = await screen.findByTestId('studio-venue-status-badge');
    expect(badge).toHaveTextContent('Nog niet online');
    expect(badge).toHaveAttribute('data-status', 'draft');

    // Even when hours & tables are filled, the trial checklist still highlights "Zet je zaak online"
    const checklistBtn = screen.getByTestId('studio-checklist-publish');
    expect(checklistBtn).toHaveTextContent('Zet je zaak online');

    // Clicking opens Gegevens tab with the publish panel
    fireEvent.click(checklistBtn);
    expect(await screen.findByTestId('studio-publish-panel')).toBeInTheDocument();
  });

  it('shows status badge and publish drawer on /zaak', async () => {
    const createdRecent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-zaak',
            name: 'Café Zaak',
            slug: 'cafe-zaak',
            category_id: 'cat-1',
            business_type: 'horeca',
            look_slug: 'cartoon',
            status: 'published',
            address: 'Grote Markt 4',
            postcode: '2300',
            city: 'Turnhout',
            hours_unknown_acknowledged: false,
            pilot_status: 'pilot',
            is_demo: false,
            created_at: createdRecent,
          },
          error: null,
        });
      }
      if (table === 'venue_staff') {
        return makeQueryChain({
          data: { venue_id: 'v-zaak', user_id: 'owner-1', role: 'owner', display_name: 'Rita', active: true },
          error: null,
        });
      }
      return makeQueryChain({ data: [], error: null });
    });

    render(
      <LocaleProvider>
        <MemoryRouter initialEntries={['/zaak/cafe-zaak?zaak=v2']}>
          <Routes>
            <Route path="/zaak/:slug" element={<OwnerAppPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const badge = await screen.findByTestId('owner-app-status-badge');
    expect(badge).toHaveTextContent('Online');
    fireEvent.click(screen.getByTestId('owner-app-open-unpublish'));
    expect(await screen.findByTestId('studio-publish-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('venue-unpublish-btn'));
    expect(screen.getByTestId('venue-unpublish-confirm')).toBeInTheDocument();
  });

  it('shows "Deze zaak is tijdelijk niet online" on /v/:slug for offline venues and preserves existing bookings in Mijn reservaties', async () => {
    authState.user = { id: 'cust-1', email: 'klant@example.test' };
    fromMock.mockImplementation(() => makeQueryChain({ data: null, error: null }));
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'check_venue_public_status') {
        return Promise.resolve({ data: { state: 'offline' }, error: null });
      }
      if (fn === 'my_bookings_and_orders') {
        return Promise.resolve({
          data: {
            bookings: [
              {
                id: 'bk-existing',
                venue_id: 'v-off',
                venue_slug: 'tijdelijk-dicht',
                venue_name: 'Bistro Rust',
                venue_status: 'draft',
                venue_address: 'Turnhout',
                free_cancel_hours: 24,
                kind: 'table',
                start_at: '2026-12-28T18:00:00Z',
                end_at: '2026-12-28T20:00:00Z',
                party_size: 2,
                service_name: null,
                status: 'confirmed',
                place_preference: null,
                notes: null,
                is_group_request: false,
                created_at: '2026-12-20T10:00:00Z',
              },
            ],
            orders: [],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <LocaleProvider>
        <MemoryRouter initialEntries={['/v/tijdelijk-dicht']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const offlineCard = await screen.findByTestId('hub-venue-offline');
    expect(offlineCard).toHaveTextContent('Deze zaak is tijdelijk niet online');
    expect(offlineCard).not.toHaveTextContent('bestaat niet');

    const myBookings = await screen.findByTestId('hub-offline-my-bookings');
    expect(myBookings).toHaveTextContent('Bistro Rust');
    expect(myBookings).toHaveTextContent('Tijdelijk niet online');
  });

  it('keeps owner preview banner working for draft venues even when hours and tables are filled', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-draft-preview',
            slug: 'draft-preview',
            name: 'Café Draft',
            category_id: 'cat-1',
            business_type: 'horeca',
            look_slug: 'cartoon',
            tagline: '',
            address: 'Grote Markt 1',
            postcode: '2300',
            city: 'Turnhout',
            show_address: true,
            status: 'draft',
            is_demo: false,
          },
          error: null,
        });
      }
      if (table === 'venue_staff') {
        return makeQueryChain({ data: { role: 'owner' }, error: null });
      }
      if (table === 'opening_hours') {
        return makeQueryChain({
          data: [{ id: 'oh-1', venue_id: 'v-draft-preview', weekday: 1, opens: '10:00', closes: '22:00' }],
          error: null,
        });
      }
      if (table === 'resources') {
        return makeQueryChain({ data: [{ capacity: 4 }], error: null });
      }
      return makeQueryChain({ data: [], error: null });
    });

    render(
      <LocaleProvider>
        <MemoryRouter initialEntries={['/v/draft-preview?preview=owner']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('hub-owner-preview-banner')).toBeInTheDocument();
    expect(screen.getByTestId('hub-owner-preview-draft')).toHaveTextContent('nog niet online');
  });

  it('shows existing bookings for an unpublished venue on /me under Mijn reservaties', async () => {
    authState.user = { id: 'cust-1', email: 'klant@example.test' };
    fromMock.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return makeQueryChain({ data: { push_enabled: true }, error: null });
      }
      return makeQueryChain({ data: [], error: null });
    });
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'my_bookings_and_orders') {
        return Promise.resolve({
          data: {
            bookings: [
              {
                id: 'bk-me-1',
                venue_id: 'v-off',
                venue_slug: 'tijdelijk-dicht',
                venue_name: 'Bistro Rust',
                venue_status: 'draft',
                venue_address: 'Turnhout',
                free_cancel_hours: 24,
                kind: 'table',
                start_at: '2026-12-28T18:00:00Z',
                end_at: '2026-12-28T20:00:00Z',
                party_size: 3,
                service_name: null,
                status: 'confirmed',
                place_preference: null,
                notes: null,
                is_group_request: false,
                created_at: '2026-12-20T10:00:00Z',
              },
            ],
            orders: [],
          },
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <LocaleProvider>
        <MemoryRouter initialEntries={['/me']}>
          <Routes>
            <Route path="/me" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const section = await screen.findByTestId('me-my-bookings');
    expect(section).toHaveTextContent('Bistro Rust');
    expect(section).toHaveTextContent('Tijdelijk niet online');
  });
});
