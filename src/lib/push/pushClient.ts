import type { SupabaseClient } from '@supabase/supabase-js';
import { computeIsStandalone, detectPlatform } from '@/lib/pwa/installState';

/**
 * P10 Deel B — Web Push in the browser.
 * - Feature-detects everything; a missing API never breaks the page.
 * - iPhone/iPad: push only inside the installed Home-Screen app on iOS/iPadOS 16.4+ (otherwise: "Zet op beginscherm").
 * - The subscription is stored only through the RPC save_push_subscription (endpoint + keys; RLS: own rows only).
 * - Off when VITE_VAPID_PUBLIC_KEY is not set (e.g. local dev without keys).
 */
export type PushSupport = 'disabled' | 'unsupported' | 'needs-install' | 'denied' | 'ready' | 'subscribed';

export const VAPID_PUBLIC_KEY: string = String(import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim();

export interface PushEnvironment {
  vapidKey: string;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | 'unknown';
  isIos: boolean;
  iosVersion: number | null;
  isStandalone: boolean;
  subscribed: boolean;
}

/** Pure decision (unit-tested). */
export function computePushSupport(env: PushEnvironment): PushSupport {
  if (!env.vapidKey) return 'disabled';
  if (env.isIos && (!env.isStandalone || (env.iosVersion !== null && env.iosVersion < 16.4))) {
    // iOS Safari tabs never get web push; the installed app does (16.4+).
    return env.iosVersion !== null && env.iosVersion < 16.4 ? 'unsupported' : 'needs-install';
  }
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return 'unsupported';
  if (env.permission === 'denied') return 'denied';
  if (env.subscribed && env.permission === 'granted') return 'subscribed';
  return 'ready';
}

export function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const clean = value.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  // In dev no worker is registered; never hang.
  return withTimeout(navigator.serviceWorker.ready, 4000);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await readyRegistration();
  if (!reg || !('pushManager' in reg)) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function readPushSupport(): Promise<PushSupport> {
  if (typeof window === 'undefined') return 'unsupported';
  const platform = detectPlatform(window.navigator.userAgent, window.navigator.maxTouchPoints ?? 0);
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)').matches : false;
  const hasNotification = 'Notification' in window;
  const hasServiceWorker = 'serviceWorker' in navigator;
  const hasPushManager = 'PushManager' in window;
  const base: PushEnvironment = {
    vapidKey: VAPID_PUBLIC_KEY,
    hasServiceWorker,
    hasPushManager,
    hasNotification,
    permission: hasNotification ? Notification.permission : 'unknown',
    isIos: platform.isIos,
    iosVersion: platform.iosVersion,
    isStandalone: computeIsStandalone(mq, nav.standalone),
    subscribed: false,
  };
  const first = computePushSupport(base);
  if (first !== 'ready') return first;
  const sub = await currentSubscription();
  return computePushSupport({ ...base, subscribed: Boolean(sub) });
}

export type SubscribeResult = 'subscribed' | 'denied' | 'unsupported' | 'error';

/** Must be called from a user gesture (tap): iOS refuses the permission prompt otherwise. */
export async function subscribePush(client: SupabaseClient): Promise<SubscribeResult> {
  if (!VAPID_PUBLIC_KEY || typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return 'error';
  }
  if (permission !== 'granted') return 'denied';
  const reg = await readyRegistration();
  if (!reg || !('pushManager' in reg)) return 'unsupported';
  try {
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY) }));
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const { error } = await client.rpc('save_push_subscription', {
      p_endpoint: json.endpoint ?? sub.endpoint,
      p_p256dh: json.keys?.p256dh ?? '',
      p_auth: json.keys?.auth ?? '',
      p_user_agent: window.navigator.userAgent.slice(0, 200),
    });
    if (error) return 'error';
    await client.rpc('set_push_enabled', { p_enabled: true });
    return 'subscribed';
  } catch {
    return 'error';
  }
}

/** Removes this device's subscription (browser + database). */
export async function unsubscribePush(client: SupabaseClient): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  try {
    await sub.unsubscribe();
  } catch {
    // keep going: the server row is what matters
  }
  await client.rpc('delete_push_subscription', { p_endpoint: endpoint });
}

// "Niet nu" on the soft-ask: no new offer for 14 days.
const LATER_KEY = 'primo:push_offer_later_until';
export const PUSH_OFFER_SNOOZE_MS = 14 * 24 * 3600 * 1000;

export function isPushOfferSnoozed(now = Date.now()): boolean {
  try {
    return Number(window.localStorage.getItem(LATER_KEY) ?? 0) > now;
  } catch {
    return false;
  }
}

export function snoozePushOffer(now = Date.now()): void {
  try {
    window.localStorage.setItem(LATER_KEY, String(now + PUSH_OFFER_SNOOZE_MS));
  } catch {
    // private mode
  }
}

// 18+ confirmation: asked once per account (on this device).
const ADULT_ASK_PREFIX = 'primo:adult_push_asked:';

export function wasAdultAskShown(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${ADULT_ASK_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function markAdultAskShown(userId: string): void {
  try {
    window.localStorage.setItem(`${ADULT_ASK_PREFIX}${userId}`, '1');
  } catch {
    // private mode
  }
}

/** Same rule as public.profile_is_confirmed_adult: locked birth date and at least 18 (date in Brussels ≈ local). */
export function isConfirmedAdult(
  profile: { birth_date: string | null; birth_date_locked: boolean } | null | undefined,
  now = new Date(),
): boolean {
  if (!profile?.birth_date || !profile.birth_date_locked) return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(profile.birth_date);
  if (!m) return false;
  const limit = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate());
  const born = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return born.getTime() <= limit.getTime();
}
