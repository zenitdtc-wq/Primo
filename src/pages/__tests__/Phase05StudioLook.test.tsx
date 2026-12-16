import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    from: (...args: unknown[]) => fromMock(...args),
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
    user: { id: 'owner-1', email: 'owner@example.test' },
    profile: { id: 'owner-1', display_name: 'Rita', locale: 'nl-BE' },
    loading: false,
    aal: 'aal2',
    refreshAuth: vi.fn(),
    signOut: vi.fn(),
  }),
}));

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

describe('Phase 05 Step D — Studio Kies je Look & W20 wiring', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    rpcMock.mockResolvedValue({ data: { ok: true }, error: null });
  });

  function setupStudioVenue(overrides: Record<string, unknown> = {}) {
    fromMock.mockImplementation((table: string) => {
      switch (table) {
        case 'venues':
          return makeQueryChain({
            data: {
              id: 'venue-cafe-1',
              name: 'Café De Linde',
              slug: 'cafe-de-linde',
              business_type: 'horeca',
              look_slug: 'bistro',
              accent_color: '#E07A5F',
              tagline: 'Koffie en lunch.',
              tone: 'normal',
              plan: 'basis',
              ...overrides,
            },
            error: null,
          });
        case 'venue_staff':
          return makeQueryChain({
            data: {
              venue_id: 'venue-cafe-1',
              user_id: 'owner-1',
              role: 'owner',
              display_name: 'Rita',
              active: true,
            },
            error: null,
          });
        case 'products':
          return makeQueryChain({
            data: [
              {
                id: 'p-1',
                venue_id: 'venue-cafe-1',
                name: 'Cappuccino',
                description: 'Vers gezet',
                image_url: null,
                category: 'Koffie',
                base_price_cents: 340,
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
  }

  it('W20: owner opens PRIMO menu -> menu-item-skin -> clicks scheme-lagune -> calls save_look RPC', async () => {
    setupStudioVenue();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    const primoBtn = await screen.findByTestId('primo-button');
    fireEvent.click(primoBtn);

    // Owner PRIMO menu has quick Look chips (§14.1b, all 10 demo Looks) and menu-item-skin (W20)
    expect(screen.getByTestId('owner-look-chips')).toBeInTheDocument();
    expect(screen.getByTestId('look-chip-cartoon')).toBeInTheDocument();
    expect(screen.getByTestId('look-chip-couture')).toBeInTheDocument();
    expect(screen.getByTestId('look-chip-matcha')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menu-item-skin'));

    const drawer = await screen.findByTestId('detail');
    expect(drawer).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('scheme-lagune'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_look',
        expect.objectContaining({
          p_venue_id: 'venue-cafe-1',
          p_scheme: 'lagune',
          p_mode: 'publish',
        }),
      );
    });
  });

  it('supports gallery selection, live preview with venue content, custom accent validation, draft & publish', async () => {
    setupStudioVenue();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    fireEvent.click(await screen.findByTestId('studio-tab-looks'));

    // Live preview renders the venue's own name and product
    expect(screen.getByTestId('studio-look-live-preview')).toHaveTextContent('Café De Linde');
    expect(screen.getByTestId('studio-look-live-preview')).toHaveTextContent('Cappuccino');

    // Invalid custom hex disables publish and displays contrast warning
    fireEvent.change(screen.getByTestId('look-accent-custom'), { target: { value: 'invalid' } });
    expect(screen.getByTestId('look-publish')).toBeDisabled();
    expect(screen.getByTestId('look-contrast-status')).toHaveTextContent(/niet goed leesbaar/i);

    // Switch to premium Look Couture -> shows premium settings & saves draft then publishes
    expect(screen.getByTestId('look-card-cartoon')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('look-card-couture'));
    expect(screen.getByTestId('look-bg-foto')).toBeInTheDocument();
    expect(screen.getByTestId('look-edge-spin')).toBeInTheDocument();
    expect(screen.getByTestId('look-glare-calm')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('look-save-draft'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_look',
        expect.objectContaining({
          p_venue_id: 'venue-cafe-1',
          p_look_slug: 'couture',
          p_mode: 'draft',
        }),
      );
    });

    fireEvent.click(screen.getByTestId('look-publish'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_look',
        expect.objectContaining({
          p_venue_id: 'venue-cafe-1',
          p_look_slug: 'couture',
          p_mode: 'publish',
        }),
      );
    });
  });

  it('locks sober venues to Sereen and Atelier only (§14.3)', async () => {
    setupStudioVenue({ tone: 'sober', look_slug: 'sereen', accent_color: '#4A6274' });
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/cafe-de-linde']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    fireEvent.click(await screen.findByTestId('studio-tab-looks'));
    expect(screen.getByTestId('look-sober-notice')).toBeInTheDocument();
    expect(screen.getByTestId('look-card-sereen')).not.toBeDisabled();
    expect(screen.getByTestId('look-card-atelier')).not.toBeDisabled();
    expect(screen.getByTestId('look-card-bistro')).toBeDisabled();
    expect(screen.getByTestId('look-card-rosso')).toBeDisabled();
  });
});
