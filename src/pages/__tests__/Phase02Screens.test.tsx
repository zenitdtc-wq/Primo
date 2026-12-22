import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { getLocalSeedCategories } from '@/lib/categories';

const { rpcMock, fromMock, authState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  authState: {
    loading: false,
    session: null as unknown,
    user: null as { id: string; email?: string } | null,
    profile: null as {
      id: string;
      display_name: string;
      phone: string | null;
      birth_date: string | null;
      birth_date_locked: boolean;
      locale: 'nl-BE' | 'en';
      is_admin: boolean;
    } | null,
    aal: null as 'aal1' | 'aal2' | null,
    nextAal: null as 'aal1' | 'aal2' | null,
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '1x00000000000000000000BB',
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    auth: {
      mfa: {
        listFactors: vi.fn().mockResolvedValue({ data: { totp: [] }, error: null }),
      },
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => authState,
}));

import { SignupPage } from '@/pages/SignupPage';
import { LandingPage } from '@/pages/LandingPage';
import { SectorsPage } from '@/pages/SectorsPage';
import { SectorDetailPage } from '@/pages/SectorDetailPage';
import { AdminPage } from '@/pages/AdminPage';

const SEED_CATEGORIES = getLocalSeedCategories();

function mockCategoriesQuery() {
  fromMock.mockImplementation((table: string) => {
    if (table === 'categories') {
      return {
        select: () => ({
          order: () => ({
            range: (from: number, to: number) =>
              Promise.resolve({ data: SEED_CATEGORIES.slice(from, to + 1), error: null }),
          }),
          eq: (_col: string, slug: string) => ({
            maybeSingle: () =>
              Promise.resolve({
                data: SEED_CATEGORIES.find((c) => c.slug === slug) ?? null,
                error: null,
              }),
          }),
        }),
      };
    }
    if (table === 'venues') {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () =>
                Promise.resolve({
                  data: [
                    {
                      id: '11111111-1111-4111-8111-111111111101',
                      slug: 'cafe-de-linde',
                      name: 'Café De Linde',
                      category_id: 'local-cafe',
                      business_type: 'horeca',
                      look_slug: 'bistro',
                      accent_color: '#E07A5F',
                      tagline: 'Koffie en terras.',
                      city: 'Turnhout',
                      is_demo: true,
                    },
                  ],
                  error: null,
                }),
            }),
          }),
        }),
      };
    }
    return {
      select: () => Promise.resolve({ data: [], error: null }),
    };
  });
}

function renderAt(initialPath: string, element: React.ReactNode) {
  return render(
    <LocaleProvider initialLocale="nl-BE">
      <MemoryRouter initialEntries={[initialPath]}>{element}</MemoryRouter>
    </LocaleProvider>,
  );
}

