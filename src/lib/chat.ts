import { supabase } from '@/lib/supabase';
import { invokeTurnstileAction, mapTurnstileErrorToI18nKey } from '@/lib/turnstile';

export type ChatMode = 'off' | 'bookings_only' | 'open';

export interface ChatResponseBadge {
  sample_count: number;
  median_minutes: number;
}

export interface VenueChatSettings {
  mode: ChatMode;
  hours_enabled: boolean;
  hours_from: string;
  hours_until: string;
  auto_reply_text: string;
  quick_replies: string[];
}

export interface VenueChatPublicInfo {
  mode: ChatMode;
  hours_enabled: boolean;
  hours_from: string;
  hours_until: string;
  is_within_hours: boolean;
  auto_reply_text: string;
  response_badge: ChatResponseBadge | null;
}

export interface ChatConversationRow {
  id: string;
  venue_id: string;
  customer_id: string;
  booking_id: string | null;
  order_id: string | null;
  status: 'open' | 'closed';
  assigned_staff_user_id: string | null;
  flagged_for_owner_at: string | null;
  flagged_for_owner_by: string | null;
  flagged_for_owner_note: string;
  customer_display_name: string;
  last_message_at: string;
  last_message_preview: string;
  last_sender: 'customer' | 'venue' | 'auto_reply';
  venue_unread: number;
  customer_unread: number;
  customer_last_read_at: string | null;
  venue_last_read_at: string | null;
  customer_muted: boolean;
  created_at: string;
}

export interface CustomerChatOverviewItem {
  id: string;
  venue_id: string;
  venue_name: string;
  venue_slug: string;
  venue_accent_color: string;
  booking_id: string | null;
  order_id: string | null;
  status: 'open' | 'closed';
  last_message_at: string;
  last_message_preview: string;
  last_sender: 'customer' | 'venue' | 'auto_reply';
  customer_unread: number;
  customer_muted: boolean;
  email_fallback_enabled: boolean;
  is_following: boolean;
}

export interface ChatMessageRow {
  id: string;
  conversation_id: string;
  venue_id: string;
  sender: 'customer' | 'venue' | 'auto_reply';
  sender_user_id: string | null;
  sender_label: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface ChatEligibleCustomer {
  customer_id: string;
  display_name: string;
  reason: 'booking' | 'order' | 'consent';
  booking_id: string | null;
  order_id: string | null;
}

export interface AdminChatReportRow {
  id: string;
  conversation_id: string;
  message_id: string | null;
  venue_id: string;
  venue_name: string;
  venue_slug: string;
  reporter_side: 'customer' | 'venue';
  reason: string;
  status: 'open' | 'reviewed' | 'dismissed';
  created_at: string;
  reviewed_at: string | null;
  customer_display_name: string;
}

export const CHAT_MAX_MESSAGE_LENGTH = 1000;
export const CHAT_MIN_NAME_LENGTH = 2;
export const CHAT_MAX_NAME_LENGTH = 30;
export const CHAT_MAX_QUICK_REPLIES = 8;

export const DEFAULT_CHAT_SETTINGS: VenueChatSettings = {
  mode: 'bookings_only',
  hours_enabled: false,
  hours_from: '10:00',
  hours_until: '17:00',
  auto_reply_text: '',
  quick_replies: [],
};

export function mergeChatSettings(raw: unknown): VenueChatSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CHAT_SETTINGS };
  const obj = raw as Record<string, unknown>;
  const rawMode = typeof obj.mode === 'string' ? obj.mode : 'bookings_only';
  const mode: ChatMode =
    rawMode === 'off' || rawMode === 'bookings_only' || rawMode === 'open'
      ? rawMode
      : 'bookings_only';
  const hoursFrom =
    typeof obj.hours_from === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(obj.hours_from)
      ? obj.hours_from
      : '10:00';
  const hoursUntil =
    typeof obj.hours_until === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(obj.hours_until)
      ? obj.hours_until
      : '17:00';
  const quickReplies = Array.isArray(obj.quick_replies)
    ? obj.quick_replies
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim().slice(0, 200))
        .filter((x) => x.length > 0)
        .slice(0, CHAT_MAX_QUICK_REPLIES)
    : [];
  return {
    mode,
    hours_enabled: Boolean(obj.hours_enabled),
    hours_from: hoursFrom,
    hours_until: hoursUntil,
    auto_reply_text: typeof obj.auto_reply_text === 'string' ? obj.auto_reply_text.trim().slice(0, 300) : '',
    quick_replies: quickReplies,
  };
}

