import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MESSAGES } from '@/i18n/messages';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { parseStrictInt } from '@/lib/numericInput';
import { StudioResourcesAndHoursPanel } from '@/components/studio/StudioResourcesAndHoursPanel';
import { StudioAfspraakCatalogPanel } from '@/components/studio/StudioAfspraakCatalogPanel';
import { StudioAgendaPanel } from '@/components/studio/StudioAgendaPanel';
import { StudioBookingSettingsPanel } from '@/components/studio/StudioBookingSettingsPanel';
import { StudioShopCatalogPanel } from '@/components/studio/StudioShopCatalogPanel';
import { StudioShopDeliveryPanel } from '@/components/studio/StudioShopDeliveryPanel';
import { defaultBookingSettings, type ProductRow, type ResourceRow } from '@/lib/bookingCore';
import { defaultShopSettings } from '@/lib/shopCore';

const rpcMock = vi.fn().mockResolvedValue({ data: null, error: null });

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

function renderWithIntl(ui: React.ReactElement, locale: 'nl-BE' | 'en' = 'nl-BE') {
  return render(
    <LocaleProvider>
      <IntlProvider locale={locale} messages={MESSAGES[locale]}>
        {ui}
      </IntlProvider>
    </LocaleProvider>,
  );
}

const SAMPLE_RESOURCES: ResourceRow[] = [
  {
    id: 'res-1',
    venue_id: 'venue-1',
    kind: 'table',
    name: 'Tafel 1',
    capacity: 4,
    active: true,
    sort_order: 0,
    rentable_to_starters: false,
  },
];

const SAMPLE_PRODUCTS: ProductRow[] = [
  {
    id: 'prod-1',
    venue_id: 'venue-1',
    category: 'Brood',
    name: 'Zuurdesem',
    description: 'Vers gebakken',
    base_price_cents: 450,
    allergens: [],
    age_restricted: 'none',
    image_url: null,
    active: true,
    sort_order: 0,
    unit: 'piece',
    min_order_qty: 1,
    qty_step: 1,
    stock_mode: 'tracked',
    stock_qty: 10,
    low_stock_threshold: 2,
    made_to_order: false,
    lead_time_days: 0,
    product_kind: 'general',
    supplement_claim_code: null,
    featured: false,
    allow_prerequest: true,
    focal_x: 0.5,
    focal_y: 0.5,
  },
];

describe('parseStrictInt', () => {
  it('validates whole integers in range without mutating input', () => {
    expect(parseStrictInt('4', { min: 1, max: 50 })).toEqual({ ok: true, value: 4 });
    expect(parseStrictInt(' 50 ', { min: 1, max: 50 })).toEqual({ ok: true, value: 50 });
    expect(parseStrictInt('', { min: 1, max: 50 })).toEqual({
      ok: false,
      errorKey: 'validation.requiredNumber',
      min: 1,
      max: 50,
    });
    expect(parseStrictInt('', { min: 1, max: 200, allowEmpty: true })).toEqual({
      ok: true,
      value: null,
    });
    expect(parseStrictInt('0', { min: 1, max: 50 }).ok).toBe(false);
    expect(parseStrictInt('51', { min: 1, max: 50 }).ok).toBe(false);
    expect(parseStrictInt('4.5', { min: 1, max: 50 }).ok).toBe(false);
    expect(parseStrictInt('abc', { min: 1, max: 50 }).ok).toBe(false);
  });
});

