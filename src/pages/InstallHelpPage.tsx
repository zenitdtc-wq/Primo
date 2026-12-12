import { Link } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import { PrimoHeader } from '@/components/PrimoHeader';
import { OnePigeonTag } from '@/components/OnePigeonTag';

/**
 * Help page "Hoe zet ik Primo op mijn gsm?" (PRIMO_SPEC.md §11.2).
 * Explains Android Chrome and iPhone Safari home-screen steps without a generic install prompt.
 */
export function InstallHelpPage() {
  return (
    <div className="primo-stage" data-skin="bistro" data-testid="install-help-page">
      <PrimoHeader />
      <main className="primo-shell primo-shell--customer">
        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="pwa.install" />
          </div>
          <div className="primo-stack">
            <h1 className="primo-heading">
              <FormattedMessage id="installHelp.title" />
            </h1>
            <p style={{ margin: 0, maxWidth: '62ch' }}>
              <FormattedMessage id="installHelp.intro" />
            </p>
            <p className="primo-banner primo-banner--ok" style={{ margin: 0 }}>
              <FormattedMessage id="installHelp.noStoreNote" />
            </p>
          </div>
        </section>

        <section className="primo-card primo-card--calm primo-stack" data-testid="install-help-iphone">
          <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="6" y="10" width="16" height="14" rx="2.5" />
              <path d="M14 4v11" />
              <path d="M10 8l4-4 4 4" />
            </svg>
            <h2 className="primo-heading">
              <FormattedMessage id="installHelp.iphoneTitle" />
            </h2>
          </div>
          <ol className="primo-install-steps">
            <li>
              <FormattedMessage id="installHelp.iphoneStep1" />
            </li>
            <li>
              <FormattedMessage id="installHelp.iphoneStep2" />
            </li>
            <li>
              <FormattedMessage id="installHelp.iphoneStep3" />
            </li>
          </ol>
        </section>

        <section className="primo-card primo-card--calm primo-stack" data-testid="install-help-android">
          <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
            <svg
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="currentColor"
              aria-hidden="true"
            >
              <circle cx="14" cy="7" r="2.2" />
              <circle cx="14" cy="14" r="2.2" />
              <circle cx="14" cy="21" r="2.2" />
            </svg>
            <h2 className="primo-heading">
              <FormattedMessage id="installHelp.androidTitle" />
            </h2>
          </div>
          <ol className="primo-install-steps">
            <li>
              <FormattedMessage id="installHelp.androidStep1" />
            </li>
            <li>
              <FormattedMessage id="installHelp.androidStep2" />
            </li>
            <li>
              <FormattedMessage id="installHelp.androidStep3" />
            </li>
          </ol>
        </section>

        <div className="primo-row">
          <Link to="/" className="primo-btn primo-btn-primary">
            <FormattedMessage id="installHelp.backToHome" />
          </Link>
        </div>

        <footer className="primo-toonbank">
          <div className="primo-stack" style={{ gap: 4 }}>
            <strong>
              <FormattedMessage id="landing.tradeName" />
            </strong>
            <span style={{ fontSize: 13 }}>
              <FormattedMessage id="landing.motto" />
            </span>
          </div>
          <OnePigeonTag />
        </footer>
      </main>
    </div>
  );
}
