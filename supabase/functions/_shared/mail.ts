// Pure helpers for notify-dispatch (no Deno globals, no network): unit-tested with Vitest
// (tests/unit/notifyDispatchMail.test.ts). Never log subjects, bodies, addresses, codes or links.

export interface QueuedNotification {
  id: string;
  template: string;
  channel: string;
  recipient_email: string | null;
  payload: Record<string, unknown> | null;
  attempts?: number;
}

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments: Array<{ filename: string; content: string; contentType: string }>;
}

export const MAIL_FROM_NAME = 'Primo';
export const MAIL_FROM_EMAIL = 'noreply@primoapp.org';
export const MAIL_REPLY_TO = 'hallo@primoapp.org';
export const APP_BASE_URL = 'https://primoapp.org';

type Locale = 'nl-BE' | 'en';

const TEXTS: Record<Locale, Record<string, string>> = {
  'nl-BE': {
    manageBooking: 'Bekijk, wijzig of annuleer je reservatie',
    manageOrder: 'Bekijk of annuleer je bestelling',
    openVenue: 'Open {venue} in Primo',
    openStudio: 'Open je zaak in Primo',
    openChat: 'Open het gesprek',
    openOwnerMessages: 'Open je berichten',
    codeIntro: 'Je code:',
    icsHint: 'In de bijlage zit een agenda-item: open het om je reservatie in je agenda te zetten.',
    linkHint: 'Deze link is persoonlijk. Stuur hem niet door.',
    footerDefault: 'Je krijgt deze e-mail via Primo.',
    privacy: 'Je gegevens dienen alleen voor deze reservatie of bestelling.',
    icsSummary: 'Reservatie bij {venue}',
  },
  en: {
    manageBooking: 'View, change or cancel your booking',
    manageOrder: 'View or cancel your order',
    openVenue: 'Open {venue} in Primo',
    openStudio: 'Open your business in Primo',
    openChat: 'Open the conversation',
    openOwnerMessages: 'Open your messages',
    codeIntro: 'Your code:',
    icsHint: 'A calendar item is attached: open it to add your booking to your calendar.',
    linkHint: 'This link is personal. Please do not forward it.',
    footerDefault: 'You receive this email via Primo.',
    privacy: 'Your details are only used for this booking or order.',
    icsSummary: 'Booking at {venue}',
  },
};

function str(v: unknown): string {
  return typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => vars[k] ?? '');
}

export function localeOf(payload: Record<string, unknown>): Locale {
  return str(payload.locale) === 'en' ? 'en' : 'nl-BE';
}

