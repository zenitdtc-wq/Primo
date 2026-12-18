import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { InstallPrimoCard } from '@/components/pwa/InstallPrimoCard';
import {
  IOS_HINT_DISMISSED_KEY,
  __resetInstallPromptForTests,
  startInstallPromptCapture,
} from '@/lib/pwa/installPrompt';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

function installMemoryStorage() {
  const store = new Map<string, string>();
  const storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => void store.delete(key),
    setItem: (key: string, value: string) => void store.set(key, String(value)),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
}

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

function setStandalone(on: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: on && query.includes('standalone'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function renderCard(onLater?: () => void) {
  return render(
    <LocaleProvider>
      <MemoryRouter>
        <InstallPrimoCard onLater={onLater} />
      </MemoryRouter>
    </LocaleProvider>,
  );
}

function firePrompt(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const evt = new Event('beforeinstallprompt') as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
  };
  evt.prompt = vi.fn().mockResolvedValue(undefined);
  evt.userChoice = Promise.resolve({ outcome });
  act(() => {
    window.dispatchEvent(evt);
  });
  return evt;
}

describe('InstallPrimoCard (P10 Part A)', () => {
  beforeEach(() => {
    __resetInstallPromptForTests();
    installMemoryStorage();
    setStandalone(false);
    setUserAgent(ANDROID_CHROME);
    startInstallPromptCapture();
  });

  afterEach(() => {
    __resetInstallPromptForTests();
  });

  it('renders nothing until the browser offers an install prompt', () => {
    renderCard();
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
  });

  it('shows the install button after beforeinstallprompt and hides it after installing', async () => {
    renderCard();
    const evt = firePrompt('accepted');
    const button = await screen.findByTestId('pwa-install-button');
    expect(button).toHaveTextContent('Installeer Primo');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(evt.prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
  });

  it('hides the button when the appinstalled event fires', async () => {
    renderCard();
    firePrompt();
    expect(await screen.findByTestId('pwa-install-button')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
  });

  it('stays hidden when Primo already runs standalone', () => {
    setStandalone(true);
    renderCard();
    firePrompt();
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
  });

  it('shows the iPhone hint once, with the push note, and remembers the dismissal', async () => {
    setUserAgent(IPHONE_SAFARI);
    const { unmount } = renderCard();
    expect(await screen.findByTestId('pwa-ios-hint')).toHaveTextContent('Zet op beginscherm');
    expect(screen.getByTestId('pwa-ios-hint')).toHaveTextContent('Meldingen werken op iPhone pas');
    fireEvent.click(screen.getByTestId('pwa-ios-hint-dismiss'));
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(IOS_HINT_DISMISSED_KEY)).toBe('1');
    unmount();
    renderCard();
    expect(screen.queryByTestId('pwa-install-card')).not.toBeInTheDocument();
  });

  it('offers "Niet nu" when a later-callback is given', async () => {
    const onLater = vi.fn();
    renderCard(onLater);
    firePrompt();
    fireEvent.click(await screen.findByTestId('pwa-install-later'));
    expect(onLater).toHaveBeenCalledTimes(1);
  });
});