export function normalizeChatPublicInfo(raw: unknown): VenueChatPublicInfo {
  if (!raw || typeof raw !== 'object') {
    return {
      mode: 'bookings_only',
      hours_enabled: false,
      hours_from: '10:00',
      hours_until: '17:00',
      is_within_hours: true,
      auto_reply_text: '',
      response_badge: null,
    };
  }
  const merged = mergeChatSettings(raw);
  const obj = raw as Record<string, unknown>;
  const rawBadge = obj.response_badge as Record<string, unknown> | null | undefined;
  let badge: ChatResponseBadge | null = null;
  if (
    rawBadge &&
    typeof rawBadge.sample_count === 'number' &&
    rawBadge.sample_count >= 10 &&
    typeof rawBadge.median_minutes === 'number' &&
    rawBadge.median_minutes > 0
  ) {
    badge = {
      sample_count: rawBadge.sample_count,
      median_minutes: Math.round(rawBadge.median_minutes),
    };
  }
  return {
    mode: merged.mode,
    hours_enabled: merged.hours_enabled,
    hours_from: merged.hours_from,
    hours_until: merged.hours_until,
    is_within_hours: obj.is_within_hours !== false,
    auto_reply_text: merged.auto_reply_text,
    response_badge: badge,
  };
}

export type ChatNameValidationError = 'length' | 'email' | 'phone' | 'url';

/**
 * Mirrors SQL is_valid_chat_display_name(text):
 * 2–30 trimmed chars, no e-mail address, no URL, no phone number (>=6 digits).
 */
export function validateChatDisplayName(
  raw: string,
): { valid: true; cleaned: string } | { valid: false; error: ChatNameValidationError } {
  const cleaned = raw.trim();
  if (cleaned.length < CHAT_MIN_NAME_LENGTH || cleaned.length > CHAT_MAX_NAME_LENGTH) {
    return { valid: false, error: 'length' };
  }
  if (cleaned.includes('@')) {
    return { valid: false, error: 'email' };
  }
  if (/(https?:\/\/|www\.)/i.test(cleaned)) {
    return { valid: false, error: 'url' };
  }
  const digitsOnly = cleaned.replace(/[^0-9]/g, '');
  if (digitsOnly.length >= 6) {
    return { valid: false, error: 'phone' };
  }
  return { valid: true, cleaned };
}

export interface ChatPiiDetection {
  hasPii: boolean;
  hasPhone: boolean;
  hasEmail: boolean;
  hasIban: boolean;
}

/**
 * Non-blocking privacy helper warning customers/staff not to share personal phone, email, or IBAN in chat.
 */
export function detectChatPii(text: string): ChatPiiDetection {
  const value = text.trim();
  if (!value) {
    return { hasPii: false, hasPhone: false, hasEmail: false, hasIban: false };
  }
  const hasEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value);
  const hasIban = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}\b/i.test(value);
  // Matches Belgian mobile/landline or international phone numbers (8+ digits with optional separators)
  const hasPhone = /(?:\+|00)?\d[\d\s./-]{7,16}\d/.test(value) && !hasIban;
  return {
    hasPii: hasEmail || hasIban || hasPhone,
    hasPhone,
    hasEmail,
    hasIban,
  };
}

/**
 * Mirrors SQL is_within_chat_hours() for live client display in the venue's timezone.
 */
export function isWithinChatHoursClient(
  settings: Pick<VenueChatSettings, 'hours_enabled' | 'hours_from' | 'hours_until'>,
  timezone = 'Europe/Brussels',
  now: Date = new Date(),
): boolean {
  if (!settings.hours_enabled) return true;
  const tz = timezone.trim() || 'Europe/Brussels';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '12';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const current = `${hh}:${mm}`;
  const from = settings.hours_from || '10:00';
  const until = settings.hours_until || '17:00';
  if (from === until) return true;
  if (from < until) {
    return current >= from && current < until;
  }
  return current >= from || current < until;
}

/**
 * Formats response-time badge bucket only when sample_count >= 10.
 */
export function responseBadgeBucket(
  badge: ChatResponseBadge | null | undefined,
): { key: 'minutes' | 'oneHour' | 'hours' | 'oneDay'; value?: number } | null {
  if (!badge || badge.sample_count < 10 || badge.median_minutes <= 0) return null;
  if (badge.median_minutes <= 45) {
    const rounded = Math.max(5, Math.round(badge.median_minutes / 5) * 5);
    return { key: 'minutes', value: rounded };
  }
  if (badge.median_minutes <= 90) {
    return { key: 'oneHour' };
  }
  if (badge.median_minutes <= 12 * 60) {
    return { key: 'hours', value: Math.max(2, Math.round(badge.median_minutes / 60)) };
  }
  return { key: 'oneDay' };
}

