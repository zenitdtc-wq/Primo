// notify-dispatch (PRIMO_SPEC.md §3.6, §3.8 Email; P14): sends queued e-mail notifications via Resend.
// Triggered every minute by pg_cron → pg_net (public.dispatch_notifications_tick) with the x-dispatch-secret header.
// - Claims at most 25 e-mails per run with FOR UPDATE SKIP LOCKED (claim_email_notifications), so parallel runs never
//   send the same row twice; Resend Idempotency-Key = notification id guards against a crash between send and complete.
// - Max 5 attempts with backoff (complete_email_notification); secrets (link/code) are wiped from the payload after
//   sending or giving up.
// - Logs contain only ids, template names and status codes: never addresses, subjects, bodies, codes or links.
// Secrets (Edge Function secrets, set by Matei): RESEND_API_KEY, NOTIFY_DISPATCH_SECRET.
// Local development only: MAILPIT_SEND_URL (used when RESEND_API_KEY is absent).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  dispatchEmailBatch,
  safeEqual,
  sendViaMailpit,
  sendViaResend,
  type OutgoingMail,
  type QueuedNotification,
} from '../_shared/mail.ts';

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const dispatchSecret = Deno.env.get('NOTIFY_DISPATCH_SECRET') ?? '';
  const resendKey = Deno.env.get('RESEND_API_KEY') ?? '';
  const mailpitUrl = Deno.env.get('MAILPIT_SEND_URL') ?? '';

  if (!supabaseUrl || !serviceRoleKey) return json(500, { error: 'Missing Supabase server config' });
  // The secret is mandatory: without it nobody may trigger sending.
  if (!dispatchSecret || !safeEqual(req.headers.get('x-dispatch-secret') ?? '', dispatchSecret)) {
    return json(401, { error: 'Unauthorized' });
  }
  if (!resendKey && !mailpitUrl) return json(500, { error: 'No mail provider configured' });

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const send = (mail: OutgoingMail, idempotencyKey: string) =>
    resendKey ? sendViaResend(fetch, resendKey, mail, idempotencyKey) : sendViaMailpit(fetch, mailpitUrl, mail);

  const startedAt = new Date().toISOString();
  try {
    const result = await dispatchEmailBatch({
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

    const { data: otherCount } = await admin.rpc('mark_non_email_notifications_sent');

    await admin.from('job_heartbeats').upsert({
      job_name: 'notify-dispatch',
      last_run_at: startedAt,
      status: result.failed > 0 ? 'warn' : 'ok',
      details: {
        ...result,
        other_channels: typeof otherCount === 'number' ? otherCount : 0,
        provider: resendKey ? 'resend' : 'mailpit',
      },
    });

    return json(200, { ...result });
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
