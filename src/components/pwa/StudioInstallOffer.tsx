import { useState } from 'react';
import { InstallPrimoCard } from '@/components/pwa/InstallPrimoCard';

const KEY_PREFIX = 'primo:pwa_studio_offer_done:';

function readDone(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${KEY_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

/**
 * P10 Part A — after an owner's first login (owners land on /studio/{slug}) offer "Installeer Primo" once.
 * "Niet nu" (or installing) hides it for this user on this device; the card itself only renders when installing
 * is actually possible (Android/desktop prompt or iPhone Safari hint).
 */
export function StudioInstallOffer({ userId }: { userId: string | null | undefined }) {
  const [done, setDone] = useState(() => (userId ? readDone(userId) : true));
  if (!userId || done) return null;

  const markDone = () => {
    try {
      window.localStorage.setItem(`${KEY_PREFIX}${userId}`, '1');
    } catch {
      // private mode
    }
    setDone(true);
  };

  return <InstallPrimoCard onLater={markDone} className="primo-studio-install" />;
}
