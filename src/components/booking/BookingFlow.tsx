import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  brusselsLocalToIso,
  formatBrusselsDate,
  formatBrusselsDateTime,
  formatBrusselsTime,
} from '@/lib/datetime';
import {
  addDaysYmd,
  brusselsYmdFromDate,
  buildBookingIcs,
  formatPriceCents,
  groupSlotsByDayPart,
  isRangeBookingKind,
  mapBookingErrorToI18nKey,
  mergeExtraFieldSchemas,
  resolveBookingWindow,
  type AvailableSlotRow,
  type BookableStaffRow,
  type BookingKind,
  type BookingKindOption,
  type BookingStatus,
  type BookingWindowKind,
  type ClosureRow,
  type CustomerSeriesRow,
  type DayAvailabilityRow,
  type ServiceRow,
  type SlotWithStatusRow,
  type VenueBookingSettings,
  type VenueBookingWindowRow,
} from '@/lib/bookingCore';
import { BookingMonthCalendar } from '@/components/booking/BookingMonthCalendar';
import { findActiveClosureForDate } from '@/lib/openingHoursStatus';
import { GuestContactFields } from '@/components/guest/GuestContactFields';
import { GuestDoneCard } from '@/components/guest/GuestDoneCard';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import {
  EMPTY_GUEST_CONTACT,
  guestRpc,
  guestTurnstileRpc,
  isValidGuestEmail,
  isValidGuestPhone,
  mapGuestErrorToI18nKey,
  type GuestContact,
} from '@/lib/guest';

export interface HubBookingSummary {
  id: string;
  kind: BookingKind;
  service_id?: string | null;
  staff_id?: string | null;
  start_at: string;
  end_at: string;
  party_size: number;
  service_name: string | null;
  status: BookingStatus;
  place_preference?: string | null;
  notes?: string | null;
  is_group_request?: boolean;
}

interface BookingFlowProps {
  venue: {
    id: string;
    slug: string;
    name: string;
    business_type: string;
    address: string | null;
    postcode: string | null;
    city: string | null;
  };
  settings: VenueBookingSettings;
  bookingWindows?: VenueBookingWindowRow[];
  services: ServiceRow[];
  bookableStaff: BookableStaffRow[];
  customerSeries: CustomerSeriesRow[];
  categoryExtraFieldsSchema: Record<string, unknown> | null;
  hasOpeningHours: boolean;
  closures?: ClosureRow[];
  /** Active table capacities for horeca venues (when known). Empty array = no tables configured yet. */
  activeTableCapacities?: number[];
  userId: string | null;
  defaultGuestName: string;
  reschedulingBooking?: HubBookingSummary | null;
  /** P14: guest (no account) changes a booking with the personal link token from the confirmation mail. */
  guestRescheduleToken?: string | null;
  onCancelReschedule?: () => void;
  onRequireLogin: () => void;
  onSuccess: (createdOrUpdated: HubBookingSummary) => void;
}

function todayBrusselsYmd(): string {
  return brusselsYmdFromDate(new Date());
}

function buildFallbackDays(startYmd: string, count: number): DayAvailabilityRow[] {
  return Array.from({ length: count }, (_, i) => ({
    day: addDaysYmd(startYmd, i),
    is_closed: false,
    total_slots: 6,
    free_slots: 6,
    availability_tier: 'plenty',
  }));
}

