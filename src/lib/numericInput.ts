import type { IntlShape } from 'react-intl';

export interface StrictIntOptions {
  min: number;
  max: number;
  allowEmpty?: boolean;
}

export type StrictIntResult =
  | { ok: true; value: number | null }
  | { ok: false; errorKey: 'validation.requiredNumber' | 'validation.intRange'; min: number; max: number };

const INTEGER_RE = /^\d+$/;

/**
 * Validates a raw string from a numeric text input without mutating or clamping it.
 * Accepts only non-negative whole numbers within [min, max], or empty when allowEmpty is true.
 */
export function parseStrictInt(raw: string, opts: StrictIntOptions): StrictIntResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (opts.allowEmpty) {
      return { ok: true, value: null };
    }
    return {
      ok: false,
      errorKey: 'validation.requiredNumber',
      min: opts.min,
      max: opts.max,
    };
  }
  if (!INTEGER_RE.test(trimmed)) {
    return {
      ok: false,
      errorKey: 'validation.intRange',
      min: opts.min,
      max: opts.max,
    };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < opts.min || parsed > opts.max) {
    return {
      ok: false,
      errorKey: 'validation.intRange',
      min: opts.min,
      max: opts.max,
    };
  }
  return { ok: true, value: parsed };
}

export function formatNumericInputError(
  intl: IntlShape,
  result: StrictIntResult,
): string | null {
  if (result.ok) return null;
  if (result.errorKey === 'validation.requiredNumber') {
    return intl.formatMessage({ id: 'validation.requiredNumber' });
  }
  return intl.formatMessage(
    { id: 'validation.intRange' },
    { min: result.min, max: result.max },
  );
}
