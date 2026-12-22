/**
 * Pure publish/unpublish readiness evaluation and error mapping for venues.status.
 * Mirrors server-side checks inside public.set_venue_status() (migration 0033).
 */

export type VenueStatus = 'draft' | 'published' | 'suspended';

export type PublishPrerequisiteKey = 'name' | 'category' | 'opening_hours' | 'location';

export interface PublishReadinessInput {
  status?: string | null;
  name?: string | null;
  categoryId?: string | null;
  openingHoursCount: number;
  hoursUnknownAcknowledged?: boolean;
  address?: string | null;
  city?: string | null;
}

export interface PublishPrerequisiteCheck {
  key: PublishPrerequisiteKey;
  ok: boolean;
  labelId: string;
  action?: 'details' | 'hours';
}

export interface PublishReadinessResult {
  status: VenueStatus;
  isPublished: boolean;
  isDraft: boolean;
  isSuspended: boolean;
  hasOpeningHours: boolean;
  hoursSatisfiedByAck: boolean;
  checks: PublishPrerequisiteCheck[];
  missingKeys: PublishPrerequisiteKey[];
  canPublish: boolean;
}

export interface CustomerBookingRecord {
  id: string;
  venue_id: string;
  venue_slug: string;
  venue_name: string;
  venue_status: string;
  venue_address: string | null;
  free_cancel_hours: number;
  kind: string;
  start_at: string;
  end_at: string;
  party_size: number;
  service_name: string | null;
  status: string;
  place_preference: string | null;
  notes: string | null;
  is_group_request: boolean;
  created_at: string;
}

export interface CustomerOrderItemRecord {
  name: string;
  quantity: number;
  unit: string;
  unit_price_cents: number;
}

export interface CustomerOrderRecord {
  id: string;
  venue_id: string;
  venue_slug: string;
  venue_name: string;
  venue_status: string;
  venue_address: string | null;
  order_code: string;
  fulfilment: string;
  order_mode: string;
  slot_start: string | null;
  slot_end: string | null;
  arrive_at: string | null;
  delivery_date: string | null;
  total_cents: number;
  status: string;
  rejected_reason: string | null;
  created_at: string;
  items: CustomerOrderItemRecord[];
}

export interface CustomerBookingsAndOrdersResult {
  bookings: CustomerBookingRecord[];
  orders: CustomerOrderRecord[];
}

export function normalizeVenueStatus(raw: string | null | undefined): VenueStatus {
  if (raw === 'published' || raw === 'suspended') return raw;
  return 'draft';
}

export function evaluatePublishReadiness(input: PublishReadinessInput): PublishReadinessResult {
  const status = normalizeVenueStatus(input.status);
  const nameOk = (input.name ?? '').trim().length >= 2;
  const categoryOk = Boolean(input.categoryId && input.categoryId.trim().length > 0);
  const hasOpeningHours = input.openingHoursCount > 0;
  const hoursSatisfiedByAck = !hasOpeningHours && Boolean(input.hoursUnknownAcknowledged);
  const openingHoursOk = hasOpeningHours || hoursSatisfiedByAck;
  const locationOk =
    Boolean(input.address && input.address.trim().length > 0) ||
    Boolean(input.city && input.city.trim().length > 0);

  const checks: PublishPrerequisiteCheck[] = [
    { key: 'name', ok: nameOk, labelId: 'publish.checkName', action: 'details' },
    { key: 'category', ok: categoryOk, labelId: 'publish.checkCategory', action: 'details' },
    { key: 'opening_hours', ok: openingHoursOk, labelId: 'publish.checkHours', action: 'hours' },
    { key: 'location', ok: locationOk, labelId: 'publish.checkLocation', action: 'details' },
  ];

  const missingKeys = checks.filter((c) => !c.ok).map((c) => c.key);

  return {
    status,
    isPublished: status === 'published',
    isDraft: status === 'draft',
    isSuspended: status === 'suspended',
    hasOpeningHours,
    hoursSatisfiedByAck,
    checks,
    missingKeys,
    canPublish: status !== 'suspended' && missingKeys.length === 0,
  };
}

const VALID_PREREQ_KEYS: ReadonlySet<string> = new Set([
  'name',
  'category',
  'opening_hours',
  'location',
]);

/**
 * Extracts server-reported missing prerequisite keys from
 * `PUBLISH_PREREQUISITES_MISSING:name,opening_hours`.
 */
export function parseMissingPrerequisitesFromError(
  err: { message?: string } | null | undefined,
): PublishPrerequisiteKey[] {
  const msg = err?.message ?? '';
  const match = /PUBLISH_PREREQUISITES_MISSING:([a-z_,]+)/i.exec(msg);
  const list = match?.[1];
  if (!list) return [];
  return list
    .split(',')
    .map((k) => k.trim().toLowerCase())
    .filter((k): k is PublishPrerequisiteKey => VALID_PREREQ_KEYS.has(k));
}

export function mapPublishErrorToI18nKey(
  err: { message?: string } | null | undefined,
): string {
  const msg = err?.message ?? '';
  if (msg.includes('2FA') || msg.includes('aal2')) {
    return 'publish.errorMfa';
  }
  if (msg.includes('VENUE_SUSPENDED')) {
    return 'publish.errorSuspended';
  }
  if (msg.includes('PUBLISH_PREREQUISITES_MISSING')) {
    return 'publish.errorMissing';
  }
  if (msg.includes('INVALID_VENUE_STATUS')) {
    return 'publish.errorInvalidStatus';
  }
  if (msg.includes('Forbidden') || msg.includes('Authentication required')) {
    return 'errors.forbidden';
  }
  return 'errors.generic';
}
