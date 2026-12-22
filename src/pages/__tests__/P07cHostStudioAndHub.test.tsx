import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LookProvider } from '@/components/looks/LookProvider';
import { HostCard } from '@/components/hub/HostCard';
import { HostPickCard } from '@/components/hub/HostPickCard';
import { VenueAboutTab } from '@/components/hub/VenueAboutTab';
import { StudioHostPanel } from '@/components/studio/StudioHostPanel';
import { DEFAULT_HOST_AVATAR_CONFIG, type VenueHostProfile } from '@/lib/hostProfile';

const rpcMock = vi.fn().mockResolvedValue({ data: { venue_id: 'v1' }, error: null });

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: 'https://example.test/venue-media/v1/host-avatar.webp' } }),
      }),
    },
  },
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

const SAMPLE_HOST: VenueHostProfile = {
  name: 'Rita',
  role: 'de bazin',
  since: 'Achter de toog sinds 1987',
  hello: 'Zet je waar je wil, ik kom zo bij je.',
  pick: 'Kroon Tripel van het vat',
  pick_why: 'Altijd fris, nooit te koud.',
  why: 'Mijn ouders stonden hier al achter de toog.',
  note: 'Op vrijdag zet ik zelf verse soep op.',
  facts: ['Kroon uit 1952.', 'Platenspeler op zondag.'],
  avatar_mode: 'svg',
  avatar_config: { ...DEFAULT_HOST_AVATAR_CONFIG, defaultMood: 'lach' },
  avatar_url: null,
  published: true,
};

