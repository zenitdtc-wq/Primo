import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { flattenMessages } from '@/i18n/messages';
import nlRaw from '../../../i18n/nl.json';
import { QrScanner } from '@/qr/Scanner';

const messages = flattenMessages(nlRaw as Record<string, unknown>);

describe('Phase 03b — QrScanner component', () => {
  const originalMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  it('works via typed code when camera permission is refused and never auto-opens foreign URLs', async () => {
    const deniedErr = new Error('Permission denied');
    deniedErr.name = 'NotAllowedError';
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(deniedErr),
      },
    });

    const onDecoded = vi.fn();

    render(
      <IntlProvider locale="nl-BE" messages={messages}>
        <QrScanner context={{ side: 'staff' }} onDecoded={onDecoded} />
      </IntlProvider>,
    );

    // Camera refusal banner shown with clear instructions
    await waitFor(() => {
      expect(screen.getByTestId('qr-camera-denied')).toBeInTheDocument();
    });

    // Foreign URL is rejected with qr.scan.notPrimo
    fireEvent.change(screen.getByTestId('scan-typed-code'), {
      target: { value: 'https://evil.example/steal' },
    });
    fireEvent.click(screen.getByTestId('scan-submit'));
    expect(screen.getByTestId('qr-scan-error')).toHaveTextContent('Dit is geen Primo-code.');
    expect(onDecoded).not.toHaveBeenCalled();

    // Valid 4-digit Bestelcode succeeds even without camera
    fireEvent.change(screen.getByTestId('scan-typed-code'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByTestId('scan-submit'));
    expect(onDecoded).toHaveBeenCalledWith({
      ok: true,
      kind: 'order',
      value: '4829',
    });
  });

  it('stops all camera tracks immediately on successful code submit or unmount', async () => {
    const stopSpy = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopSpy }],
      getVideoTracks: () => [{ stop: stopSpy, getCapabilities: () => ({ torch: false }) }],
    };

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
    });

    const onDecoded = vi.fn();
    const { unmount } = render(
      <IntlProvider locale="nl-BE" messages={messages}>
        <QrScanner context={{ side: 'staff' }} onDecoded={onDecoded} />
      </IntlProvider>,
    );

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
    });

    // Typing a valid member code stops camera immediately
    fireEvent.change(screen.getByTestId('scan-typed-code'), {
      target: { value: '7K4Q' },
    });
    fireEvent.click(screen.getByTestId('scan-submit'));

    expect(onDecoded).toHaveBeenCalledWith({
      ok: true,
      kind: 'member',
      value: '7K4Q',
    });
    expect(stopSpy).toHaveBeenCalled();

    unmount();
  });
});
