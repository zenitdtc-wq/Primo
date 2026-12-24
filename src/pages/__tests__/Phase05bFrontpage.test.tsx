import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { getLocalSeedCategories } from '@/lib/categories';

const { rpcMock, fromMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  turnstileSiteKey: '1x00000000000000000000BB',
  supabase: {
    rpc: rpcMock,
    from: fromMock,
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
import { renderLandingHtml } from '@/entry-prerender';
import { InstallHelpPage } from '@/pages/InstallHelpPage';
import { ResponsiveImage } from '@/components/ResponsiveImage';
import { FocalPointPicker } from '@/components/studio/FocalPointPicker';
import { buildResponsiveImageSrcSet } from '@/lib/imageResize';
import { shouldSkipIntro } from '@/components/landing/OnePigeonIntro';

const SEED_CATEGORIES = getLocalSeedCategories();

function setupSupabaseMocks() {
  rpcMock.mockImplementation((fnName: string, args?: Record<string, unknown>) => {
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
    if (fnName === 'get_demo_hero_preview') {
      if (args?.p_slug === 'cafe-de-linde') {
        return Promise.resolve({
          data: {
            slug: 'cafe-de-linde',
            name: 'Café De Linde',
            business_type: 'horeca',
            category_slug: 'cafe',
            your_venue_nl: 'Jouw café',
            your_venue_en: 'Your café',
            accent_color: '#E07A5F',
          },
          error: null,
        });
      }
      return Promise.resolve({ data: null, error: null });
    }
    if (fnName === 'request_demo') {
      return Promise.resolve({
        data: { id: 'prospect-1', status: 'te_bezoeken', created_at: '2026-12-09T12:00:00Z' },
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

function renderWithRouter(ui: React.ReactNode, path = '/', locale: 'nl-BE' | 'en' = 'nl-BE') {
  return render(
    <LocaleProvider initialLocale={locale}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </LocaleProvider>,
  );
}

describe('Phase 05b — Front page, Install Help, Friendly Names & Focal Point', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    setupSupabaseMocks();
  });

  it('renders front page sections, Ontdek Primo 2x9 flip deck, legal footer, demo Voorbeeld badge, and no generic install button', async () => {
    renderWithRouter(<LandingPage />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Hét platform waar klanten en ondernemers elkaar op het juiste moment ontdekken',
    );
    expect(screen.getByTestId('landing-hero-card')).toHaveTextContent('Jouw bakkerij · nu');

    // Hero CTAs: primary -> Ontdek je buurt (#zoek), secondary -> Voor ondernemers (#zaken)
    const heroActions = document.querySelector('.primo-lp-hero-actions');
    const heroLinks = heroActions ? Array.from(heroActions.querySelectorAll('a')) : [];
    expect(heroLinks).toHaveLength(2);
    expect(heroLinks[0]).toHaveTextContent('Ontdek je buurt');
    expect(heroLinks[0]).toHaveAttribute('href', '#zoek');
    expect(heroLinks[0]?.className).toContain('primo-lp-btn--dark');
    expect(heroLinks[1]).toHaveTextContent('Voor ondernemers');
    expect(heroLinks[1]).toHaveAttribute('href', '#zaken');
    expect(heroLinks[1]?.className).toContain('primo-lp-btn--outline');

    // New "Voor klanten" (#klanten) section directly under hero with 4 cards + closing line
    const klanten = screen.getByTestId('landing-customers-section');
    expect(klanten).toHaveAttribute('id', 'klanten');
    expect(klanten).toHaveTextContent('Voor klanten');
    expect(screen.getByTestId('landing-customer-card-1')).toHaveTextContent('Ontdek lokaal');
    expect(screen.getByTestId('landing-customer-card-2')).toHaveTextContent('Als eerste weten');
    expect(screen.getByTestId('landing-customer-card-3')).toHaveTextContent('Reserveren & bestellen');
    expect(screen.getByTestId('landing-customer-card-4')).toHaveTextContent('Sparen bij je vaste zaken');
    expect(screen.getByTestId('landing-customers-closing')).toHaveTextContent(
      'Geen app downloaden — werkt meteen in je browser.',
    );

    // #zaken section title & intro
    const zakenSection = document.getElementById('zaken');
    expect(zakenSection?.querySelector('h2')).toHaveTextContent('Jouw zaak, jouw eigen app.');
    expect(screen.getByTestId('landing-venues-intro')).toHaveTextContent(
      'Je vaste klanten scannen één QR-code en worden stamgast.',
    );

    // P21b: <picture> with WebP source + JPG fallback, 1200x904, eager + async (no fetchPriority), i18n alt
    const picture = screen.getByTestId('landing-hero-picture');
    expect(picture.tagName).toBe('PICTURE');
    const source = picture.querySelector('source');
    expect(source).not.toBeNull();
    expect(source?.getAttribute('srcset')).toBe('/achtergrond/straat-pin.webp');
    expect(source?.getAttribute('type')).toBe('image/webp');
    const heroImg = screen.getByTestId('landing-hero-img');
    expect(heroImg.getAttribute('src')).toBe('/achtergrond/straat-pin.jpg');
    expect(heroImg.getAttribute('width')).toBe('1200');
    expect(heroImg.getAttribute('height')).toBe('904');
    expect(heroImg.getAttribute('loading')).toBe('eager');
    expect(heroImg.getAttribute('decoding')).toBe('async');
    expect(heroImg.getAttribute('fetchpriority')).toBeNull();
    expect(heroImg.getAttribute('alt')).toBe(
      'Vier lokale zaken in een rij, met een Primo-pin boven het café',
    );

    // Demo venue card always carries "Voorbeeld" label (§0 rule)
    const demoCard = await screen.findByTestId('landing-venue-card-cafe-de-linde');
    expect(demoCard).toHaveTextContent('Voorbeeld');

    // Ontdek Primo deck: 9 cards + flip tracking + toggle to dreamer deck
    expect(screen.getByTestId('deck-seen-count')).toHaveTextContent('0 van 9 ontdekt');
    const card1 = screen.getByTestId('deck-card-1');
    expect(card1).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(card1);
    expect(card1).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('deck-seen-count')).toHaveTextContent('1 van 9 ontdekt');

    fireEvent.click(screen.getByTestId('deck-flip-all'));
    expect(screen.getByTestId('deck-seen-count')).toHaveTextContent('9 van 9 ontdekt');

    fireEvent.click(screen.getByTestId('deck-toggle-dream'));
    expect(screen.getByTestId('deck-toggle-dream')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('deck-card-1')).toHaveTextContent('Kan ik al beginnen zonder ondernemingsnummer?');

    // Plans from §7.9
    expect(screen.getByText(/30 dagen gratis proef/i)).toBeInTheDocument();

    // Footer legal details & install help link (no generic install button on /)
    const footer = screen.getByTestId('landing-footer');
    expect(footer).toHaveTextContent('Primo is een handelsnaam van OnePigeon');
    expect(footer).toHaveTextContent('Harmoniestraat 42, 2300 Turnhout');
    expect(footer).toHaveTextContent('BE 1038.239.894');
    expect(footer).toHaveTextContent('0483 46 56 70');
    expect(screen.getByTestId('landing-install-help-link')).toHaveAttribute('href', '/gsm');
    expect(screen.queryByRole('button', { name: /Zet Primo op je beginscherm/i })).toBeNull();
  });

  it('resolves ?demo={slug} via get_demo_hero_preview RPC and falls back silently for unknown slug (§11.2.1)', async () => {
    const { unmount } = renderWithRouter(<LandingPage />, '/?demo=cafe-de-linde');
    await waitFor(() => {
      expect(screen.getByTestId('landing-hero-card')).toHaveTextContent('Café De Linde · nu');
    });
    expect(rpcMock).toHaveBeenCalledWith('get_demo_hero_preview', { p_slug: 'cafe-de-linde' });
    expect(screen.getByTestId('landing-hero-card').textContent).not.toMatch(/\[[A-Z_]+\]/);
    unmount();

    renderWithRouter(<LandingPage />, '/?demo=does-not-exist-999');
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('get_demo_hero_preview', { p_slug: 'does-not-exist-999' });
      expect(screen.getByTestId('landing-hero-card')).toHaveTextContent('Jouw bakkerij · nu');
    });
  });

  it('submits "Vraag een demo" form via request_demo RPC and validates invalid contact input', async () => {
    renderWithRouter(<LandingPage />);

    fireEvent.change(screen.getByTestId('demo-name'), { target: { value: 'Lotte' } });
    fireEvent.change(screen.getByTestId('demo-venue'), { target: { value: 'Bloemen Lotte' } });
    fireEvent.change(screen.getByTestId('demo-contact'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByTestId('demo-submit'));

    expect(await screen.findByRole('alert')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('demo-contact'), { target: { value: '0483 12 34 56' } });
    fireEvent.click(screen.getByTestId('demo-submit'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'request_demo',
        expect.objectContaining({
          p_contact_name: 'Lotte',
          p_venue_name: 'Bloemen Lotte',
          p_contact: '0483 12 34 56',
        }),
      );
    });
    expect(await screen.findByTestId('demo-thanks')).toBeInTheDocument();
  });

  it('skips OnePigeon intro on prefers-reduced-motion, Save-Data, or sessionStorage.primoIntroSeen', () => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    expect(shouldSkipIntro()).toBe(true);

    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
    window.sessionStorage.setItem('primoIntroSeen', '1');
    expect(shouldSkipIntro()).toBe(true);

    window.sessionStorage.clear();
    expect(shouldSkipIntro()).toBe(false);
  });

  it('renders /gsm install help page with both iPhone Safari and Android Chrome steps', () => {
    renderWithRouter(<InstallHelpPage />, '/gsm');
    expect(screen.getByTestId('install-help-page')).toBeInTheDocument();
    expect(screen.getByTestId('install-help-iphone')).toHaveTextContent('iPhone (Safari)');
    expect(screen.getByTestId('install-help-android')).toHaveTextContent('Android (Chrome)');
  });

  it('ResponsiveImage sets object-position, 3-width srcset/sizes, and object-fit contain for logos', () => {
    const built = buildResponsiveImageSrcSet('https://cdn.example.org/v1/cover-123-1600.webp');
    expect(built.src).toBe('https://cdn.example.org/v1/cover-123-960.webp');
    expect(built.srcSet).toContain('480w');
    expect(built.srcSet).toContain('960w');
    expect(built.srcSet).toContain('1600w');

    const { rerender } = render(
      <ResponsiveImage
        src="https://cdn.example.org/v1/cover-123-1600.webp"
        alt="Cover"
        slot="cover"
        focalX={0.2}
        focalY={0.8}
        testId="img-cover"
      />,
    );
    const img = screen.getByTestId('img-cover');
    expect(img).toHaveStyle({ objectFit: 'cover', objectPosition: '20% 80%' });
    expect(img.getAttribute('srcset')).toContain('1600w');
    expect(img.getAttribute('sizes')).toContain('1024px');

    rerender(
      <ResponsiveImage
        src="https://cdn.example.org/v1/logo.png"
        alt="Logo"
        slot="logo"
        testId="img-logo"
      />,
    );
    expect(screen.getByTestId('img-logo')).toHaveStyle({ objectFit: 'contain' });
  });

  it('FocalPointPicker updates focal coordinates on click and keyboard arrows', () => {
    const onChange = vi.fn();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <FocalPointPicker
          imageUrl="/media/painting.webp"
          focalX={0.5}
          focalY={0.5}
          onChange={onChange}
          testId="test-focal"
        />
      </LocaleProvider>,
    );

    const picker = screen.getByTestId('test-focal');
    vi.spyOn(picker, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.click(picker, { clientX: 40, clientY: 80 });
    expect(onChange).toHaveBeenCalledWith(0.2, 0.8);

    fireEvent.keyDown(picker, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(0.55, 0.5);
  });

  it('P21b: renders English i18n copy & alt on hero <picture> and keeps new landing copy + <picture> in prerendered HTML', () => {
    renderWithRouter(<LandingPage />, '/', 'en');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'The platform where customers and local businesses discover each other at the right moment',
    );
    expect(screen.getByTestId('landing-customers-section')).toHaveTextContent('For customers');
    expect(screen.getByTestId('landing-customer-card-1')).toHaveTextContent('Discover locally');
    expect(screen.getByTestId('landing-customers-closing')).toHaveTextContent(
      'No app to download — works straight in your browser.',
    );
    expect(document.getElementById('zaken')?.querySelector('h2')).toHaveTextContent(
      'Your business, your own app.',
    );
    const enImg = screen.getByTestId('landing-hero-img');
    expect(enImg.getAttribute('alt')).toBe(
      'Four local shops in a row, with a Primo pin above the café',
    );
    expect(enImg.getAttribute('fetchpriority')).toBeNull();

    const ssrHtml = renderLandingHtml();
    expect(ssrHtml).toContain(
      'Hét platform waar klanten en ondernemers elkaar op het juiste moment ontdekken',
    );
    expect(ssrHtml).toContain('id="klanten"');
    expect(ssrHtml).toContain('Voor klanten');
    expect(ssrHtml).toContain('Ontdek lokaal');
    expect(ssrHtml).toContain('Als eerste weten');
    expect(ssrHtml).toContain('Reserveren &amp; bestellen');
    expect(ssrHtml).toContain('Sparen bij je vaste zaken');
    expect(ssrHtml).toContain('Geen app downloaden — werkt meteen in je browser.');
    expect(ssrHtml).toContain('Jouw zaak, jouw eigen app.');
    expect(ssrHtml).toContain('<picture');
    expect(ssrHtml.toLowerCase()).toContain('srcset="/achtergrond/straat-pin.webp"');
    expect(ssrHtml).toContain('type="image/webp"');
    expect(ssrHtml).toContain('src="/achtergrond/straat-pin.jpg"');
    expect(ssrHtml).toContain('width="1200"');
    expect(ssrHtml).toContain('height="904"');
    expect(ssrHtml).toContain('loading="eager"');
    expect(ssrHtml).toContain('decoding="async"');
    expect(ssrHtml).not.toContain('fetchpriority=');
    expect(ssrHtml).toContain(
      'alt="Vier lokale zaken in een rij, met een Primo-pin boven het café"',
    );
  });
});
