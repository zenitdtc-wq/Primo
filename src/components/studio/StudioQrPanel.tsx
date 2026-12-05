import { Suspense, lazy, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { QrCard } from '@/qr/QrCard';
import { buildVenueQrUrl, formatPrimoShortCode } from '@/qr/generate';
import type { ParsedPrimoQr } from '@/qr/parse';

// Lazy-loaded scanner chunk: NEVER included in the first-page bundle (§16.7.19)
const LazyQrScanner = lazy(() => import('@/qr/Scanner'));

interface ResolvedMemberCard {
  venue_id: string;
  customer_id: string;
  short_code: string;
  first_name: string;
  level_name: string;
  stamps: number;
  stamps_required: number;
  reward_text: string;
}

interface StudioQrPanelProps {
  venueId: string;
  venueSlug: string;
  venueName: string;
  skinSlug: string;
  /** Permanent 6-char Primo-code once Phase 03c adds venues.primo_code; optional fallback for 03b. */
  primoCode?: string | null;
  /** Start with scanner immediately open (e.g. when launched from Studio home shortcut). */
  initialScannerOpen?: boolean;
}

export function StudioQrPanel({
  venueId,
  venueSlug,
  venueName,
  skinSlug,
  primoCode = null,
  initialScannerOpen = false,
}: StudioQrPanelProps) {
  const intl = useIntl();
  const [scannerOpen, setScannerOpen] = useState(initialScannerOpen);
  const [scanErrorKey, setScanErrorKey] = useState<string | null>(null);
  const [scannedMember, setScannedMember] = useState<ResolvedMemberCard | null>(null);
  const [scannedOrderCode, setScannedOrderCode] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const venueShareUrl = primoCode
    ? buildVenueQrUrl(primoCode, 'toog')
    : `https://primoapp.org/v/${venueSlug}`;
  const displayVenueShortCode = primoCode ? formatPrimoShortCode(primoCode) : venueSlug;

  const handleDecoded = async (parsed: ParsedPrimoQr) => {
    setScanErrorKey(null);
    setStatusFeedback(null);
    setScannedMember(null);
    setScannedOrderCode(null);

    if (parsed.kind === 'order') {
      setScannedOrderCode(parsed.value);
      setScannerOpen(false);
      return;
    }

    if (parsed.kind === 'member') {
      setBusy(true);
      const { data, error } = await supabase.rpc('resolve_member_code_for_staff', {
        p_venue_id: venueId,
        p_value: parsed.value,
      });
      setBusy(false);

      if (error || !Array.isArray(data) || data.length === 0) {
        const msg = (error?.message ?? '').toUpperCase();
        if (msg.includes('OTHER_VENUE')) {
          setScanErrorKey('qr.scan.otherVenue');
        } else {
          setScanErrorKey('qr.scan.expired');
        }
        return;
      }

      setScannedMember(data[0] as ResolvedMemberCard);
      setScannerOpen(false);
      return;
    }

    setScanErrorKey('qr.scan.tableForCustomer');
  };

  const handleGiveStamp = async () => {
    if (!scannedMember) return;
    setBusy(true);
    setScanErrorKey(null);
    const { data, error } = await supabase.rpc('scan_member_stamp', {
      p_venue_id: venueId,
      p_customer_id: scannedMember.customer_id,
    });
    setBusy(false);

    if (error) {
      setScanErrorKey('errors.generic');
      return;
    }

    const updatedStamps = typeof data === 'number' ? data : scannedMember.stamps + 1;
    setScannedMember((prev) => (prev ? { ...prev, stamps: updatedStamps } : null));
    setStatusFeedback(
      intl.formatMessage({ id: 'qr.member.stampAdded' }, { name: scannedMember.first_name, stamps: updatedStamps }),
    );
  };

  const handlePrintPdf = async (variant: 'counter_card' | 'membership_poster') => {
    const { downloadA6QrPdf } = await import('@/qr/printSheet');
    const url =
      variant === 'counter_card'
        ? primoCode
          ? buildVenueQrUrl(primoCode, 'toog')
          : `https://primoapp.org/v/${venueSlug}`
        : primoCode
          ? buildVenueQrUrl(primoCode, 'raam')
          : `https://primoapp.org/v/${venueSlug}`;

    downloadA6QrPdf(
      {
        variant,
        venueName,
        skinSlug,
        url,
        shortCode: displayVenueShortCode,
        heading: intl.formatMessage({
          id: variant === 'counter_card' ? 'qr.print.counterHeading' : 'qr.print.posterHeading',
        }),
        subtitle: intl.formatMessage({
          id: variant === 'counter_card' ? 'qr.print.counterSubtitle' : 'qr.print.posterSubtitle',
        }),
        scanHint: intl.formatMessage({ id: 'qr.print.scanHint' }),
      },
      `primo-${venueSlug}-${variant === 'counter_card' ? 'toonbankkaart-a6' : 'stamgast-poster-a6'}.pdf`,
    );
  };

  return (
    <div className="primo-stack" style={{ gap: 16 }}>
      {/* Staff Scanner Section */}
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-qr-scanner-section">
        <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <h2 className="primo-heading">
            <FormattedMessage id="qr.scan.title" />
          </h2>
          {!scannerOpen && (
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="scan-open"
              onClick={() => {
                setScanErrorKey(null);
                setStatusFeedback(null);
                setScannerOpen(true);
              }}
            >
              <FormattedMessage id="qr.scan.title" />
            </button>
          )}
        </div>

        {statusFeedback && (
          <div className="primo-banner primo-banner--ok" role="status">
            {statusFeedback}
          </div>
        )}

        {scanErrorKey && !scannerOpen && (
          <div className="primo-banner primo-banner--err" role="alert">
            <FormattedMessage id={scanErrorKey} />
          </div>
        )}

        {scannerOpen && (
          <Suspense
            fallback={
              <div className="primo-banner primo-banner--warn">
                <FormattedMessage id="common.loading" />
              </div>
            }
          >
            <LazyQrScanner
              context={{
                side: 'staff',
                expectedVenueCode: primoCode,
                expectedVenueSlug: venueSlug,
                preferKind: 'member',
              }}
              externalErrorKey={scanErrorKey}
              onDecoded={(parsed) => void handleDecoded(parsed)}
              onClose={() => setScannerOpen(false)}
            />
          </Suspense>
        )}

        {/* Privacy-minimal scanned member card (§16.7.19: first name, level, stamps ONLY) */}
        {scannedMember && (
          <div
            className="primo-card primo-card--calm primo-stack"
            data-testid="scanned-member-card"
            style={{ background: 'var(--skin-soft)' }}
          >
            <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 18 }}>{scannedMember.first_name}</strong>
              <span className="primo-badge">{scannedMember.level_name}</span>
            </div>
            <div>
              <FormattedMessage
                id="qr.member.stampsCount"
                values={{
                  stamps: scannedMember.stamps,
                  required: scannedMember.stamps_required,
                }}
              />
            </div>
            {scannedMember.reward_text && (
              <div style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
                {scannedMember.reward_text}
              </div>
            )}
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="member-give-stamp"
                disabled={busy}
                onClick={() => void handleGiveStamp()}
              >
                <FormattedMessage id="qr.member.stamp" />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => {
                  setScannedMember(null);
                  setScannerOpen(true);
                }}
              >
                <FormattedMessage id="qr.scan.next" />
              </button>
            </div>
          </div>
        )}

        {scannedOrderCode && (
          <div className="primo-banner primo-banner--ok primo-stack" data-testid="scanned-order-code">
            <span>
              <FormattedMessage id="qr.orderCode.scannedLabel" values={{ code: scannedOrderCode }} />
            </span>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={() => {
                setScannedOrderCode(null);
                setScannerOpen(true);
              }}
            >
              <FormattedMessage id="qr.scan.next" />
            </button>
          </div>
        )}
      </section>

      {/* Venue QR & A6 Print Sheets (§16.7.19, §16.7.22) */}
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-qr-print-section">
        <h2 className="primo-heading">
          <FormattedMessage id="qr.print.title" />
        </h2>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <QrCard
            url={venueShareUrl}
            shortCode={displayVenueShortCode}
            size={196}
            testId="studio-venue-qr-card"
          />
        </div>
        <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            data-testid="qr-print-counter"
            onClick={() => void handlePrintPdf('counter_card')}
          >
            <FormattedMessage id="qr.print.downloadCounter" />
          </button>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="qr-print-poster"
            onClick={() => void handlePrintPdf('membership_poster')}
          >
            <FormattedMessage id="qr.print.downloadPoster" />
          </button>
        </div>
      </section>
    </div>
  );
}