describe('StudioResourcesAndHoursPanel numeric capacity, labels & resource kind i18n', () => {
  beforeEach(() => {
    rpcMock.mockClear();
  });

  it('allows clearing capacity to empty, typing 4 gives 4 (not 41), blur empty shows error & disables submit', async () => {
    const onReload = vi.fn().mockResolvedValue(undefined);
    renderWithIntl(
      <StudioResourcesAndHoursPanel
        venueId="venue-1"
        businessType="horeca"
        resources={SAMPLE_RESOURCES}
        staffList={[]}
        staffAvailability={[]}
        staffAbsences={[]}
        onReload={onReload}
      />,
      'nl-BE',
    );

    const nameInput = screen.getByTestId('resource-name-input') as HTMLInputElement;
    const capInput = screen.getByTestId('resource-capacity-input') as HTMLInputElement;
    const submitBtn = screen.getByTestId('resource-add-submit') as HTMLButtonElement;

    // Visible labels exist and remain visible after filling
    expect(screen.getByLabelText('Naam van de tafel')).toBe(nameInput);
    expect(screen.getByLabelText('Aantal plaatsen')).toBe(capInput);
    expect(capInput).toHaveAttribute('inputmode', 'numeric');

    // Clear capacity -> stays empty, no premature error before blur, submit disabled
    fireEvent.change(capInput, { target: { value: '' } });
    expect(capInput.value).toBe('');
    expect(screen.queryByTestId('resource-capacity-error')).not.toBeInTheDocument();
    expect(submitBtn).toBeDisabled();

    // Blur while empty -> shows inline error, does NOT silently rewrite value
    fireEvent.blur(capInput);
    expect(capInput.value).toBe('');
    expect(capInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('resource-capacity-error')).toHaveTextContent('Vul een getal in.');
    expect(submitBtn).toBeDisabled();

    // Out-of-range value -> shows range error, keeps raw text, disables submit
    fireEvent.change(capInput, { target: { value: '51' } });
    expect(capInput.value).toBe('51');
    expect(screen.getByTestId('resource-capacity-error')).toHaveTextContent(
      'Kies een geheel getal tussen 1 en 50.',
    );
    expect(submitBtn).toBeDisabled();

    // Clear and type "4" -> becomes exactly "4" (never "41"), clears error, enables submit
    fireEvent.change(capInput, { target: { value: '' } });
    fireEvent.change(capInput, { target: { value: '4' } });
    expect(capInput.value).toBe('4');
    expect(screen.queryByTestId('resource-capacity-error')).not.toBeInTheDocument();
    expect(submitBtn).toBeEnabled();

    // Fill name -> both visible labels still visible in DOM, submit calls save_resource
    fireEvent.change(nameInput, { target: { value: 'Tafel 5' } });
    expect(screen.getByText('Naam van de tafel')).toBeVisible();
    expect(screen.getByText('Aantal plaatsen')).toBeVisible();

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(rpcMock).toHaveBeenCalledWith('save_resource', {
        p_venue_id: 'venue-1',
        p_kind: 'table',
        p_name: 'Tafel 5',
        p_capacity: 4,
        p_active: true,
      });
    });
  });

  it('localizes resource kind in nl-BE ("tafel") and en ("table")', () => {
    const { unmount } = renderWithIntl(
      <StudioResourcesAndHoursPanel
        venueId="venue-1"
        businessType="horeca"
        resources={SAMPLE_RESOURCES}
        staffList={[]}
        staffAvailability={[]}
        staffAbsences={[]}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    const nlRow = screen.getByTestId('resource-row-res-1');
    expect(nlRow).toHaveTextContent('Tafel 1 · tafel ·');
    expect(nlRow.textContent).not.toContain('table');
    unmount();

    renderWithIntl(
      <StudioResourcesAndHoursPanel
        venueId="venue-1"
        businessType="horeca"
        resources={SAMPLE_RESOURCES}
        staffList={[]}
        staffAvailability={[]}
        staffAbsences={[]}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
      'en',
    );

    const enRow = screen.getByTestId('resource-row-res-1');
    expect(enRow).toHaveTextContent('Tafel 1 · table ·');
  });
});

