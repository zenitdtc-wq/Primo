import { useMemo } from 'react';
import { QR_MIN_SCREEN_PX, qrSvg } from '@/qr/generate';

export interface QrCardProps {
  /** Exact Primo URL encoded inside the QR (never personal data, items or prices). */
  url: string;
  /** Large fallback short code shown directly underneath (e.g. "7K4Q", "4829", "PR 7K4Q 2M"). */
  shortCode: string;
  /** Optional caption shown above the QR code. */
  label?: string;
  /** Optional subtitle / brightness hint shown beneath the short code. */
  hint?: string;
  /** Screen display size in px (clamped to >= 170px per §16.7.19). */
  size?: number;
  /** Optional accessible label for the QR SVG container. */
  ariaLabel?: string;
  /** Optional testid on the outer card. */
  testId?: string;
}

/**
 * Shared Primo QR display card (§16.7.19).
 * Always renders #10142A dark modules on a pure #FFFFFF white background with a
 * 4-module quiet zone regardless of venue skin, plus the short code in large type underneath.
 */
export function QrCard({
  url,
  shortCode,
  label,
  hint,
  size = 216,
  ariaLabel,
  testId = 'qr-card',
}: QrCardProps) {
  const safeSize = Math.max(QR_MIN_SCREEN_PX, size);
  const svgMarkup = useMemo(() => qrSvg(url, safeSize), [url, safeSize]);

  return (
    <div className="primo-qr-card" data-testid={testId}>
      {label && <div className="primo-qr-card-label">{label}</div>}
      <div
        className="primo-qr-frame"
        role="img"
        aria-label={ariaLabel ?? shortCode}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
      <div className="primo-qr-short-code" data-testid="qr-short-code">
        {shortCode}
      </div>
      {hint && <p className="primo-qr-hint">{hint}</p>}
    </div>
  );
}
