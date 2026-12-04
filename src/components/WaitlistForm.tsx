import { useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { resolveCategoryName, type CategoryRow } from '@/lib/categories';

interface WaitlistFormProps {
  category: CategoryRow;
  onSuccess?: () => void;
}

export function WaitlistForm({ category, onSuccess }: WaitlistFormProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [isStarter, setIsStarter] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (businessName.trim().length < 2 || contactName.trim().length < 2 || city.trim().length < 2) {
      setError(intl.formatMessage({ id: 'errors.required' }));
      return;
    }

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }

    if (!isSupabaseConfigured) {
      setError(intl.formatMessage({ id: 'errors.network' }));
      return;
    }

    setSubmitting(true);
    const { error: rpcErr } = await supabase.rpc('join_category_waitlist', {
      p_category_id: category.id,
      p_business_name: businessName.trim(),
      p_contact_name: contactName.trim(),
      p_email: email.trim(),
      p_phone: phone.trim() || null,
      p_city: city.trim(),
      p_is_starter: category.starter_allowed ? isStarter : false,
    });
    setSubmitting(false);

    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setSubmitted(true);
    onSuccess?.();
  };

  if (submitted) {
    return (
      <div className="primo-banner primo-banner--ok" role="status" data-testid="waitlist-thanks">
        <strong>
          <FormattedMessage id="onboarding.waitlistThanks" />
        </strong>
      </div>
    );
  }

  return (
    <form className="primo-stack" onSubmit={(e) => void handleSubmit(e)} data-testid="waitlist-form">
      <div className="primo-stack" style={{ gap: 4 }}>
        <h2 className="primo-heading">
          <FormattedMessage id="onboarding.waitlistTitle" /> — {resolveCategoryName(category, locale)}
        </h2>
        <p style={{ margin: 0 }}>
          <FormattedMessage id="onboarding.waitlistBody" />
        </p>
      </div>

      {category.regulated && (
        <div className="primo-banner primo-banner--warn" role="note">
          <FormattedMessage id="onboarding.regulated" />
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      <div className="primo-field">
        <label className="primo-label" htmlFor="waitlist-business-name">
          <FormattedMessage id="onboarding.businessName" />
        </label>
        <input
          id="waitlist-business-name"
          data-testid="waitlist-business-name"
          className="primo-input"
          required
          minLength={2}
          maxLength={120}
          value={businessName}
          onChange={(e) => setBusinessName(e.target.value)}
        />
      </div>

      <div className="primo-field">
        <label className="primo-label" htmlFor="waitlist-contact-name">
          <FormattedMessage id="onboarding.contactName" />
        </label>
        <input
          id="waitlist-contact-name"
          data-testid="waitlist-contact-name"
          className="primo-input"
          required
          minLength={2}
          maxLength={120}
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
        />
      </div>

      <div className="primo-grid-2">
        <div className="primo-field">
          <label className="primo-label" htmlFor="waitlist-email">
            <FormattedMessage id="common.email" />
          </label>
          <input
            id="waitlist-email"
            data-testid="waitlist-email"
            type="email"
            className="primo-input"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={intl.formatMessage({ id: 'auth.emailPlaceholder' })}
          />
        </div>

        <div className="primo-field">
          <label className="primo-label" htmlFor="waitlist-phone">
            <FormattedMessage id="common.phone" /> (<FormattedMessage id="common.optional" />)
          </label>
          <input
            id="waitlist-phone"
            data-testid="waitlist-phone"
            type="tel"
            className="primo-input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
      </div>

      <div className="primo-field">
        <label className="primo-label" htmlFor="waitlist-city">
          <FormattedMessage id="common.city" />
        </label>
        <input
          id="waitlist-city"
          data-testid="waitlist-city"
          className="primo-input"
          required
          minLength={2}
          maxLength={120}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
      </div>

      {category.starter_allowed && (
        <label className="primo-checkbox-row" htmlFor="waitlist-starter">
          <input
            id="waitlist-starter"
            data-testid="waitlist-starter"
            type="checkbox"
            checked={isStarter}
            onChange={(e) => setIsStarter(e.target.checked)}
          />
          <span>
            <FormattedMessage id="onboarding.isStarter" />
          </span>
        </label>
      )}

      <div>
        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="waitlist-submit"
          disabled={submitting}
        >
          <FormattedMessage id={submitting ? 'common.loading' : 'onboarding.waitlistSubmit'} />
        </button>
      </div>
    </form>
  );
}
