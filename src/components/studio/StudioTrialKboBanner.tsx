import { FormattedMessage } from 'react-intl';
import { computeTrialKboReminder, TRIAL_TOTAL_DAYS } from '@/lib/venueDetails';

interface StudioTrialKboBannerProps {
  createdAt: string | null | undefined;
  kboNumber: string | null | undefined;
  pilotStatus?: string | null;
  venueStatus?: string | null;
  isDemo?: boolean;
  isOwner: boolean;
  openingHoursCount?: number;
  activeTablesCount?: number;
  showTablesCheck?: boolean;
  onOpenBusinessDetails: () => void;
  onOpenHours?: () => void;
  onOpenTables?: () => void;
  onOpenPublish?: () => void;
  now?: Date;
}

export function StudioTrialKboBanner({
  createdAt,
  kboNumber,
  pilotStatus,
  venueStatus,
  isDemo = false,
  isOwner,
  openingHoursCount,
  activeTablesCount,
  showTablesCheck = false,
  onOpenBusinessDetails,
  onOpenHours,
  onOpenTables,
  onOpenPublish,
  now,
}: StudioTrialKboBannerProps) {
  const state = computeTrialKboReminder({
    createdAt,
    kboNumber,
    pilotStatus,
    isDemo,
    now,
  });

  if (!isOwner || !state.inTrial) {
    return null;
  }

  const kboReminderKey =
    state.reminderMilestone === 30
      ? 'studio.trialKboReminderDay30'
      : state.reminderMilestone === 27
        ? 'studio.trialKboReminderDay27'
        : state.reminderMilestone === 21
          ? 'studio.trialKboReminderDay21'
          : null;

  const hasHoursCheck = typeof openingHoursCount === 'number' && Boolean(onOpenHours);
  const hoursMissing = hasHoursCheck && openingHoursCount === 0;
  const tablesMissing = showTablesCheck && typeof activeTablesCount === 'number' && activeTablesCount === 0 && Boolean(onOpenTables);
  const hasPublishCheck = Boolean(onOpenPublish) && typeof venueStatus === 'string';
  const publishMissing = hasPublishCheck && venueStatus === 'draft';
  const showChecklist = hasHoursCheck || (showTablesCheck && Boolean(onOpenTables)) || hasPublishCheck;

  return (
    <section
      className="primo-trial-card"
      data-testid="studio-trial-kbo-banner"
      aria-live="polite"
    >
      <p className="primo-trial-card-title">
        <FormattedMessage
          id="studio.trialBannerTitle"
          values={{ left: state.daysLeft, total: TRIAL_TOTAL_DAYS }}
        />
      </p>
      <span className="primo-trial-bar" aria-hidden="true">
        <span className="primo-trial-bar-fill" style={{ width: `${state.progressPct}%` }} />
      </span>
      <p className="primo-trial-card-sub">
        <FormattedMessage id="studio.trialBannerSub" values={{ left: state.daysLeft }} />
      </p>

      {showChecklist && (hoursMissing || tablesMissing || publishMissing) && (
        <div className="primo-trial-checklist" data-testid="studio-trial-checklist">
          <p className="primo-trial-checklist-title">
            <FormattedMessage id="studio.checklistTitle" />
          </p>
          <div className="primo-stack" style={{ gap: 6 }}>
            {hasHoursCheck && (
              <div className="primo-trial-check-row">
                <span>
                  {hoursMissing ? '○' : '✓'}{' '}
                  <FormattedMessage
                    id={hoursMissing ? 'studio.checklistHoursTodo' : 'studio.checklistHoursDone'}
                  />
                </span>
                {hoursMissing && onOpenHours && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary primo-trial-check-btn"
                    data-testid="studio-checklist-hours"
                    onClick={onOpenHours}
                  >
                    <FormattedMessage id="studio.checklistHoursTodo" />
                  </button>
                )}
              </div>
            )}
            {showTablesCheck && typeof activeTablesCount === 'number' && onOpenTables && (
              <div className="primo-trial-check-row">
                <span>
                  {tablesMissing ? '○' : '✓'}{' '}
                  <FormattedMessage
                    id={tablesMissing ? 'studio.checklistTablesTodo' : 'studio.checklistTablesDone'}
                  />
                </span>
                {tablesMissing && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary primo-trial-check-btn"
                    data-testid="studio-checklist-tables"
                    onClick={onOpenTables}
                  >
                    <FormattedMessage id="horeca.tablePlanTitle" />
                  </button>
                )}
              </div>
            )}
            {hasPublishCheck && (
              <div className="primo-trial-check-row">
                <span>
                  {publishMissing ? '○' : '✓'}{' '}
                  <FormattedMessage
                    id={publishMissing ? 'studio.checklistPublishTodo' : 'studio.checklistPublishDone'}
                  />
                </span>
                {publishMissing && onOpenPublish && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary primo-trial-check-btn"
                    data-testid="studio-checklist-publish"
                    onClick={onOpenPublish}
                  >
                    <FormattedMessage id="publish.goOnlineCta" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {kboReminderKey && (
        <div
          className="primo-trial-kbo-box"
          data-testid={`studio-trial-kbo-milestone-${state.reminderMilestone}`}
          role="status"
        >
          <p className="primo-trial-kbo-text">
            <FormattedMessage id={kboReminderKey} values={{ left: state.daysLeft }} />
          </p>
          <button
            type="button"
            className="primo-btn primo-btn-primary primo-trial-kbo-btn"
            data-testid="studio-trial-kbo-cta"
            onClick={onOpenBusinessDetails}
          >
            <FormattedMessage id="studio.trialKboFillCta" />
          </button>
        </div>
      )}
    </section>
  );
}
