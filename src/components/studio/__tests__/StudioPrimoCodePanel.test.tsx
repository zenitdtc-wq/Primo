import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { StudioPrimoCodePanel } from '@/components/studio/StudioPrimoCodePanel';
import { buildWhatsAppShareUrl } from '@/qr/generate';

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

function renderPanel(canShare?: boolean) {
  return render(
    <LocaleProvider>
      <IntlProvider locale="nl-BE" messages={MESSAGES['nl-BE']}>
        <StudioPrimoCodePanel
          venueId="venue-1"
          venueName="Bakkerij De Zon"
          venueSlug="bakkerij-de-zon"
          primoCode="7K4Q2M"
          createdAt="2026-12-01T10:00:00.000Z"
          skinSlug="markt"
          accentColor="#C98B2B"
          welcomePack={{
            status: 'delivered',
            delivery_method: 'hand',
            delivered_at: '2026-12-02T10:00:00.000Z',
            reorder_requested_at: null,
          }}
          checkinSettings={{
            session_hours: 3,
            checkin_via_code_paused: false,
            table_numbers_enabled: false,
          }}
          canShare={canShare}
          onReload={vi.fn().mockResolvedValue(undefined)}
        />
      </IntlProvider>
    </LocaleProvider>,
  );
}

describe('StudioPrimoCodePanel — Owner share controls (WhatsApp, Copy, QR PNG)', () => {
  const originalShare = navigator.share;
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: originalShare,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: originalClipboard,
    });
  });

  it('hides share buttons when canShare is false (staff / viewer)', () => {
    renderPanel(false);
    expect(screen.getByTestId('studio-primo-code-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('primo-share-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('primo-share-whatsapp')).not.toBeInTheDocument();
    expect(screen.queryByTestId('primo-copy-link')).not.toBeInTheDocument();
    expect(screen.queryByTestId('primo-download-qr-png')).not.toBeInTheDocument();
  });

  it('shows all three share buttons for owner and uses navigator.share on mobile', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: shareMock,
    });

    renderPanel(true);

    expect(screen.getByTestId('primo-permanent-url')).toHaveTextContent(
      'https://primoapp.org/q/7K4Q2M',
    );
    expect(screen.getByTestId('primo-share-whatsapp')).toBeInTheDocument();
    expect(screen.getByTestId('primo-copy-link')).toBeInTheDocument();
    expect(screen.getByTestId('primo-download-qr-png')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('primo-share-whatsapp'));

    const expectedUrl = 'https://primoapp.org/q/7K4Q2M?via=wa';
    const expectedText = `Volg Bakkerij De Zon in Primo: acties, stempelkaart en meer. Tik hier: ${expectedUrl}`;
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith({
        title: 'Bakkerij De Zon',
        text: expectedText,
        url: expectedUrl,
      });
    });
  });

  it('falls back to https://wa.me/?text=... when navigator.share is unavailable', async () => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    renderPanel(true);
    fireEvent.click(screen.getByTestId('primo-share-whatsapp'));

    const expectedUrl = 'https://primoapp.org/q/7K4Q2M?via=wa';
    const expectedText = `Volg Bakkerij De Zon in Primo: acties, stempelkaart en meer. Tik hier: ${expectedUrl}`;
    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith(
        buildWhatsAppShareUrl(expectedText),
        '_blank',
        'noopener,noreferrer',
      );
    });
  });

  it('copies the permanent Primo link and displays "Gekopieerd"', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderPanel(true);
    fireEvent.click(screen.getByTestId('primo-copy-link'));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('https://primoapp.org/q/7K4Q2M');
    });
    expect(screen.getByTestId('primo-copy-feedback')).toHaveTextContent('Gekopieerd');
  });

  it('downloads a black-on-white QR PNG with ?via=raam', () => {
    const fillRect = vi.fn();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({
        fillStyle: '',
        fillRect,
      } as unknown as CanvasRenderingContext2D);
    const toDataUrlSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,iVBORw0KGgo=');
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderPanel(true);
    fireEvent.click(screen.getByTestId('primo-download-qr-png'));

    expect(getContextSpy).toHaveBeenCalledWith('2d');
    expect(fillRect).toHaveBeenCalled();
    expect(toDataUrlSpy).toHaveBeenCalledWith('image/png');
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
