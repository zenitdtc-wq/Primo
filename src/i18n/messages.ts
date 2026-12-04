import nlRaw from '../../i18n/nl.json';
import enRaw from '../../i18n/en.json';

export type SupportedLocale = 'nl-BE' | 'en';

export function flattenMessages(
  obj: Record<string, unknown>,
  prefix = '',
  out: Record<string, string> = {},
): Record<string, string> {
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenMessages(value as Record<string, unknown>, fullKey, out);
    } else if (value !== undefined && value !== null) {
      out[fullKey] = String(value);
    }
  }
  return out;
}

export const MESSAGES: Record<SupportedLocale, Record<string, string>> = {
  'nl-BE': flattenMessages(nlRaw as Record<string, unknown>),
  en: flattenMessages(enRaw as Record<string, unknown>),
};
