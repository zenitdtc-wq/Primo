import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { LookProvider } from '@/components/looks/LookProvider';
import { CrowdGauge } from '@/components/hub/CrowdGauge';
import { CounterShelf } from '@/components/hub/CounterShelf';
import {
  buildOwnerAppPath,
  computeStaffOnShiftSummary,
  getTimeOfDayGreetingKey,
  getVenueInitials,
  isOwnerAppFlagEnabled,
} from '@/lib/ownerAppFlag';
import { resolveOwnerMenuGroups, resolveOwnerQuickTiles } from '@/lib/ownerMenu';
import type { StaffAbsenceRow, StaffAvailabilityRow, StaffMemberRow } from '@/lib/bookingCore';

describe('P08 Commit 1 — Owner app helpers, interactive CrowdGauge & CounterShelf', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('isOwnerAppFlagEnabled toggles via ?zaak=v2 / ?zaak=v1 and remembers session opt-in', () => {
    expect(isOwnerAppFlagEnabled('')).toBe(false);
    expect(isOwnerAppFlagEnabled('?zaak=v2')).toBe(true);
    expect(isOwnerAppFlagEnabled('')).toBe(true);
    expect(isOwnerAppFlagEnabled('?zaak=v1')).toBe(false);
    expect(isOwnerAppFlagEnabled('')).toBe(false);
    expect(buildOwnerAppPath('cafe-de-linde')).toBe('/zaak/cafe-de-linde?zaak=v2');
  });

  it('getTimeOfDayGreetingKey maps Europe/Brussels morning/afternoon/evening accurately', () => {
    // UTC 08:00 -> Brussels 09:00 (winter)
    expect(getTimeOfDayGreetingKey(new Date('2026-12-18T08:00:00Z'))).toBe('ownerApp.greetingMorning');
    // UTC 14:00 -> Brussels 15:00
    expect(getTimeOfDayGreetingKey(new Date('2026-12-18T14:00:00Z'))).toBe('ownerApp.greetingAfternoon');
    // UTC 19:00 -> Brussels 20:00
    expect(getTimeOfDayGreetingKey(new Date('2026-12-18T19:00:00Z'))).toBe('ownerApp.greetingEvening');
  });

  it('getVenueInitials formats 1-word and multi-word names', () => {
    expect(getVenueInitials('Café De Kroon')).toBe('CD');
    expect(getVenueInitials('Moromăt')).toBe('MO');
    expect(getVenueInitials('')).toBe('PR');
  });

  it('computeStaffOnShiftSummary hides tile when staff_availability is empty and counts real shifts + absences', () => {
    const staff: StaffMemberRow[] = [
      { user_id: 'u1', role: 'owner', display_name: 'Rita', active: true },
      { user_id: 'u2', role: 'staff', display_name: 'Tim', active: true },
      { user_id: 'u3', role: 'viewer', display_name: 'Boekhouder', active: true },
    ];
    expect(computeStaffOnShiftSummary(staff, [], [])).toBeNull();

    // 2026-12-18 is Friday (weekday 5); 14:00 UTC = 15:00 Brussels
    const fridayAfternoon = new Date('2026-12-18T14:00:00Z');
    const availability: StaffAvailabilityRow[] = [
      { id: 'a1', venue_id: 'v1', staff_id: 'u1', weekday: 5, start_time: '10:00', end_time: '22:00' },
      { id: 'a2', venue_id: 'v1', staff_id: 'u2', weekday: 5, start_time: '10:00', end_time: '22:00' },
    ];
    const absences: StaffAbsenceRow[] = [
      {
        id: 'ab1',
        venue_id: 'v1',
        staff_id: 'u2',
        start_at: '2026-12-18T12:00:00Z',
        end_at: '2026-12-18T18:00:00Z',
        reason: 'Ziek',
      },
    ];
    expect(computeStaffOnShiftSummary(staff, availability, absences, fridayAfternoon)).toEqual({
      onShift: 1,
      total: 2,
    });
  });

  it('resolveOwnerMenuGroups builds 5 demo groups, includes spot, live & ochat on non-sober venues, and excludes unbuilt features (portals/stats/games)', () => {
    const groups = resolveOwnerMenuGroups({
      businessType: 'horeca',
      hasSecondaryAppointment: false,
      isOwner: true,
      hasPrimoCode: true,
      isSober: false,
    });
    expect(groups.map((g) => g.id)).toEqual([
      'myPage',
      'appearance',
      'promotion',
      'organization',
      'overview',
    ]);
    const allIds = groups.flatMap((g) => g.items.map((i) => i.id));
    expect(allIds).toContain('agenda');
    expect(allIds).toContain('orders');
    expect(allIds).toContain('kaart');
    expect(allIds).toContain('spot');
    expect(allIds).toContain('live');
    expect(allIds).toContain('promos');
    expect(allIds).toContain('scan');
    expect(allIds).toContain('ochat');
    expect(allIds).toContain('zaakqr');
    expect(allIds).toContain('pgPreview');
    // Unbuilt features MUST NOT appear
    for (const forbidden of ['portals', 'stats', 'huntEd', 'questEd', 'lastigO']) {
      expect(allIds).not.toContain(forbidden);
    }

    // Sober venues hide spot, live & promos
    const soberGroups = resolveOwnerMenuGroups({
      businessType: 'appointment',
      hasSecondaryAppointment: false,
      isOwner: true,
      hasPrimoCode: true,
      isSober: true,
    });
    const soberIds = soberGroups.flatMap((g) => g.items.map((i) => i.id));
    expect(soberIds).not.toContain('spot');
    expect(soberIds).not.toContain('live');
    expect(soberIds).not.toContain('promos');

    // Non-owner staff does not see owner-only staff/customers rows
    const staffGroups = resolveOwnerMenuGroups({
      businessType: 'shop',
      hasSecondaryAppointment: false,
      isOwner: false,
      hasPrimoCode: true,
      isSober: false,
    });
    const staffIds = staffGroups.flatMap((g) => g.items.map((i) => i.id));
    expect(staffIds).toContain('delivery');
    expect(staffIds).not.toContain('staff');
    expect(staffIds).not.toContain('customers');
    expect(staffIds).not.toContain('agenda');
  });

  it('resolveOwnerQuickTiles returns backed tiles (including spot & live) and hides promos/spot/live on sober venues', () => {
    const horecaTiles = resolveOwnerQuickTiles({
      businessType: 'horeca',
      hasSecondaryAppointment: false,
      isOwner: true,
      hasPrimoCode: true,
      isSober: false,
    });
    expect(horecaTiles.map((t) => t.id)).toEqual(['spot', 'live', 'promos', 'kaart', 'pgPreview', 'settings']);

    const soberTiles = resolveOwnerQuickTiles({
      businessType: 'appointment',
      hasSecondaryAppointment: false,
      isOwner: true,
      hasPrimoCode: true,
      isSober: true,
    });
    expect(soberTiles.map((t) => t.id)).toEqual(['catalog', 'pgPreview', 'settings']);
  });

  it('CrowdGauge supports interactive zone clicks and keyboard slider controls', () => {
    const onChange = vi.fn();
    render(
      <LocaleProvider initialLocale="nl-BE">
        <CrowdGauge level={1} interactive onChange={onChange} />
      </LocaleProvider>,
    );

    const slider = screen.getByTestId('owner-crowd-slider');
    expect(slider).toHaveAttribute('role', 'slider');
    expect(slider).toHaveAttribute('aria-valuenow', '1');

    fireEvent.click(screen.getByTestId('crowd-level-3'));
    expect(onChange).toHaveBeenCalledWith(3);

    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(2);

    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith(0);
  });

  it('CounterShelf renders ONLY in Cartoon Look and stays hidden in Strak/Wabi/Sereen Looks', () => {
    const { rerender } = render(
      <LookProvider lookSlug="cartoon" loadFonts={false}>
        <CounterShelf categorySlug="cafe" businessType="horeca" />
      </LookProvider>,
    );
    expect(screen.getByTestId('owner-counter-shelf')).toBeInTheDocument();

    rerender(
      <LookProvider lookSlug="strak" loadFonts={false}>
        <CounterShelf categorySlug="cafe" businessType="horeca" />
      </LookProvider>,
    );
    expect(screen.queryByTestId('owner-counter-shelf')).not.toBeInTheDocument();

    rerender(
      <LookProvider lookSlug="wabi" loadFonts={false}>
        <CounterShelf categorySlug="bakker" businessType="shop" />
      </LookProvider>,
    );
    expect(screen.queryByTestId('owner-counter-shelf')).not.toBeInTheDocument();
  });
});
