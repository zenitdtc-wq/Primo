import { useEffect, useMemo, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { MfaGate } from '@/components/MfaGate';
import {
  evaluatePublishReadiness,
  mapPublishErrorToI18nKey,
  parseMissingPrerequisitesFromError,
  type PublishPrerequisiteKey,
} from '@/lib/venuePublish';

export interface VenuePublishPanelProps {
  venueId: string;
  venueName: string;
  status?: string | null;
  categoryId?: string | null;
  address?: string | null;
  city?: string | null;
  openingHoursCount: number;
  hoursUnknownAcknowledged?: boolean;
  isOwner: boolean;
  onStatusChanged: () => Promise<void>;
  onJumpToHours?: () => void;
  onJumpToDetails?: () => void;
}

const TESTID_BY_KEY: Record<PublishPrerequisiteKey, string> = {
  name: 'publish-checklist-name',
  category: 'publish-checklist-category',
  opening_hours: 'publish-checklist-opening-hours',
  location: 'publish-checklist-location',
};

export function VenuePublishPanel({
  venueId,
  venueName,
  status,
  categoryId,
  address,
  city,
  openingHoursCount,
  hoursUnknownAcknowledged = false,
  isOwner,
  onStatusChanged,
  onJumpToHours,
  onJumpToDetails,
}: VenuePublishPanelProps) {
  const intl = useIntl();
  const { aal, refreshAuth } = useAuth();

  const [ackHoursUnknown, setAckHoursUnknown] = useState(Boolean(hoursUnknownAcknowledged));
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [pendingAction, setPendingAction] = useState<'published' | 'draft' | null>(null);
  const [serverMissing, setServerMissing] = useState<PublishPrerequisiteKey[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAckHoursUnknown(Boolean(hoursUnknownAcknowledged));
  }, [hoursUnknownAcknowledged, venueId]);

  const readiness = useMemo(
    () =>
      evaluatePublishReadiness({
        status,
        name: venueName,
        categoryId,
        openingHoursCount,
        hoursUnknownAcknowledged: ackHoursUnknown,
        address,
        city,
      }),
    [status, venueName, categoryId, openingHoursCount, ackHoursUnknown, address, city],
  );

  const serverMissingSet = useMemo(() => new Set(serverMissing), [serverMissing]);

  const executeStatusChange = async (target: 'published' | 'draft') => {
    if (!isOwner) return;
    setError(null);
    setFeedback(null);
    setServerMissing([]);

    if (aal !== 'aal2') {
      setPendingAction(target);
      return;
    }

    setBusy(true);
    const { error: rpcErr } = await supabase.rpc('set_venue_status', {
      p_venue_id: venueId,
      p_status: target,
      p_hours_unknown_ok: target === 'published' && !readiness.hasOpeningHours && ackHoursUnknown,
    });
    setBusy(false);

    if (rpcErr) {
      const missing = parseMissingPrerequisitesFromError(rpcErr);
      if (missing.length > 0) {
        setServerMissing(missing);
      }
      const msg = rpcErr.message ?? '';
      if (msg.includes('2FA') || msg.includes('aal2')) {
        setPendingAction(target);
      }
      setError(intl.formatMessage({ id: mapPublishErrorToI18nKey(rpcErr) }));
      return;
    }

    setPendingAction(null);
    setConfirmUnpublish(false);
    setFeedback(
      intl.formatMessage({
        id: target === 'published' ? 'publish.publishedToast' : 'publish.unpublishedToast',
      }),
    );
    await onStatusChanged();
    await refreshAuth();
  };

  const badgeClass = readiness.isPublished
    ? 'primo-badge primo-badge--ok'
    : readiness.isSuspended
      ? 'primo-badge primo-badge--err'
      : 'primo-badge primo-badge--warn';

  const badgeLabelId = readiness.isPublished
    ? 'publish.statusOnline'
    : readiness.isSuspended
      ? 'publish.statusSuspended'
      : 'publish.statusDraft';

  return (
    <section
      className="primo-card primo-stack"
      data-testid="studio-publish-panel"
      id="studio-publish-panel"
    >
      <div className="primo-details-block-head">
        <div className="primo-card-ribbon" style={{ marginBottom: 0 }}>
          <FormattedMessage id="publish.panelTitle" />
        </div>
        <span className={badgeClass} data-testid="publish-panel-status-badge">
          <FormattedMessage id={badgeLabelId} />
        </span>
      </div>

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="publish-feedback">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert" data-testid="publish-error">
          {error}
        </div>
      )}

      {readiness.isSuspended ? (
        <div className="primo-banner primo-banner--err" role="status">
          <FormattedMessage id="publish.suspendedNotice" />
        </div>
      ) : !isOwner ? (
        <div className="primo-banner" role="note">
          <FormattedMessage id="publish.ownerOnly" />
        </div>
      ) : readiness.isDraft ? (
        <div className="primo-stack" style={{ gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5 }}>
            <FormattedMessage id="publish.draftIntro" />
          </p>

          <div className="primo-publish-checklist" data-testid="publish-checklist">
            <p className="primo-trial-checklist-title" style={{ margin: 0 }}>
              <FormattedMessage id="publish.checklistTitle" />
            </p>
            <ul className="primo-list" style={{ margin: 0 }}>
              {readiness.checks.map((item) => {
                const failedOnServer = serverMissingSet.has(item.key);
                const isOk = item.ok && !failedOnServer;
                return (
                  <li
                    key={item.key}
                    className={`primo-publish-check-row${isOk ? ' is-ok' : ' is-missing'}`}
                    data-testid={TESTID_BY_KEY[item.key]}
                    data-ok={isOk ? 'true' : 'false'}
                  >
                    <span className="primo-publish-check-label">
                      <span aria-hidden="true">{isOk ? '✓' : '○'}</span>{' '}
                      <FormattedMessage id={item.labelId} />
                    </span>
                    {!isOk && item.action === 'hours' && onJumpToHours && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary primo-trial-check-btn"
                        onClick={onJumpToHours}
                      >
                        <FormattedMessage id="publish.fillHoursCta" />
                      </button>
                    )}
                    {!isOk && item.action === 'details' && onJumpToDetails && (
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary primo-trial-check-btn"
                        onClick={onJumpToDetails}
                      >
                        <FormattedMessage id="publish.fillDetailsCta" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            {!readiness.hasOpeningHours && (
              <label className="primo-checkbox-row" htmlFor={`publish-hours-ack-${venueId}`}>
                <input
                  id={`publish-hours-ack-${venueId}`}
                  data-testid="publish-hours-unknown-ack"
                  type="checkbox"
                  checked={ackHoursUnknown}
                  onChange={(e) => {
                    setAckHoursUnknown(e.target.checked);
                    setServerMissing((prev) => prev.filter((k) => k !== 'opening_hours'));
                  }}
                />
                <span>
                  <FormattedMessage id="publish.hoursUnknownAck" />
                </span>
              </label>
            )}
          </div>

          {pendingAction === 'published' && aal !== 'aal2' ? (
            <div className="primo-stack" data-testid="venue-publish-mfa-gate" style={{ gap: 10 }}>
              <p style={{ margin: 0, fontSize: 14 }}>
                <FormattedMessage id="publish.mfaNotice" />
              </p>
              <MfaGate>
                <div className="primo-row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="venue-publish-btn"
                    disabled={busy || !readiness.canPublish}
                    onClick={() => void executeStatusChange('published')}
                  >
                    <FormattedMessage id={busy ? 'common.loading' : 'publish.goOnlineCta'} />
                  </button>
                </div>
              </MfaGate>
            </div>
          ) : (
            <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="venue-publish-btn"
                disabled={busy || !readiness.canPublish}
                onClick={() => void executeStatusChange('published')}
              >
                <FormattedMessage id={busy ? 'common.loading' : 'publish.goOnlineCta'} />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="primo-stack" style={{ gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5 }}>
            <FormattedMessage id="publish.onlineIntro" />
          </p>

          {pendingAction === 'draft' && aal !== 'aal2' ? (
            <div className="primo-stack" data-testid="venue-publish-mfa-gate" style={{ gap: 10 }}>
              <p style={{ margin: 0, fontSize: 14 }}>
                <FormattedMessage id="publish.mfaNotice" />
              </p>
              <MfaGate>
                <div className="primo-row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="venue-unpublish-confirm"
                    disabled={busy}
                    onClick={() => void executeStatusChange('draft')}
                  >
                    <FormattedMessage id={busy ? 'common.loading' : 'publish.unpublishConfirmYes'} />
                  </button>
                </div>
              </MfaGate>
            </div>
          ) : confirmUnpublish ? (
            <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 10 }}>
              <strong>
                <FormattedMessage id="publish.unpublishConfirmTitle" />
              </strong>
              <span>
                <FormattedMessage id="publish.unpublishConfirmBody" />
              </span>
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="venue-unpublish-confirm"
                  disabled={busy}
                  onClick={() => void executeStatusChange('draft')}
                >
                  <FormattedMessage id={busy ? 'common.loading' : 'publish.unpublishConfirmYes'} />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  disabled={busy}
                  onClick={() => setConfirmUnpublish(false)}
                >
                  <FormattedMessage id="common.cancel" />
                </button>
              </div>
            </div>
          ) : (
            <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="venue-unpublish-btn"
                disabled={busy}
                onClick={() => {
                  setFeedback(null);
                  setError(null);
                  setConfirmUnpublish(true);
                }}
              >
                <FormattedMessage id="publish.takeOfflineCta" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
