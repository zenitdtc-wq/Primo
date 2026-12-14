import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { isValidKbo } from '@/lib/kbo';
import {
  fetchAllCategories,
  resolveCategoryName,
  resolveCategoryPitch,
  resolveYourVenueLabel,
  type CategoryRow,
} from '@/lib/categories';
import { formatPrimoShortCode } from '@/qr/generate';
import { PrimoHeader } from '@/components/PrimoHeader';
import { CategoryPicker } from '@/components/CategoryPicker';
import { WaitlistForm } from '@/components/WaitlistForm';
import { CategoryHubPreview } from '@/components/looks/CategoryHubPreview';

const SIGNUP_IDEM_STORAGE_KEY = 'primo:signup-idempotency-key';

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `signup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateSignupIdempotencyKey(forceNew = false): string {
  try {
    if (!forceNew) {
      const existing = window.sessionStorage.getItem(SIGNUP_IDEM_STORAGE_KEY);
      if (existing && existing.trim().length >= 8) {
        return existing;
      }
    }
    const fresh = generateIdempotencyKey();
    window.sessionStorage.setItem(SIGNUP_IDEM_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateIdempotencyKey();
  }
}

export function SignupPage() {
  const intl = useIntl();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { locale } = useLocale();
  const { user, myVenues = [], refreshAuth } = useAuth();

  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CategoryRow | null>(null);

  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [kboNumber, setKboNumber] = useState('');
  const [licenceNote, setLicenceNote] = useState('');
  const [isStarter, setIsStarter] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmAnotherOpen, setConfirmAnotherOpen] = useState(false);
  const [confirmedNewVenue, setConfirmedNewVenue] = useState(false);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(getOrCreateSignupIdempotencyKey(false));

  const ownedVenues = (() => {
    const owned = myVenues.filter((v) => v.role === 'owner');
    const nonPaused = owned.filter((v) => v.pilot_status !== 'paused');
    return nonPaused.length > 0 ? nonPaused : owned;
  })();
  const draftVenue = ownedVenues.find((v) => v.status === 'draft') ?? null;
  const primaryOwnedVenue = draftVenue ?? ownedVenues[0] ?? null;
  const showExistingOwnerGuard = Boolean(user && primaryOwnedVenue && !confirmedNewVenue);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await fetchAllCategories();
        if (!active) return;
        setCategories(list);
        const paramSlug = searchParams.get('category')?.trim().toLowerCase();
        if (paramSlug) {
          const found = list.find((c) => c.slug === paramSlug) ?? null;
          setSelected(found);
        }
      } catch {
        if (active) setError(intl.formatMessage({ id: 'errors.network' }));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [intl, searchParams]);

  const handleSelectCategory = (cat: CategoryRow) => {
    setSelected(cat);
    setError(null);
    setSearchParams({ category: cat.slug }, { replace: true });
  };

  const handleClearSelection = () => {
    setSelected(null);
    setError(null);
    setSearchParams({}, { replace: true });
  };

  const handleCreateVenue = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || selected.status !== 'live' || submittingRef.current) return;
    setError(null);

    if (businessName.trim().length < 2 || city.trim().length < 2) {
      setError(intl.formatMessage({ id: 'errors.required' }));
      return;
    }

    if (kboNumber.trim() && !isValidKbo(kboNumber.trim())) {
      setError(intl.formatMessage({ id: 'errors.kboInvalid' }));
      return;
    }

    if (!isSupabaseConfigured) {
      setError(intl.formatMessage({ id: 'errors.network' }));
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('create_venue_onboarding', {
        p_category_id: selected.id,
        p_name: businessName.trim(),
        p_city: city.trim(),
        p_kbo_number: kboNumber.trim() || null,
        p_is_starter: selected.starter_allowed ? isStarter : false,
        p_licence_note: selected.regulated ? licenceNote.trim() || null : null,
        p_idempotency_key: idempotencyKeyRef.current,
      });

      if (rpcErr || !data || typeof data !== 'object' || !('slug' in data)) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }

      const createdSlug = String((data as { slug: string }).slug);
      await refreshAuth();
      navigate(`/studio/${createdSlug}`);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConfirmAddAnother = () => {
    idempotencyKeyRef.current = getOrCreateSignupIdempotencyKey(true);
    setConfirmAnotherOpen(false);
    setConfirmedNewVenue(true);
  };

  const stageSkin = selected ? selected.look_slug : 'bistro';
  const stageTone = selected ? selected.tone : 'normal';
  const yourVenueFallback = intl.formatMessage({ id: 'common.yourVenue' });

  return (
    <div className="primo-stage" data-skin={stageSkin} data-tone={stageTone}>
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="onboarding.title" />
          </div>
          <div className="primo-stack">
            <h1 className={stageTone === 'sober' ? 'primo-heading' : 'primo-display'}>
              <FormattedMessage id="onboarding.chooseCategory" />
            </h1>
            <p style={{ margin: 0 }}>
              <FormattedMessage id="onboarding.prefillHint" />
            </p>
          </div>
        </section>

        {error && !selected && (
          <div className="primo-banner primo-banner--err" role="alert">
            {error}
          </div>
        )}

        {showExistingOwnerGuard && primaryOwnedVenue ? (
          <section
            className="primo-card primo-card--calm primo-stack"
            data-testid="signup-existing-venue-guard"
          >
            <h2 className="primo-heading" style={{ fontSize: 22 }}>
              <FormattedMessage
                id="onboarding.alreadyOwnTitle"
                values={{ name: primaryOwnedVenue.name }}
              />
            </h2>
            <p style={{ margin: 0 }}>
              <FormattedMessage
                id={draftVenue ? 'onboarding.resumeDraftHint' : 'onboarding.alreadyOwnBody'}
              />
            </p>
            {primaryOwnedVenue.primo_code && (
              <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
                <FormattedMessage id="me.primoCodeLabel" />:{' '}
                <code>{formatPrimoShortCode(primaryOwnedVenue.primo_code)}</code>
              </p>
            )}
            <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <Link
                to={`/studio/${primaryOwnedVenue.slug}`}
                className="primo-btn primo-btn-primary"
                data-testid="signup-go-studio"
              >
                <FormattedMessage
                  id={draftVenue ? 'onboarding.resumeDraft' : 'onboarding.goToStudio'}
                />
              </Link>
              {!confirmAnotherOpen && (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="signup-add-another"
                  onClick={() => setConfirmAnotherOpen(true)}
                >
                  <FormattedMessage id="onboarding.addAnotherVenue" />
                </button>
              )}
            </div>

            {confirmAnotherOpen && (
              <div
                className="primo-banner primo-banner--warn primo-stack"
                data-testid="signup-add-another-confirm"
                role="region"
              >
                <strong>
                  <FormattedMessage id="onboarding.addAnotherConfirmTitle" />
                </strong>
                <p style={{ margin: 0 }}>
                  <FormattedMessage id="onboarding.addAnotherConfirmBody" />
                </p>
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="signup-add-another-confirm-btn"
                    onClick={handleConfirmAddAnother}
                  >
                    <FormattedMessage id="onboarding.addAnotherConfirmCta" />
                  </button>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={() => setConfirmAnotherOpen(false)}
                  >
                    <FormattedMessage id="common.cancel" />
                  </button>
                </div>
              </div>
            )}
          </section>
        ) : loading ? (
          <section className="primo-card primo-card--calm">
            <FormattedMessage id="common.loading" />
          </section>
        ) : !selected ? (
          <section className="primo-card primo-card--calm">
            <CategoryPicker categories={categories} onSelect={handleSelectCategory} />
          </section>
        ) : (
          <section className="primo-card primo-card--calm primo-stack">
            <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="primo-stack" style={{ gap: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  <FormattedMessage id="onboarding.selectedCategory" />
                </span>
                <div className="primo-row" style={{ alignItems: 'center' }}>
                  <span
                    className="primo-cat-swatch"
                    style={{ backgroundColor: selected.accent_color }}
                    aria-hidden="true"
                  />
                  <strong style={{ fontSize: 18 }}>{resolveCategoryName(selected, locale)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={handleClearSelection}
              >
                <FormattedMessage id="onboarding.changeCategory" />
              </button>
            </div>

            {selected.status === 'excluded' && (
              <div className="primo-banner primo-banner--err" role="alert" data-testid="signup-excluded-banner">
                <strong>
                  <FormattedMessage id="onboarding.excluded" />
                </strong>
                <div>
                  <FormattedMessage id="onboarding.excludedHint" />
                </div>
              </div>
            )}

            {(selected.status === 'coming_soon' || selected.status === 'later') && (
              <WaitlistForm category={selected} />
            )}

            {selected.status === 'live' && (
              <div className="primo-stack">
                <div className="primo-sector-preview">
                  <div className="primo-stack" style={{ gap: 2 }}>
                    <strong>{resolveYourVenueLabel(selected, locale, yourVenueFallback, businessName)}</strong>
                    <span style={{ fontSize: 14 }}>{resolveCategoryPitch(selected, locale)}</span>
                  </div>
                  <span className="primo-badge primo-badge--ok">
                    ✓ <FormattedMessage id="sectors.statusLive" />
                  </span>
                </div>

                <CategoryHubPreview
                  category={selected}
                  customBusinessName={businessName}
                  testId="onboarding-phone-preview"
                />

                {selected.slug === 'wellnessmassage' && (
                  <div className="primo-banner primo-banner--warn" role="note" data-testid="massage-notice">
                    <FormattedMessage id="legal.massageNotice" />
                  </div>
                )}

                {selected.regulated && (
                  <div className="primo-banner primo-banner--warn" role="note">
                    <FormattedMessage id="onboarding.regulated" />
                  </div>
                )}

                {selected.tone === 'sober' && (
                  <div className="primo-banner" role="note">
                    <FormattedMessage id="sectors.soberNotice" />
                  </div>
                )}

                {error && (
                  <div className="primo-banner primo-banner--err" role="alert">
                    {error}
                  </div>
                )}

                {!user ? (
                  <div className="primo-stack">
                    <Link
                      to={`/login?next=${encodeURIComponent(`/signup?category=${selected.slug}`)}`}
                      className="primo-btn primo-btn-primary"
                      data-testid="signup-login-cta"
                    >
                      <FormattedMessage id="onboarding.loginToCreate" />
                    </Link>
                  </div>
                ) : (
                  <form
                    className="primo-stack"
                    onSubmit={(e) => void handleCreateVenue(e)}
                    data-testid="signup-onboarding-form"
                  >
                    <div className="primo-grid-2">
                      <div className="primo-field">
                        <label className="primo-label" htmlFor="signup-business-name">
                          <FormattedMessage id="onboarding.businessName" />
                        </label>
                        <input
                          id="signup-business-name"
                          data-testid="signup-business-name"
                          className="primo-input"
                          required
                          minLength={2}
                          maxLength={120}
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          placeholder={resolveYourVenueLabel(selected, locale, yourVenueFallback)}
                        />
                      </div>

                      <div className="primo-field">
                        <label className="primo-label" htmlFor="signup-city">
                          <FormattedMessage id="common.city" />
                        </label>
                        <input
                          id="signup-city"
                          data-testid="signup-city"
                          className="primo-input"
                          required
                          minLength={2}
                          maxLength={120}
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="primo-field">
                      <label className="primo-label" htmlFor="signup-kbo">
                        <FormattedMessage id="onboarding.kboOptional" />
                      </label>
                      <input
                        id="signup-kbo"
                        data-testid="signup-kbo"
                        className="primo-input"
                        inputMode="numeric"
                        value={kboNumber}
                        onChange={(e) => setKboNumber(e.target.value)}
                        placeholder="0123.456.789"
                      />
                    </div>

                    {selected.regulated && (
                      <div className="primo-field">
                        <label className="primo-label" htmlFor="signup-licence">
                          <FormattedMessage id="onboarding.licenceLabel" />
                        </label>
                        <input
                          id="signup-licence"
                          data-testid="signup-licence"
                          className="primo-input"
                          value={licenceNote}
                          onChange={(e) => setLicenceNote(e.target.value)}
                        />
                      </div>
                    )}

                    {selected.starter_allowed && (
                      <label className="primo-checkbox-row" htmlFor="signup-starter-toggle">
                        <input
                          id="signup-starter-toggle"
                          data-testid="signup-starter-toggle"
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
                        data-testid="signup-submit"
                        disabled={submitting}
                      >
                        <FormattedMessage id={submitting ? 'common.loading' : 'onboarding.createVenueCta'} />
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
