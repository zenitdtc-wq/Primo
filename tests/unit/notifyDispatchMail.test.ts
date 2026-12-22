import { describe, expect, it, vi } from 'vitest';
import {
  buildIcs,
  dispatchEmailBatch,
  renderMail,
  safeAppUrl,
  safeEqual,
  sendViaResend,
  type QueuedNotification,
} from '../../supabase/functions/_shared/mail';

const bookingConfirmed: QueuedNotification = {
  id: '11111111-0000-4000-8000-000000000001',
  template: 'booking.confirmed',
  channel: 'email',
  recipient_email: 'lotte@example.com',
  attempts: 1,
  payload: {
    guest: true,
    locale: 'nl-BE',
    booking_id: 'b-1',
    venue_name: 'Café De Linde',
    venue_slug: 'cafe-de-linde',
    venue_address: 'Grote Markt 12, 2300 Turnhout',
    start_at: '2026-12-19T18:00:00+00:00',
    end_at: '2026-12-19T19:30:00+00:00',
    subject: 'Bevestigd: Café De Linde, 19/12/2026 om 19:00',
    body: 'Tot dan! Wil je iets wijzigen? Gebruik de link hieronder.',
    secret_url: 'https://primoapp.org/reservatie/475e578d75c912f84b70d3aeace64ce1',
  },
};

