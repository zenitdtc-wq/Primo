import { describe, expect, it } from 'vitest';
import {
  base64UrlToUint8Array,
  computePushSupport,
  isConfirmedAdult,
  type PushEnvironment,
} from '@/lib/push/pushClient';

const base: PushEnvironment = {
  vapidKey: 'BPublicKey',
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  permission: 'default',
  isIos: false,
  iosVersion: null,
  isStandalone: false,
  subscribed: false,
};

describe('computePushSupport (P10 Deel B)', () => {
  it('is off without a VAPID public key', () => {
    expect(computePushSupport({ ...base, vapidKey: '' })).toBe('disabled');
  });

  it('Android/desktop: ready until subscribed; denied stays denied; missing APIs → unsupported', () => {
    expect(computePushSupport(base)).toBe('ready');
    expect(computePushSupport({ ...base, permission: 'granted', subscribed: true })).toBe('subscribed');
    expect(computePushSupport({ ...base, permission: 'denied' })).toBe('denied');
    expect(computePushSupport({ ...base, hasPushManager: false })).toBe('unsupported');
  });

  it('iPhone: only in the installed app on iOS 16.4+, otherwise the "Zet op beginscherm" path', () => {
    expect(computePushSupport({ ...base, isIos: true, iosVersion: 17.4, isStandalone: false })).toBe('needs-install');
    expect(computePushSupport({ ...base, isIos: true, iosVersion: 17.4, isStandalone: true })).toBe('ready');
    expect(computePushSupport({ ...base, isIos: true, iosVersion: 16.3, isStandalone: true })).toBe('unsupported');
    expect(computePushSupport({ ...base, isIos: true, iosVersion: 16.4, isStandalone: true, permission: 'granted', subscribed: true })).toBe(
      'subscribed',
    );
  });
});

describe('base64UrlToUint8Array', () => {
  it('decodes an unpadded base64url VAPID key (65 bytes, 0x04 prefix)', () => {
    const raw = new Uint8Array(65);
    raw[0] = 4;
    raw[64] = 255;
    const b64url = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const out = base64UrlToUint8Array(b64url);
    expect(out.length).toBe(65);
    expect(out[0]).toBe(4);
    expect(out[64]).toBe(255);
  });
});

describe('isConfirmedAdult (same rule as profile_is_confirmed_adult)', () => {
  const now = new Date(2026, 11, 18);
  it('needs a locked birth date of at least 18 years ago', () => {
    expect(isConfirmedAdult({ birth_date: '2008-12-18', birth_date_locked: true }, now)).toBe(true);
    expect(isConfirmedAdult({ birth_date: '2008-12-19', birth_date_locked: true }, now)).toBe(false);
    expect(isConfirmedAdult({ birth_date: '1990-01-01', birth_date_locked: false }, now)).toBe(false);
    expect(isConfirmedAdult({ birth_date: null, birth_date_locked: false }, now)).toBe(false);
    expect(isConfirmedAdult(null, now)).toBe(false);
  });
});