describe('Other Studio numeric inputs do not clamp on change', () => {
  beforeEach(() => {
    rpcMock.mockClear();
  });

  it('StudioBookingSettingsPanel: lead_time, max_per_slot, no_show, max_party_size, pickup_lead', () => {
    renderWithIntl(
      <StudioBookingSettingsPanel
        venueId="venue-1"
        businessType="horeca"
        settings={defaultBookingSettings('horeca')}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    const saveBtn = screen.getByTestId('settings-save') as HTMLButtonElement;
    const maxParty = screen.getByTestId('settings-max-party-size') as HTMLInputElement;
    const maxPerSlot = screen.getByTestId('settings-max-per-slot') as HTMLInputElement;
    const leadTime = screen.getByTestId('settings-lead-time') as HTMLInputElement;

    // Clear max_party_size -> stays empty, blur -> inline error & disables save
    fireEvent.change(maxParty, { target: { value: '' } });
    expect(maxParty.value).toBe('');
    expect(saveBtn).toBeDisabled();
    fireEvent.blur(maxParty);
    expect(screen.getByTestId('settings-max-party-size-error')).toBeInTheDocument();

    // Type 8 -> stays 8, re-enables save
    fireEvent.change(maxParty, { target: { value: '8' } });
    expect(maxParty.value).toBe('8');
    expect(saveBtn).toBeEnabled();

    // Optional max_per_slot: empty is allowed, 0 shows error
    fireEvent.change(maxPerSlot, { target: { value: '' } });
    fireEvent.blur(maxPerSlot);
    expect(screen.queryByTestId('settings-max-per-slot-error')).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();

    fireEvent.change(maxPerSlot, { target: { value: '0' } });
    expect(screen.getByTestId('settings-max-per-slot-error')).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();
    fireEvent.change(maxPerSlot, { target: { value: '' } });
    expect(saveBtn).toBeEnabled();

    // Lead time clear -> stays empty, blur -> error
    fireEvent.change(leadTime, { target: { value: '' } });
    expect(leadTime.value).toBe('');
    fireEvent.blur(leadTime);
    expect(screen.getByTestId('settings-lead-time-error')).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();
  });

  it('StudioAfspraakCatalogPanel: duration, buffer, sessionsCount', () => {
    renderWithIntl(
      <StudioAfspraakCatalogPanel
        venueId="venue-1"
        services={[]}
        bundles={[]}
        portfolio={[]}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    const durInput = screen.getByTestId('service-duration-input') as HTMLInputElement;
    const svcSubmit = screen.getByTestId('service-add-submit') as HTMLButtonElement;
    fireEvent.change(durInput, { target: { value: '' } });
    expect(durInput.value).toBe('');
    expect(svcSubmit).toBeDisabled();
    fireEvent.blur(durInput);
    expect(screen.getByTestId('service-duration-error')).toBeInTheDocument();

    fireEvent.change(durInput, { target: { value: '30' } });
    expect(durInput.value).toBe('30');
    expect(svcSubmit).toBeEnabled();

    const sessInput = screen.getByTestId('series-sessions-input') as HTMLInputElement;
    const seriesSubmit = screen.getByTestId('series-add-submit') as HTMLButtonElement;
    fireEvent.change(sessInput, { target: { value: '' } });
    expect(sessInput.value).toBe('');
    fireEvent.blur(sessInput);
    expect(screen.getByTestId('series-sessions-error')).toBeInTheDocument();
    expect(seriesSubmit).toBeDisabled();
  });

  it('StudioAgendaPanel: quick-add party size allows empty while typing and validates on blur', () => {
    renderWithIntl(
      <StudioAgendaPanel
        venueId="venue-1"
        businessType="horeca"
        bookings={[]}
        waitlist={[]}
        services={[]}
        resources={SAMPLE_RESOURCES}
        staffList={[]}
        onBookingStatus={vi.fn().mockResolvedValue(undefined)}
        onGiveStamp={vi.fn().mockResolvedValue(undefined)}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    // Open quick-add form
    fireEvent.click(screen.getByRole('button', { name: /\+ /i }));
    const partyInput = screen.getByTestId('quick-add-party-input') as HTMLInputElement;
    const submitBtn = screen.getByTestId('quick-add-submit') as HTMLButtonElement;

    fireEvent.change(partyInput, { target: { value: '' } });
    expect(partyInput.value).toBe('');
    expect(submitBtn).toBeDisabled();
    fireEvent.blur(partyInput);
    expect(screen.getByTestId('quick-add-party-error')).toBeInTheDocument();

    fireEvent.change(partyInput, { target: { value: '6' } });
    expect(partyInput.value).toBe('6');
    expect(submitBtn).toBeEnabled();
  });

  it('StudioShopCatalogPanel: bundle line quantity allows empty while typing and disables save', () => {
    renderWithIntl(
      <StudioShopCatalogPanel
        venueId="venue-1"
        products={SAMPLE_PRODUCTS}
        variants={[]}
        bundles={[]}
        euClaims={[]}
        supportedProductKinds={[]}
        onReload={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    fireEvent.change(screen.getByTestId('shop-bundle-name'), { target: { value: 'Ontbijtmand' } });
    fireEvent.click(screen.getByRole('button', { name: /\+ /i }));

    const qtyInput = screen.getByTestId('shop-bundle-line-qty-0') as HTMLInputElement;
    const saveBtn = screen.getByTestId('shop-bundle-save') as HTMLButtonElement;

    expect(saveBtn).toBeEnabled();
    fireEvent.change(qtyInput, { target: { value: '' } });
    expect(qtyInput.value).toBe('');
    expect(saveBtn).toBeDisabled();
    fireEvent.blur(qtyInput);
    expect(screen.getByTestId('shop-bundle-line-qty-error-0')).toBeInTheDocument();

    fireEvent.change(qtyInput, { target: { value: '3' } });
    expect(qtyInput.value).toBe('3');
    expect(saveBtn).toBeEnabled();
  });

  it('StudioShopDeliveryPanel: pickup lead time allows empty while typing and disables save', () => {
    renderWithIntl(
      <StudioShopDeliveryPanel
        venueId="venue-1"
        settings={defaultShopSettings()}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
      'nl-BE',
    );

    const leadInput = screen.getByTestId('shop-pickup-lead-min') as HTMLInputElement;
    const saveBtn = screen.getByTestId('shop-delivery-save') as HTMLButtonElement;

    fireEvent.change(leadInput, { target: { value: '' } });
    expect(leadInput.value).toBe('');
    expect(saveBtn).toBeDisabled();
    fireEvent.blur(leadInput);
    expect(screen.getByTestId('shop-pickup-lead-min-error')).toBeInTheDocument();

    fireEvent.change(leadInput, { target: { value: '25' } });
    expect(leadInput.value).toBe('25');
    expect(saveBtn).toBeEnabled();
  });
});
