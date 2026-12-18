import { useCallback, useEffect, useState } from 'react';
import { computeIsStandalone, detectPlatform, getInstallUi, type InstallUi } from '@/lib/pwa/installState';

/**
 * P10 Part A — captures `beforeinstallprompt` as early as possible (started from main.tsx before React mounts,
 * because Chrome fires it only once per page load) and exposes it to the install card.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export const IOS_HINT_DISMISSED_KEY = 'primo:pwa_ios_hint_dismissed';

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedSeen = false;
let started = false;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export function startInstallPromptCapture(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // we show our own button
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installedSeen = true;
    deferredPrompt = null;
    notify();
  });
}

function readIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)').matches : false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return computeIsStandalone(mq, nav.standalone);
}

function readIosHintDismissed(): boolean {
  try {
    return window.localStorage.getItem(IOS_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function computeUi(): InstallUi {
  if (typeof window === 'undefined') return 'hidden';
  const platform = detectPlatform(window.navigator.userAgent, window.navigator.maxTouchPoints ?? 0);
  return getInstallUi({
    path: window.location.pathname,
    isStandalone: readIsStandalone(),
    hasDeferredPrompt: deferredPrompt !== null,
    installedEventSeen: installedSeen,
    isIos: platform.isIos,
    isIosSafari: platform.isIosSafari,
    iosHintDismissed: readIosHintDismissed(),
  });
}

/** Install card state. Starts 'hidden' on the server and on the first client render (SSR/hydration-safe). */
export function useInstallPrompt() {
  const [ui, setUi] = useState<InstallUi>('hidden');

  useEffect(() => {
    const update = () => setUi(computeUi());
    update();
    listeners.add(update);
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    mq?.addEventListener?.('change', update);
    return () => {
      listeners.delete(update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const evt = deferredPrompt;
    if (!evt) return 'unavailable' as const;
    deferredPrompt = null; // a prompt event can only be used once
    await evt.prompt();
    const choice = await evt.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
    if (choice.outcome === 'accepted') installedSeen = true;
    notify();
    return choice.outcome;
  }, []);

  const dismissIosHint = useCallback(() => {
    try {
      window.localStorage.setItem(IOS_HINT_DISMISSED_KEY, '1');
    } catch {
      // private mode: the hint just comes back next visit
    }
    notify();
  }, []);

  return { ui, promptInstall, dismissIosHint };
}

/** Test-only reset of the module state. */
export function __resetInstallPromptForTests(): void {
  deferredPrompt = null;
  installedSeen = false;
  started = false;
  listeners.clear();
}
