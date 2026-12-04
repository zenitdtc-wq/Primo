import { Link } from 'react-router-dom';
import { FormattedMessage } from 'react-intl';
import { PrimoHeader } from '@/components/PrimoHeader';
import { OnePigeonTag } from '@/components/OnePigeonTag';

const DEMO_VENUES = [
  { slug: 'cafe-de-linde', name: 'Café De Linde', skin: 'bistro' },
  { slug: 'salon-velours', name: 'Salon Velours', skin: 'salon' },
] as const;

export function LandingPage() {
  return (
    <div className="primo-stage" data-skin="bistro">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="landing.heroKicker" />
          </div>
          <div className="primo-stack">
            <div className="primo-gloss primo-stack">
              <h1 className="primo-display">
                <FormattedMessage id="landing.heroTitle" />
              </h1>
              <p style={{ margin: 0, maxWidth: '62ch' }}>
                <FormattedMessage id="landing.heroSubtitle" />
              </p>
              <div className="primo-row">
                <Link to="/login" className="primo-btn primo-btn-primary">
                  <FormattedMessage id="landing.login" />
                </Link>
                <Link to="/v/cafe-de-linde" className="primo-btn primo-btn-secondary">
                  <FormattedMessage id="mvp.openHub" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="landing.benefitsTitle" />
          </div>
          <div className="primo-grid-2">
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitStamgastTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitStamgastBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitPrimeurTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitPrimeurBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack">
              <h2 className="primo-heading">
                <FormattedMessage id="landing.benefitOrderCodeTitle" />
              </h2>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.benefitOrderCodeBody" />
              </p>
            </article>
            <article className="primo-list-item primo-stack" style={{ position: 'relative' }}>
              <span className="primo-sticker" style={{ top: -12, right: 10 }}>
                <FormattedMessage id="mvp.demoBadge" />
              </span>
              <h2 className="primo-heading">
                <FormattedMessage id="landing.forVenues" />
              </h2>
              <div className="primo-row">
                {DEMO_VENUES.map((v) => (
                  <Link key={v.slug} to={`/v/${v.slug}`} className="primo-btn primo-btn-secondary">
                    {v.name}
                  </Link>
                ))}
              </div>
            </article>
          </div>
        </section>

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
