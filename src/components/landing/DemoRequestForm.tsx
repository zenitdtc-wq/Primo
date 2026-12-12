import { useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { submitDemoRequest } from '@/lib/frontpage';

export function DemoRequestForm() {
  const intl = useIntl();
  const [contactName, setContactName] = useState('');
  const [venueName, setVenueName] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setErrorKey(null);
    setBusy(true);
    const res = await submitDemoRequest({ contactName, venueName, contact });
    setBusy(false);

    if (!res.ok) {
      if (res.code === 'invalid') {
        setErrorKey('landing.demoErrorInvalid');
      } else if (res.code === 'rate_limit') {
        setErrorKey('errors.rateLimited');
      } else {
        setErrorKey('errors.generic');
      }
      return;
    }

    setDone(true);
    setContactName('');
    setVenueName('');
    setContact('');
  };

  return (
    <div id="demo" className="primo-lp-demo-box" data-testid="demo-request-form">
      <div className="primo-stack" style={{ gap: 6 }}>
        <h3 className="primo-lp-h3" style={{ color: '#1B1A17' }}>
          <FormattedMessage id="landing.demoTitle" />
        </h3>
        <p style={{ margin: 0, color: '#3A3833', maxWidth: '48ch' }}>
          <FormattedMessage id="landing.demoSubtitle" />
        </p>
      </div>

      {done ? (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="demo-thanks">
          <FormattedMessage id="landing.demoThanks" />
        </div>
      ) : (
        <form onSubmit={(ev) => void handleSubmit(ev)} className="primo-lp-demo-form" noValidate>
          {errorKey && (
            <div className="primo-banner primo-banner--err" role="alert" style={{ gridColumn: '1 / -1' }}>
              <FormattedMessage id={errorKey} />
            </div>
          )}

          <label className="primo-lp-field">
            <span>
              <FormattedMessage id="landing.demoNameLabel" />
            </span>
            <input
              type="text"
              className="primo-lp-input"
              data-testid="demo-name"
              autoComplete="name"
              value={contactName}
              onChange={(ev) => setContactName(ev.target.value)}
              required
            />
          </label>

          <label className="primo-lp-field">
            <span>
              <FormattedMessage id="landing.demoVenueLabel" />
            </span>
            <input
              type="text"
              className="primo-lp-input"
              data-testid="demo-venue"
              autoComplete="organization"
              value={venueName}
              onChange={(ev) => setVenueName(ev.target.value)}
              required
            />
          </label>

          <label className="primo-lp-field">
            <span>
              <FormattedMessage id="landing.demoContactLabel" />
            </span>
            <input
              type="text"
              className="primo-lp-input"
              data-testid="demo-contact"
              value={contact}
              onChange={(ev) => setContact(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'landing.demoContactPlaceholder' })}
              required
            />
          </label>

          <div className="primo-lp-demo-submit-wrap">
            <button
              type="submit"
              className="primo-lp-btn primo-lp-btn--dark"
              data-testid="demo-submit"
              disabled={busy}
            >
              <FormattedMessage id={busy ? 'common.loading' : 'landing.demoSubmit'} />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
