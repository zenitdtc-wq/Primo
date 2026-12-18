import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * P10 Deel B — counter on the installed app icon (Badging API): equals the inbox's unread count (notifications.read_at).
 * iPhone/iPad Home-Screen app (16.4+, after allowing notifications) and Chrome/Edge installs show a number; Android
 * shows a dot from the notification itself. Feature-detected; never throws.
 */
export function syncAppBadge(unread: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unread > 0 && typeof nav.setAppBadge === 'function') void nav.setAppBadge(unread).catch(() => {});
    else if (unread <= 0 && typeof nav.clearAppBadge === 'function') void nav.clearAppBadge().catch(() => {});
  } catch {
    // unsupported
  }
}

/** The service worker asks an already open app window to route in place after a notification tap. */
export function useServiceWorkerNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; url?: unknown } | null;
      if (!data || data.type !== 'primo:navigate' || typeof data.url !== 'string') return;
      if (!data.url.startsWith('/') || data.url.startsWith('//')) return;
      navigate(data.url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);
}

// Opens via the push link count once per session per post (aggregate counter only).
const OPEN_PREFIX = 'primo:post_open:';

export function shouldCountPostOpen(postId: string): boolean {
  try {
    if (window.sessionStorage.getItem(`${OPEN_PREFIX}${postId}`) === '1') return false;
    window.sessionStorage.setItem(`${OPEN_PREFIX}${postId}`, '1');
    return true;
  } catch {
    return true;
  }
}

// Views count once per browser per post per day.
const VIEW_PREFIX = 'primo:post_view:';

export function filterPostViewsToCount(postIds: string[], today = new Date().toISOString().slice(0, 10)): string[] {
  const out: string[] = [];
  for (const id of postIds) {
    try {
      const key = `${VIEW_PREFIX}${id}`;
      if (window.localStorage.getItem(key) === today) continue;
      window.localStorage.setItem(key, today);
    } catch {
      // count anyway
    }
    out.push(id);
  }
  return out;
}
