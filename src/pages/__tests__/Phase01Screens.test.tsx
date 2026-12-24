import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { PrimoThemeProvider } from '@/theme/PrimoThemeProvider';
import { getLocalSeedCategories } from '@/lib/categories';

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    auth: {
      signInWithOtp: vi.fn().mockResolvedValue({ error: null }),
      verifyOtp: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({
    loading: false,
    session: null,
    user: null,
    profile: null,
    aal: null,
    nextAal: null,
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';

const SEED_CATEGORIES = getLocalSeedCategories();

function setupLandingSupabaseMocks() {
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
    return Promise.resolve({ data: null, error: null });
  });

  fromMock.mockImplementation((table: string) => {
    if (table === 'categories') {
      return {
        select: () => ({
          order: () => ({
            range: (from: number, to: number) =>
              Promise.resolve({ data: SEED_CATEGORIES.slice(from, to + 1), error: null }),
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
                      city: null,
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
    if (table === 'platform_settings') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      };
    }
    return {
      select: () => Promise.resolve({ data: [], error: null }),
    };
  });
}

function wrap(ui: React.ReactNode, locale: 'nl-BE' | 'en' = 'nl-BE') {
  return (
    <LocaleProvider initialLocale={locale}>
      <MemoryRouter>{ui}</MemoryRouter>
    </LocaleProvider>
  );
}

describe('Phase 01 Screens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    setupLandingSupabaseMocks();
  });

  it('LandingPage keeps marketing copy city-neutral, shows legal footer address, and labels demo venues as Voorbeeld', async () => {
    const { container } = render(wrap(<LandingPage />));

    // Demo venue fetched from mocked Supabase is labelled "Voorbeeld" (§0 rule)
    const demoCard = await screen.findByTestId('landing-venue-card-cafe-de-linde');
    expect(demoCard).toHaveTextContent('Café De Linde');
    expect(demoCard).toHaveTextContent('Voorbeeld');
    await waitFor(() => {
      expect(screen.getAllByText('Voorbeeld').length).toBeGreaterThanOrEqual(1);
    });

    // Legal footer shows OnePigeon's registered company address (§11.2)
    const footer = screen.getByTestId('landing-footer');
    expect(footer.textContent).toContain('Harmoniestraat 42, 2300 Turnhout');
    expect(footer.textContent).toContain('BE 1038.239.894');

    // Marketing copy outside the legal footer stays city-neutral (GROWTH.md)
    const clone = container.cloneNode(true) as HTMLElement;
    clone.querySelector('[data-testid="landing-footer"]')?.remove();
    expect(clone.textContent).not.toMatch(/turnhout/i);

    expect(screen.getByText('Jouw zaak, jouw eigen app.')).toBeInTheDocument();
  });

  it('LoginPage renders pigeon video background in Speels theme, pauses under reduced motion, and toggles 6-digit code form', () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

    const { container } = render(
      <PrimoThemeProvider initialTheme="speels">{wrap(<LoginPage />)}</PrimoThemeProvider>,
    );
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe('/media/login_slow.mp4');
    expect(video?.getAttribute('poster')).toBe('/media/login_poster.jpg');
    expect(pauseSpy).toHaveBeenCalled();

    expect(screen.getByLabelText('Een product van OnePigeon')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ik heb al een code' }));
    expect(screen.getByLabelText('De code uit je mail')).toBeInTheDocument();
    pauseSpy.mockRestore();
  });
});
