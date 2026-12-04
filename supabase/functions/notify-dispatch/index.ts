// Phase 01 notify() queue Edge Function stub (PRIMO_SPEC.md §3.6, DEPLOY.md §9).
// Claims queued notifications ready to send, logs them safely, marks them 'sent',
// and records a job heartbeat in job_heartbeats.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cronSecret = Deno.env.get('NOTIFY_DISPATCH_SECRET');

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server config' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (cronSecret && req.headers.get('x-dispatch-secret') !== cronSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const nowIso = new Date().toISOString();
  const { data: queued, error: fetchError } = await admin
    .from('notifications')
    .select('id, venue_id, template, channel, recipient_user_id, payload')
    .eq('status', 'queued')
    .lte('send_after', nowIso)
    .order('send_after', { ascending: true })
    .limit(50);

  if (fetchError) {
    console.error('[notify-dispatch] fetch failed:', fetchError.message);
    await admin.from('job_heartbeats').upsert({
      job_name: 'notify-dispatch',
      last_run_at: nowIso,
      status: 'error',
      details: { error: fetchError.message },
    });
    return new Response(JSON.stringify({ error: fetchError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let sentCount = 0;
  for (const item of queued ?? []) {
    const payload = (item.payload ?? {}) as Record<string, unknown>;
    const locale = typeof payload.locale === 'string' ? payload.locale : 'nl-BE';
    const hasSubject = typeof payload.subject === 'string' && payload.subject.length > 0;

    console.info('[notify-dispatch] stub send', {
      id: item.id,
      venue_id: item.venue_id,
      template: item.template,
      channel: item.channel,
      locale,
      has_subject: hasSubject,
    });

    const { error: updateError } = await admin
      .from('notifications')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', item.id)
      .eq('status', 'queued');

    if (!updateError) {
      sentCount += 1;
    }
  }

  await admin.from('job_heartbeats').upsert({
    job_name: 'notify-dispatch',
    last_run_at: new Date().toISOString(),
    status: 'ok',
    details: { processed: sentCount },
  });

  return new Response(JSON.stringify({ ok: true, processed: sentCount }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
