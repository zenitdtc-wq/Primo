import { Link } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import { useInstallPrompt } from '@/lib/pwa/installPrompt';
import { IosInstallHint } from '@/components/pwa/IosInstallHint';

export interface InstallPrimoCardProps {
  /** Extra "Niet nu" button (Studio first-login offer). */
  onLater?: () => void;
  className?: string;
  /** Optional wrapper (e.g. the landing container); only rendered when the card is visible. */
  containerClassName?: string;
}

/**
 * P10 Part A — "Installeer Primo" in the demo card style (thick border, offset shadow, ribbon).
 * Renders nothing unless installing is possible right now:
 *  - Android / desktop: button only after `beforeinstallprompt`, hidden after install / in standalone;
 *  - iPhone / iPad Safari: one-time, dismissible "Zet op beginscherm" hint.
 */
export function InstallPrimoCard({ onLater, className, containerClassName }: InstallPrimoCardProps) {
  const { ui, promptInstall, dismissIosHint } = useInstallPrompt();
  if (ui === 'hidden') return null;

  const card = (
    <section
      className={`primo-card primo-install-card${className ? ` ${className}` : ''}`}
      data-testid="pwa-install-card"
    >
      <div className="primo-card-ribbon">
        <FormattedMessage id="pwa.install" />
      </div>
      {ui === 'ios-hint' ? (
        <IosInstallHint onDismiss={dismissIosHint} />
      ) : (
        <div className="primo-stack" style={{ gap: 12 }}>
          <div className="primo-row" style={{ gap: 14, alignItems: 'center' }}>
            <img src="/icons/icon-192.png" alt="" width={56} height={56} className="primo-install-icon" />
            <div className="primo-stack" style={{ gap: 4 }}>
              <strong className="primo-heading" style={{ fontSize: 18 }}>
                <FormattedMessage id="pwa.installTitle" />
              </strong>
              <p style={{ margin: 0, fontSize: 14.5 }}>
                <FormattedMessage id="pwa.installBody" />
              </p>
            </div>
          </div>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="pwa-install-button"
              onClick={() => void promptInstall()}
            >
              <FormattedMessage id="pwa.installCta" />
            </button>
            {onLater && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="pwa-install-later"
                onClick={onLater}
              >
                <FormattedMessage id="pwa.installLater" />
              </button>
            )}
            <Link to="/gsm" className="primo-install-more" data-testid="pwa-install-more">
              <FormattedMessage id="pwa.installMore" />
            </Link>
          </div>
        </div>
      )}
    </section>
  );
  return containerClassName ? <div className={containerClassName}>{card}</div> : card;
}