describe('notify-dispatch mail rendering (P14)', () => {
  it('renders a guest booking confirmation with manage link and .ics attachment', () => {
    const mail = renderMail(bookingConfirmed)!;
    expect(mail.to).toBe('lotte@example.com');
    expect(mail.subject).toContain('Bevestigd');
    expect(mail.html).toContain('https://primoapp.org/reservatie/475e578d75c912f84b70d3aeace64ce1');
    expect(mail.html).toContain('Bekijk, wijzig of annuleer je reservatie');
    expect(mail.attachments).toHaveLength(1);
    const ics = Buffer.from(mail.attachments[0]!.content, 'base64').toString('utf8');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261219T180000Z');
    expect(ics).toContain('DTEND:20261219T193000Z');
    expect(ics).toContain('LOCATION:Grote Markt 12\\, 2300 Turnhout');
    expect(mail.attachments[0]!.contentType).toContain('text/calendar');
  });

  it('escapes HTML and never links outside primoapp.org', () => {
    const mail = renderMail({
      ...bookingConfirmed,
      payload: {
        ...bookingConfirmed.payload,
        body: '<script>alert(1)</script>',
        secret_url: 'https://evil.example/reservatie/x',
      },
    })!;
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('evil.example');
    expect(safeAppUrl('http://primoapp.org/x')).toBeNull();
    expect(safeAppUrl('https://primoapp.org/bestelling/abc')).toBe('https://primoapp.org/bestelling/abc');
  });

  it('puts a 6-digit e-mail code in subject and body (English)', () => {
    const mail = renderMail({
      id: 'n-2',
      template: 'guest.email_code',
      channel: 'email',
      recipient_email: 'sam@example.com',
      payload: { locale: 'en', venue_name: 'Bakkerij Mie', code: '042917', subject: 'Your Primo code for Bakkerij Mie', body: 'Enter this code.' },
    })!;
    expect(mail.subject).toBe('Your Primo code for Bakkerij Mie: 042917');
    expect(mail.html).toContain('042917');
    expect(mail.text).toContain('Your code: 042917');
    expect(mail.attachments).toHaveLength(0);
  });

  it('refuses mails without recipient or subject', () => {
    expect(renderMail({ ...bookingConfirmed, recipient_email: null })).toBeNull();
    expect(renderMail({ ...bookingConfirmed, payload: { body: 'x' } })).toBeNull();
  });

  it('builds a valid .ics with CRLF line endings', () => {
    const ics = buildIcs({ uid: 'u1', startAt: '2026-12-24T11:00:00Z', endAt: '2026-12-24T12:00:00Z', summary: 'Kerst, brunch', now: new Date('2026-12-18T10:00:00Z') })!;
    expect(ics.split('\r\n')).toContain('SUMMARY:Kerst\\, brunch');
    expect(ics).toContain('DTSTAMP:20261218T100000Z');
    expect(buildIcs({ uid: 'u', startAt: 'nope', endAt: 'nope', summary: 's' })).toBeNull();
  });

  it('sends via Resend with from, reply-to and idempotency key', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 're_123' }) }));
    const res = await sendViaResend(fetchImpl, 'key', renderMail(bookingConfirmed)!, 'primo-notification-1');
    expect(res).toEqual({ ok: true, providerId: 're_123' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers['Idempotency-Key']).toBe('primo-notification-1');
    const body = JSON.parse(init.body);
    expect(body.from).toBe('Primo <noreply@primoapp.org>');
    expect(body.reply_to).toBe('hallo@primoapp.org');
    expect(body.attachments[0].filename).toBe('primo-reservatie.ics');
  });

  it('dispatches a batch, completes each row and never logs addresses, codes or links', async () => {
    const logs: string[] = [];
    const complete = vi.fn(async () => undefined);
    const result = await dispatchEmailBatch({
      claim: async () => [
        bookingConfirmed,
        { id: 'n-3', template: 'x', channel: 'email', recipient_email: null, payload: {} },
      ],
      complete,
      send: async () => ({ ok: false, error: 'resend_500' }),
      log: (event, data) => logs.push(`${event} ${JSON.stringify(data)}`),
    });
    expect(result).toEqual({ claimed: 2, sent: 0, failed: 2 });
    expect(complete).toHaveBeenCalledWith(bookingConfirmed.id, false, 'resend_500', null);
    expect(complete).toHaveBeenCalledWith('n-3', false, 'unrenderable', null);
    const all = logs.join('\n');
    expect(all).not.toContain('lotte@example.com');
    expect(all).not.toContain('reservatie/');
    expect(all).not.toContain('Bevestigd');
  });

  it('compares the dispatch secret safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });

  it('renders P15 chat unread fallback mails with safe primoapp.org CTA and zero message text', () => {
    const custMail = renderMail({
      id: 'chat-mail-1',
      template: 'chat.unread_for_customer',
      channel: 'email',
      recipient_email: 'lotte@example.be',
      payload: {
        locale: 'nl-BE',
        venue_name: 'De Kroon',
        venue_slug: 'de-kroon',
        subject: 'Je hebt een nieuw bericht van De Kroon',
        body: 'Er staat een ongelezen bericht voor je klaar in Primo.',
        chat_url: 'https://primoapp.org/v/de-kroon?chat=1&thread=11111111-1111-1111-1111-111111111111',
      },
    })!;
    expect(custMail.subject).toBe('Je hebt een nieuw bericht van De Kroon');
    expect(custMail.html).toContain('Open het gesprek');
    expect(custMail.html).toContain('https://primoapp.org/v/de-kroon?chat=1&amp;thread=11111111-1111-1111-1111-111111111111');

    const venueMail = renderMail({
      id: 'chat-mail-2',
      template: 'chat.unread_for_venue',
      channel: 'email',
      recipient_email: 'rita@dekroon.be',
      payload: {
        locale: 'en',
        venue_name: 'De Kroon',
        venue_slug: 'de-kroon',
        subject: 'New message for De Kroon',
        body: 'A customer sent a message via Primo.',
        chat_url: 'https://primoapp.org/studio/de-kroon?tab=messages&thread=11111111-1111-1111-1111-111111111111',
      },
    })!;
    expect(venueMail.html).toContain('Open your messages');
    expect(venueMail.html).toContain('https://primoapp.org/studio/de-kroon?tab=messages');

    // Rejects untrusted chat_url domains
    const evilMail = renderMail({
      id: 'chat-mail-3',
      template: 'chat.unread_for_customer',
      channel: 'email',
      recipient_email: 'lotte@example.be',
      payload: {
        locale: 'nl-BE',
        venue_name: 'De Kroon',
        venue_slug: 'de-kroon',
        subject: 'Je hebt een nieuw bericht van De Kroon',
        body: 'Er staat een ongelezen bericht voor je klaar in Primo.',
        chat_url: 'https://evil.example/phish',
      },
    })!;
    expect(evilMail.html).not.toContain('evil.example');
  });
});