function downloadIcs(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const PLACE_OPTIONS = [
  { value: 'Binnen', labelId: 'booking.placeInside' },
  { value: 'Terras', labelId: 'booking.placeTerrace' },
  { value: 'Aan de toog', labelId: 'booking.placeBar' },
] as const;

const WISH_OPTIONS = [
  { value: 'allergie', labelId: 'booking.wishAllergy' },
  { value: 'kinderstoel', labelId: 'booking.wishHighchair' },
  { value: 'rolstoel', labelId: 'booking.wishWheelchair' },
  { value: 'verjaardag', labelId: 'booking.wishBirthday' },
] as const;

export function BookingFlow({
  venue,
  settings,
  bookingWindows = [],
  services,
  bookableStaff,
  customerSeries,
  categoryExtraFieldsSchema,
  hasOpeningHours,
  closures = [],
  activeTableCapacities,
  userId,
  defaultGuestName,
  reschedulingBooking = null,
  guestRescheduleToken = null,
  onCancelReschedule,
  onRequireLogin,
  onSuccess,
}: BookingFlowProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  // P14: without login a customer books as a guest (name + e-mail, phone optional); no gate up front.
  const guestMode = !userId;
  const [guestContact, setGuestContact] = useState<GuestContact>(EMPTY_GUEST_CONTACT);
  const [guestDone, setGuestDone] = useState<{ token: string; email: string; booking: HubBookingSummary } | null>(
    null,
  );
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const handleTurnstileToken = useCallback((token: string | null) => setTurnstileToken(token), []);

  const availableKinds: BookingKindOption[] = useMemo(() => {
    const allowed: BookingKindOption[] =
      venue.business_type === 'appointment' ? ['appointment'] : ['table', 'group'];
    const filtered = settings.enabled_kinds.filter((k) => allowed.includes(k));
    return filtered.length > 0 ? filtered : [allowed[0]!];
  }, [settings.enabled_kinds, venue.business_type]);

  const [selectedKind, setSelectedKind] = useState<BookingKindOption>(() => {
    if (reschedulingBooking) {
      if (reschedulingBooking.kind === 'appointment') return 'appointment';
      return reschedulingBooking.is_group_request ? 'group' : 'table';
    }
    return availableKinds[0] ?? (venue.business_type === 'appointment' ? 'appointment' : 'table');
  });

  useEffect(() => {
    if (!reschedulingBooking) return;
    setSelectedKind(
      reschedulingBooking.kind === 'appointment'
        ? 'appointment'
        : reschedulingBooking.is_group_request
          ? 'group'
          : 'table',
    );
    setPartySize(reschedulingBooking.party_size);
    if (reschedulingBooking.service_id) setSelectedServiceId(reschedulingBooking.service_id);
    setSelectedStaffId(reschedulingBooking.staff_id ?? '');
    setPlacePreference(reschedulingBooking.place_preference ?? '');
    setNotes(reschedulingBooking.notes ?? '');
    setError(null);
    setFeedback(null);
  }, [reschedulingBooking]);

  useEffect(() => {
    if (!availableKinds.includes(selectedKind)) {
      setSelectedKind(availableKinds[0]!);
    }
  }, [availableKinds, selectedKind]);

  const todayYmd = useMemo(() => todayBrusselsYmd(), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => addDaysYmd(todayYmd, 1));
  const [selectedEndDate, setSelectedEndDate] = useState<string | null>(null);
  const [monthOpen, setMonthOpen] = useState(false);
  const [bookingTime, setBookingTime] = useState('19:00');
  const [partySize, setPartySize] = useState<number>(
    reschedulingBooking?.party_size ?? (selectedKind === 'group' ? 10 : 2),
  );
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    reschedulingBooking?.service_id ?? services[0]?.id ?? '',
  );
  const [selectedStaffId, setSelectedStaffId] = useState<string>(reschedulingBooking?.staff_id ?? '');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [locationChoice, setLocationChoice] = useState<'at_venue' | 'at_customer'>('at_venue');
  const [postcode, setPostcode] = useState('');
  const [duoBooking, setDuoBooking] = useState(false);
  const [recurrenceRule, setRecurrenceRule] = useState('none');
  const [placePreference, setPlacePreference] = useState<string>(
    reschedulingBooking?.place_preference ?? '',
  );
  const [wishes, setWishes] = useState<string[]>([]);
  const [guestName, setGuestName] = useState(defaultGuestName);
  const [serviceNameFallback, setServiceNameFallback] = useState('');
  const [notes, setNotes] = useState(reschedulingBooking?.notes ?? '');
  const [extraValues, setExtraValues] = useState<Record<string, string>>({});

  const [daysSummary, setDaysSummary] = useState<DayAvailabilityRow[]>(() =>
    buildFallbackDays(todayYmd, 14),
  );
  const [slots, setSlots] = useState<SlotWithStatusRow[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotWithStatusRow | null>(null);
  const [waitlistSlot, setWaitlistSlot] = useState<SlotWithStatusRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [waitlistSubmitting, setWaitlistSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastConfirmed, setLastConfirmed] = useState<HubBookingSummary | null>(null);

  useEffect(() => {
    if (!guestName && defaultGuestName) {
      setGuestName(defaultGuestName);
    }
  }, [defaultGuestName, guestName]);

  useEffect(() => {
    if (services.length > 0 && !services.some((s) => s.id === selectedServiceId)) {
      setSelectedServiceId(services[0]!.id);
    }
  }, [services, selectedServiceId]);

  const activeService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) ?? null,
    [services, selectedServiceId],
  );

  const effectiveLocation: 'at_venue' | 'at_customer' | null = useMemo(() => {
    if (!activeService) return null;
    if (activeService.location_mode === 'at_customer') return 'at_customer';
    if (activeService.location_mode === 'both') return locationChoice;
    return 'at_venue';
  }, [activeService, locationChoice]);

  const postcodeOutsideArea = useMemo(() => {
    if (effectiveLocation !== 'at_customer') return false;
    if (settings.home_service_postcodes.length === 0) return false;
    const trimmed = postcode.trim();
    if (!trimmed) return false;
    return !settings.home_service_postcodes.some((pc) => pc.trim() === trimmed);
  }, [effectiveLocation, postcode, settings.home_service_postcodes]);

  const extraFields = useMemo(() => {
    if (!settings.extra_fields_enabled || selectedKind !== 'appointment') return [];
    return mergeExtraFieldSchemas(
      categoryExtraFieldsSchema,
      activeService?.extra_fields_schema ?? null,
    );
  }, [settings.extra_fields_enabled, selectedKind, categoryExtraFieldsSchema, activeService]);

  const eligibleSeries = useMemo(() => {
    if (!settings.series_enabled || selectedKind !== 'appointment') return [];
    return customerSeries.filter(
      (cs) =>
        cs.status === 'active' &&
        cs.remaining_sessions > 0 &&
        (!cs.service_id || !activeService || cs.service_id === activeService.id),
    );
  }, [customerSeries, settings.series_enabled, selectedKind, activeService]);

  const isAppointment = selectedKind === 'appointment';
  const isGroup = selectedKind === 'group';
  const isHorecaTableMode = venue.business_type === 'horeca' && selectedKind === 'table';
  const hasKnownTablesInfo = Array.isArray(activeTableCapacities);
  const noTablesConfigured =
    isHorecaTableMode && hasKnownTablesInfo && activeTableCapacities.length === 0;
  const maxTableCapacity =
    hasKnownTablesInfo && activeTableCapacities.length > 0
      ? Math.max(...activeTableCapacities)
      : null;
  const partyExceedsMaxTable =
    isHorecaTableMode &&
    !noTablesConfigured &&
    maxTableCapacity !== null &&
    partySize > maxTableCapacity;

  const selectedDateClosure = useMemo(
    () => (selectedDate ? findActiveClosureForDate(closures, selectedDate) : null),
    [closures, selectedDate],
  );
  const todayClosure = useMemo(
    () => findActiveClosureForDate(closures, todayYmd),
    [closures, todayYmd],
  );

  const formatYmdNice = useCallback(
    (ymd: string) => {
      const dt = new Date(`${ymd}T12:00:00Z`);
      return Number.isNaN(dt.getTime()) ? ymd : formatBrusselsDate(dt, locale);
    },
    [locale],
  );

  const effectiveWindowKind: BookingWindowKind = useMemo(() => {
    if (isAppointment && effectiveLocation === 'at_customer') return 'home';
    return selectedKind;
  }, [isAppointment, effectiveLocation, selectedKind]);

  const effectiveWindow = useMemo(
    () => resolveBookingWindow(bookingWindows, effectiveWindowKind, settings.lead_time_min),
    [bookingWindows, effectiveWindowKind, settings.lead_time_min],
  );

  const maxDateYmd = useMemo(
    () => addDaysYmd(todayYmd, Math.max(1, effectiveWindow.max_days_ahead)),
    [todayYmd, effectiveWindow.max_days_ahead],
  );

  const isSelectedDateInStrip = useMemo(
    () => daysSummary.some((d) => d.day === selectedDate),
    [daysSummary, selectedDate],
  );

  useEffect(() => {
    if (selectedDate > maxDateYmd) {
      setSelectedDate(addDaysYmd(todayYmd, 1));
    }
  }, [selectedDate, maxDateYmd, todayYmd]);

  const loadDaysSummary = useCallback(async () => {
    if (!isSupabaseConfigured || !hasOpeningHours) {
      setDaysSummary(buildFallbackDays(todayYmd, 14));
      return;
    }

    const { data, error: err } = await supabase.rpc('available_days_summary', {
      p_venue_id: venue.id,
      p_date_from: todayYmd,
      p_days: Math.min(14, effectiveWindow.max_days_ahead),
      p_service_id: isAppointment && selectedServiceId ? selectedServiceId : null,
      p_party_size: isAppointment ? 1 : partySize,
      p_staff_id: isAppointment && selectedStaffId ? selectedStaffId : null,
      p_location: effectiveLocation,
      p_kind: effectiveWindowKind,
    });

    if (err || !Array.isArray(data) || data.length === 0) {
      setDaysSummary(buildFallbackDays(todayYmd, 14));
      return;
    }

    const rows = data as DayAvailabilityRow[];
    setDaysSummary(rows);
    const currentRow = rows.find((r) => r.day === selectedDate);
    if (currentRow?.is_closed) {
      const firstOpen = rows.find((r) => !r.is_closed);
      if (firstOpen) setSelectedDate(firstOpen.day);
    }
  }, [
    venue.id,
    todayYmd,
    hasOpeningHours,
    effectiveWindow.max_days_ahead,
    effectiveWindowKind,
    isAppointment,
    selectedServiceId,
    partySize,
    selectedStaffId,
    effectiveLocation,
    selectedDate,
  ]);

  const loadSlotsForDate = useCallback(async () => {
    if (!isSupabaseConfigured || !hasOpeningHours || !selectedDate) {
      setSlots([]);
      setSelectedSlot(null);
      return;
    }

    setSlotsLoading(true);
    const activeServiceId = isAppointment && selectedServiceId ? selectedServiceId : null;

    const statusRes = await supabase.rpc('day_slots_with_status', {
      p_venue_id: venue.id,
      p_date: selectedDate,
      p_service_id: activeServiceId,
      p_party_size: isAppointment ? 1 : partySize,
      p_staff_id: isAppointment && selectedStaffId ? selectedStaffId : null,
      p_location: effectiveLocation,
      p_kind: effectiveWindowKind,
    });

    if (!statusRes.error && Array.isArray(statusRes.data)) {
      const rows = statusRes.data as SlotWithStatusRow[];
      setSlots(rows);
      const bookable = rows.filter((r) => r.slot_status === 'free' || r.slot_status === 'last');
      setSelectedSlot((prev) =>
        prev && bookable.some((r) => r.slot_start === prev.slot_start)
          ? prev
          : (bookable[0] ?? null),
      );
      setSlotsLoading(false);
      return;
    }

    // Backwards-compatible fallback to Phase 03 available_slots() RPC
    const fallbackRes = await supabase.rpc('available_slots', {
      p_venue_id: venue.id,
      p_service_id: activeServiceId,
      p_date_from: selectedDate,
      p_date_to: selectedDate,
      p_party_size: isAppointment ? 1 : partySize,
    });
    setSlotsLoading(false);

    if (fallbackRes.error || !Array.isArray(fallbackRes.data)) {
      setSlots([]);
      setSelectedSlot(null);
      return;
    }

    const mapped: SlotWithStatusRow[] = (fallbackRes.data as AvailableSlotRow[]).map((s) => {
      const hh = Number(formatBrusselsTime(s.slot_start, 'en').slice(0, 2));
      const day_part = isAppointment
        ? hh < 12
          ? 'morning'
          : hh < 17
            ? 'afternoon'
            : 'evening'
        : hh < 16
          ? 'lunch'
          : 'evening';
      return {
        slot_start: s.slot_start,
        slot_end: s.slot_end,
        slot_status: 'free',
        day_part,
        remaining_capacity: s.remaining_capacity,
        available_staff_ids: s.available_staff_ids,
        recommended_staff_id: s.recommended_staff_id,
        available_resource_ids: s.available_resource_ids,
        recommended_resource_id: s.recommended_resource_id,
      };
    });
    setSlots(mapped);
    setSelectedSlot((prev) =>
      prev && mapped.some((r) => r.slot_start === prev.slot_start) ? prev : (mapped[0] ?? null),
    );
  }, [
    venue.id,
    hasOpeningHours,
    selectedDate,
    isAppointment,
    selectedServiceId,
    partySize,
    selectedStaffId,
    effectiveLocation,
    effectiveWindowKind,
  ]);

  useEffect(() => {
    void loadDaysSummary();
  }, [loadDaysSummary]);

  useEffect(() => {
    void loadSlotsForDate();
  }, [loadSlotsForDate]);

  const slotGroups = useMemo(
    () => groupSlotsByDayPart(slots, isAppointment ? 'appointment' : 'horeca'),
    [slots, isAppointment],
  );

  const hasFreeSlotOnDate = useMemo(
    () => slots.some((s) => s.slot_status === 'free' || s.slot_status === 'last'),
    [slots],
  );

  const hasAnyFullSlotOnDate = useMemo(
    () => slots.some((s) => s.slot_status === 'full'),
    [slots],
  );

  const allSlotsUnavailableOnDate = useMemo(
    () =>
      slots.length > 0 &&
      slots.every((s) => s.slot_status === 'unavailable' || s.slot_status === 'past') &&
      slots.some((s) => s.slot_status === 'unavailable'),
    [slots],
  );

  const handleFirstFreeSlot = async () => {
    setError(null);
    setFeedback(null);
    const { data, error: err } = await supabase.rpc('first_available_slot', {
      p_venue_id: venue.id,
      p_service_id: isAppointment && selectedServiceId ? selectedServiceId : null,
      p_party_size: isAppointment ? 1 : partySize,
      p_staff_id: isAppointment && selectedStaffId ? selectedStaffId : null,
      p_location: effectiveLocation,
      p_kind: effectiveWindowKind,
    });

    if (err || !Array.isArray(data) || data.length === 0) {
      setError(intl.formatMessage({ id: 'booking.firstFreeNone' }));
      return;
    }

    const first = data[0] as {
      slot_date: string;
      slot_start: string;
      slot_end: string;
      recommended_staff_id: string | null;
      recommended_resource_id: string | null;
      remaining_capacity: number;
    };
    setSelectedDate(first.slot_date);
    setSelectedSlot({
      slot_start: first.slot_start,
      slot_end: first.slot_end,
      slot_status: first.remaining_capacity === 1 ? 'last' : 'free',
      day_part: isAppointment ? 'morning' : 'lunch',
      remaining_capacity: first.remaining_capacity,
      available_staff_ids: first.recommended_staff_id ? [first.recommended_staff_id] : [],
      recommended_staff_id: first.recommended_staff_id,
      available_resource_ids: first.recommended_resource_id ? [first.recommended_resource_id] : [],
      recommended_resource_id: first.recommended_resource_id,
    });
    setFeedback(intl.formatMessage({ id: 'booking.firstFreeFound' }));
  };

  const handleJoinWaitlist = async () => {
    if (!userId) {
      onRequireLogin();
      return;
    }
    setError(null);
    setFeedback(null);
    setWaitlistSubmitting(true);
    const { error: err } = await supabase.rpc('join_booking_waitlist', {
      p_venue_id: venue.id,
      p_kind: isAppointment ? 'appointment' : 'table',
      p_preferred_date: selectedDate,
      p_preferred_slot_start: waitlistSlot?.slot_start ?? null,
      p_party_size: isAppointment ? 1 : partySize,
      p_service_id: isAppointment && selectedServiceId ? selectedServiceId : null,
      p_staff_id: isAppointment && selectedStaffId ? selectedStaffId : null,
      p_customer_name: guestName.trim() || null,
      p_notes: [postcode ? `Postcode: ${postcode.trim()}` : '', notes.trim()]
        .filter(Boolean)
        .join(' · ') || null,
    });
    setWaitlistSubmitting(false);

    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    setWaitlistSlot(null);
    setFeedback(intl.formatMessage({ id: 'booking.waitlistJoined' }));
  };

  const toggleWish = (val: string) => {
    setWishes((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!userId && reschedulingBooking && !guestRescheduleToken) {
      onRequireLogin();
      return;
    }

    if (guestMode && !reschedulingBooking) {
      if (!guestName.trim()) {
        setError(intl.formatMessage({ id: 'guest.errors.detailsRequired' }));
        return;
      }
      if (!isValidGuestEmail(guestContact.email)) {
        setError(intl.formatMessage({ id: 'guest.errors.emailInvalid' }));
        return;
      }
      if (!isValidGuestPhone(guestContact.phone)) {
        setError(intl.formatMessage({ id: 'guest.errors.phoneInvalid' }));
        return;
      }
    }

    if (postcodeOutsideArea) {
      setError(intl.formatMessage({ id: 'errors.outsideServiceArea' }));
      return;
    }

    // Validate required category/service extra fields
    for (const f of extraFields) {
      if (f.required && !(extraValues[f.key] ?? '').trim()) {
        setError(intl.formatMessage({ id: 'errors.required' }));
        return;
      }
    }

    setError(null);
    setFeedback(null);
    setSubmitting(true);

    try {
      let startIso: string;
      let endIso: string;
      if (selectedSlot) {
        startIso = selectedSlot.slot_start;
        endIso = selectedSlot.slot_end;
      } else {
        startIso = brusselsLocalToIso(selectedDate, bookingTime);
        const durationMin = activeService?.duration_min ?? 90;
        endIso = new Date(new Date(startIso).getTime() + durationMin * 60_000).toISOString();
      }

      if (reschedulingBooking) {
        const rescheduleArgs = {
          p_new_start_at: startIso,
          p_new_end_at: endIso,
          p_staff_id: selectedStaffId || selectedSlot?.recommended_staff_id || null,
          p_resource_id: reschedulingBooking.is_group_request
            ? null
            : (selectedSlot?.recommended_resource_id ?? null),
        };
        const { data, error: resErr } =
          guestMode && guestRescheduleToken
            ? await guestRpc<HubBookingSummary>('guest_reschedule_booking', {
                p_token: guestRescheduleToken,
                ...rescheduleArgs,
              })
            : await supabase.rpc('reschedule_booking', {
                p_booking_id: reschedulingBooking.id,
                ...rescheduleArgs,
              });
        if (resErr) {
          setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(resErr) }));
          return;
        }
        const updated = (data as HubBookingSummary) ?? {
          ...reschedulingBooking,
          start_at: startIso,
          end_at: endIso,
        };
        setFeedback(intl.formatMessage({ id: 'booking.rescheduledFeedback' }));
        setLastConfirmed(updated);
        onSuccess(updated);
        await Promise.all([loadDaysSummary(), loadSlotsForDate()]);
        return;
      }

      const kind: BookingKind = isAppointment ? 'appointment' : 'table';
      const cleanedExtra: Record<string, string> = {};
      for (const f of extraFields) {
        const v = (extraValues[f.key] ?? '').trim();
        if (v) cleanedExtra[f.key] = v;
      }

      const sharedArgs = {
        p_venue_id: venue.id,
        p_kind: kind,
        p_start_at: startIso,
        p_end_at: endIso,
        p_party_size: isAppointment ? (duoBooking ? 2 : 1) : partySize,
        p_service_name: activeService
          ? activeService.name
          : serviceNameFallback.trim() || null,
        p_notes: notes.trim() || null,
        p_service_id: activeService?.id ?? null,
        p_staff_id: selectedStaffId || selectedSlot?.recommended_staff_id || null,
        p_resource_id: isAppointment ? (selectedSlot?.recommended_resource_id ?? null) : null,
        p_extra_fields: cleanedExtra,
        p_place_preference: !isAppointment && placePreference ? placePreference : null,
        p_wishes: wishes,
        p_is_group_request: isGroup,
        p_duo_booking: isAppointment && duoBooking,
        p_postcode: effectiveLocation === 'at_customer' ? postcode.trim() || null : null,
      };

      if (guestMode) {
        if (!turnstileToken) {
          setError(intl.formatMessage({ id: 'turnstile.required' }));
          return;
        }
        const { data: guestData, error: guestErr } = await guestTurnstileRpc<{
          booking: HubBookingSummary;
          token: string;
        }>('guest_booking', turnstileToken, {
          ...sharedArgs,
          p_guest_name: guestName.trim(),
          p_guest_email: guestContact.email.trim(),
          p_guest_phone: guestContact.phone.trim() || null,
          p_news_opt_in: guestContact.newsOptIn,
          p_locale: locale === 'en' ? 'en' : 'nl-BE',
        });
        setTurnstileResetKey((k) => k + 1);
        if (guestErr || !guestData) {
          setError(intl.formatMessage({ id: mapGuestErrorToI18nKey(guestErr) }));
          return;
        }
        setGuestDone({ token: guestData.token, email: guestContact.email.trim(), booking: guestData.booking });
        setLastConfirmed(guestData.booking);
        setNotes('');
        onSuccess(guestData.booking);
        await Promise.all([loadDaysSummary(), loadSlotsForDate()]);
        return;
      }

      const { data, error: rpcErr } = await supabase.rpc('create_booking', {
        ...sharedArgs,
        p_customer_name: guestName.trim() || null,
        p_series_id: selectedSeriesId || null,
        p_recurrence_rule: isAppointment && recurrenceRule !== 'none' ? recurrenceRule : null,
      });

      if (rpcErr) {
        setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(rpcErr) }));
        return;
      }

      const created = (data as HubBookingSummary) ?? {
        id: `temp-${Date.now()}`,
        kind,
        start_at: startIso,
        end_at: endIso,
        party_size: isAppointment ? 1 : partySize,
        service_name: activeService?.name ?? null,
        status: isGroup || !settings.auto_confirm ? 'requested' : isAppointment ? 'booked' : 'confirmed',
        place_preference: placePreference || null,
        notes: notes.trim() || null,
        is_group_request: isGroup,
      };

      const isConfirmedStatus =
        created.status === 'confirmed' || created.status === 'booked' || created.status === 'reserved';
      setFeedback(
        intl.formatMessage({
          id: isConfirmedStatus ? 'booking.confirmed' : 'booking.requested',
        }),
      );
      setLastConfirmed(created);
      setNotes('');
      onSuccess(created);
      await Promise.all([loadDaysSummary(), loadSlotsForDate()]);
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setSubmitting(false);
    }
  };

  const maxParty = isGroup ? 50 : Math.max(1, settings.max_party_size);
  const minParty = isGroup ? Math.min(settings.max_party_size + 1, 6) : 1;

  // FIX1 #2: When a venue has no opening hours configured yet, show a friendly message instead of a broken form/error.
  if (!hasOpeningHours) {
    return (
      <div className="primo-stack" data-testid="booking-not-accepting-yet">
        <div className="primo-banner" role="status">
          <FormattedMessage id="booking.notAcceptingYet" />
        </div>
      </div>
    );
  }

  return (
    <div className="primo-stack">
      {reschedulingBooking && (
        <div className="primo-banner primo-banner--warn primo-row" style={{ justifyContent: 'space-between' }}>
          <span>
            <FormattedMessage id="booking.rescheduleHint" />
          </span>
          {onCancelReschedule && (
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              onClick={onCancelReschedule}
            >
              <FormattedMessage id="common.cancel" />
            </button>
          )}
        </div>
      )}

      {!reschedulingBooking && availableKinds.length > 1 && (
        <div className="primo-kbar" data-testid="booking-kind-bar" role="group">
          {availableKinds.map((kind) => {
            const labelId =
              kind === 'table'
                ? 'booking.kinds.tafel'
                : kind === 'group'
                  ? 'booking.kinds.groep'
                  : 'booking.kinds.afspraak';
            return (
              <button
                key={kind}
                type="button"
                className="primo-kchip"
                data-testid={`booking-kind-${kind}`}
                aria-pressed={selectedKind === kind}
                onClick={() => {
                  setSelectedKind(kind);
                  setError(null);
                  setFeedback(null);
                  if (kind === 'group' && partySize < 6) setPartySize(8);
                  if (kind === 'table' && partySize > settings.max_party_size) {
                    setPartySize(Math.min(2, settings.max_party_size));
                  }
                }}
              >
                <FormattedMessage id={labelId} />
              </button>
            );
          })}
        </div>
      )}

      {isGroup && (
        <div className="primo-banner primo-banner--warn">
          <FormattedMessage id="booking.groupRequestHint" />
        </div>
      )}

      {guestDone && (
        <GuestDoneCard
          kind="booking"
          token={guestDone.token}
          email={guestDone.email}
          confirmed={['confirmed', 'booked', 'reserved'].includes(guestDone.booking.status)}
          onIcs={() =>
            downloadIcs(
              `primo-${venue.slug}.ics`,
              buildBookingIcs({
                id: guestDone.booking.id,
                venueName: venue.name,
                address: [venue.address, venue.postcode, venue.city].filter(Boolean).join(', '),
                summary:
                  guestDone.booking.service_name ||
                  intl.formatMessage({ id: 'common.people' }, { count: guestDone.booking.party_size }),
                startAt: guestDone.booking.start_at,
                endAt: guestDone.booking.end_at,
                notes: guestDone.booking.notes,
              }),
            )
          }
        />
      )}

      {feedback && (
        <div className="primo-banner primo-banner--ok primo-stack" role="status">
          <span>{feedback}</span>
          {lastConfirmed && (
            <div className="primo-row">
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() =>
                  downloadIcs(
                    `primo-${venue.slug}.ics`,
                    buildBookingIcs({
                      id: lastConfirmed.id,
                      venueName: venue.name,
                      address: [venue.address, venue.postcode, venue.city].filter(Boolean).join(', '),
                      summary:
                        lastConfirmed.service_name ||
                        intl.formatMessage(
                          { id: 'common.people' },
                          { count: lastConfirmed.party_size },
                        ),
                      startAt: lastConfirmed.start_at,
                      endAt: lastConfirmed.end_at,
                      notes: lastConfirmed.notes,
                    }),
                  )
                }
              >
                <FormattedMessage id="booking.toCalendar" />
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* FIX1 #7: Friendly vacation / closure explanation when selected date or today is closed */}
      {(selectedDateClosure || todayClosure) && (
        <div className="primo-vacation-banner" role="status" data-testid="booking-closure-banner">
          <FormattedMessage
            id="booking.closureBlocked"
            values={{
              from: formatYmdNice((selectedDateClosure ?? todayClosure)!.dateFrom),
              to: formatYmdNice((selectedDateClosure ?? todayClosure)!.dateTo),
            }}
          />
          {(selectedDateClosure ?? todayClosure)!.reason && (
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              {(selectedDateClosure ?? todayClosure)!.reason}
            </span>
          )}
        </div>
      )}

      {/* FIX1 #9a: Horeca venue with 0 active tables configured -> friendly notice instead of a grid full of "vol" */}
      {noTablesConfigured ? (
        <div className="primo-stack" data-testid="booking-no-tables-notice">
          <div className="primo-banner" role="status">
            <FormattedMessage id="booking.notConfiguredYet" />
          </div>
          {availableKinds.includes('group') && (
            <div>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="booking-switch-to-group"
                onClick={() => {
                  setSelectedKind('group');
                  setError(null);
                }}
              >
                <FormattedMessage id="booking.groupSuggestionCta" />
              </button>
            </div>
          )}
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="primo-stack">
        {/* Afspraak: service, staff, series, duo, recurrence, at-home postcode */}
        {isAppointment ? (
          <div className="primo-stack">
            {services.length > 0 ? (
              <label className="primo-field">
                <FormattedMessage id="booking.chooseService" />
                <select
                  className="primo-select"
                  data-testid="booking-service-select"
                  value={selectedServiceId}
                  onChange={(ev) => setSelectedServiceId(ev.target.value)}
                >
                  {services.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name}
                    </option>
                  ))}
                </select>
                {activeService && (
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primo-ink)' }}>
                    {intl.formatMessage(
                      { id: 'common.minutes' },
                      { count: activeService.duration_min },
                    )}{' '}
                    ·{' '}
                    {activeService.price_from
                      ? intl.formatMessage(
                          { id: 'common.priceFrom' },
                          { price: formatPriceCents(activeService.price_cents, locale) },
                        )
                      : formatPriceCents(activeService.price_cents, locale)}
                    {activeService.buffer_min > 0 && (
                      <>
                        {' · '}
                        <FormattedMessage
                          id="booking.bufferMinutes"
                          values={{ count: activeService.buffer_min }}
                        />
                      </>
                    )}
                  </span>
                )}
              </label>
            ) : (
              <label className="primo-field">
                <FormattedMessage id="mvp.bookingService" />
                <input
                  type="text"
                  className="primo-input"
                  value={serviceNameFallback}
                  onChange={(ev) => setServiceNameFallback(ev.target.value)}
                />
              </label>
            )}

            {settings.allow_staff_choice && bookableStaff.length > 0 && (
              <label className="primo-field">
                <FormattedMessage id="booking.chooseStaff" />
                <select
                  className="primo-select"
                  data-testid="booking-staff-select"
                  value={selectedStaffId}
                  onChange={(ev) => setSelectedStaffId(ev.target.value)}
                >
                  <option value="">
                    {intl.formatMessage({ id: 'booking.firstAvailable' })}
                  </option>
                  {bookableStaff.map((member) => (
                    <option key={member.staff_id} value={member.staff_id}>
                      {member.display_name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {eligibleSeries.length > 0 && (
              <label className="primo-field">
                <FormattedMessage id="booking.useSeries" />
                <select
                  className="primo-select"
                  data-testid="booking-series-select"
                  value={selectedSeriesId}
                  onChange={(ev) => setSelectedSeriesId(ev.target.value)}
                >
                  <option value="">{intl.formatMessage({ id: 'booking.noSeries' })}</option>
                  {eligibleSeries.map((cs) => (
                    <option key={cs.id} value={cs.id}>
                      {(cs.bundle_name || intl.formatMessage({ id: 'afspraak.seriesTitle' })) +
                        ' · ' +
                        intl.formatMessage(
                          { id: 'booking.series' },
                          { count: cs.remaining_sessions },
                        )}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {activeService?.location_mode === 'both' && (
              <div className="primo-kbar" role="group">
                <button
                  type="button"
                  className="primo-kchip"
                  aria-pressed={locationChoice === 'at_venue'}
                  onClick={() => setLocationChoice('at_venue')}
                >
                  <FormattedMessage id="afspraak.locationAtVenue" />
                </button>
                <button
                  type="button"
                  className="primo-kchip"
                  aria-pressed={locationChoice === 'at_customer'}
                  onClick={() => setLocationChoice('at_customer')}
                >
                  <FormattedMessage id="afspraak.locationAtCustomer" />
                </button>
              </div>
            )}

            {effectiveLocation === 'at_customer' && (
              <label className="primo-field">
                <FormattedMessage id="booking.postcode" />
                <input
                  type="text"
                  className="primo-input"
                  data-testid="booking-postcode"
                  value={postcode}
                  onChange={(ev) => setPostcode(ev.target.value)}
                  placeholder="2300"
                />
                {postcodeOutsideArea && (
                  <div className="primo-banner primo-banner--warn">
                    <FormattedMessage id="errors.outsideServiceArea" />
                  </div>
                )}
              </label>
            )}

            {settings.allow_duo_booking && (
              <label className="primo-checkbox-row">
                <input
                  type="checkbox"
                  checked={duoBooking}
                  onChange={(ev) => setDuoBooking(ev.target.checked)}
                />
                <span>
                  <FormattedMessage id="booking.duo" />
                </span>
              </label>
            )}

            {settings.allow_recurrence && !guestMode && (
              <label className="primo-field">
                <FormattedMessage id="booking.recur" />
                <select
                  className="primo-select"
                  value={recurrenceRule}
                  onChange={(ev) => setRecurrenceRule(ev.target.value)}
                >
                  <option value="none">{intl.formatMessage({ id: 'booking.recurOnce' })}</option>
                  <option value="2w">{intl.formatMessage({ id: 'booking.recur2w' })}</option>
                  <option value="4w">{intl.formatMessage({ id: 'booking.recur4w' })}</option>
                  <option value="6w">{intl.formatMessage({ id: 'booking.recur6w' })}</option>
                </select>
              </label>
            )}
          </div>
        ) : (
          /* Horeca: party size stepper, place preference, wishes */
          <div className="primo-stack">
            <div className="primo-row">
              <span style={{ fontWeight: 700 }}>
                <FormattedMessage id="booking.partySize" />:{' '}
                <FormattedMessage id="common.people" values={{ count: partySize }} />
              </span>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={() => setPartySize((n) => Math.max(minParty, n - 1))}
              >
                −
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="book-plus"
                onClick={() => setPartySize((n) => Math.min(maxParty, n + 1))}
              >
                +
              </button>
            </div>

            <div className="primo-field">
              <span>
                <FormattedMessage id="booking.placePreference" />
              </span>
              <div className="primo-kbar" role="group">
                {PLACE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="primo-kchip"
                    aria-pressed={placePreference === opt.value}
                    onClick={() =>
                      setPlacePreference((cur) => (cur === opt.value ? '' : opt.value))
                    }
                  >
                    <FormattedMessage id={opt.labelId} />
                  </button>
                ))}
              </div>
            </div>

            <div className="primo-field">
              <span>
                <FormattedMessage id="booking.wishes" />
              </span>
              <div className="primo-kbar" role="group">
                {WISH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="primo-kchip"
                    aria-pressed={wishes.includes(opt.value)}
                    onClick={() => toggleWish(opt.value)}
                  >
                    <FormattedMessage id={opt.labelId} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Shared §5.0 14-day strip + first free slot button + optional later date jump */}
        <div className="primo-stack" style={{ gap: 8 }}>
          <div className="primo-row" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 700, fontSize: 14 }}>
              <FormattedMessage id="booking.whichDay" />
            </span>
            {hasOpeningHours && (
              <button
                type="button"
                className="primo-btn primo-btn-accent"
                data-testid="booking-first-free"
                onClick={() => void handleFirstFreeSlot()}
              >
                <FormattedMessage id="booking.firstFree" />
              </button>
            )}
          </div>

          <div
            className="primo-day-strip"
            data-testid="booking-day-strip"
            role="group"
            aria-label={intl.formatMessage({ id: 'booking.chooseDate' })}
          >
            {daysSummary.map((d) => {
              const dt = new Date(`${d.day}T12:00:00Z`);
              const wd = new Intl.DateTimeFormat(locale, {
                timeZone: 'Europe/Brussels',
                weekday: 'short',
              }).format(dt);
              const dayNum = Number(d.day.slice(8, 10));
              const tierLabelKey =
                d.availability_tier === 'plenty'
                  ? 'booking.availPlenty'
                  : d.availability_tier === 'busy'
                    ? 'booking.availBusy'
                    : d.availability_tier === 'almost_full'
                      ? 'booking.availAlmostFull'
                      : d.availability_tier === 'closed'
                        ? 'booking.availClosed'
                        : 'booking.availFull';

              return (
                <button
                  key={d.day}
                  type="button"
                  className="primo-day-btn"
                  data-testid={`booking-day-${d.day}`}
                  aria-pressed={selectedDate === d.day}
                  aria-label={`${formatBrusselsDate(dt, locale)} — ${intl.formatMessage({ id: tierLabelKey })}`}
                  disabled={d.is_closed}
                  onClick={() => {
                    setSelectedDate(d.day);
                    setWaitlistSlot(null);
                  }}
                >
                  <span className="primo-day-wd">{wd}</span>
                  <span className="primo-day-num">{dayNum}</span>
                  <span
                    className={`primo-avail-dot primo-avail-dot--${d.availability_tier}`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          <div className="primo-avail-legend">
            <span className="primo-avail-legend-item">
              <span className="primo-avail-dot primo-avail-dot--plenty" aria-hidden="true" />
              <FormattedMessage id="booking.availPlenty" />
            </span>
            <span className="primo-avail-legend-item">
              <span className="primo-avail-dot primo-avail-dot--busy" aria-hidden="true" />
              <FormattedMessage id="booking.availBusy" />
            </span>
            <span className="primo-avail-legend-item">
              <span className="primo-avail-dot primo-avail-dot--almost_full" aria-hidden="true" />
              <FormattedMessage id="booking.availAlmostFull" />
            </span>
          </div>

          {effectiveWindow.max_days_ahead > 14 && (
            <div className="primo-stack" style={{ gap: 8 }}>
              <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="booking-pick-date-open"
                  aria-expanded={monthOpen}
                  onClick={() => setMonthOpen((open) => !open)}
                >
                  <FormattedMessage id="booking.pickDate" />
                  {!isSelectedDateInStrip && selectedDate && (
                    <>
                      {' · '}
                      {formatBrusselsDate(new Date(`${selectedDate}T12:00:00Z`), locale)}
                      {isRangeBookingKind(effectiveWindowKind) && selectedEndDate
                        ? ` – ${formatBrusselsDate(new Date(`${selectedEndDate}T12:00:00Z`), locale)}`
                        : ''}
                    </>
                  )}
                </button>
                {!isSelectedDateInStrip && selectedDate && (
                  <span className="primo-badge" data-testid="booking-selected-far-date">
                    {formatBrusselsDate(new Date(`${selectedDate}T12:00:00Z`), locale)}
                  </span>
                )}
              </div>

              {monthOpen && (
                <BookingMonthCalendar
                  venueId={venue.id}
                  kind={effectiveWindowKind}
                  todayYmd={todayYmd}
                  maxDateYmd={maxDateYmd}
                  selectedDate={selectedDate}
                  selectedEndDate={selectedEndDate}
                  hasOpeningHours={hasOpeningHours}
                  serviceId={isAppointment && selectedServiceId ? selectedServiceId : null}
                  partySize={isAppointment ? 1 : partySize}
                  staffId={isAppointment && selectedStaffId ? selectedStaffId : null}
                  location={effectiveLocation}
                  onSelectDate={(ymd) => {
                    setSelectedDate(ymd);
                    setWaitlistSlot(null);
                  }}
                  onSelectRange={(startYmd, endYmd) => {
                    setSelectedDate(startYmd);
                    setSelectedEndDate(endYmd);
                    setWaitlistSlot(null);
                  }}
                  onClose={() => setMonthOpen(false)}
                />
              )}
            </div>
          )}
        </div>

        {/* Grouped time slots (§5.0 + FIX1 #9c/#9d) */}
        {partyExceedsMaxTable ? (
          <div
            className="primo-banner primo-banner--warn primo-stack"
            role="status"
            data-testid="booking-group-suggestion"
            style={{ gap: 8 }}
          >
            <span>
              <FormattedMessage id="booking.groupSuggestion" values={{ count: partySize }} />
            </span>
            {availableKinds.includes('group') && (
              <div>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="booking-switch-to-group"
                  onClick={() => {
                    setSelectedKind('group');
                    setError(null);
                  }}
                >
                  <FormattedMessage id="booking.groupSuggestionCta" />
                </button>
              </div>
            )}
          </div>
        ) : hasOpeningHours ? (
          <div className="primo-field" data-testid="booking-slot-grid">
            <span>
              <FormattedMessage id="booking.whatTime" />
            </span>
            {slotsLoading ? (
              <span style={{ fontSize: 14, fontWeight: 400 }}>
                <FormattedMessage id="common.loading" />
              </span>
            ) : slotGroups.length === 0 ? (
              <div className="primo-banner primo-banner--warn" role="status">
                <FormattedMessage id="booking.noSlots" />
              </div>
            ) : (
              <div className="primo-stack" style={{ gap: 12 }}>
                {slotGroups.map((grp) => (
                  <div key={grp.dayPart} className="primo-slot-group">
                    <span className="primo-slot-group-label">
                      <FormattedMessage id={grp.labelKey} />
                    </span>
                    <div
                      className="primo-slot-grid"
                      role="radiogroup"
                      aria-label={intl.formatMessage({ id: grp.labelKey })}
                    >
                      {grp.slots.map((slot) => {
                        const isSelected = selectedSlot?.slot_start === slot.slot_start;
                        const isPast = slot.slot_status === 'past';
                        const isUnavailable = slot.slot_status === 'unavailable';
                        const isFull = slot.slot_status === 'full';
                        const isLast = slot.slot_status === 'last';
                        const label = formatBrusselsTime(slot.slot_start, locale);

                        const chipClass = [
                          'primo-slot-chip',
                          isSelected ? 'primo-slot-chip--selected' : '',
                          isLast && !isSelected ? 'primo-slot-chip--last' : '',
                          isFull ? 'primo-slot-chip--full' : '',
                          isUnavailable ? 'primo-slot-chip--unavailable' : '',
                          isPast ? 'primo-slot-chip--past' : '',
                        ]
                          .filter(Boolean)
                          .join(' ');

                        return (
                          <button
                            key={slot.slot_start}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={
                              isUnavailable
                                ? `${label} — ${intl.formatMessage({ id: 'booking.unavailable' })}`
                                : undefined
                            }
                            data-slot-status={slot.slot_status}
                            disabled={isPast || isUnavailable}
                            className={chipClass}
                            onClick={() => {
                              if (isFull) {
                                setWaitlistSlot(slot);
                                setSelectedSlot(null);
                              } else {
                                setWaitlistSlot(null);
                                setSelectedSlot(slot);
                              }
                            }}
                          >
                            <span>{label}</span>
                            {isLast && (
                              <span className="primo-slot-chip-tag">
                                <FormattedMessage id="booking.last" />
                              </span>
                            )}
                            {isFull && (
                              <span className="primo-slot-chip-tag">
                                <FormattedMessage id="booking.full" />
                              </span>
                            )}
                            {isUnavailable && (
                              <span className="primo-slot-chip-tag">
                                <FormattedMessage id="booking.unavailableShort" />
                              </span>
                            )}
                            {isPast && (
                              <span className="primo-slot-chip-tag">
                                <FormattedMessage id="booking.past" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Offer waitlist only when slots are genuinely full (not when unavailable due to missing table/staff) */}
            {settings.waitlist_enabled &&
              !allSlotsUnavailableOnDate &&
              (waitlistSlot ||
                (!slotsLoading && !hasFreeSlotOnDate && (hasAnyFullSlotOnDate || slots.length === 0)) ||
                postcodeOutsideArea) && (
                <div className="primo-banner primo-banner--warn primo-stack" style={{ marginTop: 8 }}>
                  <span>
                    {waitlistSlot
                      ? `${formatBrusselsDateTime(waitlistSlot.slot_start, locale)} — ${intl.formatMessage({ id: 'booking.full' })}`
                      : postcodeOutsideArea
                        ? intl.formatMessage({ id: 'errors.outsideServiceArea' })
                        : intl.formatMessage({ id: 'booking.noSlots' })}
                  </span>
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="booking-waitlist-submit"
                    disabled={waitlistSubmitting}
                    onClick={() => void handleJoinWaitlist()}
                  >
                    <FormattedMessage id="booking.waitlist" />
                  </button>
                </div>
              )}
          </div>
        ) : (
          <label className="primo-field">
            <FormattedMessage id="booking.chooseTime" />
            <input
              type="time"
              className="primo-input"
              value={bookingTime}
              onChange={(ev) => setBookingTime(ev.target.value)}
              required
            />
          </label>
        )}

        {/* Dynamic category / service extra fields (§5.2 config over code) */}
        {extraFields.length > 0 && (
          <div className="primo-stack">
            <span style={{ fontWeight: 700, fontSize: 14 }}>
              <FormattedMessage id="booking.extraInfo" />
            </span>
            {extraFields.map((field) => {
              const label = locale === 'en' ? field.label_en : field.label_nl;
              const options = locale === 'en' ? field.options_en : field.options_nl;
              const placeholder = locale === 'en' ? field.placeholder_en : field.placeholder_nl;
              const val = extraValues[field.key] ?? '';

              return (
                <label key={field.key} className="primo-field">
                  {label}
                  {field.required ? ' *' : ''}
                  {field.type === 'select' && options && options.length > 0 ? (
                    <select
                      className="primo-select"
                      data-testid={`extra-field-${field.key}`}
                      value={val}
                      required={field.required}
                      onChange={(ev) =>
                        setExtraValues((prev) => ({ ...prev, [field.key]: ev.target.value }))
                      }
                    >
                      <option value="">—</option>
                      {options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="primo-input"
                      data-testid={`extra-field-${field.key}`}
                      value={val}
                      required={field.required}
                      placeholder={placeholder}
                      onChange={(ev) =>
                        setExtraValues((prev) => ({ ...prev, [field.key]: ev.target.value }))
                      }
                    />
                  )}
                </label>
              );
            })}
          </div>
        )}

        {/* Guest name (`book-name` contract) & notes */}
        <label className="primo-field">
          <FormattedMessage id={guestMode && !reschedulingBooking ? 'guest.name' : 'booking.guestName'} />
          <input
            type="text"
            className="primo-input"
            data-testid="book-name"
            autoComplete="name"
            value={guestName}
            onChange={(ev) => setGuestName(ev.target.value)}
            maxLength={80}
            required={guestMode && !reschedulingBooking}
          />
        </label>

        {guestMode && !reschedulingBooking && (
          <GuestContactFields value={guestContact} onChange={setGuestContact} venueName={venue.name} />
        )}

        <label className="primo-field">
          <FormattedMessage id="common.notes" />
          <textarea
            className="primo-textarea"
            value={notes}
            onChange={(ev) => setNotes(ev.target.value)}
          />
        </label>

        <div className="primo-stack" style={{ gap: 4, fontSize: 13, color: 'var(--primo-ink-soft)' }}>
          <span>
            <FormattedMessage
              id="booking.cancelPolicy"
              values={{ hours: settings.free_cancel_hours }}
            />
          </span>
          <span>
            <FormattedMessage id="mvp.timesNote" />
          </span>
        </div>

        {guestMode && !reschedulingBooking && (
          <TurnstileWidget
            required
            action="guest_booking"
            onToken={handleTurnstileToken}
            resetKey={turnstileResetKey}
            testId="turnstile-guest-booking"
          />
        )}

        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="book-submit"
          disabled={
            submitting ||
            slotsLoading ||
            postcodeOutsideArea ||
            Boolean(selectedDateClosure) ||
            partyExceedsMaxTable ||
            (guestMode && !reschedulingBooking && !turnstileToken) ||
            (hasOpeningHours && !selectedSlot && !isGroup)
          }
        >
          <FormattedMessage
            id={
              reschedulingBooking
                ? 'booking.move'
                : isGroup || !settings.auto_confirm
                  ? 'booking.sendRequest'
                  : 'booking.confirm'
            }
          />
        </button>
      </form>
      )}
    </div>
  );
}
