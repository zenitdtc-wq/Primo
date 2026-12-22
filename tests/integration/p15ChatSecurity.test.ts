import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSafeTestSupabaseClient, resolveSafeLiveSupabaseUrl } from './prodGuard';

function loadLocalEnvFiles(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const filename of ['.env.local', '.env.test']) {
    const fullPath = path.resolve(filename);
    if (!fs.existsSync(fullPath)) continue;
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) merged[key] = val;
    }
  }
  return merged;
}

const fileEnv = loadLocalEnvFiles();
const env = (key: string): string | undefined => process.env[key] || fileEnv[key] || undefined;

const { liveUrl } = resolveSafeLiveSupabaseUrl(fileEnv, process.env);
const liveAnonKey =
  env('SUPABASE_TEST_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_PUBLISHABLE_KEY') ??
  env('VITE_SUPABASE_ANON_KEY');
const liveServiceRole = env('SUPABASE_TEST_SERVICE_ROLE_KEY');

const hasLiveLocalSupabase = Boolean(liveUrl && liveAnonKey && liveServiceRole);

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612240038_p15_chat_v1.sql'),
  'utf8',
);

async function createAuthedClient(
  admin: SupabaseClient,
  email: string,
  createdUserIds: string[],
): Promise<{ client: SupabaseClient; userId: string; email: string }> {
  const password = `P15Chat!${Date.now()}Aa`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created.user) {
    throw new Error(`createUser failed: ${createErr?.message}`);
  }
  createdUserIds.push(created.user.id);

  const client = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr) {
    throw new Error(`signIn failed: ${signInErr.message}`);
  }
  return { client, userId: created.user.id, email };
}

