import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { PrimoThemeProvider } from '@/theme/PrimoThemeProvider';
import { PrimoChromeShell } from '@/components/chrome/PrimoChromeShell';
import { StreetBackdrop } from '@/components/landing/StreetBackdrop';
import { OntdekDeck } from '@/components/landing/OntdekDeck';
import {
  CHROME_MODE_STORAGE_KEY,
  CHROME_THEME_STORAGE_KEY,
  isLowPowerDeviceForGlass,
} from '@/lib/chromeTheme';

const { rpcMock, fromMock, mockAuthState } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  mockAuthState: {
    loading: false,
    user: { id: 'owner-1', email: 'matei@primo.test' } as { id: string; email: string } | null,
    aal: 'aal2' as 'aal1' | 'aal2' | null,
    profile: {
      id: 'owner-1',
      display_name: 'Matei',
      phone: null as string | null,
      birth_date: null as string | null,
      birth_date_locked: false,
      locale: 'nl-BE' as const,
      is_admin: false,
    },
    myVenues: [
      {
        venue_id: 'v-1',
        role: 'owner',
        name: 'Moromăt',
        slug: 'morom-t',
        primo_code: 'ZHJCZX',
        look_slug: 'cartoon',
        accent_color: '#FFCB21',
        logo_url: 'https://cdn.example.test/moromat-logo.png',
        status: 'published',
        pilot_status: 'pilot',
        sector_name_nl: 'Bar / cocktailbar',
        sector_name_en: 'Bar / cocktail bar',
        category_id: 'cat-1',
        business_type: 'horeca',
        created_at: '2026-12-01T10:00:00.000Z',
      },
      {
        venue_id: 'v-2',
        role: 'owner',
        name: 'Mericho',
        slug: 'mericho',
        primo_code: 'K7AE4X',
        look_slug: 'bistro',
        accent_color: '#E07A5F',
        logo_url: null,
        status: 'draft',
        pilot_status: 'pilot',
        sector_name_nl: 'Café',
        sector_name_en: 'Café',
        category_id: 'cat-2',
        business_type: 'horeca',
        created_at: '2026-12-02T10:00:00.000Z',
      },
    ],
  },
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '',
  supabase: {
    functions: { invoke: vi.fn() },
    rpc: rpcMock,
    from: fromMock,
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
    aal: mockAuthState.aal,
    nextAal: mockAuthState.aal,
    refreshAuth: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
  }),
}));

import { ProfilePage } from '@/pages/ProfilePage';

function stubMatchMedia(matchesByQuery: Record<string, boolean>) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: Boolean(matchesByQuery[query]),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    })),
  });
}

function setupProfileQueries() {
  rpcMock.mockResolvedValue({ data: null, error: null });
  fromMock.mockImplementation((table: string) => {
    if (table === 'profiles') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: { push_enabled: true }, error: null }),
          }),
        }),
        update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      };
    }
    return {
      select: () => ({
        eq: () => Promise.resolve({ data: [], error: null }),
      }),
    };
  });
}

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: mockStorage,
  });
}

