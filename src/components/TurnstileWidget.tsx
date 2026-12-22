import { useEffect, useRef, useState } from 'react';
import { FormattedMessage } from 'react-intl';
import { turnstileSiteKey } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import type { TurnstileAction } from '@/lib/turnstile';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          language?: string;
          appearance?: 'always' | 'execute' | 'interaction-only';
          retry?: 'auto' | 'never';
          'refresh-expired'?: 'auto' | 'manual' | 'never';
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (errorCode?: string) => void;
          'timeout-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
        },
      ) => string;
      reset?: (widgetId: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

export type TurnstileWidgetState = 'idle' | 'loading' | 'ready' | 'error' | 'load_failed' | 'unconfigured';

export interface TurnstileWidgetProps {
  onToken: (token: string | null) => void;
  action?: TurnstileAction;
  appearance?: 'always' | 'execute' | 'interaction-only';
  /** When true, missing VITE_TURNSTILE_SITE_KEY renders a blocking fallback message instead of silent null. */
  required?: boolean;
  /** Incrementing this counter resets the widget to mint a fresh single-use token. */
  resetKey?: number;
  /** Optional extra hint i18n id shown inside the fallback banner (e.g. ask staff at the counter). */
  fallbackHintId?: string;
  onStateChange?: (state: TurnstileWidgetState) => void;
  testId?: string;
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const LOAD_TIMEOUT_MS = 12_000;

export function TurnstileWidget({
  onToken,
  action,
  appearance = 'interaction-only',
  required = false,
  resetKey = 0,
  fallbackHintId,
  onStateChange,
  testId = 'turnstile-widget',
}: TurnstileWidgetProps) {
  const { locale } = useLocale();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);
  const onTokenRef = useRef(onToken);
  const onStateRef = useRef(onStateChange);
  const [retryCounter, setRetryCounter] = useState(0);
  const [state, setState] = useState<TurnstileWidgetState>(() => {
    if (!turnstileSiteKey) return required ? 'unconfigured' : 'idle';
    return 'loading';
  });

  onTokenRef.current = onToken;
  onStateRef.current = onStateChange;

  const updateState = (next: TurnstileWidgetState) => {
    setState(next);
    onStateRef.current?.(next);
  };

  // Mount / remount Turnstile widget
  useEffect(() => {
    if (!turnstileSiteKey) {
      onTokenRef.current(null);
      updateState(required ? 'unconfigured' : 'idle');
      return;
    }

    let cancelled = false;
    let loadTimer: number | undefined;

    updateState('loading');
    onTokenRef.current(null);

    const mountWidget = () => {
      if (cancelled || !hostRef.current || !window.turnstile) return;
      if (loadTimer !== undefined) {
        window.clearTimeout(loadTimer);
        loadTimer = undefined;
      }
      try {
        widgetIdRef.current = window.turnstile.render(hostRef.current, {
          sitekey: turnstileSiteKey,
          ...(action ? { action } : {}),
          language: locale === 'en' ? 'en' : 'nl',
          appearance,
          theme: 'light',
          retry: 'auto',
          'refresh-expired': 'auto',
          callback: (token) => {
            if (cancelled) return;
            onTokenRef.current(token);
            updateState('ready');
          },
          'expired-callback': () => {
            if (cancelled) return;
            onTokenRef.current(null);
            updateState('loading');
          },
          'error-callback': () => {
            if (cancelled) return;
            onTokenRef.current(null);
            updateState('error');
          },
          'timeout-callback': () => {
            if (cancelled) return;
            onTokenRef.current(null);
            updateState('error');
          },
        });
      } catch {
        onTokenRef.current(null);
        updateState('load_failed');
      }
    };

    const handleLoadError = () => {
      if (cancelled) return;
      if (loadTimer !== undefined) {
        window.clearTimeout(loadTimer);
        loadTimer = undefined;
      }
      onTokenRef.current(null);
      updateState('load_failed');
    };

    loadTimer = window.setTimeout(() => {
      if (!cancelled && !window.turnstile) {
        handleLoadError();
      }
    }, LOAD_TIMEOUT_MS);

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    );

    if (window.turnstile) {
      mountWidget();
    } else if (existing && existing.dataset.turnstileFailed !== '1') {
      existing.addEventListener('load', mountWidget, { once: true });
      existing.addEventListener('error', handleLoadError, { once: true });
    } else {
      if (existing) existing.remove();
      const script = document.createElement('script');
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.addEventListener('load', mountWidget, { once: true });
      script.addEventListener(
        'error',
        () => {
          script.dataset.turnstileFailed = '1';
          handleLoadError();
        },
        { once: true },
      );
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup errors
        }
      }
      widgetIdRef.current = undefined;
    };
  }, [action, appearance, locale, required, retryCounter]);

  // Reset single-use token after a submission attempt
  useEffect(() => {
    if (resetKey === 0) return;
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        updateState('loading');
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        setRetryCounter((c) => c + 1);
      }
    } else if (turnstileSiteKey) {
      setRetryCounter((c) => c + 1);
    }
  }, [resetKey]);

  if (!turnstileSiteKey && !required) {
    return null;
  }

  const showFallback = state === 'unconfigured' || state === 'load_failed' || state === 'error';

  return (
    <div data-testid={testId} data-turnstile-state={state}>
      {turnstileSiteKey && (
        <div
          ref={hostRef}
          style={{ minHeight: appearance === 'always' ? 65 : 0 }}
        />
      )}
      {showFallback && (
        <div className="primo-banner primo-banner--err primo-stack" role="alert" style={{ gap: 6 }} data-testid="turnstile-fallback">
          <span>
            <FormattedMessage
              id={
                state === 'unconfigured'
                  ? 'turnstile.unavailable'
                  : state === 'load_failed'
                    ? 'turnstile.loadFailed'
                    : 'turnstile.failed'
              }
            />
          </span>
          {fallbackHintId && (
            <span style={{ fontSize: 13 }}>
              <FormattedMessage id={fallbackHintId} />
            </span>
          )}
          {state !== 'unconfigured' && (
            <div>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid="turnstile-retry"
                onClick={() => setRetryCounter((c) => c + 1)}
              >
                <FormattedMessage id="turnstile.retry" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
