import { useCallback, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { resolveCategoryName, type CategoryRow } from '@/lib/categories';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { invokeTurnstileAction, mapTurnstileErrorToI18nKey } from '@/lib/turnstile';

interface TipVenueFormProps {
  categories: CategoryRow[];
  initialBusinessName?: string;
  compact?: boolean;
}

export function TipVenueForm({ categories, initialBusinessName = '', compact = false }: TipVenueFormProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const [businessName, setBusinessName] = useState(initialBusinessName);
  const [categoryId, setCategoryId] = useState('');
  const [city, setCity] = useState('');
  const [contact, setContact] = useState('');
  const [suggestedByEmail, setSuggestedByEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const handleTurnstileToken = useCallback((token: string | null) => setTurnstileToken(token), []);

  const selectableCategories = categories.filter((c) => c.status !== 'excluded');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (businessName.trim().length < 2 || city.trim().length < 2) {
      setError(intl.formatMessage({ id: 'errors.required' }));
      return;
    }

    if (suggestedByEmail.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(suggestedByEmail.trim())) {
      setError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }

    if (!isSupabaseConfigured) {
      setError(intl.formatMessage({ id: 'errors.network' }));
      return;
    }

    if (!turnstileToken) {
      setError(intl.formatMessage({ id: 'turnstile.required' }));
      return;
    }

    setSubmitting(true);
    const { error: rpcErr } = await invokeTurnstileAction('tip_venue', turnstileToken, {
      p_business_name: businessName.trim(),
      p_category_id: categoryId || null,
      p_city: city.trim(),
      p_contact: contact.trim() || null,
      p_suggested_by_email: suggestedByEmail.trim() || null,
    });
    setTurnstileResetKey((k) => k + 1);
    setSubmitting(false);

    if (rpcErr) {
      const msg = rpcErr.message ?? '';
      const isRateLimited = /GUEST_RATE_LIMIT|Daily suggestion limit/i.test(msg);
      const turnstileKey = mapTurnstileErrorToI18nKey(rpcErr);
      setError(
        intl.formatMessage({
          id: isRateLimited ? 'guest.errors.rateLimit' : turnstileKey ?? 'errors.generic',
        }),
      );
      return;
    }

    setSubmitted(true);
  };

  if (submitted) {
    return (
      <div className="primo-banner primo-banner--ok" role="status" data-testid="tip-thanks">
        <strong>
          <FormattedMessage id="landing.tipThanks" />
        </strong>
      </div>
    );
  }

  return (
    <form className="primo-stack" onSubmit={(e) => void handleSubmit(e)} data-testid="tip-venue-form">
      {!compact && (
        <div className="primo-stack" style={{ gap: 4 }}>
          <h2 className="primo-heading">
            <FormattedMessage id="landing.tipTitle" />
          </h2>
          <p style={{ margin: 0 }}>
            <FormattedMessage id="landing.tipBody" />
          </p>
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      <div className="primo-grid-2">
        <div className="primo-field">
          <label className="primo-label" htmlFor={`tip-business-name-${compact ? 'c' : 'f'}`}>
            <FormattedMessage id="onboarding.businessName" />
          </label>
          <input
            id={`tip-business-name-${compact ? 'c' : 'f'}`}
            data-testid="tip-business-name"
            className="primo-input"
            required
            minLength={2}
            maxLength={120}
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
          />
        </div>

        <div className="primo-field">
          <label className="primo-label" htmlFor={`tip-city-${compact ? 'c' : 'f'}`}>
            <FormattedMessage id="common.city" />
          </label>
          <input
            id={`tip-city-${compact ? 'c' : 'f'}`}
            data-testid="tip-city"
            className="primo-input"
            required
            minLength={2}
            maxLength={120}
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
        </div>
      </div>

      <div className="primo-grid-2">
        <div className="primo-field">
          <label className="primo-label" htmlFor={`tip-category-${compact ? 'c' : 'f'}`}>
            <FormattedMessage id="tip.categoryOptional" />
          </label>
          <select
            id={`tip-category-${compact ? 'c' : 'f'}`}
            data-testid="tip-category"
            className="primo-input"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">—</option>
            {selectableCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {resolveCategoryName(cat, locale)}
              </option>
            ))}
          </select>
        </div>

        <div className="primo-field">
          <label className="primo-label" htmlFor={`tip-contact-${compact ? 'c' : 'f'}`}>
            <FormattedMessage id="tip.contactOptional" />
          </label>
          <input
            id={`tip-contact-${compact ? 'c' : 'f'}`}
            data-testid="tip-contact"
            className="primo-input"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
          />
        </div>
      </div>

      <div className="primo-field">
        <label className="primo-label" htmlFor={`tip-email-${compact ? 'c' : 'f'}`}>
          <FormattedMessage id="tip.emailOptional" />
        </label>
        <input
          id={`tip-email-${compact ? 'c' : 'f'}`}
          data-testid="tip-email"
          type="email"
          className="primo-input"
          value={suggestedByEmail}
          onChange={(e) => setSuggestedByEmail(e.target.value)}
          placeholder={intl.formatMessage({ id: 'auth.emailPlaceholder' })}
        />
      </div>

      <TurnstileWidget
        required
        action="tip_venue"
        onToken={handleTurnstileToken}
        resetKey={turnstileResetKey}
        testId="turnstile-tip-venue"
      />

      <div>
        <button
          type="submit"
          className="primo-btn primo-btn-accent"
          data-testid="tip-submit"
          disabled={submitting || !turnstileToken}
        >
          <FormattedMessage id={submitting ? 'common.loading' : 'tip.submit'} />
        </button>
      </div>
    </form>
  );
}
