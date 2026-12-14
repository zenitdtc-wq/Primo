import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { contrastRatio } from '@/lib/contrast';
import { getLookBySlug, resolveLookCssVars } from '@/lib/looks';
import { resolvePostLoginPath, type MyVenueSummary } from '@/lib/myVenues';
import { getLocalSeedCategories } from '@/lib/categories';

const { rpcMock, fromMock, signOutMock, refreshAuthMock, mockAuthState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  signOutMock: vi.fn().mockResolvedValue(undefined),
  refreshAuthMock: vi.fn().mockResolvedValue(undefined),
  mockAuthState: {
    loading: false,
    user: { id: 'owner-1', email: 'eigenaar@example.com' } as { id: string; email: string } | null,
    profile: {
      id: 'owner-1',
      display_name: 'Sofie Uitbater',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE' as const,
      is_admin: false,
    },
    myVenues: [] as MyVenueSummary[],
    myVenuesLoaded: true,
    aal: 'aal1' as 'aal1' | 'aal2' | null,
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    functions: { invoke: vi.fn().mockResolvedValue({ data: { ok: true }, error: null }) },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'owner-1' } } } }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    loading: mockAuthState.loading,
    session: mockAuthState.user ? { user: mockAuthState.user } : null,
    user: mockAuthState.user,
    profile: mockAuthState.profile,
    myVenues: mockAuthState.myVenues,
    myVenuesLoaded: mockAuthState.myVenuesLoaded,
    aal: mockAuthState.aal,
    nextAal: mockAuthState.aal,
    refreshAuth: refreshAuthMock,
    signOut: signOutMock,
  }),
}));

vi.mock('@/lib/useVenueLiveSync', () => ({
  useVenueLiveSync: () => ({
    connected: true,
    reconnecting: false,
    lastEventAt: null,
  }),
}));

import { PrimoHeader } from '@/components/PrimoHeader';
import { ProfilePage } from '@/pages/ProfilePage';
import { SignupPage } from '@/pages/SignupPage';
import { AuthCallbackPage } from '@/pages/AuthCallbackPage';
import { StudioPage } from '@/pages/StudioPage';
import { AdminVenuesPanel } from '@/components/admin/AdminVenuesPanel';

const VENUE_ONE: MyVenueSummary = {
  venue_id: 'v-1',
  role: 'owner',
  name: 'Marichon',
  slug: 'marichon',
  primo_code: 'AB12CD',
  look_slug: 'bistro',
  accent_color: '#E07A5F',
  status: 'draft',
  pilot_status: 'pilot',
  sector_name_nl: 'Café',
  sector_name_en: 'Café',
  category_id: 'cat-cafe',
  business_type: 'horeca',
  created_at: '2026-12-14T10:00:00Z',
};

const VENUE_TWO: MyVenueSummary = {
  venue_id: 'v-2',
  role: 'owner',
  name: 'Salon Velours',
  slug: 'salon-velours',
  primo_code: 'XY98ZT',
  look_slug: 'couture',
  accent_color: '#9A6B52',
  status: 'published',
  pilot_status: 'active',
  sector_name_nl: 'Kapper',
  sector_name_en: 'Hairdresser',
  category_id: 'cat-kapper',
  business_type: 'appointment',
  created_at: '2026-12-14T11:00:00Z',
};

const SEED_CATEGORIES = getLocalSeedCategories();

function setupDefaultFromMocks(venueOverride?: {
  look_slug: string;
  accent_color: string;
  name?: string;
  slug?: string;
}) {
  const studioVenue = {
    id: 'v-1',
    name: venueOverride?.name ?? 'Marichon',
    slug: venueOverride?.slug ?? 'marichon',
    category_id: 'cat-cafe',
    business_type: 'horeca',
    look_slug: venueOverride?.look_slug ?? 'bistro',
    accent_color: venueOverride?.accent_color ?? '#E07A5F',
    cover_url: null,
    cover_focal_x: 0.5,
    cover_focal_y: 0.5,
    tagline: 'Welkom',
    tone: 'normal',
    plan: 'basis',
    draft_config: {},
    published_config: {},
    primo_code: 'AB12CD',
    created_at: '2026-12-14T10:00:00Z',
  };

  fromMock.mockImplementation((table: string) => {
    if (table === 'categories') {
      return {
        select: () => ({
          order: () => ({
            range: (from: number, to: number) =>
              Promise.resolve({ data: SEED_CATEGORIES.slice(from, to + 1), error: null }),
          }),
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: { extra_capabilities: [], slug: 'cafe' }, error: null }),
          }),
        }),
      };
    }
    if (table === 'venues') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: studioVenue, error: null }),
          }),
        }),
      };
    }
    if (table === 'venue_staff') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    venue_id: studioVenue.id,
                    user_id: 'owner-1',
                    role: 'owner',
                    display_name: 'Sofie',
                    active: true,
                  },
                  error: null,
                }),
            }),
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      };
    }
    if (table === 'follows' || table === 'push_subscriptions') {
      return {
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
            then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
              resolve({ data: [], error: null }),
          }),
        }),
      };
    }
    const emptyChain = {
      select: () => emptyChain,
      eq: () => emptyChain,
      in: () => emptyChain,
      order: () => emptyChain,
      limit: () => emptyChain,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
        resolve({ data: [], error: null }),
    };
    return emptyChain;
  });
}