describe('Phase 02 — Category Registry Screens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.loading = false;
    authState.user = null;
    authState.profile = null;
    authState.aal = null;
    mockCategoriesQuery();
  });

  it('Signup: searching Sauna opens the waitlist form and calls join_category_waitlist RPC', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { id: 'wl-1', category_id: 'local-sauna', created_at: '2026-12-04T18:00:00Z' },
      error: null,
    });

    renderAt('/signup', <SignupPage />);

    const search = await screen.findByTestId('signup-category-search');
    fireEvent.change(search, { target: { value: 'Sauna' } });

    const saunaOption = await screen.findByTestId('category-option-sauna');
    fireEvent.click(saunaOption);

    expect(await screen.findByTestId('waitlist-form')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('waitlist-business-name'), { target: { value: 'Sauna Boslust' } });
    fireEvent.change(screen.getByTestId('waitlist-contact-name'), { target: { value: 'Sofie Peeters' } });
    fireEvent.change(screen.getByTestId('waitlist-email'), { target: { value: 'sofie@boslust.be' } });
    fireEvent.change(screen.getByTestId('waitlist-city'), { target: { value: 'Vosselaar' } });
    fireEvent.click(screen.getByTestId('waitlist-submit'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'join_category_waitlist',
        expect.objectContaining({
          p_category_id: 'local-sauna',
          p_business_name: 'Sauna Boslust',
          p_contact_name: 'Sofie Peeters',
          p_email: 'sofie@boslust.be',
          p_city: 'Vosselaar',
        }),
      );
    });
    expect(await screen.findByTestId('waitlist-thanks')).toBeInTheDocument();
  });

  it('Signup: excluded categories show refusal message and are not selectable', async () => {
    renderAt('/signup', <SignupPage />);

    const search = await screen.findByTestId('signup-category-search');
    fireEvent.change(search, { target: { value: 'Erotische' } });

    const refused = await screen.findByTestId('category-excluded-erotische-diensten-escort');
    expect(refused).toHaveAttribute('aria-disabled', 'true');
    expect(refused).toHaveTextContent('Deze activiteit kan niet op Primo.');
    expect(screen.queryByTestId('category-option-erotische-diensten-escort')).toBeNull();
  });

  it('Signup: live massage category shows §9 wellness/therapeutic wording and massage notice', async () => {
    renderAt('/signup?category=wellnessmassage', <SignupPage />);

    expect(await screen.findByTestId('massage-notice')).toHaveTextContent(
      'Enkel wellness- en therapeutische massage.',
    );
    expect(screen.getByTestId('signup-login-cta')).toBeInTheDocument();
  });

  it('Landing: hides empty categories from filter and shows Tip een zaak on empty search', async () => {
    rpcMock.mockImplementation((fnName: string) => {
      if (fnName === 'get_published_category_counts') {
        return Promise.resolve({
          data: [
            {
              category_id: 'local-cafe',
              slug: 'cafe',
              name_nl: 'Café',
              name_en: 'Café',
              group_nl: 'Eten & drinken',
              group_en: 'Food & drink',
              look_slug: 'bistro',
              accent_color: '#E07A5F',
              venue_count: 1,
            },
          ],
          error: null,
        });
      }
      if (fnName === 'submit_venue_suggestion') {
        return Promise.resolve({ data: { id: 'tip-1', created_at: '2026-12-04T18:00:00Z' }, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    });

    renderAt('/', <LandingPage />);

    expect(await screen.findByTestId('landing-category-filter-cafe')).toBeInTheDocument();
    expect(screen.queryByTestId('landing-category-filter-sauna')).toBeNull();
    expect(screen.queryByTestId('landing-category-filter-bakker')).toBeNull();

    // Empty search results render inline Tip een zaak form
    fireEvent.change(screen.getByTestId('landing-search-input'), { target: { value: 'Onbestaande Bakkerij' } });
    const emptyBlock = await screen.findByTestId('landing-empty-results');
    expect(emptyBlock).toHaveTextContent('Geen zaken gevonden.');
  });

  it('Sectors: /sectoren excludes Uitgesloten rows and /sectoren/:slug renders sober tone & waitlist', async () => {
    renderAt(
      '/sectoren',
      <Routes>
        <Route path="/sectoren" element={<SectorsPage />} />
      </Routes>,
    );

    expect(await screen.findByTestId('sector-card-cafe')).toBeInTheDocument();
    expect(screen.queryByTestId('sector-card-erotische-diensten-escort')).toBeNull();

    renderAt(
      '/sectoren/begrafenisondernemer',
      <Routes>
        <Route path="/sectoren/:slug" element={<SectorDetailPage />} />
      </Routes>,
    );

    expect(await screen.findByText('Begrafenisondernemer')).toBeInTheDocument();
    expect(document.querySelector('[data-tone="sober"]')).not.toBeNull();
    expect(screen.getByTestId('waitlist-form')).toBeInTheDocument();
  });

  it('Admin: refuses non-admin and displays sorted waitlist counts + attention_verified gate for aal2 admin', async () => {
    authState.user = { id: 'user-regular' };
    authState.profile = {
      id: 'user-regular',
      display_name: 'Klant',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE',
      is_admin: false,
    };
    authState.aal = 'aal2';

    const { unmount } = renderAt('/admin', <AdminPage />);
    expect(await screen.findByTestId('admin-access-denied')).toBeInTheDocument();
    unmount();

    authState.user = { id: 'user-admin' };
    authState.profile = {
      id: 'user-admin',
      display_name: 'Matei',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE',
      is_admin: true,
    };
    authState.aal = 'aal2';

    rpcMock.mockImplementation((fnName: string) => {
      if (fnName === 'admin_waitlist_summary') {
        return Promise.resolve({
          data: [
            {
              category_id: 'local-sauna',
              slug: 'sauna',
              name_nl: 'Sauna',
              name_en: 'Sauna',
              group_nl: 'Schoonheid & wellness',
              status: 'coming_soon',
              waitlist_count: 7,
              starter_count: 2,
              latest_at: '2026-12-04T18:00:00Z',
            },
            {
              category_id: 'local-foodtruck',
              slug: 'foodtruck',
              name_nl: 'Foodtruck',
              name_en: 'Food truck',
              group_nl: 'Eten & drinken',
              status: 'coming_soon',
              waitlist_count: 2,
              starter_count: 1,
              latest_at: '2026-12-04T17:00:00Z',
            },
          ],
          error: null,
        });
      }
      if (fnName === 'admin_list_suggestions') {
        return Promise.resolve({
          data: [
            {
              id: 'sug-1',
              business_name: 'Bakkerij De Korenaar',
              category_id: 'local-bakker',
              category_slug: 'bakker',
              category_name_nl: 'Bakker',
              city: 'Oud-Turnhout',
              contact: null,
              suggested_by_email: 'fan@example.be',
              created_at: '2026-12-04T18:00:00Z',
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    renderAt('/admin', <AdminPage />);

    // Waitlist tab shows sorted counts
    fireEvent.click(await screen.findByTestId('admin-tab-waitlists'));
    const saunaRow = await screen.findByTestId('admin-waitlist-row-sauna');
    expect(saunaRow).toHaveTextContent('7 aanmeldingen');

    // Suggestions tab shows tipped venues
    fireEvent.click(screen.getByTestId('admin-tab-suggestions'));
    const suggRow = await screen.findByTestId('admin-suggestion-row');
    expect(suggRow).toHaveTextContent('Bakkerij De Korenaar');

    // Categories tab enforces attention_verified before promoting to live
    fireEvent.click(screen.getByTestId('admin-tab-categories'));
    const taxiRow = await screen.findByTestId('admin-category-row-taxi');
    fireEvent.click(taxiRow.querySelector('button')!);

    fireEvent.change(screen.getByTestId('admin-category-status'), { target: { value: 'live' } });
    fireEvent.click(screen.getByTestId('admin-category-save'));

    expect(
      await screen.findByText(
        'Vink eerst aan dat het aandachtspunt is nagekeken voordat je deze sector op Live zet.',
      ),
    ).toBeInTheDocument();
  });
});
