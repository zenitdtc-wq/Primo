import { describe, expect, it } from 'vitest';
import {
  evaluatePublishReadiness,
  mapPublishErrorToI18nKey,
  parseMissingPrerequisitesFromError,
} from '@/lib/venuePublish';

describe('venuePublish helpers', () => {
  it('flags every missing prerequisite on an incomplete draft', () => {
    const res = evaluatePublishReadiness({
      status: 'draft',
      name: ' ',
      categoryId: null,
      openingHoursCount: 0,
      hoursUnknownAcknowledged: false,
      address: '',
      city: '',
    });

    expect(res.isDraft).toBe(true);
    expect(res.isPublished).toBe(false);
    expect(res.canPublish).toBe(false);
    expect(res.missingKeys).toEqual(['name', 'category', 'opening_hours', 'location']);
  });

  it('allows publishing with city only (no street address) and at least one opening-hours row', () => {
    const res = evaluatePublishReadiness({
      status: 'draft',
      name: 'Café De Zon',
      categoryId: 'cat-1',
      openingHoursCount: 1,
      hoursUnknownAcknowledged: false,
      address: null,
      city: 'Turnhout',
    });

    expect(res.canPublish).toBe(true);
    expect(res.missingKeys).toEqual([]);
  });

  it('allows publishing with street address only (no city) and hours-unknown acknowledgment', () => {
    const res = evaluatePublishReadiness({
      status: 'draft',
      name: 'Kapper Sam',
      categoryId: 'cat-2',
      openingHoursCount: 0,
      hoursUnknownAcknowledged: true,
      address: 'Grote Markt 5',
      city: null,
    });

    expect(res.canPublish).toBe(true);
    expect(res.hasOpeningHours).toBe(false);
    expect(res.hoursSatisfiedByAck).toBe(true);
    expect(res.missingKeys).toEqual([]);
  });

  it('blocks publishing when venue is suspended even if all prerequisites are met', () => {
    const res = evaluatePublishReadiness({
      status: 'suspended',
      name: 'Café De Zon',
      categoryId: 'cat-1',
      openingHoursCount: 5,
      address: 'Grote Markt 5',
      city: 'Turnhout',
    });

    expect(res.isSuspended).toBe(true);
    expect(res.canPublish).toBe(false);
  });

  it('parses server PUBLISH_PREREQUISITES_MISSING error codes and maps errors to i18n keys', () => {
    expect(
      parseMissingPrerequisitesFromError({
        message: 'PUBLISH_PREREQUISITES_MISSING:opening_hours,location',
      }),
    ).toEqual(['opening_hours', 'location']);

    expect(mapPublishErrorToI18nKey({ message: 'Owner with 2FA (aal2) required' })).toBe(
      'publish.errorMfa',
    );
    expect(mapPublishErrorToI18nKey({ message: 'VENUE_SUSPENDED' })).toBe(
      'publish.errorSuspended',
    );
    expect(
      mapPublishErrorToI18nKey({ message: 'PUBLISH_PREREQUISITES_MISSING:name' }),
    ).toBe('publish.errorMissing');
    expect(mapPublishErrorToI18nKey({ message: 'INVALID_VENUE_STATUS' })).toBe(
      'publish.errorInvalidStatus',
    );
    expect(mapPublishErrorToI18nKey({ message: 'Forbidden' })).toBe('errors.forbidden');
  });
});
