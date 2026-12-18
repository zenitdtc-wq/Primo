import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { uploadResponsiveWebp } from '@/lib/imageResize';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import { FocalPointPicker } from '@/components/studio/FocalPointPicker';
import {
  formatPriceCents,
  type BundleRow,
  type LocationMode,
  type PortfolioItemRow,
  type ResourceKind,
  type ServiceRow,
} from '@/lib/bookingCore';

interface StudioAfspraakCatalogPanelProps {
  venueId: string;
  services: ServiceRow[];
  bundles: BundleRow[];
  portfolio: PortfolioItemRow[];
  onReload: () => Promise<void>;
}

export function StudioAfspraakCatalogPanel({
  venueId,
  services,
  bundles,
  portfolio,
  onReload,
}: StudioAfspraakCatalogPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  // Service form
  const [svcName, setSvcName] = useState('');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcDurationInput, setSvcDurationInput] = useState('45');
  const [svcDurationTouched, setSvcDurationTouched] = useState(false);
  const [svcBufferInput, setSvcBufferInput] = useState('10');
  const [svcBufferTouched, setSvcBufferTouched] = useState(false);
  const [svcSubmitted, setSvcSubmitted] = useState(false);
  const [svcPriceEur, setSvcPriceEur] = useState('40.00');
  const [svcPriceFrom, setSvcPriceFrom] = useState(false);
  const [svcResType, setSvcResType] = useState<string>('chair');
  const [svcLocMode, setSvcLocMode] = useState<LocationMode>('at_venue');

  // Series / bundle form
  const [bunName, setBunName] = useState('');
  const [bunServiceId, setBunServiceId] = useState(services[0]?.id ?? '');
  const [bunSessionsInput, setBunSessionsInput] = useState('6');
  const [bunSessionsTouched, setBunSessionsTouched] = useState(false);
  const [bunPriceEur, setBunPriceEur] = useState('180.00');
  const [bunValidDaysInput, setBunValidDaysInput] = useState('365');
  const [bunValidDaysTouched, setBunValidDaysTouched] = useState(false);
  const [bunSubmitted, setBunSubmitted] = useState(false);

  // Assign series to customer
  const [assignBundleId, setAssignBundleId] = useState(bundles[0]?.id ?? '');
  const [assignCustomerId, setAssignCustomerId] = useState('');

  // Portfolio form
  const [portTitle, setPortTitle] = useState('');
  const [portCaption, setPortCaption] = useState('');
  const [portBeforeFile, setPortBeforeFile] = useState<File | null>(null);
  const [portAfterFile, setPortAfterFile] = useState<File | null>(null);
  const [beforeFocalX, setBeforeFocalX] = useState(0.5);
  const [beforeFocalY, setBeforeFocalY] = useState(0.5);
  const [afterFocalX, setAfterFocalX] = useState(0.5);
  const [afterFocalY, setAfterFocalY] = useState(0.5);
  const [portConsent, setPortConsent] = useState(false);
  const [uploading, setUploading] = useState(false);

  const beforePreviewUrl = useMemo(
    () => (portBeforeFile ? URL.createObjectURL(portBeforeFile) : null),
    [portBeforeFile],
  );
  const afterPreviewUrl = useMemo(
    () => (portAfterFile ? URL.createObjectURL(portAfterFile) : null),
    [portAfterFile],
  );

  useEffect(() => {
    return () => {
      if (beforePreviewUrl) URL.revokeObjectURL(beforePreviewUrl);
    };
  }, [beforePreviewUrl]);

  useEffect(() => {
    return () => {
      if (afterPreviewUrl) URL.revokeObjectURL(afterPreviewUrl);
    };
  }, [afterPreviewUrl]);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const svcDurationCheck = parseStrictInt(svcDurationInput, { min: 5, max: 480 });
  const svcBufferCheck = parseStrictInt(svcBufferInput, { min: 0, max: 240 });
  const showSvcDurationError = (svcDurationTouched || svcSubmitted) && !svcDurationCheck.ok;
  const showSvcBufferError = (svcBufferTouched || svcSubmitted) && !svcBufferCheck.ok;
  const svcDurationError = showSvcDurationError
    ? formatNumericInputError(intl, svcDurationCheck)
    : null;
  const svcBufferError = showSvcBufferError
    ? formatNumericInputError(intl, svcBufferCheck)
    : null;
  const svcFormValid = svcDurationCheck.ok && svcBufferCheck.ok;

  const bunSessionsCheck = parseStrictInt(bunSessionsInput, { min: 1, max: 100 });
  const bunValidDaysCheck = parseStrictInt(bunValidDaysInput, {
    min: 1,
    max: 1825,
    allowEmpty: true,
  });
  const showBunSessionsError = (bunSessionsTouched || bunSubmitted) && !bunSessionsCheck.ok;
  const showBunValidDaysError = (bunValidDaysTouched || bunSubmitted) && !bunValidDaysCheck.ok;
  const bunSessionsError = showBunSessionsError
    ? formatNumericInputError(intl, bunSessionsCheck)
    : null;
  const bunValidDaysError = showBunValidDaysError
    ? formatNumericInputError(intl, bunValidDaysCheck)
    : null;
  const bunFormValid = bunSessionsCheck.ok && bunValidDaysCheck.ok;

  const handleAddService = async (ev: FormEvent) => {
    ev.preventDefault();
    setSvcSubmitted(true);
    if (
      !svcName.trim() ||
      !svcDurationCheck.ok ||
      svcDurationCheck.value === null ||
      !svcBufferCheck.ok ||
      svcBufferCheck.value === null
    ) {
      return;
    }
    setError(null);
    const cents = Math.max(0, Math.round(Number(svcPriceEur.replace(',', '.')) * 100));
    const { error: err } = await supabase.rpc('save_service', {
      p_venue_id: venueId,
      p_name: svcName,
      p_description: svcDesc,
      p_duration_min: svcDurationCheck.value,
      p_buffer_min: svcBufferCheck.value,
      p_price_cents: Number.isFinite(cents) ? cents : 0,
      p_price_from: svcPriceFrom,
      p_resource_type: svcResType ? (svcResType as ResourceKind) : null,
      p_location_mode: svcLocMode,
      p_active: true,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setSvcName('');
    setSvcDesc('');
    setSvcDurationTouched(false);
    setSvcBufferTouched(false);
    setSvcSubmitted(false);
    await onReload();
  };

  const handleAddBundle = async (ev: FormEvent) => {
    ev.preventDefault();
    setBunSubmitted(true);
    if (
      !bunName.trim() ||
      !bunSessionsCheck.ok ||
      bunSessionsCheck.value === null ||
      !bunValidDaysCheck.ok
    ) {
      return;
    }
    setError(null);
    const cents = Math.max(0, Math.round(Number(bunPriceEur.replace(',', '.')) * 100));
    const { error: err } = await supabase.rpc('save_bundle', {
      p_venue_id: venueId,
      p_name: bunName,
      p_price_cents: Number.isFinite(cents) ? cents : 0,
      p_valid_days: bunValidDaysCheck.value,
      p_service_id: bunServiceId || services[0]?.id || null,
      p_sessions_count: bunSessionsCheck.value,
      p_active: true,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setBunName('');
    setBunSessionsTouched(false);
    setBunValidDaysTouched(false);
    setBunSubmitted(false);
    await onReload();
  };

  const handleAssignSeries = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setFeedback(null);
    const targetBundle = assignBundleId || bundles[0]?.id;
    if (!targetBundle || !assignCustomerId.trim()) return;
    const { error: err } = await supabase.rpc('assign_customer_series', {
      p_venue_id: venueId,
      p_customer_id: assignCustomerId.trim(),
      p_bundle_id: targetBundle,
    });
    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setAssignCustomerId('');
    setFeedback(intl.formatMessage({ id: 'settings.saved' }));
    await onReload();
  };

  const uploadVenueImage = async (file: File, prefix: string): Promise<string> => {
    return uploadResponsiveWebp(supabase, venueId, prefix, file);
  };

  const handleAddPortfolio = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!portAfterFile || !portConsent) return;
    setError(null);
    setUploading(true);
    try {
      const afterUrl = await uploadVenueImage(portAfterFile, 'after');
      const beforeUrl = portBeforeFile ? await uploadVenueImage(portBeforeFile, 'before') : null;
      const { error: err } = await supabase.rpc('save_portfolio_item', {
        p_venue_id: venueId,
        p_title: portTitle,
        p_caption: portCaption,
        p_before_image_url: beforeUrl,
        p_after_image_url: afterUrl,
        p_consent_confirmed: portConsent,
        p_before_focal_x: beforeFocalX,
        p_before_focal_y: beforeFocalY,
        p_after_focal_x: afterFocalX,
        p_after_focal_y: afterFocalY,
      });
      if (err) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
      setPortTitle('');
      setPortCaption('');
      setPortBeforeFile(null);
      setPortAfterFile(null);
      setBeforeFocalX(0.5);
      setBeforeFocalY(0.5);
      setAfterFocalX(0.5);
      setAfterFocalY(0.5);
      setPortConsent(false);
      await onReload();
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="primo-stack">
      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Services Editor */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading">
          <FormattedMessage id="studio.services" />
        </h2>
        <form onSubmit={handleAddService} className="primo-list-item primo-stack">
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.addService" />
              <input
                className="primo-input"
                value={svcName}
                onChange={(ev) => setSvcName(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.servicePriceEur" />
              <input
                className="primo-input"
                inputMode="decimal"
                value={svcPriceEur}
                onChange={(ev) => setSvcPriceEur(ev.target.value)}
              />
            </label>
          </div>
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.durationMin" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="service-duration-input"
                aria-invalid={showSvcDurationError || undefined}
                value={svcDurationInput}
                onChange={(ev) => setSvcDurationInput(ev.target.value)}
                onBlur={() => setSvcDurationTouched(true)}
              />
              {svcDurationError && (
                <span className="primo-field-error" role="alert" data-testid="service-duration-error">
                  {svcDurationError}
                </span>
              )}
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.bufferMin" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="service-buffer-input"
                aria-invalid={showSvcBufferError || undefined}
                value={svcBufferInput}
                onChange={(ev) => setSvcBufferInput(ev.target.value)}
                onBlur={() => setSvcBufferTouched(true)}
              />
              {svcBufferError && (
                <span className="primo-field-error" role="alert" data-testid="service-buffer-error">
                  {svcBufferError}
                </span>
              )}
            </label>
          </div>
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.resourceType" />
              <select
                className="primo-select"
                value={svcResType}
                onChange={(ev) => setSvcResType(ev.target.value)}
              >
                <option value="">{intl.formatMessage({ id: 'afspraak.resourceNone' })}</option>
                <option value="chair">{intl.formatMessage({ id: 'resources.kind.chair' })}</option>
                <option value="cabin">{intl.formatMessage({ id: 'resources.kind.cabin' })}</option>
                <option value="room">{intl.formatMessage({ id: 'resources.kind.room' })}</option>
              </select>
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.locationMode" />
              <select
                className="primo-select"
                value={svcLocMode}
                onChange={(ev) => setSvcLocMode(ev.target.value as LocationMode)}
              >
                <option value="at_venue">
                  {intl.formatMessage({ id: 'afspraak.locationAtVenue' })}
                </option>
                <option value="at_customer">
                  {intl.formatMessage({ id: 'afspraak.locationAtCustomer' })}
                </option>
                <option value="both">
                  {intl.formatMessage({ id: 'afspraak.locationBoth' })}
                </option>
              </select>
            </label>
          </div>
          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={svcPriceFrom}
              onChange={(ev) => setSvcPriceFrom(ev.target.checked)}
            />
            <FormattedMessage id="afspraak.priceFrom" />
          </label>
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="service-add-submit"
            disabled={!svcFormValid}
          >
            <FormattedMessage id="afspraak.addService" />
          </button>
        </form>

        <ul className="primo-list">
          {services.map((s) => (
            <li
              key={s.id}
              className="primo-list-item primo-row"
              style={{ justifyContent: 'space-between' }}
            >
              <div>
                <strong>{s.name}</strong>
                <div style={{ fontSize: 13 }}>
                  {s.duration_min} min (+{s.buffer_min} min) ·{' '}
                  {formatPriceCents(s.price_cents, locale)} · {s.location_mode}
                </div>
              </div>
              <button
                type="button"
                className="primo-btn primo-btn-danger"
                onClick={async () => {
                  await supabase.rpc('delete_service', { p_service_id: s.id });
                  await onReload();
                }}
              >
                <FormattedMessage id="common.delete" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* Series / Packages */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading">
          <FormattedMessage id="afspraak.seriesTitle" />
        </h2>
        <form onSubmit={handleAddBundle} className="primo-list-item primo-stack">
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.addSeries" />
              <input
                className="primo-input"
                value={bunName}
                onChange={(ev) => setBunName(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="booking.chooseService" />
              <select
                className="primo-select"
                value={bunServiceId}
                onChange={(ev) => setBunServiceId(ev.target.value)}
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.sessionsCount" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="series-sessions-input"
                aria-invalid={showBunSessionsError || undefined}
                value={bunSessionsInput}
                onChange={(ev) => setBunSessionsInput(ev.target.value)}
                onBlur={() => setBunSessionsTouched(true)}
              />
              {bunSessionsError && (
                <span className="primo-field-error" role="alert" data-testid="series-sessions-error">
                  {bunSessionsError}
                </span>
              )}
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.servicePriceEur" />
              <input
                className="primo-input"
                inputMode="decimal"
                value={bunPriceEur}
                onChange={(ev) => setBunPriceEur(ev.target.value)}
              />
            </label>
          </div>
          <label className="primo-field">
            <FormattedMessage id="afspraak.validDays" />
            <input
              type="text"
              inputMode="numeric"
              className="primo-input"
              data-testid="series-valid-days-input"
              aria-invalid={showBunValidDaysError || undefined}
              value={bunValidDaysInput}
              onChange={(ev) => setBunValidDaysInput(ev.target.value)}
              onBlur={() => setBunValidDaysTouched(true)}
            />
            {bunValidDaysError && (
              <span className="primo-field-error" role="alert" data-testid="series-valid-days-error">
                {bunValidDaysError}
              </span>
            )}
          </label>
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="series-add-submit"
            disabled={!bunFormValid}
          >
            <FormattedMessage id="afspraak.addSeries" />
          </button>
        </form>

        {bundles.length > 0 && (
          <>
            <ul className="primo-list">
              {bundles.map((b) => (
                <li
                  key={b.id}
                  className="primo-list-item primo-row"
                  style={{ justifyContent: 'space-between' }}
                >
                  <span>
                    <strong>{b.name}</strong> · {formatPriceCents(b.price_cents, locale)}
                  </span>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={async () => {
                      await supabase.rpc('delete_bundle', { p_bundle_id: b.id });
                      await onReload();
                    }}
                  >
                    <FormattedMessage id="common.delete" />
                  </button>
                </li>
              ))}
            </ul>

            <form onSubmit={handleAssignSeries} className="primo-list-item primo-stack">
              <strong>
                <FormattedMessage id="afspraak.assignSeries" />
              </strong>
              <span style={{ fontSize: 13 }}>
                <FormattedMessage id="afspraak.assignSeriesHint" />
              </span>
              <div className="primo-grid-2">
                <select
                  className="primo-select"
                  value={assignBundleId}
                  onChange={(ev) => setAssignBundleId(ev.target.value)}
                >
                  {bundles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  className="primo-input"
                  value={assignCustomerId}
                  onChange={(ev) => setAssignCustomerId(ev.target.value)}
                  placeholder="Customer UUID"
                  required
                />
              </div>
              <button type="submit" className="primo-btn primo-btn-accent">
                <FormattedMessage id="afspraak.assignSeries" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* Before / After Portfolio */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading">
          <FormattedMessage id="afspraak.portfolioTitle" />
        </h2>
        <form onSubmit={handleAddPortfolio} className="primo-list-item primo-stack">
          <label className="primo-field">
            <FormattedMessage id="mvp.postTitle" />
            <input
              className="primo-input"
              value={portTitle}
              onChange={(ev) => setPortTitle(ev.target.value)}
              required
            />
          </label>
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="afspraak.beforePhoto" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(ev) => {
                  setPortBeforeFile(ev.target.files?.[0] ?? null);
                  setBeforeFocalX(0.5);
                  setBeforeFocalY(0.5);
                }}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="afspraak.afterPhoto" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(ev) => {
                  setPortAfterFile(ev.target.files?.[0] ?? null);
                  setAfterFocalX(0.5);
                  setAfterFocalY(0.5);
                }}
                required
              />
            </label>
          </div>
          {beforePreviewUrl && (
            <FocalPointPicker
              imageUrl={beforePreviewUrl}
              focalX={beforeFocalX}
              focalY={beforeFocalY}
              onChange={(x, y) => {
                setBeforeFocalX(x);
                setBeforeFocalY(y);
              }}
              labelId="focal.beforeFocus"
              aspectRatio="4 / 5"
              testId="portfolio-before-focal-picker"
            />
          )}
          {afterPreviewUrl && (
            <FocalPointPicker
              imageUrl={afterPreviewUrl}
              focalX={afterFocalX}
              focalY={afterFocalY}
              onChange={(x, y) => {
                setAfterFocalX(x);
                setAfterFocalY(y);
              }}
              labelId="focal.afterFocus"
              aspectRatio="4 / 5"
              testId="portfolio-focal-picker"
            />
          )}
          <label className="primo-field">
            <FormattedMessage id="common.notes" />
            <input
              className="primo-input"
              value={portCaption}
              onChange={(ev) => setPortCaption(ev.target.value)}
            />
          </label>
          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={portConsent}
              onChange={(ev) => setPortConsent(ev.target.checked)}
              required
            />
            <FormattedMessage id="afspraak.photoConsent" />
          </label>
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            disabled={uploading || !portConsent || !portAfterFile}
          >
            <FormattedMessage id="afspraak.addPortfolio" />
          </button>
        </form>

        {portfolio.length > 0 && (
          <ul className="primo-list">
            {portfolio.map((item) => (
              <li
                key={item.id}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between' }}
              >
                <span>
                  <strong>{item.title}</strong>
                  {item.caption ? ` · ${item.caption}` : ''}
                </span>
                <button
                  type="button"
                  className="primo-btn primo-btn-danger"
                  onClick={async () => {
                    await supabase.rpc('delete_portfolio_item', { p_item_id: item.id });
                    await onReload();
                  }}
                >
                  <FormattedMessage id="common.delete" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
