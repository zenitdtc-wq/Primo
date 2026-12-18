/**
 * P10 Part A — pure visibility logic for "Installeer Primo" (unit-tested, no DOM access).
 * - Android / desktop Chrome & Edge: show the button only when the browser fired `beforeinstallprompt`.
 * - iPhone / iPad Safari: no install API exists → show the one-time "Zet op beginscherm" hint.
 * - Never in the sales demo, never when Primo already runs as installed app.
 */
export type InstallUi = 'hidden' | 'button' | 'ios-hint';

export interface InstallUiInput {
  path: string;
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  installedEventSeen: boolean;
  isIos: boolean;
  isIosSafari: boolean;
  iosHintDismissed: boolean;
}

export function getInstallUi(i: InstallUiInput): InstallUi {
  if (i.path === '/demo' || i.path.startsWith('/demo/')) return 'hidden';
  if (i.isStandalone || i.installedEventSeen) return 'hidden';
  if (i.hasDeferredPrompt) return 'button';
  if (i.isIos && i.isIosSafari && !i.iosHintDismissed) return 'ios-hint';
  return 'hidden';
}

export interface PlatformInfo {
  isIos: boolean;
  /** Real Safari (also the iOS home-screen web view), not Chrome/Firefox/Edge for iOS or in-app browsers. */
  isIosSafari: boolean;
  /** iOS/iPadOS major.minor version when detectable (web push needs 16.4+ in the installed app). */
  iosVersion: number | null;
}

const IOS_OTHER_BROWSERS = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|GSA\/|FBAN|FBAV|FB_IAB|Instagram|Line\/|Twitter|Snapchat|LinkedInApp|TikTok|musical_ly/i;

export function detectPlatform(userAgent: string, maxTouchPoints = 0): PlatformInfo {
  const ua = userAgent || '';
  const classicIos = /iPhone|iPad|iPod/i.test(ua);
  // iPadOS 13+ reports a desktop Safari UA ("Macintosh") but has a touch screen.
  const ipadDesktopUa = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isIos = classicIos || ipadDesktopUa;
  const isWebKitSafari = /Safari\//i.test(ua) || /AppleWebKit/i.test(ua);
  const isIosSafari = isIos && isWebKitSafari && !IOS_OTHER_BROWSERS.test(ua);

  let iosVersion: number | null = null;
  const m = ua.match(/OS (\d+)[_.](\d+)/i) ?? (ipadDesktopUa ? ua.match(/Version\/(\d+)\.(\d+)/i) : null);
  if (isIos && m) {
    iosVersion = Number(`${m[1]}.${m[2]}`);
  }
  return { isIos, isIosSafari, iosVersion };
}

/** `navigator.standalone` (iOS) or the display-mode media query (all others). */
export function computeIsStandalone(matchStandalone: boolean, navigatorStandalone: boolean | undefined): boolean {
  return matchStandalone || navigatorStandalone === true;
}
