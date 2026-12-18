import { useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { mapBookingErrorToI18nKey } from '@/lib/bookingCore';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import { normalizePostcode, type ShopSettings } from '@/lib/shopCore';

interface StudioShopDeliveryPanelProps {
  venueId: string;
  settings: ShopSettings;
  onSaved: () => Promise<void>;
}

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const WEEKDAY_KEY_BY_DOW: Readonly<Record<number, { full: string; short: string }>> = {
  0: { full: 'days.sun', short: 'days.sunShort' },
  1: { full: 'days.mon', short: 'days.monShort' },
  2: { full: 'days.tue', short: 'days.tueShort' },
  3: { full: 'days.wed', short: 'days.wedShort' },
  4: { full: 'days.thu', short: 'days.thuShort' },
  5: { full: 'days.fri', short: 'days.friShort' },
  6: { full: 'days.sat', short: 'days.satShort' },
};

export function StudioShopDeliveryPanel({
  venueId,
  settings,
  onSaved,
}: StudioShopDeliveryPanelProps) {
  const intl = useIntl();
  const [draft, setDraft] = useState<ShopSettings>(settings);
  const [pickupLeadInput, setPickupLeadInput] = useState(String(settings.pickup_lead_time_min));
  const [pickupLeadTouched, setPickupLeadTouched] = useState(false);
  const [pickupStepInput, setPickupStepInput] = useState(String(settings.pickup_slot_step_min));
  const [pickupStepTouched, setPickupStepTouched] = useState(false);
  const [orderOffsetInput, setOrderOffsetInput] = useState(
    String(settings.order_before_next_day_offset),
  );
  const [orderOffsetTouched, setOrderOffsetTouched] = useState(false);
  const [deliveryLeadDaysInput, setDeliveryLeadDaysInput] = useState(
    String(settings.delivery_lead_days),
  );
  const [deliveryLeadDaysTouched, setDeliveryLeadDaysTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [postcodesText, setPostcodesText] = useState(settings.delivery_postcodes.join(', '));
  const [minOrderEur, setMinOrderEur] = useState((settings.delivery_min_order_cents / 100).toFixed(2));
  const [feeEur, setFeeEur] = useState((settings.delivery_fee_cents / 100).toFixed(2));
  const [weekdayPostcodesText, setWeekdayPostcodesText] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [k, list] of Object.entries(settings.delivery_weekday_postcodes ?? {})) {
      out[k] = list.join(', ');
    }
    return out;
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
    setPickupLeadInput(String(settings.pickup_lead_time_min));
    setPickupLeadTouched(false);
    setPickupStepInput(String(settings.pickup_slot_step_min));
    setPickupStepTouched(false);
    setOrderOffsetInput(String(settings.order_before_next_day_offset));
    setOrderOffsetTouched(false);
    setDeliveryLeadDaysInput(String(settings.delivery_lead_days));
    setDeliveryLeadDaysTouched(false);
    setSubmitAttempted(false);
    setPostcodesText(settings.delivery_postcodes.join(', '));
    setMinOrderEur((settings.delivery_min_order_cents / 100).toFixed(2));
    setFeeEur((settings.delivery_fee_cents / 100).toFixed(2));
    const out: Record<string, string> = {};
    for (const [k, list] of Object.entries(settings.delivery_weekday_postcodes ?? {})) {
      out[k] = list.join(', ');
    }
    setWeekdayPostcodesText(out);
  }, [settings]);

  const pickupLeadCheck = parseStrictInt(pickupLeadInput, { min: 5, max: 1440 });
  const pickupStepCheck = parseStrictInt(pickupStepInput, { min: 5, max: 120 });
  const orderOffsetCheck = parseStrictInt(orderOffsetInput, { min: 0, max: 7 });
  const deliveryLeadDaysCheck = parseStrictInt(deliveryLeadDaysInput, { min: 0, max: 30 });

  const showPickupLeadError = (pickupLeadTouched || submitAttempted) && !pickupLeadCheck.ok;
  const showPickupStepError = (pickupStepTouched || submitAttempted) && !pickupStepCheck.ok;
  const showOrderOffsetError = (orderOffsetTouched || submitAttempted) && !orderOffsetCheck.ok;
  const showDeliveryLeadDaysError =
    (deliveryLeadDaysTouched || submitAttempted) && !deliveryLeadDaysCheck.ok;

  const pickupLeadError = showPickupLeadError
    ? formatNumericInputError(intl, pickupLeadCheck)
    : null;
  const pickupStepError = showPickupStepError
    ? formatNumericInputError(intl, pickupStepCheck)
    : null;
  const orderOffsetError = showOrderOffsetError
    ? formatNumericInputError(intl, orderOffsetCheck)
    : null;
  const deliveryLeadDaysError = showDeliveryLeadDaysError
    ? formatNumericInputError(intl, deliveryLeadDaysCheck)
    : null;

  const allNumericValid =
    pickupLeadCheck.ok &&
    pickupStepCheck.ok &&
    orderOffsetCheck.ok &&
    deliveryLeadDaysCheck.ok;

  const toggleWeekday = (dow: number) => {
    setDraft((prev) => {
      const exists = prev.delivery_weekdays.includes(dow);
      const next = exists
        ? prev.delivery_weekdays.filter((d) => d !== dow)
        : [...prev.delivery_weekdays, dow].sort((a, b) => a - b);
      return { ...prev, delivery_weekdays: next };
    });
  };

  const handleSave = async (ev: FormEvent) => {
    ev.preventDefault();
    setSubmitAttempted(true);
    if (
      !pickupLeadCheck.ok ||
      pickupLeadCheck.value === null ||
      !pickupStepCheck.ok ||
      pickupStepCheck.value === null ||
      !orderOffsetCheck.ok ||
      orderOffsetCheck.value === null ||
      !deliveryLeadDaysCheck.ok ||
      deliveryLeadDaysCheck.value === null
    ) {
      return;
    }
    setError(null);
    setFeedback(null);
    setSaving(true);

    const parsedPostcodes = postcodesText
      .split(',')
      .map((s) => normalizePostcode(s))
      .filter(Boolean);

    const weekdayMap: Record<string, string[]> = {};
    for (const dow of draft.delivery_weekdays) {
      const raw = weekdayPostcodesText[String(dow)] ?? '';
      const pcs = raw
        .split(',')
        .map((s) => normalizePostcode(s))
        .filter(Boolean);
      if (pcs.length > 0) weekdayMap[String(dow)] = pcs;
    }

    const payload: ShopSettings = {
      ...draft,
      pickup_lead_time_min: pickupLeadCheck.value,
      pickup_slot_step_min: pickupStepCheck.value,
      order_before_next_day_offset: orderOffsetCheck.value,
      delivery_lead_days: deliveryLeadDaysCheck.value,
      delivery_postcodes: parsedPostcodes,
      delivery_min_order_cents: Math.max(
        0,
        Math.round((Number(minOrderEur.replace(',', '.')) || 0) * 100),
      ),
      delivery_fee_cents: Math.max(0, Math.round((Number(feeEur.replace(',', '.')) || 0) * 100)),
      delivery_weekday_postcodes: weekdayMap,
    };

    const { error: err } = await supabase.rpc('save_venue_shop_settings', {
      p_venue_id: venueId,
      p_shop: payload,
    });
    setSaving(false);

    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }

    setFeedback(intl.formatMessage({ id: 'shop.savedToast' }));
    await onSaved();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <h1 className="primo-heading" style={{ margin: 0 }}>
        <FormattedMessage id="shop.deliverySettingsTitle" />
      </h1>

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

      <form onSubmit={handleSave} className="primo-stack">
        {/* Pickup section */}
        <div className="primo-list-item primo-stack">
          <h2 className="primo-heading" style={{ margin: 0, fontSize: 17 }}>
            <FormattedMessage id="shop.pickupSettingsTitle" />
          </h2>

          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={draft.pickup_enabled}
              onChange={(ev) => setDraft((p) => ({ ...p, pickup_enabled: ev.target.checked }))}
            />
            <span>
              <FormattedMessage id="shop.pickupEnabled" />
            </span>
          </label>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.pickupLeadMin" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="shop-pickup-lead-min"
                aria-invalid={showPickupLeadError || undefined}
                value={pickupLeadInput}
                onChange={(ev) => setPickupLeadInput(ev.target.value)}
                onBlur={() => setPickupLeadTouched(true)}
              />
              {pickupLeadError && (
                <span
                  className="primo-field-error"
                  role="alert"
                  data-testid="shop-pickup-lead-min-error"
                >
                  {pickupLeadError}
                </span>
              )}
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.pickupStepMin" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="shop-pickup-step-min"
                aria-invalid={showPickupStepError || undefined}
                value={pickupStepInput}
                onChange={(ev) => setPickupStepInput(ev.target.value)}
                onBlur={() => setPickupStepTouched(true)}
              />
              {pickupStepError && (
                <span
                  className="primo-field-error"
                  role="alert"
                  data-testid="shop-pickup-step-min-error"
                >
                  {pickupStepError}
                </span>
              )}
            </label>
          </div>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.orderBeforeLabel" />
              <input
                type="text"
                placeholder="16:00"
                className="primo-input"
                data-testid="shop-order-before"
                value={draft.order_before_time}
                onChange={(ev) => setDraft((p) => ({ ...p, order_before_time: ev.target.value }))}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.orderBeforeOffset" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="shop-order-before-offset"
                aria-invalid={showOrderOffsetError || undefined}
                value={orderOffsetInput}
                onChange={(ev) => setOrderOffsetInput(ev.target.value)}
                onBlur={() => setOrderOffsetTouched(true)}
              />
              {orderOffsetError && (
                <span
                  className="primo-field-error"
                  role="alert"
                  data-testid="shop-order-before-offset-error"
                >
                  {orderOffsetError}
                </span>
              )}
            </label>
          </div>
        </div>

        {/* Delivery section */}
        <div className="primo-list-item primo-stack">
          <h2 className="primo-heading" style={{ margin: 0, fontSize: 17 }}>
            <FormattedMessage id="shop.delivery" />
          </h2>

          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              data-testid="shop-delivery-toggle"
              checked={draft.delivery_enabled}
              onChange={(ev) => setDraft((p) => ({ ...p, delivery_enabled: ev.target.checked }))}
            />
            <span>
              <FormattedMessage id="shop.deliveryEnabled" />
            </span>
          </label>

          <label className="primo-field">
            <FormattedMessage id="shop.postcodesLabel" />
            <input
              className="primo-input"
              data-testid="shop-delivery-postcodes"
              placeholder="2300, 2340, 2360"
              value={postcodesText}
              onChange={(ev) => setPostcodesText(ev.target.value)}
            />
          </label>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.deliveryMinOrderEur" />
              <input
                type="text"
                inputMode="decimal"
                className="primo-input"
                data-testid="shop-delivery-min"
                value={minOrderEur}
                onChange={(ev) => setMinOrderEur(ev.target.value)}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.deliveryFeeEur" />
              <input
                type="text"
                inputMode="decimal"
                className="primo-input"
                data-testid="shop-delivery-fee"
                value={feeEur}
                onChange={(ev) => setFeeEur(ev.target.value)}
              />
            </label>
          </div>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.leadDaysLabel" />
              <input
                type="text"
                inputMode="numeric"
                className="primo-input"
                data-testid="shop-delivery-lead-days"
                aria-invalid={showDeliveryLeadDaysError || undefined}
                value={deliveryLeadDaysInput}
                onChange={(ev) => setDeliveryLeadDaysInput(ev.target.value)}
                onBlur={() => setDeliveryLeadDaysTouched(true)}
              />
              {deliveryLeadDaysError && (
                <span
                  className="primo-field-error"
                  role="alert"
                  data-testid="shop-delivery-lead-days-error"
                >
                  {deliveryLeadDaysError}
                </span>
              )}
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.deliveryCutoffLabel" />
              <input
                type="text"
                placeholder="16:00"
                className="primo-input"
                value={draft.delivery_order_before_time}
                onChange={(ev) =>
                  setDraft((p) => ({ ...p, delivery_order_before_time: ev.target.value }))
                }
              />
            </label>
          </div>

          <div className="primo-stack" style={{ gap: 6 }}>
            <strong style={{ fontSize: 13 }}>
              <FormattedMessage id="shop.deliveryDaysLabel" />
            </strong>
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {WEEKDAY_ORDER.map((dow) => (
                <label key={dow} className="primo-checkbox-row">
                  <input
                    type="checkbox"
                    checked={draft.delivery_weekdays.includes(dow)}
                    onChange={() => toggleWeekday(dow)}
                  />
                  <span>
                    <FormattedMessage id={WEEKDAY_KEY_BY_DOW[dow]!.short} />
                  </span>
                </label>
              ))}
            </div>
          </div>

          {draft.delivery_enabled && draft.delivery_weekdays.length > 0 && (
            <div className="primo-stack" style={{ gap: 6 }}>
              <strong style={{ fontSize: 13 }}>
                <FormattedMessage id="shop.weekdayPostcodesLabel" />
              </strong>
              <div className="primo-grid-2">
                {draft.delivery_weekdays.map((dow) => (
                  <label key={dow} className="primo-field">
                    <FormattedMessage id={WEEKDAY_KEY_BY_DOW[dow]!.full} />
                    <input
                      className="primo-input"
                      placeholder="2300"
                      value={weekdayPostcodesText[String(dow)] ?? ''}
                      onChange={(ev) =>
                        setWeekdayPostcodesText((prev) => ({
                          ...prev,
                          [String(dow)]: ev.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Shop options */}
        <div className="primo-list-item primo-stack" style={{ gap: 8 }}>
          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={draft.gift_message_enabled}
              onChange={(ev) =>
                setDraft((p) => ({ ...p, gift_message_enabled: ev.target.checked }))
              }
            />
            <span>
              <FormattedMessage id="shop.giftMessageToggle" />
            </span>
          </label>
          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={draft.hold_enabled}
              onChange={(ev) => setDraft((p) => ({ ...p, hold_enabled: ev.target.checked }))}
            />
            <span>
              <FormattedMessage id="shop.holdToggle" />
            </span>
          </label>
          <label className="primo-checkbox-row">
            <input
              type="checkbox"
              checked={draft.secondary_appointment_enabled}
              onChange={(ev) =>
                setDraft((p) => ({ ...p, secondary_appointment_enabled: ev.target.checked }))
              }
            />
            <span>
              <FormattedMessage id="shop.secondaryAppointmentToggle" />
            </span>
          </label>
        </div>

        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="shop-delivery-save"
          disabled={saving || !allNumericValid}
        >
          <FormattedMessage id="common.save" />
        </button>
      </form>
    </section>
  );
}
