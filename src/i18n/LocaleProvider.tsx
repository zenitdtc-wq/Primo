import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { IntlProvider } from 'react-intl';
import { MESSAGES, type SupportedLocale } from '@/i18n/messages';

const STORAGE_KEY = 'primo_locale';

interface LocaleContextValue {
  locale: SupportedLocale;
  setLocale: (next: SupportedLocale) => void;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'nl-BE',
  setLocale: () => {},
});

function readStoredLocale(): SupportedLocale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'nl-BE') {
      return stored;
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return 'nl-BE';
}

export function LocaleProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: SupportedLocale;
}) {
  // Start with nl-BE (matching prerendered HTML) and sync any stored user preference after hydration.
  const [locale, setLocaleState] = useState<SupportedLocale>(() => initialLocale ?? 'nl-BE');

  useEffect(() => {
    if (initialLocale) return;
    const stored = readStoredLocale();
    if (stored !== 'nl-BE') {
      setLocaleState(stored);
      document.documentElement.lang = stored;
    }
  }, [initialLocale]);

  const setLocale = useCallback((next: SupportedLocale) => {
    setLocaleState(next);
    document.documentElement.lang = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

  return (
    <LocaleContext.Provider value={value}>
      <IntlProvider locale={locale} defaultLocale="nl-BE" messages={MESSAGES[locale]}>
        {children}
      </IntlProvider>
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
