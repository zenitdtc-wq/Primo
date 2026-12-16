import { describe, expect, it } from 'vitest';
import { mergeBookingSettings } from '@/lib/bookingCore';
import { mergeShopSettings } from '@/lib/shopCore';
import { resolveHubSections } from '@/lib/hubSections';

describe('resolveHubSections — sector-aware primary/secondary CTAs (P07c #5)', () => {
  const baseInput = {
    tone: 'normal' as const,
    showPrimeurs: true,
    shopSettings: mergeShopSettings(null),
    hasSecondaryAppointment: false,
    hasLoyaltyProgram: true,
    hasProducts: true,
    hasServices: false,
    hasOpeningHours: true,
    canOpenStudio: false,
  };

  it('broodjeszaak (roasto): puts "Bestel & haal af" first and hides table reservation unless enabled', () => {
    const defaultBroodjes = resolveHubSections({
      ...baseInput,
      businessType: 'horeca',
      categorySlug: 'broodjeszaak',
      bookingSettings: mergeBookingSettings('horeca', null, 'broodjeszaak'),
    });
    expect(defaultBroodjes.isTakeawayFirst).toBe(true);
    expect(defaultBroodjes.primaryAction).toBe('order');
    expect(defaultBroodjes.canBook).toBe(false);
    expect(defaultBroodjes.secondaryAction).toBeNull();

    // When owner explicitly enables table reservations, order stays primary and book becomes secondary
    const broodjesWithTables = resolveHubSections({
      ...baseInput,
      businessType: 'horeca',
      categorySlug: 'broodjeszaak',
      bookingSettings: mergeBookingSettings(
        'horeca',
        { table_reservations_enabled: true },
        'broodjeszaak',
      ),
    });
    expect(broodjesWithTables.primaryAction).toBe('order');
    expect(broodjesWithTables.canBook).toBe(true);
    expect(broodjesWithTables.secondaryAction).toBe('book');
  });

  it('café / bar / restaurant: puts table reservation first when enabled, falls back to ordering when disabled', () => {
    const barDefault = resolveHubSections({
      ...baseInput,
      businessType: 'horeca',
      categorySlug: 'bar-cocktailbar',
      bookingSettings: mergeBookingSettings('horeca', null, 'bar-cocktailbar'),
    });
    expect(barDefault.primaryAction).toBe('book');
    expect(barDefault.secondaryAction).toBe('order');

    const barNoReserve = resolveHubSections({
      ...baseInput,
      businessType: 'horeca',
      categorySlug: 'bar-cocktailbar',
      bookingSettings: mergeBookingSettings(
        'horeca',
        { table_reservations_enabled: false },
        'bar-cocktailbar',
      ),
    });
    expect(barNoReserve.canBook).toBe(false);
    expect(barNoReserve.primaryAction).toBe('order');
    expect(barNoReserve.secondaryAction).toBeNull();
  });

  it('bakker / kaaswinkel / algemene winkel (shop): ordering first, hold secondary, never table booking', () => {
    const shop = resolveHubSections({
      ...baseInput,
      businessType: 'shop',
      categorySlug: 'bakker',
      bookingSettings: mergeBookingSettings('shop', null, 'bakker'),
      shopSettings: mergeShopSettings({ pickup_enabled: true, hold_enabled: true }),
    });
    expect(shop.primaryAction).toBe('order');
    expect(shop.secondaryAction).toBe('hold');
    expect(shop.canBook).toBe(false);
  });

  it('kapper / barbier (appointment): appointment booking first, ordering disabled', () => {
    const barber = resolveHubSections({
      ...baseInput,
      businessType: 'appointment',
      categorySlug: 'barbier',
      hasProducts: false,
      hasServices: true,
      bookingSettings: mergeBookingSettings('appointment', null, 'barbier'),
    });
    expect(barber.primaryAction).toBe('book');
    expect(barber.canOrder).toBe(false);
    expect(barber.secondaryAction).toBe('mybook');
  });

  it('sober venue: hides booking, ordering, reel, crowd gauge, and stamp card', () => {
    const sober = resolveHubSections({
      ...baseInput,
      businessType: 'horeca',
      tone: 'sober',
      bookingSettings: mergeBookingSettings('horeca', null),
    });
    expect(sober.primaryAction).toBe('hours');
    expect(sober.canBook).toBe(false);
    expect(sober.canOrder).toBe(false);
    expect(sober.showCrowdGauge).toBe(false);
    expect(sober.showReel).toBe(false);
  });
});