describe('P21 — B51 copy fix, StreetBackdrop fallbacks, Pro theme switcher & /me menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installMemoryLocalStorage();
    stubMatchMedia({});
    setupProfileQueries();
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: false },
    });
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
  });

  it('B51: Ontdek card #3 ("Rechtstreeks / Directly") removes Christmas bread targeting in nl-BE and en', () => {
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <OntdekDeck />
      </LocaleProvider>,
    );
    const nlCard = screen.getByTestId('deck-card-3');
    expect(nlCard.textContent).not.toMatch(/kerstbrood|gericht/i);
    expect(nlCard.textContent).toMatch(/al je volgers/i);
    expect(nlCard.textContent).toMatch(/22u en 8u/i);
    unmount();

    render(
      <LocaleProvider initialLocale="en">
        <OntdekDeck />
      </LocaleProvider>,
    );
    const enCard = screen.getByTestId('deck-card-3');
    expect(enCard.textContent).not.toMatch(/Christmas bread|targeted/i);
    expect(enCard.textContent).toMatch(/all your followers/i);
    expect(enCard.textContent).toMatch(/10 pm and 8 am/i);
  });

  it('StreetBackdrop falls back to poster-only under prefers-reduced-motion and saveData, and pauses video on hidden tab', async () => {
    // 1. Reduced motion -> poster only (no video)
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true });
    const { unmount: unmountRm } = render(<StreetBackdrop />);
    expect(screen.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'poster');
    expect(screen.getByTestId('landing-street-poster')).toBeInTheDocument();
    expect(screen.queryByTestId('landing-street-video')).not.toBeInTheDocument();
    unmountRm();

    // 2. Save-Data -> poster only (no video)
    stubMatchMedia({});
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: true },
    });
    const { unmount: unmountSd } = render(<StreetBackdrop />);
    expect(screen.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'poster');
    expect(screen.queryByTestId('landing-street-video')).not.toBeInTheDocument();
    unmountSd();

    // 3. Normal motion & saveData=false -> renders video, pauses on visibilitychange hidden, falls back on error
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value: { saveData: false },
    });
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    render(<StreetBackdrop />);
    await waitFor(() => {
      expect(screen.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'video');
    });
    const video = screen.getByTestId('landing-street-video') as HTMLVideoElement;
    expect(video.getAttribute('poster')).toBe('/achtergrond/straat-poster.jpg');
    expect(video.getAttribute('preload')).toBe('metadata');

    // Tab becomes hidden -> video pauses
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    fireEvent(document, new Event('visibilitychange'));
    expect(pauseSpy).toHaveBeenCalled();

    // Tab becomes visible -> video resumes
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    fireEvent(document, new Event('visibilitychange'));
    expect(playSpy).toHaveBeenCalled();

    // Video error -> falls back to poster-only
    fireEvent.error(video);
    await waitFor(() => {
      expect(screen.getByTestId('landing-street-bg')).toHaveAttribute('data-street-mode', 'poster');
      expect(screen.queryByTestId('landing-street-video')).not.toBeInTheDocument();
    });

    pauseSpy.mockRestore();
    playSpy.mockRestore();
  });

  it('PrimoChromeShell sets solid fallback on prefers-reduced-transparency / prefers-contrast: more and never touches html/body', () => {
    stubMatchMedia({ '(prefers-reduced-transparency: reduce)': true });
    const { container, unmount } = render(
      <PrimoThemeProvider>
        <PrimoChromeShell testId="chrome-test">
          <div>Content</div>
        </PrimoChromeShell>
      </PrimoThemeProvider>,
    );

    const root = screen.getByTestId('chrome-test');
    expect(root).toHaveAttribute('data-chrome-theme', 'pro');
    expect(root).toHaveAttribute('data-reduced-transparency', 'true');
    expect(root).toHaveAttribute('data-solid-fallback', 'true');
    // Photo layer is omitted under solid fallback
    expect(container.querySelector('.primo-pro-bg')).toBeNull();
    // Never touches <html> or <body>
    expect(document.documentElement.getAttribute('data-chrome-theme')).toBeNull();
    expect(document.body.getAttribute('data-chrome-theme')).toBeNull();
    expect(document.body.className).toBe('');
    unmount();

    // High contrast fallback
    stubMatchMedia({ '(prefers-contrast: more)': true });
    render(
      <PrimoThemeProvider>
        <PrimoChromeShell testId="chrome-contrast">
          <div>Content</div>
        </PrimoChromeShell>
      </PrimoThemeProvider>,
    );
    expect(screen.getByTestId('chrome-contrast')).toHaveAttribute('data-more-contrast', 'true');
    expect(screen.getByTestId('chrome-contrast')).toHaveAttribute('data-solid-fallback', 'true');
  });

  it('isLowPowerDeviceForGlass detects <= 4 CPU cores or <= 4 GB memory', () => {
    expect(isLowPowerDeviceForGlass({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe(true);
    expect(isLowPowerDeviceForGlass({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe(true);
    expect(isLowPowerDeviceForGlass({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false);
    expect(isLowPowerDeviceForGlass({ hardwareConcurrency: 12 })).toBe(false);
  });

  it('ProfilePage theme switcher defaults to Pro, persists Pro dark & Speels in localStorage, and never mutates html/body', () => {
    const { unmount } = render(
      <LocaleProvider initialLocale="nl-BE">
        <PrimoThemeProvider>
          <MemoryRouter initialEntries={['/me']}>
            <Routes>
              <Route path="/me" element={<ProfilePage />} />
            </Routes>
          </MemoryRouter>
        </PrimoThemeProvider>
      </LocaleProvider>,
    );

    const root = screen.getByTestId('me-root');
    expect(root).toHaveAttribute('data-chrome-theme', 'pro');
    expect(root).toHaveAttribute('data-chrome-mode', 'light');

    // Switch to Pro Dark
    fireEvent.click(screen.getByTestId('theme-mode-dark'));
    expect(root).toHaveAttribute('data-chrome-mode', 'dark');
    expect(window.localStorage.getItem(CHROME_MODE_STORAGE_KEY)).toBe('dark');

    // Switch to Speels
    fireEvent.click(screen.getByTestId('theme-option-speels'));
    expect(root).toHaveAttribute('data-chrome-theme', 'speels');
    expect(window.localStorage.getItem(CHROME_THEME_STORAGE_KEY)).toBe('speels');
    expect(screen.queryByTestId('theme-mode-selector')).not.toBeInTheDocument();

    expect(document.documentElement.getAttribute('data-chrome-theme')).toBeNull();
    expect(document.body.getAttribute('data-chrome-theme')).toBeNull();
    unmount();

    // Re-mounting restores persisted Speels theme
    render(
      <LocaleProvider initialLocale="nl-BE">
        <PrimoThemeProvider>
          <MemoryRouter initialEntries={['/me']}>
            <Routes>
              <Route path="/me" element={<ProfilePage />} />
            </Routes>
          </MemoryRouter>
        </PrimoThemeProvider>
      </LocaleProvider>,
    );
    expect(screen.getByTestId('me-root')).toHaveAttribute('data-chrome-theme', 'speels');
  });

  it('/me shows venue emblem or neutral monogram, raises active card on ⋯ menu, omits delete, and requires confirm before Zet offline', async () => {
    render(
      <LocaleProvider initialLocale="nl-BE">
        <PrimoThemeProvider>
          <MemoryRouter initialEntries={['/me']}>
            <Routes>
              <Route path="/me" element={<ProfilePage />} />
            </Routes>
          </MemoryRouter>
        </PrimoThemeProvider>
      </LocaleProvider>,
    );

    // Moromăt has logo_url -> emblem; Mericho has null -> neutral monogram "M"
    expect(screen.getByTestId('venue-emblem')).toBeInTheDocument();
    expect(screen.getByTestId('venue-monogram')).toHaveTextContent('M');

    const moreButtons = screen.getAllByTestId('me-venue-more-btn');
    fireEvent.click(moreButtons[0]!);

    const cards = screen.getAllByTestId('me-venue-card');
    expect(cards[0]!.className).toContain('is-raised');
    expect(cards[1]!.className).not.toContain('is-raised');

    const menu = screen.getByTestId('me-venue-menu');
    expect(menu).toHaveTextContent('Zet offline');
    expect(menu).toHaveTextContent('Primo-code delen');
    // P23 feature must NOT be present in P21
    expect(menu.textContent).not.toMatch(/verwijderen|delete/i);

    // Clicking "Zet offline" opens confirmation step first — does NOT call RPC yet
    fireEvent.click(screen.getByTestId('me-venue-toggle-status'));
    expect(rpcMock).not.toHaveBeenCalledWith('set_venue_status', expect.anything());

    const confirmDialog = screen.getByTestId('me-venue-offline-confirm');
    expect(confirmDialog).toHaveTextContent(
      'Zaak offline zetten? Klanten zien je zaak niet meer tot je ze weer online zet.',
    );

    // Confirming calls set_venue_status
    fireEvent.click(screen.getByTestId('me-venue-offline-confirm-yes'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('set_venue_status', {
        p_venue_id: 'v-1',
        p_status: 'draft',
        p_hours_unknown_ok: false,
      });
    });
  });
});
