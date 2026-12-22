import { supabase } from '@/lib/supabase';
import { mapBookingErrorToI18nKey } from '@/lib/bookingCore';
import { mapOrderCodeErrorToI18nKey, type VenueOrderingSettings } from '@/lib/orderCode';
import {
  invokeTurnstileAction,
  mapTurnstileErrorToI18nKey,
  type TurnstileAction,
} from '@/lib/turnstile';

/**
 * P14 — Klanten zonder login (gastflows).
 * Guest RPCs return either their result or `{ error, code }` (the server keeps rate-limit counters even when the
 * booking/order itself fails). These helpers turn that shape into a normal `{ data, error }` result.
 */

export interface GuestContact {
  name: string;
  email: string;
  phone: string;
  newsOptIn: boolean;
}

export const EMPTY_GUEST_CONTACT: GuestContact = { name: '', email: '', phone: '', newsOptIn: false };

export interface GuestRpcError {
  message: string;
  code?: string | null;
  maxCents?: number | null;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export function isValidGuestEmail(raw: string): boolean {
  const v = raw.trim();
  return v.length > 0 && v.length <= 254 && EMAIL_RE.test(v);
}

/** Mirrors public.guest_normalize_phone: empty = ok (optional), otherwise 6–15 digits with optional +. */
export function isValidGuestPhone(raw: string): boolean {
  const v = raw.replace(/[\s.()/-]/g, '');
  if (v === '') return true;
  const withPlus = v.startsWith('00') ? `+${v.slice(2)}` : v;
  return /^\+?[0-9]{6,15}$/.test(withPlus);
}

export function isGuestContactComplete(c: GuestContact): boolean {
  return c.name.trim().length > 0 && isValidGuestEmail(c.email) && isValidGuestPhone(c.phone);
}

export async function guestRpc<T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: GuestRpcError | null }> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    return { data: null, error: { message: error.message ?? '', code: error.code ?? null } };
  }
  if (data && typeof data === 'object' && !Array.isArray(data) && 'error' in (data as Record<string, unknown>)) {
    const d = data as { error?: unknown; code?: unknown; max_cents?: unknown };
    return {
      data: null,
      error: {
        message: String(d.error ?? ''),
        code: typeof d.code === 'string' ? d.code : null,
        maxCents: typeof d.max_cents === 'number' ? d.max_cents : null,
      },
    };
  }
  return { data: (data as T) ?? null, error: null };
}

export async function guestTurnstileRpc<T>(
  action: Extract<
    TurnstileAction,
    'guest_booking' | 'guest_email_code' | 'guest_order' | 'guest_order_code'
  >,
  token: string | null | undefined,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: GuestRpcError | null }> {
  const res = await invokeTurnstileAction<T>(action, token, args);
  if (res.error) {
    return {
      data: null,
      error: {
        message: res.error.message,
        code: res.error.code ?? null,
        maxCents: res.error.maxCents ?? null,
      },
    };
  }
  return { data: res.data, error: null };
}

/** Guest-specific codes first, then Turnstile, then the booking / Bestelcode mappers. */
export function mapGuestErrorToI18nKey(
  err: GuestRpcError | { message?: string | null } | null | undefined,
  fallback: 'booking' | 'order' = 'booking',
): string {
  const turnstileKey = mapTurnstileErrorToI18nKey(err);
  if (turnstileKey) return turnstileKey;
  const upper = (err?.message ?? '').toUpperCase();
  if (upper.includes('GUEST_RATE_LIMIT')) return 'guest.errors.rateLimit';
  if (upper.includes('GUEST_EMAIL_INVALID')) return 'guest.errors.emailInvalid';
  if (upper.includes('GUEST_PHONE_INVALID')) return 'guest.errors.phoneInvalid';
  if (upper.includes('GUEST_NAME_REQUIRED') || upper.includes('GUEST_DETAILS_REQUIRED')) return 'guest.errors.detailsRequired';
  if (upper.includes('GUEST_PREORDER_DISABLED')) return 'guest.errors.preorderDisabled';
  if (upper.includes('GUEST_BLOCKED')) return 'guest.errors.blocked';
  if (upper.includes('GUEST_ORDER_OPEN')) return 'guest.errors.orderOpen';
  if (upper.includes('GUEST_VERIFICATION_REQUIRED')) return 'guest.errors.verificationRequired';
  if (upper.includes('GUEST_PREORDER_MAX_AMOUNT')) return 'guest.errors.maxAmount';
  if (upper.includes('GUEST_PICKUP_ONLY')) return 'guest.errors.pickupOnly';
  if (upper.includes('PICKUP_TIME_REQUIRED')) return 'guest.errors.pickupTimeRequired';
  if (upper.includes('TOKEN_INVALID')) return 'guest.errors.tokenInvalid';
  if (upper.includes('NOT_CANCELLABLE')) return 'guest.errors.notCancellable';
  if (upper.includes('NO_SHOW_LIMIT')) return 'guest.errors.noShowLimit';
  if (upper.includes('RETURNING_ONLY')) return 'guest.errors.returningOnly';
  return fallback === 'order' ? mapOrderCodeErrorToI18nKey(err ?? null) : mapBookingErrorToI18nKey(err ?? null);
}

