import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';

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
        getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.example.test/venue-media/v-1/${p}` } }),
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

function setupMocks(opts?: {
  posts?: Array<Record<string, unknown>>;
  isStaff?: boolean;
  tone?: 'normal' | 'sober';
}) {
  const futureEnd = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const futureStart = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const posts = opts?.posts ?? [
    {
      id: 'live-1',
      type: 'live',
      title: 'Vers uit de oven',
      body: '',
      image_url: null,
      starts_at: new Date().toISOString(),
      ends_at: futureEnd,
      stopped_at: null,
      valid_until: futureEnd,
      links: [],
      is_sample: false,
      created_at: new Date().toISOString(),
    },
    {
      id: 'spot-1',
      type: 'spotlight',
      title: 'DJ Ruben',
      body: 'Soul en funk op vinyl in de zaal.',
      image_url: null,
      starts_at: futureStart,
      ends_at: futureEnd,
      stopped_at: null,
      valid_until: futureEnd,
      links: [
        { platform: 'youtube', url: 'https://www.youtube.com/watch?v=abc123' },
        { platform: 'spotify', url: 'https://open.spotify.com/artist/123' },
      ],
      is_sample: false,
      created_at: new Date().toISOString(),
    },
  ];

  rpcMock.mockImplementation((fn: string) => {
    if (fn === 'get_spotlight_attendance_summary') {
      return Promise.resolve({ data: { post_id: 'spot-1', count: 4, user_going: false }, error: null });
    }
    if (fn === 'toggle_spotlight_attendance') {
      return Promise.resolve({ data: { post_id: 'spot-1', going: true, count: 5 }, error: null });
    }
    if (fn === 'list_spotlight_attendees') {
      return Promise.resolve({
        data: {
          post_id: 'spot-1',
          count: 1,
          attendees: [{ user_id: 'c-1', display_name: 'Lotte', created_at: new Date().toISOString() }],
        },
        error: null,
      });
    }
    if (fn === 'get_venue_bookings_with_meta') {
      return Promise.resolve({ data: [], error: null });
    }
    return Promise.resolve({ data: { ok: true }, error: null });
  });

  fromMock.mockImplementation((table: string) => {
    switch (table) {
      case 'venues':
        return makeQueryChain({
          data: {
            id: 'v-1',
            name: 'Café De Linde',
            slug: 'de-linde',
            business_type: 'horeca',
            look_slug: 'cartoon',
            accent_color: '#FFCB21',
            tagline: 'Gezellig café in Turnhout.',
            tone: opts?.tone ?? 'normal',
            plan: 'pro',
            primo_code: '7K4Q2M',
            status: 'published',
            is_demo: false,
            show_address: true,
            address: 'Grote Markt 12',
            postcode: '2300',
            city: 'Turnhout',
            created_at: new Date().toISOString(),
          },
          error: null,
        });
      case 'venue_staff':
        return makeQueryChain({
          data:
            opts?.isStaff !== false
              ? { venue_id: 'v-1', user_id: 'owner-1', role: 'owner', display_name: 'Rita', active: true }
              : null,
          error: null,
        });
      case 'posts':
        return makeQueryChain({ data: posts, error: null });
      case 'post_stats':
        return makeQueryChain({
          data: [
            { post_id: 'spot-1', recipients: 12, push_sent: 8, opened: 3, viewed: 20 },
            { post_id: 'live-1', recipients: 12, push_sent: 7, opened: 2, viewed: 14 },
          ],
          error: null,
        });
      case 'venue_live':
        return makeQueryChain({ data: { crowd_level: 1, bubble: '' }, error: null });
      default:
        return makeQueryChain({ data: [], error: null });
    }
  });
}

describe('P07e-lite UI — Spotlight & Live moment', () => {
  beforeEach(() => {
    currentUser = { id: 'owner-1', email: 'owner@example.test' };
    rpcMock.mockReset();
    fromMock.mockReset();
    window.sessionStorage.clear();
  });

  it('/zaak unhides Spotlight & Live moment tiles and opens sticky-footer drawers', async () => {
    setupMocks({ posts: [] });
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/zaak/de-linde?zaak=v2']}>
          <Routes>
            <Route path="/zaak/:slug" element={<OwnerAppPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('owner-quick-spot')).toBeInTheDocument();
      expect(screen.getByTestId('owner-quick-live')).toBeInTheDocument();
    });

    // Open Live moment drawer -> 4 templates + 4 duration pills + sticky submit footer
    fireEvent.click(screen.getByTestId('owner-quick-live'));
    expect(screen.getByTestId('detail-footer')).toBeInTheDocument();
    expect(screen.getByTestId('live-template-happy-hour')).toBeInTheDocument();
    expect(screen.getByTestId('live-template-last-spots')).toBeInTheDocument();
    expect(screen.getByTestId('live-template-fresh-oven')).toBeInTheDocument();
    expect(screen.getByTestId('live-template-dj-starts')).toBeInTheDocument();
    expect(screen.getByTestId('live-duration-30')).toBeInTheDocument();
    expect(screen.getByTestId('live-duration-60')).toBeInTheDocument();
    expect(screen.getByTestId('live-duration-120')).toBeInTheDocument();
    expect(screen.getByTestId('live-duration-240')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('live-template-fresh-oven'));
    fireEvent.click(screen.getByTestId('live-duration-30'));
    fireEvent.click(screen.getByTestId('live-send'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('start_live_moment', {
        p_venue_id: 'v-1',
        p_text: 'Vers uit de oven',
        p_duration_minutes: 30,
        p_image_url: null,
      });
    });

    // Open Spotlight drawer -> sticky submit footer present
    fireEvent.click(screen.getByTestId('detail-close'));
    fireEvent.click(screen.getByTestId('owner-quick-spot'));
    expect(screen.getByTestId('detail-footer')).toBeInTheDocument();
    expect(screen.getByTestId('spot-name')).toBeInTheDocument();
    expect(screen.getByTestId('spot-save')).toBeInTheDocument();
  });

  it('Studio Nieuws & acties renders both Spotlight and Live moment panels with attendees & reach', async () => {
    setupMocks();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/studio/de-linde?tab=posts']}>
          <Routes>
            <Route path="/studio/:slug" element={<StudioPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('owner-spotlight-panel')).toBeInTheDocument();
      expect(screen.getByTestId('owner-live-panel')).toBeInTheDocument();
      expect(screen.getByTestId('studio-posts-panel')).toBeInTheDocument();
    });

    // Attendees visible to venue member
    fireEvent.click(screen.getByTestId('spot-attendees-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('spot-attendees-list')).toHaveTextContent('Lotte');
    });
  });

  it('Customer venue page renders Live banner with countdown, Spotlight hero card with plain link buttons (0 iframes), reel slides, and Ik kom! toggle', async () => {
    setupMocks({ isStaff: false });
    const { container } = render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/de-linde']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('hub-live-banner')).toBeInTheDocument();
      expect(screen.getByTestId('hub-live-countdown')).toBeInTheDocument();
      expect(screen.getByTestId('hub-spotlight-hero')).toBeInTheDocument();
    });

    // Plain link buttons, strictly zero embeds/iframes
    expect(container.querySelectorAll('iframe')).toHaveLength(0);
    const links = screen.getAllByTestId('spotlight-artist-link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');

    // Reel includes both Live moment and Spotlight
    const reelTitles = screen.getAllByTestId('reel-slide-title').map((n) => n.textContent);
    expect(reelTitles).toContain('Vers uit de oven');
    expect(reelTitles).toContain('DJ Ruben');

    // "Ik kom!" public count & toggle
    await waitFor(() => {
      expect(screen.getByTestId('spotlight-going-count')).toHaveTextContent('4');
    });
    fireEvent.click(screen.getByTestId('spotlight-going-btn'));
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('toggle_spotlight_attendance', { p_post_id: 'spot-1' });
      expect(screen.getByTestId('spotlight-going-count')).toHaveTextContent('5');
    });
  });

  it('hides expired Spotlight and expired Live moment on the customer page', async () => {
    const pastEnd = new Date(Date.now() - 60_000).toISOString();
    const pastStart = new Date(Date.now() - 120_000).toISOString();
    setupMocks({
      isStaff: false,
      posts: [
        {
          id: 'live-old',
          type: 'live',
          title: 'Oude live',
          body: '',
          starts_at: pastStart,
          ends_at: pastEnd,
          stopped_at: null,
          valid_until: pastEnd,
          links: [],
          is_sample: false,
          created_at: pastStart,
        },
        {
          id: 'spot-old',
          type: 'spotlight',
          title: 'Oude DJ',
          body: '',
          starts_at: pastStart,
          ends_at: pastEnd,
          stopped_at: null,
          valid_until: pastEnd,
          links: [],
          is_sample: false,
          created_at: pastStart,
        },
      ],
    });

    render(
      <LocaleProvider initialLocale="nl-BE">
        <MemoryRouter initialEntries={['/v/de-linde']}>
          <Routes>
            <Route path="/v/:slug" element={<VenueHubPage />} />
          </Routes>
        </MemoryRouter>
      </LocaleProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('hub-root')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('hub-live-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('hub-spotlight-hero')).not.toBeInTheDocument();
  });
});
