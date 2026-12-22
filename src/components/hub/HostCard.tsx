import { FormattedMessage, useIntl } from 'react-intl';
import { HostAvatar } from '@/components/host/HostAvatar';
import {
  hasVisibleHostCard,
  resolveHostGreetingKey,
  type HostAvatarMood,
  type VenueHostProfile,
} from '@/lib/hostProfile';
import type { CustomerLevelInfo } from '@/lib/customerLevelsAndCrowd';

export interface HostCardProps {
  host: VenueHostProfile | null | undefined;
  venueName: string;
  isCheckedIn?: boolean;
  /** Optional mood override (e.g. live mood preview inside Studio "Over mij") */
  moodOverride?: HostAvatarMood;
  /** Render even when name & hello are empty (used in Studio live preview) */
  forcePreview?: boolean;
  now?: Date;
  /** Optional customer loyalty level info (P07f) — shown only for the customer themself */
  customerLevel?: CustomerLevelInfo | null;
  isLoggedIn?: boolean;
  isSober?: boolean;
}

/**
 * Customer Nu-tab host greeting card matching `hostCard()` + `hostHello()` in public/demo/index.html.
 * Winks automatically when the customer is checked in ("Ik ben er", wired in P07d).
 */
export function HostCard({
  host,
  venueName,
  isCheckedIn = false,
  moodOverride,
  forcePreview = false,
  now,
  customerLevel = null,
  isLoggedIn = false,
  isSober = false,
}: HostCardProps) {
  const intl = useIntl();

  if (!host) return null;
  if (!forcePreview && !hasVisibleHostCard(host)) return null;

  const greetingKey = resolveHostGreetingKey(now);
  const greetingPrefix = intl.formatMessage({ id: greetingKey });
  const mood: HostAvatarMood =
    moodOverride ?? (isCheckedIn ? 'wink' : host.avatar_config.defaultMood || 'happy');

  const displayName = host.name || intl.formatMessage({ id: 'host.previewPlaceholderName' });
  const levelBody = customerLevel
    ? intl.formatMessage({ id: customerLevel.messageKey }, { zaak: venueName })
    : null;
  const baseHello =
    levelBody ??
    (host.hello || intl.formatMessage({ id: 'host.welcomeFallback' }, { name: venueName }));

  const messageText = isCheckedIn
    ? intl.formatMessage(
        { id: 'host.checkedInGreeting' },
        {
          greeting: greetingPrefix,
          hello: baseHello,
        },
      )
    : `${greetingPrefix}! ${baseHello}`;

  const showLevelBadge = Boolean(customerLevel && isLoggedIn && !isSober);

  return (
    <section
      className="primo-hcard"
      data-testid="host-card"
      aria-label={intl.formatMessage({ id: 'host.cardAria' }, { name: displayName })}
    >
      <HostAvatar
        mode={host.avatar_mode}
        config={host.avatar_config}
        avatarUrl={host.avatar_url}
        name={displayName}
        mood={mood}
        size={72}
        testId="host-card-avatar"
      />
      <div className="primo-hbub">
        <div className="primo-hbub-head">
          <strong className="primo-hbub-name">{displayName}</strong>
          {host.role && <span className="primo-hbub-role">· {host.role}</span>}
          {showLevelBadge && customerLevel && (
            <span className="primo-level-pill" data-testid="host-level-badge">
              <FormattedMessage id={customerLevel.labelKey} />
            </span>
          )}
        </div>
        <p
          className="primo-hbub-text"
          data-testid={customerLevel ? 'host-level-message' : undefined}
        >
          {messageText}
        </p>
        {isCheckedIn && (
          <span className="primo-hbub-here">
            <FormattedMessage id="host.hereBadge" />
          </span>
        )}
      </div>
    </section>
  );
}
