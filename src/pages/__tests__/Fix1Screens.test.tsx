import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { StudioOpeningHoursAndClosuresPanel } from '@/components/studio/StudioOpeningHoursAndClosuresPanel';
import { StudioTrialKboBanner } from '@/components/studio/StudioTrialKboBanner';
import { MESSAGES } from '@/i18n/messages';

const rpcMock = vi.fn();
const fromMock = vi.fn();
const signOutMock = vi.fn();
const authState = {
  user: { id: 'user-1', email: 'eigenaar@example.test' } as { id: string; email: string } | null,
  profile: { id: 'user-1', display_name: 'Sofie', locale: 'nl-BE' },
  loading: false,
  aal: 'aal2' as 'aal1' | 'aal2',
  refreshAuth: vi.fn(),
  signOut: (...args: unknown[]) => signOutMock(...args),
};

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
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

import { VenueHubPage } from '@/pages/VenueHubPage';
import { StudioPage } from '@/pages/StudioPage';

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

describe('FIX1 — Opening hours, vacation conflicts, owner preview, no-access, tagline & tables', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    signOutMock.mockReset();
    rpcMock.mockResolvedValue({ data: [], error: null });
    signOutMock.mockResolvedValue({ error: null });
    authState.user = { id: 'user-1', email: 'eigenaar@example.test' };
    authState.aal = 'aal2';
  });

  it('shows "Uren nog niet bekend", friendly booking notice, hides empty tagline, and shows owner-only preview banner only for staff', async () => {
    const setupVenueMocks = (isStaff: boolean, tagline: string) => {
      fromMock.mockImplementation((table: string) => {
        switch (table) {
          case 'venues':
            return makeQueryChain({
              data: {
                id: 'v-new',
                slug: 'nieuwe-bistro',
                name: 'Nieuwe Bistro',
                business_type: 'horeca',
                look_slug: 'bistro',
                tagline,
                address: 'Grote Markt 1',
                postcode: '2300',
                city: 'Turnhout',
                show_address: true,
                is_demo: false,
              },
              error: null,
            });
          case 'opening_hours':
            return makeQueryChain({ data: [], error: null });
          case 'closures':
            return makeQueryChain({ data: [], error: null });
          case 'resources':
            return makeQueryChain({ data: [], error: null });
          case 'venue_staff':
            return makeQueryChain({ data: isStaff ? { role: 'owner' } : null, error: null });
          default:
            return makeQueryChain({ data: [], error: null });
        }
      });
    };

    // 1. As customer (not staff): no owner banner, "Uren nog niet bekend", empty tagline hidden
    setupVenueMocks(false, '');
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/nieuwe-bistro']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('header-status')).toHaveTextContent('Uren nog niet bekend');
    expect(screen.queryByTestId('hub-owner-preview-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-tagline')).not.toBeInTheDocument();

    // Open booking drawer -> friendly "neemt nog geen online reservaties aan"
    fireEvent.click(screen.getByTestId('hub-cta-primary'));
    expect(await screen.findByTestId('booking-not-accepting-yet')).toHaveTextContent(
      'Deze zaak neemt nog geen online reservaties aan.',
    );
    unmount();

    // 2. As venue owner/staff: sees owner preview banner with links to Gegevens & Tafeloverzicht, and custom tagline stays visible
    setupVenueMocks(true, 'Eigen warme slogan van de zaak.');
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/nieuwe-bistro']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('hub-owner-preview-banner')).toBeInTheDocument();
    expect(screen.getByTestId('hub-owner-fill-hours')).toHaveAttribute(
      'href',
      '/studio/nieuwe-bistro?tab=details&section=hours',
    );
    expect(screen.getByTestId('hub-owner-fill-tables')).toHaveAttribute(
      'href',
      '/studio/nieuwe-bistro?tab=resources',
    );
    expect(screen.getByTestId('hub-tagline')).toHaveTextContent('Eigen warme slogan van de zaak.');
  });

  it('shows "Online reserveren is nog niet ingesteld" when horeca has opening hours but 0 tables, and group suggestion + unavailable vs full when tables exist', async () => {
    const mockHoreca = (tableCapacities: number[], slots: unknown[]) => {
      fromMock.mockImplementation((table: string) => {
        switch (table) {
          case 'venues':
            return makeQueryChain({
              data: {
                id: 'v-horeca',
                slug: 'bistro-zon',
                name: 'Bistro Zon',
                business_type: 'horeca',
                look_slug: 'bistro',
                tagline: '',
                address: 'Markt 5',
                postcode: '2300',
                city: 'Turnhout',
                show_address: true,
                is_demo: false,
              },
              error: null,
            });
          case 'opening_hours':
            return makeQueryChain({
              data: [{ id: 'oh-1', venue_id: 'v-horeca', weekday: 1, opens: '11:00', closes: '22:00' }],
              error: null,
            });
          case 'resources':
            return makeQueryChain({
              data: tableCapacities.map((cap, idx) => ({
                id: `tbl-${idx}`,
                kind: 'table',
                capacity: cap,
                active: true,
              })),
              error: null,
            });
          default:
            return makeQueryChain({ data: [], error: null });
        }
      });
      rpcMock.mockImplementation((fn: string) => {
        if (fn === 'available_days_summary') {
          return Promise.resolve({
            data: [
              {
                day: '2027-03-10',
                is_closed: false,
                total_slots: 2,
                free_slots: 0,
                availability_tier: 'full',
              },
            ],
            error: null,
          });
        }
        if (fn === 'day_slots_with_status') {
          return Promise.resolve({ data: slots, error: null });
        }
        return Promise.resolve({ data: [], error: null });
      });
    };

    // Case A: 0 tables -> friendly notice, no fake "vol"
    mockHoreca([], []);
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/bistro-zon']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId('hub-cta-primary'));
    expect(await screen.findByTestId('booking-no-tables-notice')).toHaveTextContent(
      'Online reserveren is nog niet ingesteld.',
    );
    unmount();

    // Case B: tables up to 4 seats, party size bumped to 6 -> group suggestion + "Niet besch." vs "vol"
    mockHoreca([2, 4], [
      {
        slot_start: '2027-03-10T17:00:00.000Z',
        slot_end: '2027-03-10T19:00:00.000Z',
        slot_status: 'full',
        day_part: 'evening',
        remaining_capacity: 0,
        available_staff_ids: [],
        recommended_staff_id: null,
        available_resource_ids: [],
        recommended_resource_id: null,
      },
      {
        slot_start: '2027-03-10T18:00:00.000Z',
        slot_end: '2027-03-10T20:00:00.000Z',
        slot_status: 'unavailable',
        day_part: 'evening',
        remaining_capacity: 0,
        available_staff_ids: [],
        recommended_staff_id: null,
        available_resource_ids: [],
        recommended_resource_id: null,
      },
    ]);

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/bistro-zon']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );
    fireEvent.click(await screen.findByTestId('hub-cta-primary'));
    expect(await screen.findByText('vol')).toBeInTheDocument();
    expect(screen.getByText('Niet besch.')).toBeInTheDocument();

    // Bump party size from 2 -> 5 (> max table 4)
    const plusBtn = screen.getByTestId('book-plus');
    fireEvent.click(plusBtn); // 3
    fireEvent.click(plusBtn); // 4
    fireEvent.click(plusBtn); // 5
    expect(await screen.findByTestId('booking-group-suggestion')).toHaveTextContent(
      'Voor groepen van 5: stuur een groepsaanvraag.',
    );
    fireEvent.click(screen.getByTestId('booking-switch-to-group'));
    expect(screen.getByTestId('booking-kind-group')).toHaveAttribute('aria-pressed', 'true');
  });

  it('Studio no-access screen shows current email and switches account via local signOut', async () => {
    authState.user = { id: 'wrong-user', email: 'verkeerd@example.test' };
    fromMock.mockImplementation((table: string) => {
      if (table === 'venues') {
        return makeQueryChain({
          data: {
            id: 'v-1',
            slug: 'cafe-de-linde',
            name: 'Café De Linde',
            business_type: 'horeca',
            look_slug: 'bistro',
            is_demo: false,
            status: 'published',
          },
          error: null,
        });
      }
      if (table === 'venue_staff') {
        return makeQueryChain({ data: null, error: null });
      }
      return makeQueryChain({ data: [], error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
            <Route path="/login" element={<div data-testid="login-page">Login</div>} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const card = await screen.findByTestId('studio-no-access');
    expect(card).toHaveTextContent('verkeerd@example.test');
    fireEvent.click(screen.getByTestId('studio-switch-account'));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledWith('local');
    });
    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
  });

  it('StudioOpeningHoursAndClosuresPanel applies quick presets, checks conflicts with aal2, never auto-cancels, and saves closure on confirm', async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'check_closure_conflicts') {
        return Promise.resolve({
          data: {
            bookings: [
              {
                id: 'b-1',
                start_at: '2026-12-26T18:00:00Z',
                end_at: '2026-12-26T20:00:00Z',
                party_size: 4,
                customer_name: 'Jan Peeters',
                service_name: null,
                kind: 'table',
                status: 'confirmed',
              },
            ],
            orders: [
              {
                id: 'o-1',
                order_code: '4412',
                fulfilment: 'pickup',
                slot_start: '2026-12-27T11:00:00Z',
                delivery_date: null,
                customer_name: 'An Maes',
                status: 'placed',
              },
            ],
            total_conflicts: 2,
          },
          error: null,
        });
      }
      if (fn === 'save_closure') {
        return Promise.resolve({ data: 'new-closure-id', error: null });
      }
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioOpeningHoursAndClosuresPanel
          venueId="v-1"
          openingHours={[]}
          closures={[]}
          isOwner
          onReload={onReload}
        />
      </LocaleProvider>,
    );

    // Click Kerstvakantie preset -> fills 24/12–2/1 + checks repeat_yearly
    fireEvent.click(screen.getByTestId('closure-preset-christmas'));
    expect(screen.getByTestId('closure-repeat-yearly')).toBeChecked();

    // Submit -> calls check_closure_conflicts first, shows conflict panel (NOT saving yet!)
    fireEvent.click(screen.getByTestId('closure-submit'));
    const conflictPanel = await screen.findByTestId('closure-conflicts-panel');
    expect(conflictPanel).toHaveTextContent('Jan Peeters');
    expect(conflictPanel).toHaveTextContent('An Maes');
    expect(conflictPanel).toHaveTextContent('nooit automatisch geannuleerd');
    expect(rpcMock).not.toHaveBeenCalledWith('save_closure', expect.anything());

    // Confirm save -> calls save_closure with repeat_yearly: true
    fireEvent.click(screen.getByTestId('closure-confirm-save'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_closure',
        expect.objectContaining({
          p_venue_id: 'v-1',
          p_repeat_yearly: true,
          p_kind: 'closed',
        }),
      );
    });
    expect(onReload).toHaveBeenCalled();
  });

  it('Trial card checklist shows links for missing opening hours and tables', () => {
    const onHours = vi.fn();
    const onTables = vi.fn();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <StudioTrialKboBanner
          createdAt="2026-12-15T10:00:00Z"
          kboNumber={null}
          isOwner
          openingHoursCount={0}
          activeTablesCount={0}
          showTablesCheck
          onOpenBusinessDetails={vi.fn()}
          onOpenHours={onHours}
          onOpenTables={onTables}
          now={new Date('2026-12-18T10:00:00Z')}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId('studio-trial-checklist')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('studio-checklist-hours'));
    expect(onHours).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('studio-checklist-tables'));
    expect(onTables).toHaveBeenCalledTimes(1);
  });

  it('uses shortened 1-word photo/pop-art & scheme labels in both nl-BE and en', () => {
    expect(MESSAGES['nl-BE']['photo.filterNone']).toBe('Geen');
    expect(MESSAGES['nl-BE']['photo.filterCartoon']).toBe('Cartoon');
    expect(MESSAGES['nl-BE']['photo.filterPopart']).toBe('Pop art');
    expect(MESSAGES['nl-BE']['photo.popartStyle.kleurblokken']).toBe('Blokken');
    expect(MESSAGES['nl-BE']['photo.popartStyle.stripverhaal']).toBe('Strip');
    expect(MESSAGES['nl-BE']['photo.popartStyle.poster']).toBe('Poster');
    expect(MESSAGES['nl-BE']['photo.popartStyle.neon']).toBe('Neon');
    expect(MESSAGES['nl-BE']['looks.schemesTitle']).toBe('Kleur');

    expect(MESSAGES.en['photo.filterNone']).toBe('None');
    expect(MESSAGES.en['photo.popartStyle.kleurblokken']).toBe('Blocks');
    expect(MESSAGES.en['photo.popartStyle.stripverhaal']).toBe('Comic');
    expect(MESSAGES.en['looks.schemesTitle']).toBe('Colour');
  });
});