export function mapChatErrorToI18nKey(err: { message?: string } | null | undefined): string {
  const turnstileKey = mapTurnstileErrorToI18nKey(err);
  if (turnstileKey) return turnstileKey;
  const msg = err?.message ?? '';
  if (msg.includes('CHAT_BLOCKED')) return 'chat.errBlocked';
  if (msg.includes('CHAT_VENUE_BLOCKED')) return 'chat.errVenueBlocked';
  if (msg.includes('CHAT_MODE_OFF')) return 'chat.errModeOff';
  if (msg.includes('CHAT_BOOKING_REQUIRED')) return 'chat.errBookingRequired';
  if (msg.includes('CHAT_NAME_REQUIRED')) return 'chat.errNameRequired';
  if (msg.includes('CHAT_NAME_INVALID')) return 'chat.nameInvalid';
  if (msg.includes('CHAT_MAX_OPEN_THREADS')) return 'chat.errMaxOpenThreads';
  if (msg.includes('CHAT_RATE_LIMIT')) return 'chat.errRateLimit';
  if (msg.includes('CHAT_TOO_LONG')) return 'chat.errTooLong';
  if (msg.includes('CHAT_EMPTY')) return 'chat.errEmpty';
  if (msg.includes('CHAT_CUSTOMER_NOT_ELIGIBLE')) return 'chat.errCustomerNotEligible';
  if (msg.includes('Owner role required')) return 'chat.errOwnerOnly';
  if (msg.includes('Forbidden') || msg.includes('Authentication required')) return 'errors.forbidden';
  return 'errors.generic';
}

// ---------------------------------------------------------------------------
// Typed Supabase RPC & query helpers
// ---------------------------------------------------------------------------
export async function fetchVenueChatPublicInfo(venueId: string): Promise<VenueChatPublicInfo> {
  try {
    const res = await supabase.rpc('get_venue_chat_public_info', { p_venue_id: venueId });
    if (!res || res.error || !res.data) {
      return normalizeChatPublicInfo(null);
    }
    return normalizeChatPublicInfo(res.data);
  } catch {
    return normalizeChatPublicInfo(null);
  }
}

export async function setChatDisplayName(name: string, turnstileToken?: string | null) {
  if (turnstileToken !== undefined) {
    return invokeTurnstileAction<string>('chat_display_name', turnstileToken, {
      p_name: name.trim(),
    });
  }
  return supabase.rpc('set_chat_display_name', { p_name: name.trim() });
}

export async function setVenueChatEmailEnabled(venueId: string, enabled: boolean) {
  return supabase.rpc('set_venue_chat_email_enabled', { p_venue_id: venueId, p_enabled: enabled });
}

export async function sendChatMessage(input: {
  venueId: string;
  body: string;
  conversationId?: string | null;
  bookingId?: string | null;
  orderId?: string | null;
  turnstileToken?: string | null;
}) {
  const payload = {
    p_venue_id: input.venueId,
    p_body: input.body,
    p_conversation_id: input.conversationId ?? null,
    p_booking_id: input.bookingId ?? null,
    p_order_id: input.orderId ?? null,
  };
  if (input.turnstileToken !== undefined) {
    return invokeTurnstileAction<{ conversation_id: string }>('chat_first_message', input.turnstileToken, payload);
  }
  return supabase.rpc('send_chat_message', payload);
}

export async function venueStartConversation(input: {
  venueId: string;
  customerId: string;
  body: string;
  bookingId?: string | null;
  orderId?: string | null;
}) {
  return supabase.rpc('venue_start_conversation', {
    p_venue_id: input.venueId,
    p_customer_id: input.customerId,
    p_body: input.body,
    p_booking_id: input.bookingId ?? null,
    p_order_id: input.orderId ?? null,
  });
}

export async function markConversationRead(conversationId: string) {
  return supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
}

export async function saveChatSettings(
  venueId: string,
  patch: Partial<{
    mode: ChatMode;
    hours_enabled: boolean;
    hours_from: string;
    hours_until: string;
    auto_reply_text: string;
    quick_replies: string[];
  }>,
) {
  return supabase.rpc('save_chat_settings', {
    p_venue_id: venueId,
    p_mode: patch.mode ?? null,
    p_hours_enabled: patch.hours_enabled ?? null,
    p_hours_from: patch.hours_from ?? null,
    p_hours_until: patch.hours_until ?? null,
    p_auto_reply_text: patch.auto_reply_text ?? null,
    p_quick_replies: patch.quick_replies ?? null,
  });
}

export async function updateConversationStatus(conversationId: string, status: 'open' | 'closed') {
  return supabase.rpc('update_conversation_status', {
    p_conversation_id: conversationId,
    p_status: status,
  });
}

