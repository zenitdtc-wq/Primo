import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LookProvider } from '@/components/looks/LookProvider';
import { StudioHostPanel } from '@/components/studio/StudioHostPanel';
import { SpotlightReel } from '@/components/hub/SpotlightReel';
import { HostAboutCard } from '@/components/hub/HostAboutCard';
import { DEFAULT_HOST_AVATAR_CONFIG, type VenueHostProfile } from '@/lib/hostProfile';
import type { FilteredPhotoCandidateSet, PhotoFilterChoice } from '@/lib/photoFilterPipeline';

const rpcMock = vi.fn().mockResolvedValue({ data: { venue_id: 'v1' }, error: null });
const uploadMock = vi.fn().mockResolvedValue({ error: null });
let uploadCounter = 0;

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => uploadMock(...args),
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://example.test/storage/v1/object/public/venue-media/${path}` },
        }),
      }),
    },
  },
}));

const FAKE_BLOB = new Blob(['webp-data'], { type: 'image/webp' });
const FAKE_GRID_BLOB = new Blob(['grid-webp-data'], { type: 'image/webp' });

function makeFakeCandidates(): FilteredPhotoCandidateSet {
  const urls: Record<PhotoFilterChoice, string> = {
    plain: 'data:image/webp;base64,PLAIN',
    cartoon: 'data:image/webp;base64,CARTOON',
    popart_0: 'data:image/webp;base64,POP0',
    popart_1: 'data:image/webp;base64,POP1',
    popart_2: 'data:image/webp;base64,POP2',
    popart_3: 'data:image/webp;base64,POP3',
  };
  return {
    width: 400,
    height: 400,
    personDetected: true,
    personRatio: 0.42,
    originalDataUrl: urls.plain,
    originalBlob: FAKE_BLOB,
    cartoonDataUrl: urls.cartoon,
    cartoonBlob: FAKE_BLOB,
    popArtVariants: [
      {
        choice: 'popart_0',
        palette: {
          id: 'look',
          labelKey: 'photo.popartVariant.look',
          bg: [255, 182, 39],
          bgDot: [224, 72, 38],
          tones: [
            [22, 24, 52],
            [214, 64, 34],
            [255, 168, 52],
            [255, 244, 206],
          ],
          midDot: [232, 51, 109],
          ink: [16, 20, 42],
        },
        dataUrl: urls.popart_0,
        blob: FAKE_BLOB,
      },
      {
        choice: 'popart_1',
        palette: {
          id: 'contrast1',
          labelKey: 'photo.popartVariant.contrast1',
          bg: [0, 194, 209],
          bgDot: [255, 230, 0],
          tones: [
            [20, 18, 56],
            [232, 38, 122],
            [255, 178, 132],
            [255, 249, 214],
          ],
          midDot: [255, 46, 126],
          ink: [16, 20, 42],
        },
        dataUrl: urls.popart_1,
        blob: FAKE_BLOB,
      },
      {
        choice: 'popart_2',
        palette: {
          id: 'contrast2',
          labelKey: 'photo.popartVariant.contrast2',
          bg: [255, 82, 119],
          bgDot: [255, 224, 66],
          tones: [
            [18, 22, 64],
            [45, 92, 255],
            [255, 205, 56],
            [255, 248, 236],
          ],
          midDot: [45, 92, 255],
          ink: [16, 20, 42],
        },
        dataUrl: urls.popart_2,
        blob: FAKE_BLOB,
      },
      {
        choice: 'popart_3',
        palette: {
          id: 'contrast3',
          labelKey: 'photo.popartVariant.contrast3',
          bg: [132, 60, 246],
          bgDot: [158, 240, 26],
          tones: [
            [16, 18, 42],
            [0, 168, 150],
            [255, 159, 67],
            [254, 246, 212],
          ],
          midDot: [158, 240, 26],
          ink: [16, 20, 42],
        },
        dataUrl: urls.popart_3,
        blob: FAKE_BLOB,
      },
    ],
    getBlobForChoice: () => FAKE_BLOB,
    getDataUrlForChoice: (c) => urls[c],
    buildPopArtGridBlob: async () => FAKE_GRID_BLOB,
  };
}

vi.mock('@/lib/photoFilterPipeline', () => ({
  buildFilteredPhotoCandidates: vi.fn(async () => makeFakeCandidates()),
}));

function wrap(ui: React.ReactNode) {
  return (
    <IntlProvider locale="nl-BE" messages={MESSAGES['nl-BE']}>
      <LookProvider lookSlug="cartoon" scheme="mango" loadFonts={false}>
        {ui}
      </LookProvider>
    </IntlProvider>
  );
}

