import type { SupportedLocale } from '@/i18n/messages';

export type BookingNotificationTemplate =
  | 'booking.confirmed'
  | 'booking.requested'
  | 'booking.cancelled'
  | 'booking.cancelled_by_customer'
  | 'booking.new_for_venue'
  | 'booking.no_show'
  | 'booking.done'
  | `booking.${string}`;

export interface BookingNotificationPayload {
  venue_name: string;
  date: string;
  time: string;
  customer_name?: string;
  cancelled_reason?: string | null;
  new_status?: string;
}

export interface RenderedBookingNotification {
  locale: SupportedLocale;
  subject: string;
  body: string;
  footer: string;
}

/**
 * Mirrors PostgreSQL `public.render_booking_notification()` in TypeScript
 * so unit tests and UI previews share exact nl-BE / en parity with i18n/nl.json & i18n/en.json.
 */
export function renderBookingNotificationTemplate(
  template: BookingNotificationTemplate,
  locale: SupportedLocale,
  payload: BookingNotificationPayload,
): RenderedBookingNotification {
  const isEn = locale === 'en';
  const venue = payload.venue_name;
  const date = payload.date;
  const time = payload.time;
  const name = payload.customer_name?.trim() || (isEn ? 'a customer' : 'een klant');
  const reason = payload.cancelled_reason?.trim() || '';

  const footer = isEn
    ? `You receive this email via Primo on behalf of ${venue}.`
    : `Je krijgt deze e-mail via Primo namens ${venue}.`;

  let subject: string;
  let body: string;

  switch (template) {
    case 'booking.confirmed':
      subject = isEn
        ? `Confirmed: ${venue}, ${date} at ${time}`
        : `Bevestigd: ${venue}, ${date} om ${time}`;
      body = isEn
        ? 'See you then! Need to change something? Use the link below.'
        : 'Tot dan! Wil je iets wijzigen? Gebruik de link hieronder.';
      break;

    case 'booking.requested':
      subject = isEn
        ? `Request received: ${venue}, ${date} at ${time}`
        : `Aanvraag ontvangen: ${venue}, ${date} om ${time}`;
      body = isEn
        ? 'Your request has been sent. The business will confirm as soon as possible.'
        : 'Je aanvraag is verstuurd. De zaak bevestigt zo snel mogelijk.';
      break;

    case 'booking.cancelled':
      subject = isEn ? `Cancelled: ${venue}, ${date}` : `Geannuleerd: ${venue}, ${date}`;
      body = reason
        ? isEn
          ? `Your booking was cancelled. Reason: ${reason}`
          : `Je reservatie is geannuleerd. Reden: ${reason}`
        : isEn
          ? 'Your booking was cancelled.'
          : 'Je reservatie is geannuleerd.';
      break;

    case 'booking.cancelled_by_customer':
      subject = isEn
        ? `Booking cancelled by ${name} (${date} at ${time})`
        : `Reservatie geannuleerd door ${name} (${date} om ${time})`;
      body = reason
        ? isEn
          ? `The customer cancelled their booking. Reason: ${reason}`
          : `De klant heeft de reservatie geannuleerd. Reden: ${reason}`
        : isEn
          ? 'The customer cancelled their booking. The slot is free again.'
          : 'De klant heeft de reservatie geannuleerd. Het moment is weer vrij.';
      break;

    case 'booking.new_for_venue':
      subject = isEn ? `New request from ${name}` : `Nieuwe aanvraag van ${name}`;
      body = isEn
        ? `New booking for ${date} at ${time}.`
        : `Nieuwe reservatie voor ${date} om ${time}.`;
      break;

    case 'booking.no_show':
      subject = isEn ? `Missed booking: ${venue}, ${date}` : `Niet opgedaagd: ${venue}, ${date}`;
      body = isEn
        ? `Your booking on ${date} at ${time} was marked as no-show.`
        : `Je reservatie op ${date} om ${time} werd aangeduid als niet opgedaagd.`;
      break;

    case 'booking.done':
      subject = isEn ? `Thanks for visiting ${venue}` : `Bedankt voor je bezoek bij ${venue}`;
      body = isEn
        ? `Your booking on ${date} at ${time} is completed.`
        : `Je reservatie op ${date} om ${time} is afgerond.`;
      break;

    default:
      subject = isEn
        ? `Booking update: ${venue}, ${date} at ${time}`
        : `Update reservatie: ${venue}, ${date} om ${time}`;
      body = isEn
        ? `Status updated to ${payload.new_status ?? ''}.`
        : `Status bijgewerkt naar ${payload.new_status ?? ''}.`;
      break;
  }

  return {
    locale: isEn ? 'en' : 'nl-BE',
    subject,
    body,
    footer,
  };
}
