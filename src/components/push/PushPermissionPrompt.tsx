import { useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { BirthDateSelect } from '@/components/BirthDateSelect';
import { IosInstallHint } from '@/components/pwa/IosInstallHint';
import { EMPTY_BIRTH_DATE_PARTS, validateBirthDate, type BirthDateParts } from '@/lib/birthDate';
import {
  isConfirmedAdult,
  markAdultAskShown,
  snoozePushOffer,
  subscribePush,
  type PushSupport,
} from '@/lib/push/pushClient';

type Step = 'offer' | 'ios' | 'denied' | 'adult' | 'done' | 'young' | 'error';

export interface PushPermissionPromptProps {
  venueName: string;
  support: PushSupport;
  /** adult_only venue and the profile has no confirmed 18+ birth date yet (asked once per account). */
  needsAdultAsk: boolean;
  onClose: () => void;
}

/**
 * P10 Deel B — our own soft-ask, shown only AFTER a meaningful action (following the venue, first booking/order),
 * never on the first visit. The browser permission prompt only appears after "Ja, stuur meldingen" (a tap; iOS
 * requires a user gesture). iPhone outside the installed app → the "Zet op beginscherm" explanation (Deel A).
 * adult_only venues: ask once to confirm the birth date (existing profile field); otherwise inbox only.
 */
export function PushPermissionPrompt({ venueName, support, needsAdultAsk, onClose }: PushPermissionPromptProps) {
  const intl = useIntl();
  const { user, refreshAuth } = useAuth();
  const [step, setStep] = useState<Step>(() =>
    support === 'needs-install' ? 'ios' : support === 'subscribed' ? (needsAdultAsk ? 'adult' : 'done') : 'offer',
  );
  const [busy, setBusy] = useState(false);
  const [parts, setParts] = useState<BirthDateParts>({ ...EMPTY_BIRTH_DATE_PARTS });
  const [birthError, setBirthError] = useState<string | null>(null);

  const leaveAdultAsk = () => {
    if (user) markAdultAskShown(user.id);
    onClose();
  };

  const handleAllow = async () => {
    setBusy(true);
    const result = await subscribePush(supabase);
    setBusy(false);
    if (result === 'subscribed') setStep(needsAdultAsk ? 'adult' : 'done');
    else if (result === 'denied') setStep('denied');
    else setStep('error');
  };

  const handleLater = () => {
    snoozePushOffer();
    onClose();
  };

  const handleSaveBirthDate = async () => {
    if (!user) return;
    const check = validateBirthDate(parts, { required: true });
    if (!check.valid || !check.iso) {
      const incomplete = !check.valid && check.error === 'incomplete';
      setBirthError(intl.formatMessage({ id: incomplete ? 'auth.birthDateIncomplete' : 'auth.birthDateInvalid' }));
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('profiles').update({ birth_date: check.iso }).eq('id', user.id);
    setBusy(false);
    if (error) {
      setBirthError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    markAdultAskShown(user.id);
    await refreshAuth();
    setStep(isConfirmedAdult({ birth_date: check.iso, birth_date_locked: true }) ? 'done' : 'young');
  };

  return (
    <div className="primo-push-offer-wrap" role="dialog" aria-modal="false" aria-labelledby="primo-push-offer-title">
      <section className="primo-card primo-push-offer" data-testid="push-permission-prompt">
        <div className="primo-card-ribbon">
          <FormattedMessage id="push.offerRibbon" />
        </div>

        {step === 'offer' && (
          <div className="primo-stack" style={{ gap: 10 }}>
            <strong id="primo-push-offer-title" className="primo-heading" style={{ fontSize: 18 }}>
              <FormattedMessage id="push.offerTitle" values={{ venue: venueName }} />
            </strong>
            <p style={{ margin: 0, fontSize: 14.5 }}>
              <FormattedMessage id="push.offerBody" />
            </p>
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="push-permission-allow"
                disabled={busy}
                onClick={() => void handleAllow()}
              >
                <FormattedMessage id={busy ? 'common.loading' : 'push.offerAllow'} />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="push-permission-later"
                onClick={handleLater}
              >
                <FormattedMessage id="push.offerLater" />
              </button>
            </div>
          </div>
        )}

        {step === 'ios' && (
          <div className="primo-stack" style={{ gap: 10 }}>
            <strong id="primo-push-offer-title" className="primo-heading" style={{ fontSize: 18 }}>
              <FormattedMessage id="push.iosInstallFirst" />
            </strong>
            <IosInstallHint onDismiss={handleLater} />
          </div>
        )}

        {step === 'adult' && (
          <div className="primo-stack" style={{ gap: 10 }} data-testid="push-adult-ask">
            <strong id="primo-push-offer-title" className="primo-heading" style={{ fontSize: 18 }}>
              <FormattedMessage id="push.adultTitle" />
            </strong>
            <p style={{ margin: 0, fontSize: 14.5 }}>
              <FormattedMessage id="push.adultBody" values={{ venue: venueName }} />
            </p>
            <BirthDateSelect
              idPrefix="push-adult-birthdate"
              testIdPrefix="push-adult-birthdate"
              parts={parts}
              onChange={(next) => {
                setParts(next);
                setBirthError(null);
              }}
              required
              error={birthError}
              hint={intl.formatMessage({ id: 'push.adultHint' })}
            />
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="push-adult-save"
                disabled={busy}
                onClick={() => void handleSaveBirthDate()}
              >
                <FormattedMessage id={busy ? 'common.loading' : 'push.adultSave'} />
              </button>
              <button type="button" className="primo-btn primo-btn-secondary" data-testid="push-adult-skip" onClick={leaveAdultAsk}>
                <FormattedMessage id="push.adultSkip" />
              </button>
            </div>
          </div>
        )}

        {(step === 'done' || step === 'young' || step === 'denied' || step === 'error') && (
          <div className="primo-stack" style={{ gap: 10 }}>
            <p
              id="primo-push-offer-title"
              className={`primo-banner ${step === 'done' ? 'primo-banner--ok' : step === 'error' ? 'primo-banner--err' : ''}`}
              style={{ margin: 0 }}
              role="status"
              data-testid="push-permission-status"
            >
              <FormattedMessage
                id={
                  step === 'done'
                    ? 'push.enabled'
                    : step === 'young'
                      ? 'push.adultInboxOnly'
                      : step === 'denied'
                        ? 'push.denied'
                        : 'push.error'
                }
                values={{ venue: venueName }}
              />
            </p>
            <div className="primo-row">
              <button type="button" className="primo-btn primo-btn-primary" data-testid="push-permission-close" onClick={onClose}>
                <FormattedMessage id="push.close" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
