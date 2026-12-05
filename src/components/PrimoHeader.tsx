import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { useAuth } from '@/auth/AuthProvider';

export function PrimoHeader({ hideHomeTestId = false }: { hideHomeTestId?: boolean } = {}) {
  const intl = useIntl();
  const { locale, setLocale } = useLocale();
  const { user, profile } = useAuth();

  return (
    <header className="primo-topbar">
      <Link
        to="/"
        className="primo-brand-btn"
        data-testid={hideHomeTestId ? undefined : 'nav-home'}
      >
        primo<span className="primo-brand-dot">.</span>
      </Link>
      <nav className="primo-topbar-actions">
        <Link to="/sectoren" className="primo-btn primo-btn-secondary">
          <FormattedMessage id="sectors.navLabel" />
        </Link>
        <Link to="/signup" className="primo-btn primo-btn-secondary">
          <FormattedMessage id="landing.createHub" />
        </Link>
        {profile?.is_admin && (
          <Link to="/admin" className="primo-btn primo-btn-secondary">
            <FormattedMessage id="admin.navLabel" />
          </Link>
        )}
        <button
          type="button"
          className="primo-btn primo-btn-secondary"
          onClick={() => setLocale(locale === 'nl-BE' ? 'en' : 'nl-BE')}
          aria-label={intl.formatMessage({ id: 'me.language' })}
        >
          {locale === 'nl-BE' ? 'EN' : 'NL'}
        </button>
        {user ? (
          <Link to="/me" className="primo-btn primo-btn-accent">
            <FormattedMessage id="mvp.myProfile" />
          </Link>
        ) : (
          <Link to="/login" className="primo-btn primo-btn-primary">
            <FormattedMessage id="landing.login" />
          </Link>
        )}
      </nav>
    </header>
  );
}
