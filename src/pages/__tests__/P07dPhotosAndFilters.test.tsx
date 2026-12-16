import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LookProvider } from '@/components/looks/LookProvider';
import { StudioHostPanel } from '@/components/studio/StudioHostPanel';
import { SpotlightReel } from '@/components/hub/SpotlightReel';
import { HostAboutCard } from '@/components/hub/HostAboutCard';
import { DEFAULT_HOST_AVATAR_CONFIG, type VenueHostProfile } from '@/lib/hostProfile';
import { derivePopArtStylePalettes } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet, PopArtVariantPreview } from '@/lib/photoFilterPipeline';
import {
  clearAllPhotoFilterSessions,
  makePopArtChoice,
  parsePopArtChoice,
  type PhotoFilterChoice,
  type PopArtStyleId,
  type PopArtVariantIndex,
} from '@/lib/photoFilterSession';

const rpcMock = vi.fn().mockResolvedValue({ data: { venue_id: 'v1' }, error: null });
const uploadMock = vi.fn().mockResolvedValue({ error: null });
const gridBuildSpy = vi.fn();
const blobChoiceSpy = vi.fn();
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
  const makeVariants = (style: PopArtStyleId, bubbleText = 'HALLO!'): PopArtVariantPreview[] => {
    const pals = derivePopArtStylePalettes(style, { lookSlug: 'cartoon', scheme: 'mango' });
    return pals.map((palette, idx) => ({
      choice: makePopArtChoice(style, idx as PopArtVariantIndex),
      style,
      variantIndex: idx as PopArtVariantIndex,
      palette,
      dataUrl: `data:image/webp;base64,${style.toUpperCase()}_${idx}_${encodeURIComponent(bubbleText)}`,
    }));
  };

  return {
    width: 400,
    height: 400,
    personDetected: true,
    personRatio: 0.42,
    originalDataUrl: 'data:image/webp;base64,PLAIN',
    cartoonDataUrl: 'data:image/webp;base64,CARTOON',
    popArtStylePreviews: {
      kleurblokken: 'data:image/webp;base64,STYLE_KLEURBLOKKEN',
      stripverhaal: 'data:image/webp;base64,STYLE_STRIPVERHAAL',
      poster: 'data:image/webp;base64,STYLE_POSTER',
      neon: 'data:image/webp;base64,STYLE_NEON',
    },
    getPopArtVariants: (style, bubbleText) => makeVariants(style, bubbleText),
    getDataUrlForChoice: (choice: PhotoFilterChoice, bubbleText = 'HALLO!') => {
      if (choice === 'plain') return 'data:image/webp;base64,PLAIN';
      if (choice === 'cartoon') return 'data:image/webp;base64,CARTOON';
      const parsed = parsePopArtChoice(choice);
      if (!parsed) return 'data:image/webp;base64,PLAIN';
      return makeVariants(parsed.style, bubbleText)[parsed.variantIndex]!.dataUrl;
    },
    getBlobForChoice: async (choice: PhotoFilterChoice, bubbleText?: string) => {
      blobChoiceSpy(choice, bubbleText);
      return FAKE_BLOB;
    },
    buildPopArtGridBlob: async (
      style: PopArtStyleId,
      selectedVariantIndex: PopArtVariantIndex,
      bubbleText?: string,
    ) => {
      gridBuildSpy(style, selectedVariantIndex, bubbleText);
      return FAKE_GRID_BLOB;
    },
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

describe('P07d + P07d2 — Photo filters, 4 Pop Art styles x colors, speech bubble & session retention', () => {
  beforeEach(() => {
    clearAllPhotoFilterSessions();
    rpcMock.mockClear();
    uploadMock.mockClear();
    gridBuildSpy.mockClear();
    blobChoiceSpy.mockClear();
  });

  it('enforces own-photo checkbox, previews Geen / Cartoon A+ / 4 Pop Art styles x 5 variants, and uploads chosen avatar + optional 4-vak only on save', async () => {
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

    // Step 1: all 4 Pop Art styles visible
    expect(screen.getByTestId('photo-popart-style-kleurblokken')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-style-stripverhaal')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-style-poster')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-style-neon')).toBeInTheDocument();

    // Step 2: 5 color variants (4 fixed + Jouw Look)
    expect(screen.getByTestId('photo-popart-variant-0')).toBeInTheDocument();
    expect(screen.getByTestId('photo-popart-variant-4')).toBeInTheDocument();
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
    expect(gridBuildSpy).toHaveBeenCalledWith('kleurblokken', 2, 'HALLO!');
  });

  it('supports Stripverhaal custom speech bubble (max 10 chars) and keeps source photo in session for re-picking after save', async () => {
    uploadCounter += 1;

    render(
      wrap(
        <StudioHostPanel
          venueId={`00000000-0000-4000-8000-0000000000${uploadCounter}`}
          venueName="Café De Kroon"
          host={null}
          isOwner
          onSaved={vi.fn()}
        />,
      ),
    );

    fireEvent.click(screen.getByTestId('host-avatar-mode-photo-popart'));
    const input = screen.getByTestId('host-photo-input') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1, 2, 3])], 'portrait.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() => {
      expect(screen.getByTestId('photo-popart-style-stripverhaal')).toBeInTheDocument();
    });

    // Switch to Stripverhaal -> speech bubble input appears with default "HALLO!"
    fireEvent.click(screen.getByTestId('photo-popart-style-stripverhaal'));
    const bubbleInput = screen.getByTestId('photo-popart-bubble-input') as HTMLInputElement;
    expect(bubbleInput.value).toBe('HALLO!');

    // Type > 10 chars -> capped to 10 chars
    fireEvent.change(bubbleInput, { target: { value: 'PROOST ALLEMAAL!' } });
    expect(bubbleInput.value).toBe('PROOST ALL');

    fireEvent.click(screen.getByTestId('photo-popart-variant-1'));
    fireEvent.click(screen.getByTestId('host-photo-popart-grid-toggle'));
    fireEvent.click(screen.getByTestId('photo-own-confirm'));
    fireEvent.click(screen.getByTestId('story-save'));

    await waitFor(() => {
      expect(blobChoiceSpy).toHaveBeenCalledWith('popart:stripverhaal:1', 'PROOST ALL');
    });
    expect(gridBuildSpy).toHaveBeenCalledWith('stripverhaal', 1, 'PROOST ALL');

    // Without re-uploading, switch to Neon + Look variant (4) and save again!
    expect(screen.getByTestId('photo-popart-style-neon')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('photo-popart-style-neon'));
    fireEvent.click(screen.getByTestId('photo-popart-variant-4'));
    fireEvent.click(screen.getByTestId('story-save'));

    await waitFor(() => {
      expect(blobChoiceSpy).toHaveBeenCalledWith('popart:neon:4', 'PROOST ALL');
    });
    expect(gridBuildSpy).toHaveBeenCalledWith('neon', 4, 'PROOST ALL');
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
