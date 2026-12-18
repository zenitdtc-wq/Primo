import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { formatKbo, formatKboWithBe, isValidKbo } from '@/lib/kbo';
import {
  isValidBelgianPhone,
  isValidEmail,
  TAGLINE_MAX_CHARS,
  type VenueBusinessDetails,
} from '@/lib/venueDetails';
import { MfaGate } from '@/components/MfaGate';

interface StudioBusinessDetailsPanelProps {
  venueId: string;
  isOwner: boolean;
  onSaved: () => Promise<void>;
}

export function StudioBusinessDetailsPanel({
  venueId,
  isOwner,
  onSaved,
}: StudioBusinessDetailsPanelProps) {
  const intl = useIntl();
  const { aal } = useAuth();

  const [loading, setLoading] = useState(true);
  const [details, setDetails] = useState<VenueBusinessDetails | null>(null);

  // Public customer-visible fields (public.venues)
  const [tagline, setTagline] = useState('');
  const [publicEmail, setPublicEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappSame, setWhatsappSame] = useState(false);
  const [whatsappCustom, setWhatsappCustom] = useState('');
  const [address, setAddress] = useState('');
  const [postcode, setPostcode] = useState('');
  const [city, setCity] = useState('');

  // Private Primo & billing fields (public.venue_billing + KBO) — owner + 2FA to modify
  const [primoEmail, setPrimoEmail] = useState('');
  const [billingEmailDifferent, setBillingEmailDifferent] = useState(false);
  const [billingEmail, setBillingEmail] = useState('');
  const [kboNumber, setKboNumber] = useState('');
  const [legalName, setLegalName] = useState('');
  const [billingAddress, setBillingAddress] = useState('');

  const [unlockBillingMfa, setUnlockBillingMfa] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [savingBilling, setSavingBilling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hydrate = useCallback((row: VenueBusinessDetails) => {
    setDetails(row);
    setTagline(row.tagline ?? '');
    setPublicEmail(row.public_email ?? '');
    const p = row.phone ?? '';
    const w = row.whatsapp ?? '';
    setPhone(p);
    if (p && w && p.trim() === w.trim()) {
      setWhatsappSame(true);
      setWhatsappCustom('');
    } else {
      setWhatsappSame(false);
      setWhatsappCustom(w);
    }
    setAddress(row.address ?? '');
    setPostcode(row.postcode ?? '');
    setCity(row.city ?? '');

    if (row.can_view_billing) {
      setPrimoEmail(row.primo_email ?? '');
      const hasDiffBilling = Boolean(
        row.billing_email && row.billing_email.trim() !== (row.primo_email ?? '').trim(),
      );
      setBillingEmailDifferent(hasDiffBilling);
      setBillingEmail(hasDiffBilling ? (row.billing_email ?? '') : '');
      setKboNumber(row.kbo_number ? formatKboWithBe(row.kbo_number) : '');
      setLegalName(row.legal_name ?? '');
      setBillingAddress(row.billing_address ?? '');
    }
  }, []);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    const { data, error: rpcErr } = await supabase.rpc('get_venue_business_details', {
      p_venue_id: venueId,
    });
    if (!rpcErr && data && typeof data === 'object') {
      hydrate(data as VenueBusinessDetails);
    }
    setLoading(false);
  }, [venueId, hydrate]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails, isOwner]);

  const effectiveWhatsapp = (): string | null => {
    if (whatsappSame) {
      return phone.trim() || null;
    }
    return whatsappCustom.trim() || null;
  };

  const handleSaveContact = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!isOwner) return;
    setError(null);
    setFeedback(null);

    if (publicEmail.trim() && !isValidEmail(publicEmail)) {
      setError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }
    if (phone.trim() && !isValidBelgianPhone(phone)) {
      setError(intl.formatMessage({ id: 'errors.invalidBelgianPhone' }));
      return;
    }
    const wa = effectiveWhatsapp();
    if (wa && !isValidBelgianPhone(wa)) {
      setError(intl.formatMessage({ id: 'errors.invalidBelgianPhone' }));
      return;
    }

    setSavingContact(true);
    const { data, error: rpcErr } = await supabase.rpc('update_venue_business_details', {
      p_venue_id: venueId,
      p_public_email: publicEmail.trim() || null,
      p_phone: phone.trim() || null,
      p_whatsapp: wa,
      p_address: address.trim() || null,
      p_postcode: postcode.trim() || null,
      p_city: city.trim() || null,
      p_update_billing: false,
      p_tagline: tagline.trim().slice(0, TAGLINE_MAX_CHARS),
      p_update_tagline: true,
    });
    setSavingContact(false);

    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }

    if (data && typeof data === 'object') {
      hydrate(data as VenueBusinessDetails);
    }
    setFeedback(intl.formatMessage({ id: 'studio.businessDetailsSaved' }));
    await onSaved();
  };

  const handleSaveBilling = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!isOwner) return;
    setError(null);
    setFeedback(null);

    if (!primoEmail.trim() || !isValidEmail(primoEmail)) {
      setError(intl.formatMessage({ id: 'errors.invalidEmail' }));
      return;
    }
    if (billingEmailDifferent) {
      if (!billingEmail.trim() || !isValidEmail(billingEmail)) {
        setError(intl.formatMessage({ id: 'errors.billingEmailInvalid' }));
        return;
      }
    }
    if (kboNumber.trim() && !isValidKbo(kboNumber.trim())) {
      setError(intl.formatMessage({ id: 'errors.kboInvalid' }));
      return;
    }

    setSavingBilling(true);
    const { data, error: rpcErr } = await supabase.rpc('update_venue_business_details', {
      p_venue_id: venueId,
      p_public_email: publicEmail.trim() || null,
      p_phone: phone.trim() || null,
      p_whatsapp: effectiveWhatsapp(),
      p_address: address.trim() || null,
      p_postcode: postcode.trim() || null,
      p_city: city.trim() || null,
      p_kbo_number: kboNumber.trim() ? formatKbo(kboNumber.trim()) : null,
      p_primo_email: primoEmail.trim(),
      p_billing_email: billingEmailDifferent && billingEmail.trim() ? billingEmail.trim() : null,
      p_legal_name: legalName.trim() || null,
      p_billing_address: billingAddress.trim() || null,
      p_update_billing: true,
    });
    setSavingBilling(false);

    if (rpcErr) {
      const msg = rpcErr.message || '';
      if (msg.includes('2FA') || msg.includes('aal2')) {
        setError(intl.formatMessage({ id: 'studio.businessDetailsMfaNotice' }));
      } else {
        setError(intl.formatMessage({ id: 'errors.forbidden' }));
      }
      return;
    }

    if (data && typeof data === 'object') {
      hydrate(data as VenueBusinessDetails);
    }
    setFeedback(intl.formatMessage({ id: 'studio.businessDetailsSaved' }));
    await onSaved();
  };

  return (
    <section
      className="primo-card primo-stack"
      data-testid="studio-business-details"
      id="studio-business-details"
    >
      <div className="primo-card-ribbon">
        <FormattedMessage id="studio.businessDetailsTitle" />
      </div>

      {loading ? (
        <p style={{ margin: 0 }}>
          <FormattedMessage id="common.loading" />
        </p>
      ) : !isOwner ? (
        <div className="primo-banner" role="note" data-testid="studio-business-owner-only">
          <FormattedMessage id="studio.businessDetailsOwnerOnly" />
        </div>
      ) : (
        <div className="primo-stack" style={{ gap: 16 }}>
          {feedback && (
            <div className="primo-banner primo-banner--ok" role="status" data-testid="studio-business-saved">
              {feedback}
            </div>
          )}
          {error && (
            <div className="primo-banner primo-banner--err" role="alert" data-testid="studio-business-error">
              {error}
            </div>
          )}

          {/* Public customer-visible contact block */}
          <form
            className="primo-details-block"
            onSubmit={(e) => void handleSaveContact(e)}
            data-testid="studio-business-contact-form"
            noValidate
          >
            <div className="primo-details-block-head">
              <h2 className="primo-details-block-title">
                <FormattedMessage id="onboarding.publicSectionTitle" />
              </h2>
              <span className="primo-visibility-pill">
                <FormattedMessage id="onboarding.visibilityPublic" />
              </span>
            </div>

            <div className="primo-field">
              <label
                className="primo-label"
                htmlFor="studio-tagline"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}
              >
                <span>
                  <FormattedMessage id="studio.taglineLabel" />
                </span>
                <small style={{ fontSize: 12, color: 'var(--p-muted)', fontWeight: 700 }}>
                  {tagline.length}/{TAGLINE_MAX_CHARS}
                </small>
              </label>
              <input
                id="studio-tagline"
                data-testid="studio-business-tagline"
                type="text"
                maxLength={TAGLINE_MAX_CHARS}
                className="primo-input"
                value={tagline}
                onChange={(e) => setTagline(e.target.value.slice(0, TAGLINE_MAX_CHARS))}
                placeholder={intl.formatMessage({ id: 'studio.taglinePlaceholder' })}
              />
              <span className="primo-field-hint">
                <FormattedMessage id="studio.taglineHint" />
              </span>
            </div>

            <div className="primo-field">
              <label className="primo-label" htmlFor="studio-public-email">
                <FormattedMessage id="onboarding.publicEmailLabel" />
              </label>
              <input
                id="studio-public-email"
                data-testid="studio-business-public-email"
                type="email"
                className="primo-input"
                value={publicEmail}
                onChange={(e) => setPublicEmail(e.target.value)}
                placeholder={intl.formatMessage({ id: 'onboarding.publicEmailPlaceholder' })}
              />
              <span className="primo-field-hint">
                <FormattedMessage id="onboarding.publicEmailHint" />
              </span>
            </div>

            <div className="primo-field">
              <label className="primo-label" htmlFor="studio-phone">
                <FormattedMessage id="onboarding.phonePublicLabel" />
              </label>
              <input
                id="studio-phone"
                data-testid="studio-business-phone"
                type="tel"
                inputMode="tel"
                className="primo-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={intl.formatMessage({ id: 'onboarding.phonePlaceholder' })}
              />
              <span className="primo-field-hint">
                <FormattedMessage id="onboarding.phonePublicHint" />
              </span>
            </div>

            <label className="primo-checkbox-row" htmlFor="studio-whatsapp-same">
              <input
                id="studio-whatsapp-same"
                data-testid="studio-business-whatsapp-same"
                type="checkbox"
                checked={whatsappSame}
                onChange={(e) => setWhatsappSame(e.target.checked)}
              />
              <span>
                <FormattedMessage id="onboarding.whatsappSame" />
              </span>
            </label>

            {!whatsappSame && (
              <div className="primo-field">
                <label className="primo-label" htmlFor="studio-whatsapp-custom">
                  <FormattedMessage id="studio.whatsappOptionalLabel" />
                </label>
                <input
                  id="studio-whatsapp-custom"
                  data-testid="studio-business-whatsapp"
                  type="tel"
                  inputMode="tel"
                  className="primo-input"
                  value={whatsappCustom}
                  onChange={(e) => setWhatsappCustom(e.target.value)}
                  placeholder={intl.formatMessage({ id: 'onboarding.phonePlaceholder' })}
                />
              </div>
            )}

            <div className="primo-grid-2">
              <div className="primo-field">
                <label className="primo-label" htmlFor="studio-address">
                  <FormattedMessage id="common.address" />
                </label>
                <input
                  id="studio-address"
                  data-testid="studio-business-address"
                  className="primo-input"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
              <div className="primo-field">
                <label className="primo-label" htmlFor="studio-postcode">
                  <FormattedMessage id="common.postcode" />
                </label>
                <input
                  id="studio-postcode"
                  data-testid="studio-business-postcode"
                  className="primo-input"
                  value={postcode}
                  onChange={(e) => setPostcode(e.target.value)}
                />
              </div>
            </div>

            <div className="primo-field">
              <label className="primo-label" htmlFor="studio-city">
                <FormattedMessage id="common.city" />
              </label>
              <input
                id="studio-city"
                data-testid="studio-business-city"
                className="primo-input"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>

            <div>
              <button
                type="submit"
                className="primo-btn primo-btn-secondary"
                data-testid="studio-business-contact-save"
                disabled={savingContact}
              >
                <FormattedMessage
                  id={savingContact ? 'common.loading' : 'studio.businessDetailsContactSave'}
                />
              </button>
            </div>
          </form>

          {/* Private Primo & billing block — owner + 2FA (aal2) required to edit */}
          <div className="primo-details-block primo-details-block--private" data-testid="studio-business-billing-block">
            <div className="primo-details-block-head">
              <h2 className="primo-details-block-title">
                <FormattedMessage id="studio.businessDetailsBillingSection" />
              </h2>
              <span className="primo-visibility-pill primo-visibility-pill--private">
                <FormattedMessage id="onboarding.visibilityPrivate" />
              </span>
            </div>

            {aal !== 'aal2' && !unlockBillingMfa ? (
              <div className="primo-stack" style={{ gap: 10 }} data-testid="studio-business-billing-readonly">
                <div className="primo-banner primo-banner--warn" role="note">
                  <FormattedMessage id="studio.businessDetailsMfaNotice" />
                </div>
                <dl style={{ margin: 0, display: 'grid', gap: 6, fontSize: 14 }}>
                  <div>
                    <strong><FormattedMessage id="onboarding.primoEmailLabel" />:</strong>{' '}
                    <span>{details?.primo_email || '—'}</span>
                  </div>
                  {details?.billing_email && (
                    <div>
                      <strong><FormattedMessage id="onboarding.billingEmailLabel" />:</strong>{' '}
                      <span>{details.billing_email}</span>
                    </div>
                  )}
                  <div>
                    <strong><FormattedMessage id="onboarding.kboLabel" />:</strong>{' '}
                    <span>
                      {details?.kbo_number
                        ? formatKboWithBe(details.kbo_number)
                        : intl.formatMessage({ id: 'studio.kboNotYetFilled' })}
                    </span>
                  </div>
                  <div>
                    <strong><FormattedMessage id="onboarding.legalNameLabel" />:</strong>{' '}
                    <span data-testid="studio-business-legal-name-value">
                      {details?.legal_name || '—'}
                    </span>
                  </div>
                  <div>
                    <strong><FormattedMessage id="onboarding.billingAddressLabel" />:</strong>{' '}
                    <span>{details?.billing_address || '—'}</span>
                  </div>
                </dl>
                <div>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="studio-business-unlock-billing"
                    onClick={() => setUnlockBillingMfa(true)}
                  >
                    <FormattedMessage id="studio.businessDetailsUnlockMfa" />
                  </button>
                </div>
              </div>
            ) : (
              <MfaGate>
                <form
                  className="primo-stack"
                  onSubmit={(e) => void handleSaveBilling(e)}
                  data-testid="studio-business-billing-form"
                  noValidate
                >
                  <div className="primo-field">
                    <label className="primo-label" htmlFor="studio-primo-email">
                      <FormattedMessage id="onboarding.primoEmailLabel" />
                    </label>
                    <input
                      id="studio-primo-email"
                      data-testid="studio-business-primo-email"
                      type="email"
                      className="primo-input"
                      required
                      value={primoEmail}
                      onChange={(e) => setPrimoEmail(e.target.value)}
                    />
                    <span className="primo-field-hint">
                      <FormattedMessage id="onboarding.primoEmailHint" />
                    </span>
                  </div>

                  <label className="primo-checkbox-row" htmlFor="studio-billing-email-toggle">
                    <input
                      id="studio-billing-email-toggle"
                      data-testid="studio-business-billing-email-toggle"
                      type="checkbox"
                      checked={billingEmailDifferent}
                      onChange={(e) => setBillingEmailDifferent(e.target.checked)}
                    />
                    <span>
                      <FormattedMessage id="onboarding.billingEmailDifferent" />
                    </span>
                  </label>

                  {billingEmailDifferent && (
                    <div className="primo-field">
                      <label className="primo-label" htmlFor="studio-billing-email">
                        <FormattedMessage id="onboarding.billingEmailLabel" />
                      </label>
                      <input
                        id="studio-billing-email"
                        data-testid="studio-business-billing-email"
                        type="email"
                        className="primo-input"
                        value={billingEmail}
                        onChange={(e) => setBillingEmail(e.target.value)}
                        placeholder={intl.formatMessage({ id: 'onboarding.billingEmailPlaceholder' })}
                      />
                    </div>
                  )}

                  <div className="primo-field">
                    <label className="primo-label" htmlFor="studio-kbo">
                      <FormattedMessage id="onboarding.kboLabel" />
                    </label>
                    <input
                      id="studio-kbo"
                      data-testid="studio-business-kbo"
                      className="primo-input"
                      inputMode="text"
                      value={kboNumber}
                      onChange={(e) => setKboNumber(e.target.value)}
                      placeholder={intl.formatMessage({ id: 'onboarding.kboPlaceholder' })}
                    />
                    <span className="primo-field-hint">
                      <FormattedMessage id="onboarding.kboHint" />
                    </span>
                  </div>

                  <div className="primo-field">
                    <label className="primo-label" htmlFor="studio-legal-name">
                      <FormattedMessage id="onboarding.legalNameLabel" />
                    </label>
                    <input
                      id="studio-legal-name"
                      data-testid="studio-business-legal-name"
                      className="primo-input"
                      maxLength={160}
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder={intl.formatMessage({ id: 'onboarding.legalNamePlaceholder' })}
                    />
                  </div>

                  <div className="primo-field">
                    <label className="primo-label" htmlFor="studio-billing-address">
                      <FormattedMessage id="onboarding.billingAddressLabel" />
                    </label>
                    <textarea
                      id="studio-billing-address"
                      data-testid="studio-business-billing-address"
                      className="primo-textarea"
                      rows={2}
                      maxLength={280}
                      value={billingAddress}
                      onChange={(e) => setBillingAddress(e.target.value)}
                      placeholder={intl.formatMessage({ id: 'onboarding.billingAddressPlaceholder' })}
                    />
                  </div>

                  <div>
                    <button
                      type="submit"
                      className="primo-btn primo-btn-primary"
                      data-testid="studio-business-save"
                      disabled={savingBilling}
                    >
                      <FormattedMessage
                        id={savingBilling ? 'common.loading' : 'studio.businessDetailsBillingSave'}
                      />
                    </button>
                  </div>
                </form>
              </MfaGate>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
