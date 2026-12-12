import { Suspense, lazy, useCallback, useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { formatBrusselsTime } from '@/lib/datetime';
import { formatPriceCents } from '@/lib/bookingCore';
import { formatQuantityWithUnit } from '@/lib/shopCore';
import {
  dismissOfflineReviewItem,
  enqueueOfflineAcceptance,
  loadOfflineQueue,
  loadOfflineReviewItems,
  mapOrderCodeErrorToI18nKey,
  syncOfflineAcceptances,
  type OfflineOrderAcceptance,
  type OfflineReviewItem,
  type OrderCodeTicket,
} from '@/lib/orderCode';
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
  /** Reload parent Studio orders after a Bestelcode is claimed or refused. */
  onOrderClaimed?: () => Promise<void>;
}

export function StudioQrPanel({
  venueId,
  venueSlug,
  venueName,
  skinSlug,
  primoCode = null,
  initialScannerOpen = false,
  onOrderClaimed,
}: StudioQrPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const [scannerOpen, setScannerOpen] = useState(initialScannerOpen);
  const [scanErrorKey, setScanErrorKey] = useState<string | null>(null);
  const [scannedMember, setScannedMember] = useState<ResolvedMemberCard | null>(null);
  const [scannedTicket, setScannedTicket] = useState<OrderCodeTicket | null>(null);
  const [scannedOrderToken, setScannedOrderToken] = useState<string | null>(null);
  const [adjustMode, setAdjustMode] = useState(false);
  const [removedItemIds, setRemovedItemIds] = useState<string[]>([]);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // "Toog zonder internet" offline mode (§5.4.1)
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [offlineCode, setOfflineCode] = useState('');
  const [offlineQueue, setOfflineQueue] = useState<OfflineOrderAcceptance[]>(() =>
    loadOfflineQueue(venueId),
  );
  const [reviewItems, setReviewItems] = useState<OfflineReviewItem[]>(() =>
    loadOfflineReviewItems(venueId),
  );
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setOfflineQueue(loadOfflineQueue(venueId));
    setReviewItems(loadOfflineReviewItems(venueId));
  }, [venueId]);

  const runOfflineSync = useCallback(async () => {
    if (syncing) return;
    const current = loadOfflineQueue(venueId);
    if (current.length === 0) return;

    setSyncing(true);
    const res = await syncOfflineAcceptances(venueId, async (item) => {
      const { error } = await supabase.rpc('claim_order_code', {
        p_venue_id: venueId,
        p_token_or_code: item.shortCode,
        p_action: 'accept',
        p_removed_item_ids: null,
        p_offline_queued_at: item.queuedAt,
      });
      return { error };
    });
    setSyncing(false);
    setOfflineQueue(res.remainingQueue);
    setReviewItems(res.reviewItems);
    if (res.syncedCount > 0) {
      await onOrderClaimed?.();
    }
  }, [venueId, syncing, onOrderClaimed]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void runOfflineSync();
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [runOfflineSync]);

  const venueShareUrl = primoCode
    ? buildVenueQrUrl(primoCode, 'toog')
    : `https://primoapp.org/v/${venueSlug}`;
  const displayVenueShortCode = primoCode ? formatPrimoShortCode(primoCode) : venueSlug;

  const handleDecoded = async (parsed: ParsedPrimoQr) => {
    setScanErrorKey(null);
    setStatusFeedback(null);
    setScannedMember(null);
    setScannedTicket(null);
    setScannedOrderToken(null);
    setAdjustMode(false);
    setRemovedItemIds([]);

    if (parsed.kind === 'order') {
      if (!isOnline) {
        const cleanDigits = parsed.value.replace(/\D/g, '').slice(0, 4);
        if (cleanDigits.length === 4) {
          const next = enqueueOfflineAcceptance(venueId, cleanDigits);
          setOfflineQueue(next);
          setStatusFeedback(
            intl.formatMessage({ id: 'orderCode.offlineQueued' }, { code: cleanDigits }),
          );
          setScannerOpen(false);
        }
        return;
      }

      setBusy(true);
      try {
        const { data, error } = await supabase.rpc('lookup_order_code', {
          p_venue_id: venueId,
          p_token_or_code: parsed.value,
        });
        setBusy(false);

        if (error || !data) {
          const msg = (error?.message ?? '').toLowerCase();
          if (msg.includes('failed to fetch') || msg.includes('network')) {
            setIsOnline(false);
            return;
          }
          setScanErrorKey(mapOrderCodeErrorToI18nKey(error));
          return;
        }

        setScannedTicket(data as OrderCodeTicket);
        setScannedOrderToken(parsed.value);
        setScannerOpen(false);
      } catch {
        setBusy(false);
        setIsOnline(false);
      }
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

  const handleTicketAction = async (action: 'accept' | 'refuse') => {
    if (!scannedTicket || !scannedOrderToken) return;
    setBusy(true);
    setScanErrorKey(null);

    const effectiveAction =
      action === 'accept' && adjustMode && removedItemIds.length > 0 ? 'adjust' : action;

    const { error } = await supabase.rpc('claim_order_code', {
      p_venue_id: venueId,
      p_token_or_code: scannedOrderToken,
      p_action: effectiveAction,
      p_removed_item_ids: effectiveAction === 'adjust' ? removedItemIds : null,
      p_offline_queued_at: null,
    });
    setBusy(false);

    if (error) {
      setScanErrorKey(mapOrderCodeErrorToI18nKey(error));
      return;
    }

    const codeLabel = scannedTicket.short_code;
    setScannedTicket(null);
    setScannedOrderToken(null);
    setAdjustMode(false);
    setRemovedItemIds([]);
    setStatusFeedback(
      intl.formatMessage(
        { id: action === 'refuse' ? 'qr.ticket.refusedCustomer' : 'qr.ticket.confirmedCustomer' },
        { code: codeLabel },
      ),
    );
    await onOrderClaimed?.();
  };

  const handleOfflineSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    const clean = offlineCode.replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4) return;
    const next = enqueueOfflineAcceptance(venueId, clean);
    setOfflineQueue(next);
    setOfflineCode('');
    setStatusFeedback(intl.formatMessage({ id: 'orderCode.offlineQueued' }, { code: clean }));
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
      intl.formatMessage(
        { id: 'qr.member.stampAdded' },
        { name: scannedMember.first_name, stamps: updatedStamps },
      ),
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

  const toggleRemoveItem = (itemId: string) => {
    setRemovedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  };

  const remainingTicketItems = scannedTicket
    ? scannedTicket.items.filter((it) => !removedItemIds.includes(it.id))
    : [];
  const displayedTicketTotalCents = scannedTicket
    ? adjustMode && removedItemIds.length > 0
      ? remainingTicketItems.reduce(
          (sum, it) => sum + Math.round(it.unit_price_cents * Number(it.quantity)),
          0,
        )
      : scannedTicket.total_cents
    : 0;

  return (
    <div className="primo-stack" style={{ gap: 16 }}>
      {/* Staff Scanner Section */}
      <section className="primo-card primo-card--calm primo-stack" data-testid="studio-qr-scanner-section">
        <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <h2 className="primo-heading">
            <FormattedMessage id="orderCode.scan" />
          </h2>
          {!scannerOpen && isOnline && (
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
          <div className="primo-banner primo-banner--err" role="alert" data-testid="qr-scan-error">
            <FormattedMessage id={scanErrorKey} />
          </div>
        )}

        {/* Offline counter mode ("Toog zonder internet", §5.4.1) */}
        {!isOnline && (
          <div className="primo-list-item primo-stack" data-testid="offline-counter-mode" style={{ gap: 10 }}>
            <div className="primo-banner primo-banner--warn" role="status">
              <strong>
                <FormattedMessage id="orderCode.offlineTitle" />
              </strong>
              <div>
                <FormattedMessage id="orderCode.offlineBanner" />
              </div>
            </div>
            <form onSubmit={handleOfflineSubmit} className="primo-stack" style={{ gap: 8 }}>
              <label className="primo-field">
                <FormattedMessage id="orderCode.typeCode" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  className="primo-input"
                  data-testid="scan-typed-code"
                  value={offlineCode}
                  onChange={(ev) => setOfflineCode(ev.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4829"
                  autoComplete="off"
                />
              </label>
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="ticket-accept-offline"
                disabled={offlineCode.replace(/\D/g, '').length !== 4}
              >
                <FormattedMessage id="orderCode.acceptOffline" />
              </button>
            </form>
          </div>
        )}

        {/* Pending offline queue badge & manual sync trigger */}
        {offlineQueue.length > 0 && (
          <div
            className="primo-banner primo-banner--warn primo-row"
            style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
            data-testid="offline-queue-banner"
          >
            <span>
              <FormattedMessage
                id="orderCode.offlinePendingCount"
                values={{ count: offlineQueue.length }}
              />
            </span>
            {isOnline && (
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="offline-sync-now"
                disabled={syncing}
                onClick={() => void runOfflineSync()}
              >
                <FormattedMessage id={syncing ? 'orderCode.syncing' : 'orderCode.syncNow'} />
              </button>
            )}
          </div>
        )}

        {/* "Te controleren" — offline codes rejected during sync (never silently dropped) */}
        {reviewItems.length > 0 && (
          <div className="primo-list-item primo-stack" data-testid="offline-review-list" style={{ gap: 8 }}>
            <strong>
              <FormattedMessage id="orderCode.reviewTitle" /> ({reviewItems.length})
            </strong>
            <span style={{ fontSize: 13 }}>
              <FormattedMessage id="orderCode.reviewHint" />
            </span>
            <ul className="primo-list" style={{ gap: 6 }}>
              {reviewItems.map((item) => (
                <li
                  key={item.id}
                  className="primo-list-item primo-row"
                  data-testid="offline-review-item"
                  style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}
                >
                  <div>
                    <strong>#{item.shortCode}</strong> ·{' '}
                    <span style={{ fontSize: 13 }}>
                      <FormattedMessage id={item.reasonKey} />
                    </span>
                  </div>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="offline-review-dismiss"
                    onClick={() => setReviewItems(dismissOfflineReviewItem(venueId, item.id))}
                  >
                    <FormattedMessage id="orderCode.reviewDismiss" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {scannerOpen && isOnline && (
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
              }}
              externalErrorKey={scanErrorKey}
              onDecoded={(parsed) => void handleDecoded(parsed)}
              onClose={() => setScannerOpen(false)}
            />
          </Suspense>
        )}

        {/* Scanned Bestelcode Ticket (§5.4.1, §16.7.19) */}
        {scannedTicket && (
          <div
            className="primo-card primo-card--calm primo-stack"
            data-testid="order-code-ticket"
            style={{ background: 'var(--skin-soft)', gap: 10 }}
          >
            <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 18 }}>#{scannedTicket.short_code}</strong>
                {scannedTicket.customer_first_name && (
                  <span>· {scannedTicket.customer_first_name}</span>
                )}
                {scannedTicket.is_member && (
                  <span className="primo-badge primo-badge--ok" data-testid="ticket-stamgast-badge">
                    <FormattedMessage
                      id="orderCode.stamgastBadge"
                      values={{ stamps: scannedTicket.stamps }}
                    />
                  </span>
                )}
              </div>
              <strong style={{ fontSize: 17 }}>
                {formatPriceCents(displayedTicketTotalCents, locale)}
              </strong>
            </div>

            <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {scannedTicket.arrive_at && (
                <span className="primo-badge">
                  <FormattedMessage
                    id="orderCode.arriveAt"
                    values={{ time: formatBrusselsTime(scannedTicket.arrive_at, locale) }}
                  />
                </span>
              )}
              {scannedTicket.requires_age !== 'none' && (
                <span className="primo-badge primo-badge--warn" data-testid="ticket-age-badge">
                  <FormattedMessage id="orderCode.ageCheck" /> · {scannedTicket.requires_age}+
                </span>
              )}
            </div>

            {scannedTicket.already_claimed && (
              <div className="primo-banner primo-banner--ok" role="status" data-testid="ticket-already-claimed">
                <FormattedMessage id="orderCode.alreadyClaimed" />
              </div>
            )}

            {scannedTicket.price_changed && (
              <div className="primo-banner primo-banner--warn primo-stack" role="alert" data-testid="ticket-price-changed" style={{ gap: 4 }}>
                <strong>
                  <FormattedMessage id="orderCode.priceChanged" />
                </strong>
                {scannedTicket.price_diffs.map((d) => (
                  <div key={d.item_id} style={{ fontSize: 13 }}>
                    {d.product_name}: {formatPriceCents(d.frozen_cents, locale)} →{' '}
                    {formatPriceCents(d.current_cents, locale)}
                  </div>
                ))}
              </div>
            )}

            {scannedTicket.stock_warnings.length > 0 && (
              <div className="primo-banner primo-banner--warn primo-stack" role="alert" style={{ gap: 4 }}>
                {scannedTicket.stock_warnings.map((w) => (
                  <div key={w.item_id} style={{ fontSize: 13 }}>
                    <FormattedMessage
                      id="orderCode.stockWarning"
                      values={{ name: w.product_name, available: w.available }}
                    />
                  </div>
                ))}
              </div>
            )}

            {adjustMode && (
              <div className="primo-banner primo-banner--warn" style={{ fontSize: 13 }}>
                <FormattedMessage id="orderCode.adjustedNotice" />
              </div>
            )}

            <ul className="primo-list" style={{ gap: 6 }}>
              {scannedTicket.items.map((it) => {
                const removed = removedItemIds.includes(it.id);
                return (
                  <li
                    key={it.id}
                    className="primo-list-item primo-row"
                    style={{
                      justifyContent: 'space-between',
                      gap: 8,
                      opacity: removed ? 0.5 : 1,
                      textDecoration: removed ? 'line-through' : 'none',
                    }}
                  >
                    <div className="primo-row" style={{ gap: 8 }}>
                      {adjustMode && (
                        <input
                          type="checkbox"
                          data-testid="ticket-remove-item"
                          checked={removed}
                          disabled={
                            !removed &&
                            scannedTicket.items.length - removedItemIds.length <= 1
                          }
                          onChange={() => toggleRemoveItem(it.id)}
                          aria-label={it.product_name}
                        />
                      )}
                      <span>
                        {formatQuantityWithUnit(Number(it.quantity), it.unit || 'piece', locale)}{' '}
                        {it.product_name}
                      </span>
                    </div>
                    <strong>
                      {formatPriceCents(
                        Math.round(it.unit_price_cents * Number(it.quantity)),
                        locale,
                      )}
                    </strong>
                  </li>
                );
              })}
            </ul>

            {scannedTicket.notes && (
              <div style={{ fontSize: 13 }}>{scannedTicket.notes}</div>
            )}

            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {!scannedTicket.already_claimed && scannedTicket.code_status === 'active' && (
                <>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="ticket-accept"
                    disabled={busy || remainingTicketItems.length === 0}
                    onClick={() => void handleTicketAction('accept')}
                  >
                    <FormattedMessage id="orderCode.accept" />
                  </button>
                  {scannedTicket.items.length > 1 && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid="ticket-adjust"
                      aria-pressed={adjustMode}
                      disabled={busy}
                      onClick={() => {
                        setAdjustMode((v) => !v);
                        if (adjustMode) setRemovedItemIds([]);
                      }}
                    >
                      <FormattedMessage id="orderCode.adjust" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="primo-btn primo-btn-danger"
                    data-testid="ticket-refuse"
                    disabled={busy}
                    onClick={() => void handleTicketAction('refuse')}
                  >
                    <FormattedMessage id="orderCode.reject" />
                  </button>
                </>
              )}
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => {
                  setScannedTicket(null);
                  setScannedOrderToken(null);
                  setAdjustMode(false);
                  setRemovedItemIds([]);
                  setScannerOpen(true);
                }}
              >
                <FormattedMessage id="qr.scan.next" />
              </button>
            </div>
          </div>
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
