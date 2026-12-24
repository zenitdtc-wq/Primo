import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLocale } from '@/i18n/LocaleProvider';
import { useAuth } from '@/auth/AuthProvider';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';
import { VenueEmblem } from '@/components/chrome/VenueEmblem';

export function PrimoHeader({ hideHomeTestId = false }: { hideHomeTestId?: boolean } = {}) {
  const intl = useIntl();
  const { locale, setLocale } = useLocale();
  const { user, profile, myVenues = [] } = useAuth();
  const { isPro } = usePrimoTheme();
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  const visibleVenues = (() => {
    const active = myVenues.filter((v) => v.pilot_status !== 'paused');
    return active.length > 0 ? active : myVenues;
  })();

  useEffect(() => {
    if (!pickerOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(ev.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  return (
    <header className="primo-topbar">
      <div className="primo-topbar-inner">
        <Link
          to="/"
          className="primo-brand-btn"
          data-testid={hideHomeTestId ? undefined : 'nav-home'}
        >
          primo<span className="primo-brand-dot">.</span>
        </Link>
        <nav className="primo-topbar-actions">
          {user && visibleVenues.length === 1 && visibleVenues[0] && (
            <Link
              to={`/studio/${visibleVenues[0].slug}`}
              className="primo-btn primo-btn-primary"
              data-testid="nav-my-venue"
            >
              <FormattedMessage id="nav.myVenue" />
            </Link>
          )}
          {user && visibleVenues.length > 1 && (
            <div className="primo-nav-venue-wrap" ref={pickerRef}>
              <button
                type="button"
                className="primo-btn primo-btn-primary"
                data-testid="nav-my-venue"
                aria-expanded={pickerOpen}
                aria-haspopup="menu"
                onClick={() => setPickerOpen((open) => !open)}
              >
                <FormattedMessage id="nav.myVenue" /> ▾
              </button>
              {pickerOpen && (
                <div
                  className="primo-nav-venue-picker"
                  role="menu"
                  aria-label={intl.formatMessage({ id: 'nav.myVenuesPicker' })}
                  data-testid="nav-my-venue-picker"
                >
                  <div className="primo-nav-venue-picker-title">
                    <FormattedMessage id="nav.myVenuesPicker" />
                  </div>
                  {visibleVenues.map((v) => (
                    <Link
                      key={v.venue_id}
                      to={`/studio/${v.slug}`}
                      role="menuitem"
                      className="primo-nav-venue-picker-item"
                      onClick={() => setPickerOpen(false)}
                    >
                      {isPro ? (
                        <VenueEmblem name={v.name} logoUrl={v.logo_url} size="sm" />
                      ) : (
                        <span
                          className="primo-cat-swatch"
                          style={{ backgroundColor: v.accent_color || '#E07A5F' }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="primo-nav-venue-picker-name">{v.name}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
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
      </div>
    </header>
  );
}