/** Only links to our own app are allowed in mails. */
export function safeAppUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.hostname !== 'primoapp.org') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function icsDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildIcs(input: {
  uid: string;
  startAt: string;
  endAt: string;
  summary: string;
  location?: string;
  description?: string;
  now?: Date;
}): string | null {
  const start = icsDate(input.startAt);
  const end = icsDate(input.endAt);
  if (!start || !end) return null;
  const stamp = icsDate((input.now ?? new Date()).toISOString())!;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//OnePigeon//Primo//NL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsEscape(input.uid)}@primoapp.org`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${icsEscape(input.summary)}`,
  ];
  if (input.location) lines.push(`LOCATION:${icsEscape(input.location)}`);
  if (input.description) lines.push(`DESCRIPTION:${icsEscape(input.description)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function ctaFor(n: QueuedNotification, payload: Record<string, unknown>, t: Record<string, string>) {
  const secret = safeAppUrl(str(payload.secret_url));
  if (secret) {
    const isOrder = n.template.startsWith('order.');
    return { href: secret, label: isOrder ? t.manageOrder : t.manageBooking, personal: true };
  }
  const chatUrl = safeAppUrl(str(payload.chat_url));
  if (chatUrl && n.template.startsWith('chat.')) {
    const isVenueChat = n.template.endsWith('_for_venue');
    return {
      href: chatUrl,
      label: isVenueChat ? t.openOwnerMessages : t.openChat,
      personal: false,
    };
  }
  const slug = str(payload.venue_slug).trim();
  if (!slug || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const forVenue = n.template.endsWith('_for_venue') || n.template.endsWith('cancelled_by_customer');
  if (forVenue) {
    return { href: `${APP_BASE_URL}/studio/${slug}`, label: t.openStudio, personal: false };
  }
  return {
    href: `${APP_BASE_URL}/v/${slug}`,
    label: fill(t.openVenue, { venue: str(payload.venue_name) }),
    personal: false,
  };
}

export function renderMail(n: QueuedNotification): OutgoingMail | null {
  const to = str(n.recipient_email).trim();
  if (!to || !to.includes('@')) return null;
  const payload = (n.payload ?? {}) as Record<string, unknown>;
  const locale = localeOf(payload);
  const t = TEXTS[locale];
  const venue = str(payload.venue_name);
  const subject = str(payload.subject).trim();
  const body = str(payload.body).trim();
  if (!subject) return null;
  const code = /^\d{6}$/.test(str(payload.code)) ? str(payload.code) : '';
  const footer = str(payload.footer).trim() || t.footerDefault;
  const cta = ctaFor(n, payload, t);
  // Optional list + extra paragraph (weekly owner digest, P10): plain strings only, escaped below.
  const lines = Array.isArray(payload.lines)
    ? (payload.lines as unknown[]).map((l) => str(l).trim()).filter((l) => l.length > 0).slice(0, 12)
    : [];
  const note = str(payload.note).trim();

  const attachments: OutgoingMail['attachments'] = [];
  const isBookingConfirm = n.template === 'booking.confirmed';
  if (isBookingConfirm && str(payload.start_at) && str(payload.end_at)) {
    const ics = buildIcs({
      uid: str(payload.booking_id) || n.id,
      startAt: str(payload.start_at),
      endAt: str(payload.end_at),
      summary: fill(t.icsSummary, { venue }),
      location: str(payload.venue_address) || undefined,
    });
    if (ics) {
      attachments.push({ filename: 'primo-reservatie.ics', content: toBase64Utf8(ics), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' });
    }
  }

  const textParts = [subject, '', body];
  if (lines.length > 0) textParts.push('', ...lines.map((l) => `- ${l}`));
  if (note) textParts.push('', note);
  if (code) textParts.push('', `${t.codeIntro} ${code}`);
  if (cta) textParts.push('', `${cta.label}: ${cta.href}`);
  if (cta?.personal) textParts.push(t.linkHint);
  if (attachments.length > 0) textParts.push('', t.icsHint);
  if (payload.guest === true) textParts.push('', t.privacy);
  textParts.push('', footer);
  const text = textParts.join('\n');

  const html = `<!doctype html>
<html lang="${locale === 'en' ? 'en' : 'nl'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#fff4d6;font-family:Arial,Helvetica,sans-serif;color:#10142a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;">
    <tr><td style="padding:0 0 12px 4px;font-weight:900;font-size:22px;letter-spacing:2px;">PRIMO</td></tr>
    <tr><td style="background:#ffffff;border:3px solid #10142a;border-radius:18px;box-shadow:6px 6px 0 #10142a;padding:22px;">
      ${venue ? `<p style="margin:0 0 6px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:1px;">${escapeHtml(venue)}</p>` : ''}
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;">${escapeHtml(subject)}</h1>
      ${body ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;">${escapeHtml(body)}</p>` : ''}
      ${lines.length > 0 ? `<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.7;">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>` : ''}
      ${note ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;background:#fff4d6;border:2px solid #10142a;border-radius:12px;padding:10px 12px;">${escapeHtml(note)}</p>` : ''}
      ${code ? `<p style="margin:0 0 6px;font-size:14px;">${escapeHtml(t.codeIntro)}</p><p style="margin:0 0 16px;font-size:34px;font-weight:900;letter-spacing:8px;font-family:'Courier New',monospace;">${escapeHtml(code)}</p>` : ''}
      ${cta ? `<p style="margin:0 0 8px;"><a href="${escapeHtml(cta.href)}" style="display:inline-block;background:#ffcb21;color:#10142a;border:3px solid #10142a;border-radius:12px;padding:12px 18px;font-weight:800;text-decoration:none;">${escapeHtml(cta.label)}</a></p>` : ''}
      ${cta?.personal ? `<p style="margin:0 0 12px;font-size:12px;">${escapeHtml(t.linkHint)}</p>` : ''}
      ${attachments.length > 0 ? `<p style="margin:0 0 12px;font-size:13px;">${escapeHtml(t.icsHint)}</p>` : ''}
    </td></tr>
    <tr><td style="padding:14px 4px 0;font-size:12px;line-height:1.5;">
      ${payload.guest === true ? `${escapeHtml(t.privacy)}<br>` : ''}${escapeHtml(footer)}
    </td></tr>
  </table>
</body>
</html>`;

  return { to, subject: code ? `${subject}: ${code}` : subject, html, text, attachments };
}

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export async function sendViaResend(fetchImpl: FetchLike, apiKey: string, mail: OutgoingMail, idempotencyKey: string): Promise<SendResult> {
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      from: `${MAIL_FROM_NAME} <${MAIL_FROM_EMAIL}>`,
      to: [mail.to],
      reply_to: MAIL_REPLY_TO,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: mail.attachments.map((a) => ({ filename: a.filename, content: a.content, content_type: a.contentType })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; name?: string };
  if (!res.ok) return { ok: false, error: `resend_${res.status}${data.name ? `_${String(data.name).slice(0, 40)}` : ''}` };
  return { ok: true, providerId: typeof data.id === 'string' ? data.id : undefined };
}

/** Local development only (Mailpit HTTP send API); never used when RESEND_API_KEY is set. */
export async function sendViaMailpit(fetchImpl: FetchLike, sendUrl: string, mail: OutgoingMail): Promise<SendResult> {
  const res = await fetchImpl(sendUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      From: { Email: MAIL_FROM_EMAIL, Name: MAIL_FROM_NAME },
      To: [{ Email: mail.to }],
      ReplyTo: [{ Email: MAIL_REPLY_TO }],
      Subject: mail.subject,
      Text: mail.text,
      HTML: mail.html,
      Attachments: mail.attachments.map((a) => ({ Content: a.content, Filename: a.filename, ContentType: a.contentType })),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { ID?: string };
  if (!res.ok) return { ok: false, error: `mailpit_${res.status}` };
  return { ok: true, providerId: typeof data.ID === 'string' ? data.ID : undefined };
}

export interface DispatchDeps {
  claim: (limit: number) => Promise<QueuedNotification[]>;
  complete: (id: string, ok: boolean, error: string | null, providerId: string | null) => Promise<void>;
  send: (mail: OutgoingMail, idempotencyKey: string) => Promise<SendResult>;
  log: (event: string, data: Record<string, string | number | boolean | null>) => void;
}

export async function dispatchEmailBatch(deps: DispatchDeps, limit = 25): Promise<{ claimed: number; sent: number; failed: number }> {
  const batch = await deps.claim(limit);
  let sent = 0;
  let failed = 0;
  for (const n of batch) {
    const mail = renderMail(n);
    if (!mail) {
      await deps.complete(n.id, false, 'unrenderable', null);
      failed += 1;
      deps.log('skip', { id: n.id, template: n.template, reason: 'unrenderable' });
      continue;
    }
    let result: SendResult;
    try {
      result = await deps.send(mail, `primo-notification-${n.id}`);
    } catch {
      result = { ok: false, error: 'network' };
    }
    await deps.complete(n.id, result.ok, result.ok ? null : (result.error ?? 'error'), result.providerId ?? null);
    if (result.ok) sent += 1;
    else failed += 1;
    // Only ids, template names and status codes are logged — never addresses, subjects, bodies, codes or links.
    deps.log(result.ok ? 'sent' : 'failed', {
      id: n.id,
      template: n.template,
      attempt: n.attempts ?? null,
      error: result.ok ? null : (result.error ?? 'error'),
    });
  }
  return { claimed: batch.length, sent, failed };
}

/** Constant-time comparison for the dispatch secret header. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