export function guestBookingPath(token: string): string {
  return `/reservatie/${token}`;
}

export function guestOrderPath(token: string): string {
  return `/bestelling/${token}`;
}

/** Tokens are 128-bit random values in hex (32 chars). Anything else is rejected before any network call. */
export function isGuestToken(raw: string | undefined | null): raw is string {
  return typeof raw === 'string' && /^[0-9a-f]{32}$/i.test(raw.trim());
}

export interface GuestVenueSummary {
  id: string;
  slug: string;
  name: string;
  address: string;
  look_slug: string | null;
  business_type: string;
  timezone: string | null;
}

export interface GuestBookingView {
  id: string;
  venue_id: string;
  kind: string;
  service_id: string | null;
  staff_id: string | null;
  start_at: string;
  end_at: string;
  party_size: number;
  service_name: string | null;
  status: string;
  place_preference: string | null;
  notes: string | null;
  is_group_request: boolean;
  customer_name: string;
  venue: GuestVenueSummary;
  free_cancel_hours: number;
  can_change: boolean;
  news_opt_in: boolean;
  linked_to_account: boolean;
}

export interface GuestOrderView {
  id: string;
  order_code: string;
  status: string;
  order_mode: string;
  slot_start: string | null;
  arrive_at: string | null;
  total_cents: number;
  requires_age: string;
  customer_name: string;
  items: Array<{ name: string; quantity: number; unit: string; unit_price_cents: number }>;
  venue: GuestVenueSummary;
  can_cancel: boolean;
  news_opt_in: boolean;
  linked_to_account: boolean;
}

export interface GuestPreorderSettings {
  enabled: boolean;
  maxCents: number;
}

type GuestContactQuery = {
  in?: (
    column: string,
    values: string[],
  ) => PromiseLike<{ data: Array<{ id: string; guest_email: string | null; guest_phone: string | null }> | null; error: unknown }>;
};

/**
 * P14 — adds the guest e-mail/phone to Studio agenda rows of guest bookings (customer_id = null).
 * Read straight from `bookings`, so RLS decides: only active members of that venue get rows back.
 * Never throws (the agenda keeps working without contacts).
 */
export async function attachGuestContacts<T extends { id: string; customer_id: string | null }>(
  rows: T[],
): Promise<Array<T & { guest_email?: string | null; guest_phone?: string | null }>> {
  const ids = rows.filter((r) => !r.customer_id).map((r) => r.id);
  if (ids.length === 0) return rows;
  try {
    const query = supabase.from('bookings').select('id, guest_email, guest_phone') as unknown as GuestContactQuery;
    if (typeof query.in !== 'function') return rows;
    const { data, error } = await query.in('id', ids);
    if (error || !Array.isArray(data)) return rows;
    const byId = new Map(data.map((d) => [d.id, d]));
    return rows.map((r) => {
      const c = byId.get(r.id);
      return c && (c.guest_email || c.guest_phone) ? { ...r, guest_email: c.guest_email, guest_phone: c.guest_phone } : r;
    });
  } catch {
    return rows;
  }
}

/**
 * P14 — the venue may mark a guest pre-order as "Niet afgehaald" 30 minutes after its pickup/arrival time
 * (spec §16.7.18). The server then blocks that e-mail for pre-orders at this venue for 90 days.
 */
export function isGuestNoShowCandidate(
  order: {
    customer_id: string | null;
    guest_email?: string | null;
    status: string;
    slot_start: string | null;
    arrive_at?: string | null;
  },
  nowMs = Date.now(),
): boolean {
  if (order.customer_id || !order.guest_email) return false;
  if (!['placed', 'accepted', 'making', 'preparing', 'ready'].includes(order.status)) return false;
  const when = order.slot_start ?? order.arrive_at ?? null;
  if (!when) return false;
  const ts = Date.parse(when);
  return !Number.isNaN(ts) && ts + 30 * 60_000 <= nowMs;
}

export function guestPreorderSettings(ordering: VenueOrderingSettings | null | undefined): GuestPreorderSettings {
  const max = Number(ordering?.guest_preorder_max_cents);
  return {
    enabled: ordering?.guest_preorder_enabled !== false,
    maxCents: Number.isFinite(max) && max >= 500 ? Math.min(50000, Math.round(max)) : 5000,
  };
}