describe('P07c — Host cards (Nu & Over ons) and Studio "Over mij" editor', () => {
  it('renders HostCard with time greeting, avatar mood, and wink when checked in', () => {
    const { rerender } = render(
      wrap(
        <HostCard
          host={SAMPLE_HOST}
          venueName="Café De Kroon"
          now={new Date('2026-12-16T09:00:00Z')}
        />,
      ),
    );

    expect(screen.getByTestId('host-card')).toHaveTextContent('Rita');
    expect(screen.getByTestId('host-card')).toHaveTextContent('Goeiemorgen!');
    expect(screen.getByTestId('host-card')).toHaveTextContent('Zet je waar je wil');
    expect(screen.getByTestId('host-card-avatar')).toHaveAttribute('data-mood', 'lach');

    rerender(
      wrap(
        <HostCard
          host={SAMPLE_HOST}
          venueName="Café De Kroon"
          isCheckedIn
          now={new Date('2026-12-16T19:00:00Z')}
        />,
      ),
    );
    expect(screen.getByTestId('host-card')).toHaveTextContent('Goeienavond');
    expect(screen.getByTestId('host-card-avatar')).toHaveAttribute('data-mood', 'wink');
  });

  it('renders HostPickCard only when pick is filled, and CTA only when ordering/booking enabled', () => {
    const onOrder = vi.fn();
    const { rerender } = render(
      wrap(<HostPickCard host={SAMPLE_HOST} actionLabelId="host.orderIt" onAction={onOrder} />),
    );

    expect(screen.getByTestId('host-pick-card')).toHaveTextContent('Rita raadt aan');
    expect(screen.getByTestId('host-pick-card')).toHaveTextContent('Kroon Tripel van het vat');
    fireEvent.click(screen.getByTestId('host-pick-cta'));
    expect(onOrder).toHaveBeenCalledTimes(1);

    // Without action enabled -> no CTA button
    rerender(wrap(<HostPickCard host={SAMPLE_HOST} actionLabelId={null} />));
    expect(screen.queryByTestId('host-pick-cta')).toBeNull();

    // Without pick -> entire card omitted
    rerender(wrap(<HostPickCard host={{ ...SAMPLE_HOST, pick: '' }} actionLabelId="host.orderIt" onAction={onOrder} />));
    expect(screen.queryByTestId('host-pick-card')).toBeNull();
  });

  it('places HostAboutCard at the top of Over ons BEFORE venue facts and omits empty fields', () => {
    const { container } = render(
      wrap(
        <VenueAboutTab
          venueName="Café De Kroon"
          categoryLabel="Café"
          tagline="Gezellig op de Grote Markt"
          host={{ ...SAMPLE_HOST, note: '', facts: [] }}
          address="Grote Markt 1, 2300 Turnhout"
          city="Turnhout"
          showAddress
          phone={null}
          whatsapp={null}
          todayStatusLabel="Open tot 23:00"
          weeklyHours={[]}
          offeringRows={[]}
        />,
      ),
    );

    const aboutCard = screen.getByTestId('host-about-card');
    const factsStrip = container.querySelector('.primo-about-facts');
    expect(aboutCard).toBeInTheDocument();
    expect(factsStrip).toBeTruthy();
    // P07g demo order: Intro (.primo-about-facts) -> Story -> HostAboutCard
    expect(
      Boolean(factsStrip!.compareDocumentPosition(aboutCard) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(screen.getByTestId('host-about-story')).toHaveTextContent(
      'Mijn ouders stonden hier al achter de toog.',
    );
    // Empty note & facts omitted
    expect(screen.queryByTestId('host-about-note')).toBeNull();
    expect(container.querySelector('.primo-hfacts')).toBeNull();
  });

  it('lets owner build avatar (incl. lach mood & photo tip) and saves via save_venue_host RPC', async () => {
    rpcMock.mockClear();
    const onSaved = vi.fn();
    render(
      wrap(
        <StudioHostPanel
          venueId="v1"
          venueName="Moromăt"
          host={null}
          isOwner
          onSaved={onSaved}
        />,
      ),
    );

    fireEvent.change(screen.getByTestId('host-name'), { target: { value: 'Matei' } });
    fireEvent.change(screen.getByTestId('host-hello'), { target: { value: 'Welkom aan de bar!' } });
    fireEvent.change(screen.getByTestId('story-text'), {
      target: { value: 'Elke cocktail maken we vers aan de toog.' },
    });
    fireEvent.click(screen.getByTestId('host-hair-curly'));
    fireEvent.click(screen.getByTestId('host-hair-grey-streaks'));
    fireEvent.click(screen.getByTestId('host-mood-lach'));

    // Live preview reflects changes immediately
    expect(screen.getByTestId('host-live-preview')).toHaveTextContent('Matei');
    expect(screen.getByTestId('host-card-avatar')).toHaveAttribute('data-mood', 'lach');

    // Photo mode shows required upload tip (updated in P07d)
    fireEvent.click(screen.getByTestId('host-avatar-mode-photo-cartoon'));
    expect(screen.getByTestId('host-photo-tip')).toHaveTextContent(
      'Egaal licht en een rustige achtergrond geven het mooiste resultaat.',
    );

    // Switch back to SVG & save
    fireEvent.click(screen.getByTestId('host-avatar-mode-svg'));
    fireEvent.click(screen.getByTestId('story-save'));

    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith(
        'save_venue_host',
        expect.objectContaining({
          p_venue_id: 'v1',
          p_name: 'Matei',
          p_hello: 'Welkom aan de bar!',
          p_why: 'Elke cocktail maken we vers aan de toog.',
          p_avatar_mode: 'svg',
          p_avatar_config: expect.objectContaining({
            hairStyle: 'curly',
            greyStreaks: true,
            defaultMood: 'lach',
          }),
        }),
      );
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('blocks editing for non-owner staff members', () => {
    render(
      wrap(
        <StudioHostPanel
          venueId="v1"
          venueName="Moromăt"
          host={SAMPLE_HOST}
          isOwner={false}
          onSaved={vi.fn()}
        />,
      ),
    );

    expect(screen.getByTestId('studio-host-owner-only')).toBeInTheDocument();
    expect(screen.queryByTestId('story-save')).toBeNull();
    expect(screen.getByTestId('host-name')).toBeDisabled();
  });
});
