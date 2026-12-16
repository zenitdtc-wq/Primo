import { FormattedMessage } from 'react-intl';
import { computeTrialKboReminder, TRIAL_TOTAL_DAYS } from '@/lib/venueDetails';

interface StudioTrialKboBannerProps {
  createdAt: string | null | undefined;
  kboNumber: string | null | undefined;
  pilotStatus?: string | null;
  isDemo?: boolean;
  isOwner: boolean;
  onOpenBusinessDetails: () => void;
  now?: Date;
}

export function StudioTrialKboBanner({
  createdAt,
  kboNumber,
  pilotStatus,
  isDemo = false,
  isOwner,
  onOpenBusinessDetails,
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