export async function assignConversation(conversationId: string, staffUserId: string | null) {
  return supabase.rpc('assign_conversation', {
    p_conversation_id: conversationId,
    p_staff_user_id: staffUserId,
  });
}

export async function flagConversationForOwner(conversationId: string, note = '') {
  return supabase.rpc('flag_conversation_for_owner', {
    p_conversation_id: conversationId,
    p_note: note,
  });
}

export async function clearConversationOwnerFlag(conversationId: string) {
  return supabase.rpc('clear_conversation_owner_flag', { p_conversation_id: conversationId });
}

export async function setConversationMuted(conversationId: string, muted: boolean) {
  return supabase.rpc('set_conversation_muted', {
    p_conversation_id: conversationId,
    p_muted: muted,
  });
}

export async function deleteMyConversationSide(conversationId: string) {
  return supabase.rpc('delete_my_conversation_side', { p_conversation_id: conversationId });
}

export async function blockChatCustomer(
  venueId: string,
  customerId: string,
  blocked: boolean,
  reason = '',
) {
  return supabase.rpc('block_chat_customer', {
    p_venue_id: venueId,
    p_customer_id: customerId,
    p_blocked: blocked,
    p_reason: reason,
  });
}

export async function blockChatVenue(venueId: string, blocked: boolean, reason = '') {
  return supabase.rpc('block_chat_venue', {
    p_venue_id: venueId,
    p_blocked: blocked,
    p_reason: reason,
  });
}

export async function reportChat(
  conversationId: string,
  reason: string,
  messageId?: string | null,
) {
  return supabase.rpc('report_chat', {
    p_conversation_id: conversationId,
    p_reason: reason,
    p_message_id: messageId ?? null,
  });
}

export async function fetchMyChatConversations(): Promise<CustomerChatOverviewItem[]> {
  try {
    const res = await supabase.rpc('get_my_chat_conversations');
    if (!res || res.error || !Array.isArray(res.data)) return [];
    return res.data as CustomerChatOverviewItem[];
  } catch {
    return [];
  }
}

export async function fetchVenueChatUnreadCount(venueId: string): Promise<number> {
  try {
    const res = await supabase
      .from('conversations')
      .select('venue_unread, status')
      .eq('venue_id', venueId)
      .order('last_message_at', { ascending: false })
      .limit(100);
    if (!res || res.error || !Array.isArray(res.data)) return 0;
    return (res.data as Array<{ venue_unread?: number; status?: string }>).reduce(
      (sum, row) => sum + (row.status === 'open' ? Number(row.venue_unread ?? 0) : 0),
      0,
    );
  } catch {
    return 0;
  }
}

export async function fetchVenueConversations(venueId: string): Promise<ChatConversationRow[]> {
  const { data, error } = await supabase
    .from('conversations')
    .select(
      'id, venue_id, customer_id, booking_id, order_id, status, assigned_staff_user_id, flagged_for_owner_at, flagged_for_owner_by, flagged_for_owner_note, customer_display_name, last_message_at, last_message_preview, last_sender, venue_unread, customer_unread, customer_last_read_at, venue_last_read_at, customer_muted, created_at',
    )
    .eq('venue_id', venueId)
    .order('last_message_at', { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) return [];
  return data as ChatConversationRow[];
}

export async function fetchCustomerVenueConversations(
  venueId: string,
  userId: string,
): Promise<ChatConversationRow[]> {
  const { data, error } = await supabase
    .from('conversations')
    .select(
      'id, venue_id, customer_id, booking_id, order_id, status, assigned_staff_user_id, flagged_for_owner_at, flagged_for_owner_by, flagged_for_owner_note, customer_display_name, last_message_at, last_message_preview, last_sender, venue_unread, customer_unread, customer_last_read_at, venue_last_read_at, customer_muted, created_at',
    )
    .eq('venue_id', venueId)
    .eq('customer_id', userId)
    .order('last_message_at', { ascending: false })
    .limit(20);
  if (error || !Array.isArray(data)) return [];
  return data as ChatConversationRow[];
}

export async function fetchConversationMessages(conversationId: string): Promise<ChatMessageRow[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, conversation_id, venue_id, sender, sender_user_id, sender_label, body, read_at, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error || !Array.isArray(data)) return [];
  return data as ChatMessageRow[];
}

export async function fetchVenueChatEligibleCustomers(
  venueId: string,
): Promise<ChatEligibleCustomer[]> {
  const { data, error } = await supabase.rpc('list_venue_chat_eligible_customers', {
    p_venue_id: venueId,
  });
  if (error || !Array.isArray(data)) return [];
  return data as ChatEligibleCustomer[];
}