describe('P15 Chat v1 migration 0038 — mechanical audit & live local Supabase security tests', () => {
  it('passes mechanical SQL audit: FORCE RLS, search_path, explicit REVOKE/GRANT, no attachments in v1', () => {
    for (const tbl of ['conversations', 'messages', 'chat_blocks', 'chat_reports', 'chat_user_venue_prefs']) {
      expect(migrationSql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`ALTER TABLE public.${tbl} FORCE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`REVOKE ALL ON public.${tbl} FROM PUBLIC, anon;`);
    }

    // Verify every CREATE OR REPLACE FUNCTION has SET search_path = public, pg_temp and explicit REVOKE
    const fnNames = [...migrationSql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map(
      (m) => m[1]!,
    );
    expect(fnNames.length).toBe(31);
    const searchPaths = migrationSql.match(/SET search_path = public, pg_temp/g) ?? [];
    expect(searchPaths.length).toBeGreaterThanOrEqual(fnNames.length);
    for (const fn of fnNames) {
      expect(migrationSql).toContain(`REVOKE EXECUTE ON FUNCTION public.${fn}(`);
    }

    // No attachment / image_url column on public.messages in v1
    const msgTableBlock = migrationSql.slice(
      migrationSql.indexOf('CREATE TABLE IF NOT EXISTS public.messages'),
      migrationSql.indexOf('CREATE INDEX IF NOT EXISTS idx_messages_conversation_created'),
    );
    expect(msgTableBlock).not.toContain('image_url');
    expect(msgTableBlock).not.toContain('attachment');
  });

  const liveSuite = hasLiveLocalSupabase ? describe : describe.skip;

  liveSuite('live local Supabase security & functional tests', () => {
    let admin: SupabaseClient;
    let anon: SupabaseClient;
    let ownerA: SupabaseClient;
    let staffA: SupabaseClient;
    let viewerA: SupabaseClient;
    let ownerB: SupabaseClient;
    let customerA: SupabaseClient;
    let customerB: SupabaseClient;
    let ownerAId: string;
    let staffAId: string;
    let viewerAId: string;
    let customerAId: string;
    let customerBId: string;
    let customerAEmail: string;
    let venueAId: string;
    let venueBId: string;
    let threadAId: string;

    const createdUserIds: string[] = [];
    const createdVenueIds: string[] = [];

    beforeAll(async () => {
      admin = createSafeTestSupabaseClient(liveUrl!, liveServiceRole!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      anon = createSafeTestSupabaseClient(liveUrl!, liveAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const uOwnerA = await createAuthedClient(admin, `p15-owner-a-${stamp}@primo.test`, createdUserIds);
      const uStaffA = await createAuthedClient(admin, `p15-staff-a-${stamp}@primo.test`, createdUserIds);
      const uViewerA = await createAuthedClient(admin, `p15-viewer-a-${stamp}@primo.test`, createdUserIds);
      const uOwnerB = await createAuthedClient(admin, `p15-owner-b-${stamp}@primo.test`, createdUserIds);
      const uCustA = await createAuthedClient(admin, `p15-cust-a-${stamp}@primo.test`, createdUserIds);
      const uCustB = await createAuthedClient(admin, `p15-cust-b-${stamp}@primo.test`, createdUserIds);

      ownerA = uOwnerA.client;
      staffA = uStaffA.client;
      viewerA = uViewerA.client;
      ownerB = uOwnerB.client;
      customerA = uCustA.client;
      customerB = uCustB.client;
      ownerAId = uOwnerA.userId;
      staffAId = uStaffA.userId;
      viewerAId = uViewerA.userId;
      customerAId = uCustA.userId;
      customerBId = uCustB.userId;
      customerAEmail = uCustA.email;

      const { data: vA, error: vAErr } = await admin
        .from('venues')
        .insert({
          slug: `p15-venue-a-${stamp}`,
          name: 'Café De Kroon Test',
          business_type: 'horeca',
          status: 'published',
          is_demo: false,
          timezone: 'Europe/Brussels',
        })
        .select('id')
        .single();
      if (vAErr || !vA) throw new Error(`venueA insert failed: ${vAErr?.message}`);
      venueAId = vA.id;
      createdVenueIds.push(venueAId);

      const { data: vB, error: vBErr } = await admin
        .from('venues')
        .insert({
          slug: `p15-venue-b-${stamp}`,
          name: 'Bakkerij B Test',
          business_type: 'shop',
          status: 'published',
          is_demo: false,
          timezone: 'Europe/Brussels',
        })
        .select('id')
        .single();
      if (vBErr || !vB) throw new Error(`venueB insert failed: ${vBErr?.message}`);
      venueBId = vB.id;
      createdVenueIds.push(venueBId);

      await admin.from('venue_staff').insert([
        { venue_id: venueAId, user_id: ownerAId, role: 'owner', display_name: 'Rita', active: true },
        { venue_id: venueAId, user_id: staffAId, role: 'staff', display_name: 'Sam', active: true },
        { venue_id: venueAId, user_id: viewerAId, role: 'viewer', display_name: 'Kijker', active: true },
        { venue_id: venueBId, user_id: uOwnerB.userId, role: 'owner', display_name: 'Bram', active: true },
      ]);

      await admin.from('venue_billing').upsert({
        venue_id: venueAId,
        contact_email: `billing-${stamp}@dekroon.test`,
      });

      // Owner A enables 'open' chat mode
      const { error: modeErr } = await ownerA.rpc('save_chat_settings', {
        p_venue_id: venueAId,
        p_mode: 'open',
      });
      if (modeErr) throw new Error(`save_chat_settings failed: ${modeErr.message}`);

      // Migration 0039: brand-new accounts must pass Turnstile before chat display-name / first message.
      const unverifiedErr = await customerA.rpc('set_chat_display_name', { p_name: 'Lotte' });
      if (!unverifiedErr.error?.message?.includes('TURNSTILE_REQUIRED')) {
        throw new Error(`Expected TURNSTILE_REQUIRED for unverified new account, got: ${unverifiedErr.error?.message ?? 'ok'}`);
      }
      await admin.rpc('mark_chat_turnstile_verified', { p_user_id: customerAId });
      await admin.rpc('mark_chat_turnstile_verified', { p_user_id: customerBId });

      // Customer A sets valid display name & sends first message (without following!)
      const { error: nameErr } = await customerA.rpc('set_chat_display_name', { p_name: 'Lotte' });
      if (nameErr) throw new Error(`set_chat_display_name failed: ${nameErr.message}`);
      const { error: nameErrB } = await customerB.rpc('set_chat_display_name', { p_name: 'Timo' });
      if (nameErrB) throw new Error(`set_chat_display_name B failed: ${nameErrB.message}`);

      const { data: sent, error: sendErr } = await customerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_body: 'Geheime vraag van Lotte over vrijdagavond',
      });
      if (sendErr) throw new Error(`initial send_chat_message failed: ${sendErr.message}`);
      threadAId = (sent as { conversation_id: string }).conversation_id;
    });

    afterAll(async () => {
      for (const vid of createdVenueIds) {
        await admin.from('venues').delete().eq('id', vid);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
    });

    it('SECURITY: open mode allows signed-in non-follower to chat WITHOUT auto-following', async () => {
      const { data: followRow } = await admin
        .from('follows')
        .select('venue_id')
        .eq('venue_id', venueAId)
        .eq('customer_id', customerAId)
        .maybeSingle();
      expect(followRow).toBeNull();
    });

    it('SECURITY: customer A cannot read customer B thread, and customer B cannot read customer A thread or messages', async () => {
      // Customer B attempts direct SELECT on conversations & messages of Customer A
      const { data: convsB } = await customerB.from('conversations').select('*').eq('id', threadAId);
      expect(convsB ?? []).toHaveLength(0);

      const { data: msgsB } = await customerB.from('messages').select('*').eq('conversation_id', threadAId);
      expect(msgsB ?? []).toHaveLength(0);

      // Customer B attempts to reply into Customer A's thread via RPC
      const { error: replyErr } = await customerB.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Hijack poging',
      });
      expect(replyErr).not.toBeNull();

      // Customer A creates no visibility for B, and A CAN read own thread
      const { data: convsA } = await customerA.from('conversations').select('id').eq('id', threadAId);
      expect(convsA).toHaveLength(1);
    });

    it('SECURITY: other venue (Venue B owner) cannot read or mutate Venue A threads or messages', async () => {
      const { data: convsOther } = await ownerB.from('conversations').select('*').eq('id', threadAId);
      expect(convsOther ?? []).toHaveLength(0);

      const { data: msgsOther } = await ownerB.from('messages').select('*').eq('conversation_id', threadAId);
      expect(msgsOther ?? []).toHaveLength(0);

      const { error: replyErr } = await ownerB.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Andere zaak antwoord',
      });
      expect(replyErr).not.toBeNull();

      const { error: blockErr } = await ownerB.rpc('block_chat_customer', {
        p_venue_id: venueAId,
        p_customer_id: customerAId,
        p_blocked: true,
      });
      expect(blockErr).not.toBeNull();
    });

    it('SECURITY: anon is refused on all chat tables and authenticated chat RPCs', async () => {
      const { data: convAnon, error: convAnonErr } = await anon.from('conversations').select('*');
      expect(Boolean(convAnonErr) || (convAnon ?? []).length === 0).toBe(true);

      const { data: msgAnon, error: msgAnonErr } = await anon.from('messages').select('*');
      expect(Boolean(msgAnonErr) || (msgAnon ?? []).length === 0).toBe(true);

      const { error: sendAnonErr } = await anon.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_body: 'Anon poging',
      });
      expect(sendAnonErr).not.toBeNull();

      const { error: nameAnonErr } = await anon.rpc('set_chat_display_name', { p_name: 'Anon' });
      expect(nameAnonErr).not.toBeNull();

      // Public chat info RPC is allowed for anon and exposes only safe metadata
      const { data: pubInfo, error: pubErr } = await anon.rpc('get_venue_chat_public_info', {
        p_venue_id: venueAId,
      });
      expect(pubErr).toBeNull();
      expect((pubInfo as { mode?: string }).mode).toBe('open');
      expect(JSON.stringify(pubInfo)).not.toContain('Geheime vraag');
    });

    it('SECURITY: viewer is strictly read-only; staff can reply/flag/assign/quick-reply but CANNOT block or change mode/hours', async () => {
      // Viewer CAN read Venue A thread & messages
      const { data: viewerConvs } = await viewerA.from('conversations').select('id').eq('id', threadAId);
      expect(viewerConvs).toHaveLength(1);

      // Viewer REFUSED on every write RPC
      const viewerReply = await viewerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Viewer antwoord',
      });
      expect(viewerReply.error).not.toBeNull();

      const viewerClose = await viewerA.rpc('update_conversation_status', {
        p_conversation_id: threadAId,
        p_status: 'closed',
      });
      expect(viewerClose.error).not.toBeNull();

      const viewerFlag = await viewerA.rpc('flag_conversation_for_owner', {
        p_conversation_id: threadAId,
        p_note: 'Viewer flag',
      });
      expect(viewerFlag.error).not.toBeNull();

      const viewerBlock = await viewerA.rpc('block_chat_customer', {
        p_venue_id: venueAId,
        p_customer_id: customerAId,
        p_blocked: true,
      });
      expect(viewerBlock.error).not.toBeNull();

      // Staff CAN reply, edit quick replies, and flag for owner
      const staffReply = await staffA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Hoi Lotte, zeker welkom!',
      });
      expect(staffReply.error).toBeNull();
      expect((staffReply.data as { message: { sender_label: string } }).message.sender_label).toBe(
        'Sam · Café De Kroon Test',
      );

      const staffQuick = await staffA.rpc('save_chat_settings', {
        p_venue_id: venueAId,
        p_quick_replies: ['Tot straks!'],
      });
      expect(staffQuick.error).toBeNull();

      const staffFlag = await staffA.rpc('flag_conversation_for_owner', {
        p_conversation_id: threadAId,
        p_note: 'Wil je dit even bekijken Rita?',
      });
      expect(staffFlag.error).toBeNull();

      // Staff CANNOT block customer or change mode/hours (owner only!)
      const staffBlock = await staffA.rpc('block_chat_customer', {
        p_venue_id: venueAId,
        p_customer_id: customerAId,
        p_blocked: true,
      });
      expect(staffBlock.error?.message).toContain('Owner role required');

      const staffMode = await staffA.rpc('save_chat_settings', {
        p_venue_id: venueAId,
        p_mode: 'off',
      });
      expect(staffMode.error?.message).toContain('Owner role required');

      // Owner clears staff flag
      const clearFlag = await ownerA.rpc('clear_conversation_owner_flag', {
        p_conversation_id: threadAId,
      });
      expect(clearFlag.error).toBeNull();
    });

    it('SECURITY: blocked customer is refused by owner block (no aal2) and restored after unblock', async () => {
      const { error: blockErr } = await ownerA.rpc('block_chat_customer', {
        p_venue_id: venueAId,
        p_customer_id: customerBId,
        p_blocked: true,
        p_reason: 'Spam',
      });
      expect(blockErr).toBeNull();

      const { error: blockedSend } = await customerB.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_body: 'Ik ben geblokkeerd',
      });
      expect(blockedSend?.message).toContain('CHAT_BLOCKED');

      // Unblock restores ability to chat
      const { error: unblockErr } = await ownerA.rpc('block_chat_customer', {
        p_venue_id: venueAId,
        p_customer_id: customerBId,
        p_blocked: false,
      });
      expect(unblockErr).toBeNull();

      const { error: okSend } = await customerB.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_body: 'Bedankt voor het deblokkeren!',
      });
      expect(okSend).toBeNull();
    });

    it('SECURITY: enforces display name rules, 1000-char cap, 5 msg/min burst (5 allowed, 6th refused), 20/hr customer/venue, 60/min venue, and max 3 open threads', async () => {
      // Display name rejects email and phone
      const badEmail = await customerA.rpc('set_chat_display_name', { p_name: 'lotte@test.be' });
      expect(badEmail.error?.message).toContain('CHAT_NAME_INVALID');
      const badPhone = await customerA.rpc('set_chat_display_name', { p_name: '0470 12 34 56' });
      expect(badPhone.error?.message).toContain('CHAT_NAME_INVALID');

      // Message > 1000 chars rejected
      const tooLong = await customerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'a'.repeat(1001),
      });
      expect(tooLong.error?.message).toContain('CHAT_TOO_LONG');

      // Reset customerA's rate counters on venueA to verify exact burst & hourly boundaries cleanly
      await admin
        .from('rate_counters')
        .delete()
        .in('key', [
          `chat:cust_min:${venueAId}:${customerAId}`,
          `chat:cust_hr:${venueAId}:${customerAId}`,
          `chat:user:${customerAId}`,
          `chat:venue_min:${venueAId}`,
          `chat:venue:${venueAId}`,
        ]);

      // Burst: 5 messages within 1 minute are ALL allowed (e.g. "Hoi!" -> "Kan ik vrijdag met 6?" -> "Om 19u?")
      const burstTexts = ['Hoi!', 'Kan ik vrijdag met 6?', 'Om 19u?', 'Buiten op het terras liefst', 'Alvast bedankt!'];
      for (const text of burstTexts) {
        const res = await customerA.rpc('send_chat_message', {
          p_venue_id: venueAId,
          p_conversation_id: threadAId,
          p_body: text,
        });
        expect(res.error).toBeNull();
      }

      // 6th message within the same minute is REFUSED
      const sixthInMinute = await customerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Zesde bericht binnen 1 minuut',
      });
      expect(sixthInMinute.error?.message).toContain('CHAT_RATE_LIMIT');

      // Advance the 1-minute burst window by 61s and verify max 3 open threads per customer per venue
      const pastMinuteIso = new Date(Date.now() - 61_000).toISOString();
      await admin
        .from('rate_counters')
        .update({ window_start: pastMinuteIso })
        .eq('key', `chat:cust_min:${venueAId}:${customerAId}`);

      const t2 = await customerA.rpc('send_chat_message', { p_venue_id: venueAId, p_body: 'Gesprek 2' });
      expect(t2.error).toBeNull();
      const t3 = await customerA.rpc('send_chat_message', { p_venue_id: venueAId, p_body: 'Gesprek 3' });
      expect(t3.error).toBeNull();
      const t4 = await customerA.rpc('send_chat_message', { p_venue_id: venueAId, p_body: 'Gesprek 4 te veel' });
      expect(t4.error?.message).toContain('CHAT_MAX_OPEN_THREADS');

      // 20/hr per customer per venue: customerA currently has 7 hits in this hour (5 burst + t2 + t3).
      // Send 13 more (advancing 1-min window every 5) -> 20th succeeds, 21st refused.
      for (let i = 0; i < 13; i += 1) {
        if (i % 5 === 0) {
          await admin
            .from('rate_counters')
            .update({ window_start: new Date(Date.now() - 61_000).toISOString() })
            .eq('key', `chat:cust_min:${venueAId}:${customerAId}`);
        }
        const res = await customerA.rpc('send_chat_message', {
          p_venue_id: venueAId,
          p_conversation_id: threadAId,
          p_body: `Uurbericht ${i + 8}`,
        });
        expect(res.error).toBeNull();
      }
      await admin
        .from('rate_counters')
        .update({ window_start: new Date(Date.now() - 61_000).toISOString() })
        .eq('key', `chat:cust_min:${venueAId}:${customerAId}`);

      const twentyFirstInHour = await customerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: '21ste bericht binnen 1 uur',
      });
      expect(twentyFirstInHour.error?.message).toContain('CHAT_RATE_LIMIT');

      // 60/min per venue cap enforced (61st in a minute refused)
      await admin.from('rate_counters').upsert({
        key: `chat:venue_min:${venueAId}`,
        window_start: new Date().toISOString(),
        count: 60,
      });
      const venueCapHit = await ownerA.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_conversation_id: threadAId,
        p_body: 'Over de 60/min zaaksgrens',
      });
      expect(venueCapHit.error?.message).toContain('CHAT_RATE_LIMIT');

      // Clean up rate counters for subsequent tests in this describe block
      await admin
        .from('rate_counters')
        .delete()
        .in('key', [
          `chat:cust_min:${venueAId}:${customerAId}`,
          `chat:cust_hr:${venueAId}:${customerAId}`,
          `chat:user:${customerAId}`,
          `chat:user:${ownerAId}`,
          `chat:venue_min:${venueAId}`,
          `chat:venue:${venueAId}`,
        ]);

      // Venue cannot initiate a conversation with a customer who has no open booking/order or marketing consent
      const uneligible = await ownerB.rpc('venue_start_conversation', {
        p_venue_id: venueBId,
        p_customer_id: customerAId,
        p_body: 'Ongevraagde reclame',
      });
      expect(uneligible.error?.message).toContain('CHAT_CUSTOMER_NOT_ELIGIBLE');
    });

    it('FUNCTIONAL: outside chat hours inserts one auto-reply while still delivering message to venue', async () => {
      // Configure a 1-minute window guaranteed to be outside current Brussels time
      const nowBrusselsHour = Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/Brussels',
          hour: '2-digit',
          hourCycle: 'h23',
        }).format(new Date()),
      );
      const otherHour = String((nowBrusselsHour + 6) % 24).padStart(2, '0');
      const otherEnd = String((nowBrusselsHour + 7) % 24).padStart(2, '0');

      const { error: hrsErr } = await ownerA.rpc('save_chat_settings', {
        p_venue_id: venueAId,
        p_hours_enabled: true,
        p_hours_from: `${otherHour}:00`,
        p_hours_until: `${otherEnd}:00`,
        p_auto_reply_text: 'We antwoorden morgen weer!',
      });
      expect(hrsErr).toBeNull();

      const { data: res, error: sendErr } = await customerB.rpc('send_chat_message', {
        p_venue_id: venueAId,
        p_body: 'Vraag buiten chaturen',
      });
      expect(sendErr).toBeNull();
      const payload = res as { auto_reply?: { sender?: string; body?: string } | null };
      expect(payload.auto_reply?.sender).toBe('auto_reply');
      expect(payload.auto_reply?.body).toBe('We antwoorden morgen weer!');

      // Reset chat hours for remaining tests
      await ownerA.rpc('save_chat_settings', { p_venue_id: venueAId, p_hours_enabled: false });
    });

    it('SECURITY & PRIVACY: e-mail fallback after 10 min has NO message text, respects quiet hours 22–08, and 6h throttle', async () => {
      // Backdate messages in threadAId so unread venue reply is 15 min old
      const daytimeBrussels = '2026-12-23T13:00:00+01:00'; // 13:00 Brussels (outside quiet hours)
      const quietTimeBrussels = '2026-12-23T23:30:00+01:00'; // 23:30 Brussels (inside quiet hours 22–08)
      const fifteenMinEarlier = '2026-12-23T12:45:00+01:00';

      await admin
        .from('messages')
        .update({ created_at: fifteenMinEarlier, read_at: null })
        .eq('conversation_id', threadAId)
        .eq('sender', 'venue');
      await admin
        .from('conversations')
        .update({ customer_unread: 1, customer_email_fallback_sent_at: null })
        .eq('id', threadAId);

      // Quiet hours (23:30 Brussels) -> queues 0 emails
      const quietRes = await admin.rpc('enqueue_chat_email_fallbacks', { p_now: quietTimeBrussels });
      expect(quietRes.error).toBeNull();
      expect(quietRes.data).toBe(0);

      // Daytime (13:00 Brussels) -> queues customer fallback email WITHOUT message body
      const dayRes = await admin.rpc('enqueue_chat_email_fallbacks', { p_now: daytimeBrussels });
      expect(dayRes.error).toBeNull();
      expect(Number(dayRes.data)).toBeGreaterThanOrEqual(1);

      const { data: queuedMails } = await admin
        .from('notifications')
        .select('template, recipient_email, payload')
        .eq('channel', 'email')
        .eq('template', 'chat.unread_for_customer')
        .eq('recipient_email', customerAEmail)
        .order('created_at', { ascending: false })
        .limit(1);

      expect(queuedMails).toHaveLength(1);
      const mailPayloadStr = JSON.stringify(queuedMails![0]!.payload);
      expect(mailPayloadStr).not.toContain('Snelle reactie');
      expect(mailPayloadStr).not.toContain('Geheime vraag');
      expect(mailPayloadStr).toContain('https://primoapp.org/v/');

      // Running again 1 hour later -> 6h throttle prevents duplicate email for this thread
      const secondRun = await admin.rpc('enqueue_chat_email_fallbacks', {
        p_now: '2026-12-23T14:00:00+01:00',
      });
      expect(secondRun.error).toBeNull();
      const { data: afterThrottle } = await admin
        .from('notifications')
        .select('id')
        .eq('channel', 'email')
        .eq('template', 'chat.unread_for_customer')
        .eq('recipient_email', customerAEmail);
      expect(afterThrottle).toHaveLength(1);
    });

    it('SECURITY & RETENTION: purge after 12 months removes expired threads/messages and keeps recent ones', async () => {
      // Insert an expired conversation & message (> 12 months old)
      const oldDate = '2025-10-01T10:00:00Z';
      const { data: oldConv, error: oldConvErr } = await admin
        .from('conversations')
        .insert({
          venue_id: venueAId,
          customer_id: customerBId,
          status: 'closed',
          customer_display_name: 'Timo',
          last_message_at: oldDate,
          created_at: oldDate,
        })
        .select('id')
        .single();
      expect(oldConvErr).toBeNull();

      await admin.from('messages').insert({
        conversation_id: oldConv!.id,
        venue_id: venueAId,
        sender: 'customer',
        sender_user_id: customerBId,
        sender_label: 'Timo',
        body: 'Oud bericht ouder dan 12 maanden',
        created_at: oldDate,
      });

      const { data: purgeRes, error: purgeErr } = await admin.rpc('purge_expired_chat_data', {
        p_now: '2026-12-23T12:00:00Z',
      });
      expect(purgeErr).toBeNull();
      expect((purgeRes as { messages: number; conversations: number }).messages).toBeGreaterThanOrEqual(1);
      expect((purgeRes as { conversations: number }).conversations).toBeGreaterThanOrEqual(1);

      // Expired conversation is gone; active recent threadAId still exists
      const { data: goneConv } = await admin
        .from('conversations')
        .select('id')
        .eq('id', oldConv!.id)
        .maybeSingle();
      expect(goneConv).toBeNull();

      const { data: keptConv } = await admin
        .from('conversations')
        .select('id')
        .eq('id', threadAId)
        .maybeSingle();
      expect(keptConv).not.toBeNull();
    });
  });
});
