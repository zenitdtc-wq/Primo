import { describe, expect, it } from 'vitest';
import {
  computeTrialKboReminder,
  isValidBelgianPhone,
  isValidEmail,
} from '@/lib/venueDetails';

describe('Belgian phone & email validation (P13)', () => {
  it('accepts empty phone (optional) and valid Belgian mobile/landline formats', () => {
    expect(isValidBelgianPhone('')).toBe(true);
    expect(isValidBelgianPhone('   ')).toBe(true);
    expect(isValidBelgianPhone('0475 12 34 56')).toBe(true);
    expect(isValidBelgianPhone('+32 475 12 34 56')).toBe(true);
    expect(isValidBelgianPhone('0032475123456')).toBe(true);
    expect(isValidBelgianPhone('014 41 23 45')).toBe(true);
    expect(isValidBelgianPhone('+32 14 41 23 45')).toBe(true);
    expect(isValidBelgianPhone('014/41.23.45')).toBe(true);
    expect(isValidBelgianPhone('04 221 12 34')).toBe(true); // Liège landline (9 digits)
  });

  it('rejects non-Belgian or malformed phone numbers', () => {
    expect(isValidBelgianPhone('+31 6 12345678')).toBe(false);
    expect(isValidBelgianPhone('0031 6 12345678')).toBe(false);
    expect(isValidBelgianPhone('0475 12 34')).toBe(false);
    expect(isValidBelgianPhone('014 41 23 45 99')).toBe(false);
    expect(isValidBelgianPhone('bel mij')).toBe(false);
  });

  it('validates email addresses', () => {
    expect(isValidEmail('hallo@delinde.be')).toBe(true);
    expect(isValidEmail('niet-geldig')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });
});

describe('Trial KBO reminders on days 21, 27, 30 (P13)', () => {
  const baseCreated = '2026-12-01T09:00:00.000Z';

  it('returns no KBO reminder before day 21', () => {
    const state = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: null,
      pilotStatus: 'pilot',
      now: new Date('2026-12-15T12:00:00.000Z'), // day 15
    });
    expect(state.inTrial).toBe(true);
    expect(state.trialDay).toBe(15);
    expect(state.daysLeft).toBe(16);
    expect(state.reminderMilestone).toBeNull();
  });

  it('returns milestones 21, 27 and 30 when KBO is missing during trial', () => {
    const d21 = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: null,
      pilotStatus: 'pilot',
      now: new Date('2026-12-21T12:00:00.000Z'), // elapsed 20 -> day 21
    });
    expect(d21.trialDay).toBe(21);
    expect(d21.reminderMilestone).toBe(21);

    const d27 = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: '',
      pilotStatus: 'pilot',
      now: new Date('2026-12-27T12:00:00.000Z'), // elapsed 26 -> day 27
    });
    expect(d27.trialDay).toBe(27);
    expect(d27.reminderMilestone).toBe(27);

    const d30 = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: null,
      pilotStatus: 'pilot',
      now: new Date('2026-12-30T12:00:00.000Z'), // elapsed 29 -> day 30
    });
    expect(d30.trialDay).toBe(30);
    expect(d30.reminderMilestone).toBe(30);
  });

  it('suppresses KBO reminder once KBO is filled or for demo venues', () => {
    const filled = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: '0403.199.702',
      pilotStatus: 'pilot',
      now: new Date('2026-12-28T12:00:00.000Z'),
    });
    expect(filled.kboMissing).toBe(false);
    expect(filled.reminderMilestone).toBeNull();

    const demo = computeTrialKboReminder({
      createdAt: baseCreated,
      kboNumber: null,
      pilotStatus: 'demo',
      isDemo: true,
      now: new Date('2026-12-28T12:00:00.000Z'),
    });
    expect(demo.inTrial).toBe(false);
    expect(demo.reminderMilestone).toBeNull();
  });
});
