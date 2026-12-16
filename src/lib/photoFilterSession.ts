/**
 * Lightweight choice helpers + in-memory session cache for the photo filter picker (P07d2).
 *
 * Intentionally imports ZERO heavy runtime modules (only `import type`) so callers can
 * use these helpers while keeping `@/lib/photoFilterPipeline` and MediaPipe strictly lazy-loaded.
 *
 * Strictly RAM-only (never written to localStorage or DB; raw source photos never leave the browser).
 */

import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';

export type PopArtStyleId = 'kleurblokken' | 'stripverhaal' | 'poster' | 'neon';

export const POP_ART_STYLES: readonly PopArtStyleId[] = [
  'kleurblokken',
  'stripverhaal',
  'poster',
  'neon',
];

export const POP_ART_BUBBLE_MAX_CHARS = 10;
export const DEFAULT_POP_ART_BUBBLE_TEXT = 'HALLO!';

export type PopArtVariantIndex = 0 | 1 | 2 | 3 | 4;

export type PopArtChoice = `popart:${PopArtStyleId}:${PopArtVariantIndex}`;

export type PhotoFilterChoice = 'plain' | 'cartoon' | PopArtChoice;

export const DEFAULT_POPART_STYLE: PopArtStyleId = 'kleurblokken';
export const DEFAULT_POPART_CHOICE: PopArtChoice = 'popart:kleurblokken:0';

export function makePopArtChoice(
  style: PopArtStyleId,
  variantIndex: PopArtVariantIndex = 0,
): PopArtChoice {
  return `popart:${style}:${variantIndex}`;
}

export function isPopArtChoice(choice: PhotoFilterChoice): choice is PopArtChoice {
  return choice.startsWith('popart:');
}

export function parsePopArtChoice(
  choice: PhotoFilterChoice,
): { style: PopArtStyleId; variantIndex: PopArtVariantIndex } | null {
  if (!isPopArtChoice(choice)) return null;
  const parts = choice.split(':');
  const style = parts[1] as PopArtStyleId | undefined;
  const idxNum = Number(parts[2]);
  if (
    !style ||
    !(POP_ART_STYLES as readonly string[]).includes(style) ||
    !Number.isInteger(idxNum) ||
    idxNum < 0 ||
    idxNum > 4
  ) {
    return null;
  }
  return { style, variantIndex: idxNum as PopArtVariantIndex };
}

export interface PhotoFilterSessionEntry {
  candidates: FilteredPhotoCandidateSet | null;
  choice: PhotoFilterChoice;
  bubbleText: string;
  ownPhotoConfirmed: boolean;
  showPopArtGrid?: boolean;
}

const sessionStore = new Map<string, PhotoFilterSessionEntry>();

export function getPhotoFilterSession(key: string): PhotoFilterSessionEntry | null {
  return sessionStore.get(key) ?? null;
}

export function setPhotoFilterSession(key: string, entry: PhotoFilterSessionEntry): void {
  sessionStore.set(key, entry);
}

export function clearPhotoFilterSession(key: string): void {
  sessionStore.delete(key);
}

export function clearAllPhotoFilterSessions(): void {
  sessionStore.clear();
}
