import { FormattedMessage, useIntl } from 'react-intl';

/**
 * P10 Part A — one-time iPhone/iPad Safari explanation: "Tik op Deel ⎙ en kies Zet op beginscherm".
 * Own simplified illustration (no Apple screenshots). Mentions that push needs the installed app on iPhone.
 * The card ribbon already says "Zet Primo op je beginscherm", so there is no second heading here.
 */
export function IosInstallHint({ onDismiss }: { onDismiss: () => void }) {
  const intl = useIntl();
  return (
    <div className="primo-stack primo-install-ios" data-testid="pwa-ios-hint" style={{ gap: 12 }}>
      <svg
        className="primo-install-illu"
        viewBox="0 0 320 156"
        role="img"
        aria-label={intl.formatMessage({ id: 'pwa.iosHintImageAlt' })}
      >
        {/* Step 2: share sheet row "Zet op beginscherm" with the plus-square icon */}
        <rect x="14" y="6" width="292" height="50" rx="14" fill="#ffffff" stroke="#10142a" strokeWidth="3" />
        <text x="30" y="37" fontFamily="Inter, system-ui, sans-serif" fontSize="17" fontWeight="600" fill="#10142a">
          {intl.formatMessage({ id: 'pwa.iosHintAddLabel' })}
        </text>
        <rect x="262" y="18" width="26" height="26" rx="6" fill="none" stroke="#10142a" strokeWidth="2.6" />
        <path d="M275 24v14M268 31h14" stroke="#10142a" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M160 60v8" stroke="#10142a" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 4" />
        {/* Step 1: Safari bottom bar  <  >  [share]  book  tabs  — share highlighted */}
        <rect x="14" y="72" width="292" height="52" rx="14" fill="#f6f1e7" stroke="#10142a" strokeWidth="3" />
        <path d="M52 90l-8 8 8 8M88 90l8 8-8 8" fill="none" stroke="#2e334a" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="160" cy="98" r="21" fill="#FFB627" stroke="#10142a" strokeWidth="3" />
        <path d="M153 96h-3v14h20v-14h-3" fill="none" stroke="#10142a" strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M160 102V85M154 91l6-6 6 6" fill="none" stroke="#10142a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M222 90c6-2 10-2 12 0v16c-2-2-6-2-12 0zM234 90c2-2 6-2 12 0v16c-6-2-10-2-12 0" fill="none" stroke="#2e334a" strokeWidth="2.2" strokeLinejoin="round" />
        <rect x="266" y="90" width="14" height="14" rx="3" fill="none" stroke="#2e334a" strokeWidth="2.2" />
        <rect x="271" y="86" width="14" height="14" rx="3" fill="#f6f1e7" stroke="#2e334a" strokeWidth="2.2" />
        <text
          x="160"
          y="146"
          textAnchor="middle"
          fontFamily="Inter, system-ui, sans-serif"
          fontSize="14"
          fontWeight="700"
          fill="#10142a"
        >
          {intl.formatMessage({ id: 'pwa.iosHintShareLabel' })}
        </text>
      </svg>
      <p style={{ margin: 0, fontSize: 15 }}>
        <FormattedMessage id="pwa.iosHintStep" />
      </p>
      <p className="primo-banner primo-banner--ok" style={{ margin: 0, fontSize: 13.5 }}>
        <FormattedMessage id="pwa.iosHintPushNote" />
      </p>
      <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="primo-btn primo-btn-primary"
          data-testid="pwa-ios-hint-dismiss"
          onClick={onDismiss}
        >
          <FormattedMessage id="pwa.iosHintDismiss" />
        </button>
      </div>
    </div>
  );
}