describe('P07d — Photo filters, mandatory own-photo check, Pop Art 4-vak & Reel photos', () => {
  it('enforces own-photo checkbox, previews Geen / Cartoon A+ / 4 Pop Art variants, and uploads chosen avatar + optional 4-vak only on save', async () => {
    rpcMock.mockClear();
    uploadMock.mockClear();
    uploadCounter += 1;

    render(
      wrap(
        <StudioHostPanel
          venueId={`00000000-0000-4000-8000-00000000000${uploadCounter}`}
          venueName="Café De Kroon"
          host={null}
          isOwner
          onSaved={vi.fn()}
        />,
      ),
    );

    // Switch to Pop Art mode (4 modes visible)
    expect(screen.getByTestId('host-avatar-mode-svg')).toBeInTheDocument();
    expect(screen.getByTestId('host-avatar-mode-photo-popart')).toBeInTheDocument();
    expect(screen.getByTestId('host-avatar-mode-photo-cartoon')).toBeInTheDocument();
    expect(screen.getByTestId('host-avatar-mode-photo-plain')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('host-avatar-mode-photo-popart'));

    // Pick a photo -> previews generated locally, ZERO storage uploads yet
    const input = screen.getByTestId('host-photo-input') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'portrait.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByTestId('photo-filter-popart')).toBeInTheDocument();
    });
    expect(screen.getByTestId('photo-filter-none')).toBeInTheDocument();
    expect(screen.getByTestId('photo-filter-cartoon')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-variant-0')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-variant-3')).toBeInTheDocument();
    expect(uploadMock).not.toHaveBeenCalled();

    // Tap variant 2 & enable 4-vak on Over ons
    fireEvent.click(screen.getByTestId('photo-popart-variant-2'));
    fireEvent.click(screen.getByTestId('host-photo-popart-grid-toggle'));

    // Try saving WITHOUT ticking own-photo checkbox -> blocked!
    fireEvent.click(screen.getByTestId('story-save'));
    expect(rpcMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();

    // Tick mandatory own-photo checkbox and save -> uploads avatar + 4-vak grid & calls save_venue_host
    fireEvent.click(screen.getByTestId('photo-own-confirm'));
    fireEvent.click(screen.getByTestId('story-save'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_venue_host',
        expect.objectContaining({
          p_avatar_mode: 'photo_popart',
          p_show_popart_grid: true,
        }),
      );
    });
    expect(uploadMock).toHaveBeenCalledTimes(2);
  });

  it('renders SpotlightReel with photo slide when imageUrl is present and colorful Look slide when absent', () => {
    render(
      wrap(
        <SpotlightReel
          venueName="Café De Kroon"
          slides={[
            {
              id: 'slide-photo',
              title: 'Nieuwe primeur',
              caption: 'Met eigen foto',
              badge: 'PRIMEUR',
              imageUrl: 'https://example.test/venue-media/v1/post-primeur.webp',
              icon: 'star',
            },
            {
              id: 'slide-color',
              title: 'Kleurrijke slide',
              caption: 'Zonder foto blijft het kleurrijk',
              badge: 'ACTIE',
              imageUrl: null,
              icon: 'tag',
            },
          ]}
        />,
      ),
    );

    const photos = screen.getAllByTestId('reel-slide-photo');
    expect(photos).toHaveLength(1);
    expect(photos[0]).toHaveAttribute(
      'src',
      'https://example.test/venue-media/v1/post-primeur.webp',
    );
    expect(screen.getByText('Kleurrijke slide')).toBeInTheDocument();
  });

  it('renders Pop Art 4-vak on Over ons HostAboutCard when enabled', () => {
    const hostWithGrid: VenueHostProfile = {
      name: 'Rita',
      role: 'de bazin',
      since: 'Sinds 1987',
      hello: 'Welkom!',
      pick: '',
      pick_why: '',
      why: 'Al generaties achter de toog.',
      note: '',
      facts: [],
      avatar_mode: 'photo_popart',
      avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG },
      avatar_url: 'https://example.test/venue-media/v1/host-avatar.webp',
      avatar_popart_grid_url: 'https://example.test/venue-media/v1/host-popart-grid.webp',
      show_popart_grid: true,
      published: true,
    };

    render(wrap(<HostAboutCard host={hostWithGrid} venueName="Café De Kroon" />));
    const grid = screen.getByTestId('host-popart-grid');
    expect(grid.querySelector('img')).toHaveAttribute(
      'src',
      'https://example.test/venue-media/v1/host-popart-grid.webp',
    );
  });
});
