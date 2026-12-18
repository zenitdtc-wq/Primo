// notify-dispatch (PRIMO_SPEC.md §3.6, §3.8 Email, §16.4 Push; P14 + P10 Deel B): sends queued e-mails via Resend and
// queued web pushes via VAPID (RFC 8291 aes128gcm + RFC 8292) with jsr:@negrel/webpush (MIT).
// Triggered every minute by pg_cron → pg_net (public.dispatch_notifications_tick) with the x-dispatch-secret header.
// - E-mail: claims at most 25 per run with FOR UPDATE SKIP LOCKED (claim_email_notifications); Resend Idempotency-Key =
//   notification id; max 5 attempts with backoff; secrets (link/code) wiped after sending or giving up.
// - Push: claims at most 50 per run (claim_push_notifications re-checks mute/push-off/deleted post at send time and
//   skips anything more than 1 hour past its send moment: no backlog blast). 404/410 removes the subscription,
//   2xx sets last_ok_at, 429/5xx retries with backoff. A fresh ECDH key per message (new ApplicationServer).
// - In-app rows are only marked as sent (mark_non_email_notifications_sent).
// - Logs contain only ids, template names, counts and status classes: never addresses, endpoints, keys, subjects,
//   titles, bodies, codes or links.
// Secrets (Edge Function secrets, set by Matei): RESEND_API_KEY, NOTIFY_DISPATCH_SECRET, VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY, VAPID_SUBJECT. Local development only: MAILPIT_SEND_URL (when RESEND_API_KEY is absent) and
// PUSH_TEST_ALLOW_INSECURE=1 (allows http://host.docker.internal mock push endpoints; never set in production).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import * as webpush from 'jsr:@negrel/webpush@0.5.0';
import {
  dispatchEmailBatch,
  safeEqual,
  sendViaMailpit,
  sendViaResend,
  type OutgoingMail,
  type QueuedNotification,
} from '../_shared/mail.ts';
import {
  dispatchPushBatch,
  vapidRawToJwk,
  type ClaimedPush,
  type PushBatchResult,
  type PushMessage,
  type PushTarget,
} from '../_shared/push.ts';

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function makePushSender(publicKey: string, privateKey: string, subject: string) {
  const vapidKeys = await webpush.importVapidKeys(vapidRawToJwk(publicKey, privateKey), { extractable: false });
  return async (target: PushTarget, message: PushMessage, ctx: { notificationId: string }) => {
    // New application server per message = new ECDH key pair per message (RFC 8291 §3.1).
    const appServer = await webpush.ApplicationServer.new({ contactInformation: subject, vapidKeys });
    const subscriber = appServer.subscribe({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } });
    try {
      await subscriber.pushTextMessage(
        JSON.stringify({
          title: message.title,
          body: message.body,
          icon: message.icon,
          badge: message.badge,
          tag: message.tag,
          url: message.url,
          unread: message.unread,
          nid: ctx.notificationId,
        }),
        { ttl: 12 * 3600, urgency: webpush.Urgency.Normal, topic: message.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) },
      );
      return { status: 201 };
    } catch (err) {
      if (err instanceof webpush.PushMessageError) {
        const status = err.response.status;
        await err.response.body?.cancel().catch(() => {});
        return { status };
      }
      return { status: 0 };
    }
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const dispatchSecret = Deno.env.get('NOTIFY_DISPATCH_SECRET') ?? '';
  const resendKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const mailpitUrl = Deno.env.get('MAILPIT_SEND_URL') ?? '';
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? '';
  const allowInsecureTest = Deno.env.get('PUSH_TEST_ALLOW_INSECURE') === '1';

  if (!supabaseUrl || !serviceRoleKey) return json(500, { error: 'Missing Supabase server config' });
  // The secret is mandatory: without it nobody may trigger sending.
  if (!dispatchSecret || !safeEqual(req.headers.get('x-dispatch-secret') ?? '', dispatchSecret)) {
    return json(401, { error: 'Unauthorized' });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const startedAt = new Date().toISOString();
  try {
    // 1. E-mail (only when a provider is configured)
    let email: { claimed: number; sent: number; failed: number } | null = null;
    if (resendKey || mailpitUrl) {
      const send = (mail: OutgoingMail, idempotencyKey: string) =>
        resendKey ? sendViaResend(fetch, resendKey, mail, idempotencyKey) : sendViaMailpit(fetch, mailpitUrl, mail);
      email = await dispatchEmailBatch({
        claim: async (limit) => {
          const { data, error } = await admin.rpc('claim_email_notifications', { p_limit: limit });
          if (error) throw new Error(`claim_failed:${error.code ?? ''}`);
          return (data ?? []) as QueuedNotification[];
        },
        complete: async (id, ok, error, providerId) => {
          const { error: rpcErr } = await admin.rpc('complete_email_notification', {
            p_id: id,
            p_ok: ok,
            p_error: error,
            p_provider_id: providerId,
          });
          if (rpcErr) console.error('[notify-dispatch] complete failed', { id, code: rpcErr.code ?? null });
        },
        send,
        log: (event, data) => console.info(`[notify-dispatch] ${event}`, data),
      });
    }

    // 2. Web push (only when the VAPID secrets are set; otherwise the rows wait and age out after 1 hour)
    let push: PushBatchResult | null = null;
    if (vapidPublic && vapidPrivate && vapidSubject) {
      const sender = await makePushSender(vapidPublic, vapidPrivate, vapidSubject);
      push = await dispatchPushBatch({
        claim: async (limit) => {
          const { data, error } = await admin.rpc('claim_push_notifications', { p_limit: limit });
          if (error) throw new Error(`push_claim_failed:${error.code ?? ''}`);
          return (data ?? []) as ClaimedPush[];
        },
        complete: async (id, okEndpoints, goneEndpoints, retry, error) => {
          const { error: rpcErr } = await admin.rpc('complete_push_notification', {
            p_id: id,
            p_ok_endpoints: okEndpoints,
            p_gone_endpoints: goneEndpoints,
            p_retry: retry,
            p_error: error,
          });
          if (rpcErr) console.error('[notify-dispatch] push complete failed', { id, code: rpcErr.code ?? null });
        },
        send: sender,
        allowInsecureTest,
        log: (event, data) => console.info(`[notify-dispatch] ${event}`, data),
      });
    }

    // 3. In-app rows: mark as sent.
    const { data: otherCount } = await admin.rpc('mark_non_email_notifications_sent');

    const failed = (email?.failed ?? 0) + (push?.failed ?? 0);
    await admin.from('job_heartbeats').upsert({
      job_name: 'notify-dispatch',
      last_run_at: startedAt,
      status: failed > 0 ? 'warn' : 'ok',
      details: {
        ...(email ?? { claimed: 0, sent: 0, failed: 0 }),
        provider: resendKey ? 'resend' : mailpitUrl ? 'mailpit' : 'none',
        push: push ?? 'disabled',
        in_app: typeof otherCount === 'number' ? otherCount : 0,
      },
    });

    return json(200, { ...(email ?? { claimed: 0, sent: 0, failed: 0 }), push: push ?? 'disabled' });
  } catch (err) {
    const reason = err instanceof Error ? err.message.slice(0, 60) : 'unknown';
    console.error('[notify-dispatch] run failed', { reason });
    await admin.from('job_heartbeats').upsert({
      job_name: 'notify-dispatch',
      last_run_at: startedAt,
      status: 'error',
      details: { reason },
    });
    return json(500, { error: 'dispatch_failed' });
  }
});
