import { describe, expect, it } from 'vitest';
import { computeIsStandalone, detectPlatform, getInstallUi, type InstallUiInput } from '@/lib/pwa/installState';

const base: InstallUiInput = {
  path: '/',
  isStandalone: false,
  hasDeferredPrompt: false,
  installedEventSeen: false,
  isIos: false,
  isIosSafari: false,
  iosHintDismissed: false,
};

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.111 Mobile/15E148 Safari/604.1',
  iphoneInstagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0',
  iphoneOld:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
  ipadDesktop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
};

describe('getInstallUi (P10 Part A visibility logic)', () => {
  it('shows the button only when the browser offered an install prompt', () => {
    expect(getInstallUi(base)).toBe('hidden');
    expect(getInstallUi({ ...base, hasDeferredPrompt: true })).toBe('button');
  });

  it('hides everything once installed or running standalone', () => {
    expect(getInstallUi({ ...base, hasDeferredPrompt: true, isStandalone: true })).toBe('hidden');
    expect(getInstallUi({ ...base, hasDeferredPrompt: true, installedEventSeen: true })).toBe('hidden');
    expect(getInstallUi({ ...base, isIos: true, isIosSafari: true, isStandalone: true })).toBe('hidden');
  });

  it('shows the iPhone hint only in Safari and only until it is dismissed', () => {
    expect(getInstallUi({ ...base, isIos: true, isIosSafari: true })).toBe('ios-hint');
    expect(getInstallUi({ ...base, isIos: true, isIosSafari: true, iosHintDismissed: true })).toBe('hidden');
    expect(getInstallUi({ ...base, isIos: true, isIosSafari: false })).toBe('hidden');
  });

  it('never shows anything in the sales demo', () => {
    expect(getInstallUi({ ...base, path: '/demo', hasDeferredPrompt: true })).toBe('hidden');
    expect(getInstallUi({ ...base, path: '/demo/index.html', isIos: true, isIosSafari: true })).toBe('hidden');
    expect(getInstallUi({ ...base, path: '/demonstratie', hasDeferredPrompt: true })).toBe('button');
  });
});

describe('detectPlatform', () => {
  it('recognises iPhone Safari with its version', () => {
    expect(detectPlatform(UA.iphoneSafari)).toEqual({ isIos: true, isIosSafari: true, iosVersion: 17.4 });
    expect(detectPlatform(UA.iphoneOld).iosVersion).toBe(16.3);
  });

  it('treats Chrome for iOS and in-app browsers as not-Safari', () => {
    expect(detectPlatform(UA.iphoneChrome)).toMatchObject({ isIos: true, isIosSafari: false });
    expect(detectPlatform(UA.iphoneInstagram)).toMatchObject({ isIos: true, isIosSafari: false });
  });

  it('recognises iPadOS with a desktop user agent via touch points', () => {
    expect(detectPlatform(UA.ipadDesktop, 5)).toEqual({ isIos: true, isIosSafari: true, iosVersion: 17.2 });
    expect(detectPlatform(UA.ipadDesktop, 0).isIos).toBe(false);
  });

  it('does not flag Android as iOS', () => {
    expect(detectPlatform(UA.androidChrome)).toEqual({ isIos: false, isIosSafari: false, iosVersion: null });
  });
});

describe('computeIsStandalone', () => {
  it('accepts the display-mode media query or navigator.standalone', () => {
    expect(computeIsStandalone(false, undefined)).toBe(false);
    expect(computeIsStandalone(true, undefined)).toBe(true);
    expect(computeIsStandalone(false, true)).toBe(true);
  });
});