describe('Phase 05d — Owner home, duplicate guard, Studio Look & Admin list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockAuthState.loading = false;
    mockAuthState.user = { id: 'owner-1', email: 'eigenaar@example.com' };
    mockAuthState.profile = {
      id: 'owner-1',
      display_name: 'Sofie Uitbater',
      phone: null,
      birth_date: null,
      birth_date_locked: false,
      locale: 'nl-BE',
      is_admin: false,
    };
    mockAuthState.myVenues = [VENUE_ONE];
    mockAuthState.myVenuesLoaded = true;
    setupDefaultFromMocks();
    rpcMock.mockResolvedValue({ data: [], error: null });
  });

  it('resolvePostLoginPath routes 1-venue owner to /studio/{slug}, >1 or 0 to /me, and respects explicit next', () => {
    expect(resolvePostLoginPath(null, [VENUE_ONE])).toBe('/studio/marichon');
    expect(resolvePostLoginPath(undefined, [VENUE_ONE, VENUE_TWO])).toBe('/me');
    expect(resolvePostLoginPath('', [])).toBe('/me');
    expect(resolvePostLoginPath('/v/cafe-de-linde', [VENUE_ONE])).toBe('/v/cafe-de-linde');
    // Paused duplicate ignored when 1 active venue remains
    expect(
      resolvePostLoginPath(null, [VENUE_ONE, { ...VENUE_TWO, pilot_status: 'paused' }]),
    ).toBe('/studio/marichon');
  });

  it('AuthCallbackPage lands a single-venue owner directly in /studio/{slug} when no explicit next is set', async () => {
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'my_venues') return Promise.resolve({ data: [VENUE_ONE], error: null });
      return Promise.resolve({ data: null, error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/auth/callback']}>
          <Routes>
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            <Route path="/studio/:slug" element={<div data-testid="landed-studio">Studio Marichon</div>} />
            <Route path="/me" element={<div data-testid="landed-me">Me</div>} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    expect(await screen.findByTestId('landed-studio')).toBeInTheDocument();
  });

  it('PrimoHeader shows direct "Mijn zaak" link for 1 venue and a picker for multiple venues', () => {
    const { rerender } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <PrimoHeader />
        </MemoryRouter>
      </LocaleProvider>,
    );

    const directLink = screen.getByTestId('nav-my-venue');
    expect(directLink).toHaveTextContent('Mijn zaak');
    expect(directLink.getAttribute('href')).toBe('/studio/marichon');

    mockAuthState.myVenues = [VENUE_ONE, VENUE_TWO];
    rerender(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter>
          <PrimoHeader />
        </MemoryRouter>
      </LocaleProvider>,
    );

    const pickerBtn = screen.getByTestId('nav-my-venue');
    fireEvent.click(pickerBtn);
    const picker = screen.getByTestId('nav-my-venue-picker');
    expect(picker).toHaveTextContent('Marichon');
    expect(picker).toHaveTextContent('Salon Velours');
  });

  it('/me shows "Mijn zaken" block at the top with Primo-code, Open Studio, and Bekijk als klant', async () => {
    mockAuthState.myVenues = [VENUE_ONE, VENUE_TWO];

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/me']}>
          <ProfilePage />
        </MemoryRouter>
      </LocaleProvider>,
    );

    const cards = await screen.findAllByTestId('me-venue-card');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Marichon');
    expect(cards[0]).toHaveTextContent('PR AB12 CD');
    expect(cards[0]).toHaveTextContent('Café');

    const studioButtons = screen.getAllByTestId('me-open-studio');
    expect(studioButtons[0]?.getAttribute('href')).toBe('/studio/marichon');
    const customerButtons = screen.getAllByTestId('me-view-as-customer');
    expect(customerButtons[0]?.getAttribute('href')).toBe('/v/marichon');
  });

  it('/signup guards existing owners ("Je hebt al een zaak") and passes a stable idempotency key on double submit', async () => {
    mockAuthState.myVenues = [VENUE_ONE];

    let resolveRpc!: (v: { data: { slug: string }; error: null }) => void;
    rpcMock.mockImplementation((fn: string) => {
      if (fn === 'create_venue_onboarding') {
        return new Promise((res) => {
          resolveRpc = res;
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/signup?category=cafe']}>
          <Routes>
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/studio/:slug" element={<div data-testid="studio-after-create">Created</div>} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    // First screen blocks accidental duplicate creation and points back to Studio
    const guard = await screen.findByTestId('signup-existing-venue-guard');
    expect(guard).toHaveTextContent('Je hebt al een zaak: Marichon');
    expect(screen.getByTestId('signup-go-studio').getAttribute('href')).toBe('/studio/marichon');
    expect(screen.queryByTestId('signup-onboarding-form')).not.toBeInTheDocument();

    // Clicking "Nog een zaak toevoegen" asks for confirmation first
    fireEvent.click(screen.getByTestId('signup-add-another'));
    expect(screen.getByTestId('signup-add-another-confirm')).toBeInTheDocument();
    expect(screen.queryByTestId('signup-onboarding-form')).not.toBeInTheDocument();

    // Confirming unlocks the form
    fireEvent.click(screen.getByTestId('signup-add-another-confirm-btn'));
    const form = await screen.findByTestId('signup-onboarding-form');

    fireEvent.change(screen.getByTestId('signup-business-name'), { target: { value: 'Tweede Zaak' } });
    fireEvent.change(screen.getByTestId('signup-city'), { target: { value: 'Turnhout' } });

    // Double-submit while first request is in flight: RPC must only be called ONCE with p_idempotency_key
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledTimes(1);
    });
    const [calledFn, calledArgs] = rpcMock.mock.calls[0]!;
    expect(calledFn).toBe('create_venue_onboarding');
    expect(typeof calledArgs.p_idempotency_key).toBe('string');
    expect(calledArgs.p_idempotency_key.length).toBeGreaterThanOrEqual(8);

    resolveRpc({ data: { slug: 'tweede-zaak' }, error: null });
    expect(await screen.findByTestId('studio-after-create')).toBeInTheDocument();
  });

  it('StudioPage renders in the venue Look via LookProvider (zero hard-coded werkplaats blue), shows Bekijk als klant, and passes contrast across 3 Looks', async () => {
    const samples = [
      { look_slug: 'bistro', accent_color: '#E07A5F', name: 'Café De Linde', slug: 'cafe-de-linde' },
      { look_slug: 'couture', accent_color: '#9A6B52', name: 'Salon Velours', slug: 'salon-velours' },
      { look_slug: 'werkplaats', accent_color: '#C2551F', name: 'Elektro Peeters', slug: 'elektro-peeters' },
    ];

    for (const sample of samples) {
      setupDefaultFromMocks(sample);
      const { unmount } = render(
        <LocaleProvider initialLocale="nl-BE">
          <MemoryRouter initialEntries={[`/studio/${sample.slug}`]}>
            <Routes>
              <Route path="/studio/:slug" element={<StudioPage />} />
            </Routes>
          </MemoryRouter>
        </LocaleProvider>,
      );

      const studioRoot = await screen.findByTestId('studio-root');
      expect(studioRoot).toHaveAttribute('data-look', sample.look_slug);
      expect(studioRoot.getAttribute('data-skin')).toBeNull();

      const customerLink = await screen.findByTestId('studio-view-as-customer');
      expect(customerLink).toHaveTextContent('Bekijk als klant');
      expect(customerLink.getAttribute('href')).toBe(`/v/${sample.slug}`);

      // Contrast check via src/lib/contrast.ts for Studio tokens on this Look
      const look = getLookBySlug(sample.look_slug);
      const vars = resolveLookCssVars(look, { accentColor: sample.accent_color });
      expect(contrastRatio(vars['--p-text']!, vars['--p-surface']!)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(vars['--p-on-accent']!, vars['--p-accent']!)).toBeGreaterThanOrEqual(4.5);

      unmount();
    }
  });

  it('AdminVenuesPanel renders real error instead of empty list and translates common.empty cleanly', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <LocaleProvider initialLocale="nl-BE">
        <AdminVenuesPanel venues={[]} error="2FA (aal2) required" onRetry={onRetry} />
      </LocaleProvider>,
    );

    const err = screen.getByTestId('admin-venues-error');
    expect(err).toHaveTextContent('Zakenlijst kon niet geladen worden: 2FA (aal2) required');
    expect(screen.queryByText('common.empty')).not.toBeInTheDocument();

    rerender(
      <LocaleProvider initialLocale="nl-BE">
        <AdminVenuesPanel venues={[]} error={null} />
      </LocaleProvider>,
    );
    expect(screen.getByText('Nog niets te zien')).toBeInTheDocument();
    expect(screen.queryByText('common.empty')).not.toBeInTheDocument();
  });
});
