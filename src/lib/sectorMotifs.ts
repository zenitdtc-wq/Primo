/**
 * Sector-specific inline SVG line-icon motifs for the Speels (Cartoon) Look ONLY (P07c #6).
 * Never rendered in Stoer, Elegant, or Rust Looks.
 * Zero external images — pure SVG vector paths with thick marine ink stroke.
 */

export type SectorMotifKey =
  | 'cafe'
  | 'bar'
  | 'bakker'
  | 'broodjeszaak'
  | 'kaas_wijn'
  | 'kapper'
  | 'winkel'
  | 'restaurant'
  | 'neutraal';

export interface SectorMotifDefinition {
  key: SectorMotifKey;
  /** Inline SVG inner markup for a 64x64 repeating background pattern tile */
  patternSvg: string;
  /** Inline SVG inner markup for a single 28x28 tilted corner sticker icon */
  stickerSvg: string;
}

const STROKE = 'stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const STICKER_STROKE = 'stroke="#10142a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

export const SECTOR_MOTIFS: Readonly<Record<SectorMotifKey, SectorMotifDefinition>> = {
  cafe: {
    key: 'cafe',
    // Bierglas + koffiekop
    patternSvg: `<g ${STROKE}><path d="M8 18h18v13a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7z M26 21h4a3.5 3.5 0 0 1 0 7h-4"/><path d="M42 40h14l-2 18H44z M41 44q7.5-6 16 0"/><circle cx="52" cy="14" r="2.2"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M7 10h12v10a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" fill="#fff4d6"/><path d="M19 12h3a3 3 0 0 1 0 6h-3" fill="none"/><path d="M10 6q2-2 0-4M15 6q2-2 0-4" fill="none"/></g>`,
  },
  bar: {
    key: 'bar',
    // Cocktailglas + citroenschijf
    patternSvg: `<g ${STROKE}><path d="M8 14h20l-10 12z M18 26v12 M12 38h12 M22 10l4-4"/><circle cx="48" cy="46" r="10"/><path d="M48 36v20 M38 46h20 M41 39l14 14 M55 39L41 53"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M6 7h16l-8 10z" fill="#ffcf66"/><path d="M14 17v7 M9 24h10 M17 5l4-3" fill="none"/><circle cx="20" cy="7" r="2.5" fill="#ffcb21"/></g>`,
  },
  bakker: {
    key: 'bakker',
    // Brood + croissant + graanaar
    patternSvg: `<g ${STROKE}><path d="M7 28c0-9 10-12 18-8 4 2 5 6 4 8H7z M12 22l2 3 M18 20l2 3"/><path d="M36 46c4-8 16-8 20 0-4 6-16 6-20 0z M42 42l2 8 M50 42l-2 8"/><path d="M48 10v16 M48 14l-5-3 M48 14l5-3 M48 20l-5-3 M48 20l5-3"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M4 18c3-9 17-9 20 0-4 5-16 5-20 0z" fill="#ffcf66"/><path d="M10 13l2 9 M18 13l-2 9" fill="none"/></g>`,
  },
  broodjeszaak: {
    key: 'broodjeszaak',
    // Broodje (stokbrood/pistolet) + koffiebeker
    patternSvg: `<g ${STROKE}><path d="M7 22c4-8 18-10 24-4 3 3 2 8-3 11-7 4-17 3-21-2-1.5-1.5-1.5-3.5 0-5z M13 18l3 4 M19 16l3 4 M25 17l2 3"/><path d="M41 40h15l-2 17H43z M39 40h19 M43 36h11l1 4H42z M48 31q2-3 0-5"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M4 17c3-7 17-9 21-3 2 3 1 7-3 9-6 3-15 2-18-2z" fill="#ffcf66"/><path d="M10 13l3 4 M16 12l3 4" fill="none"/></g>`,
  },
  kaas_wijn: {
    key: 'kaas_wijn',
    // Kaasblok + wijnglas + druiven
    patternSvg: `<g ${STROKE}><path d="M7 30l11-12 13 6v10H7z"/><circle cx="15" cy="27" r="1.8"/><circle cx="23" cy="28" r="1.5"/><path d="M43 38h12c0 8-2 12-6 12s-6-4-6-12z M49 50v10 M44 60h10"/><circle cx="46" cy="14" r="3"/><circle cx="53" cy="14" r="3"/><circle cx="49.5" cy="20" r="3"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M4 21L13 8l11 5v8H4z" fill="#ffcb21"/><circle cx="11" cy="17" r="1.8" fill="#e08e0b"/><circle cx="18" cy="18" r="1.5" fill="#e08e0b"/></g>`,
  },
  kapper: {
    key: 'kapper',
    // Schaar + kam + scheermes
    patternSvg: `<g ${STROKE}><circle cx="12" cy="16" r="4"/><circle cx="12" cy="28" r="4"/><path d="M15.5 18l14 9 M15.5 26l14-9"/><path d="M40 42h16v6H40z M43 48v6 M47 48v6 M51 48v6 M55 48v6"/><path d="M42 14l14 10-3 4-11-8z"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><circle cx="9" cy="10" r="3.5" fill="#fff4d6"/><circle cx="9" cy="20" r="3.5" fill="#fff4d6"/><path d="M12 12l12 7 M12 18l12-7" fill="none"/></g>`,
  },
  winkel: {
    key: 'winkel',
    // Draagtas + prijskaartje
    patternSvg: `<g ${STROKE}><path d="M9 18h18l-1.5 18H10.5z M13 18v-3a5 5 0 0 1 10 0v3"/><path d="M39 46l10-10h9v9L48 55z"/><circle cx="53" cy="41" r="1.8"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M6 10h16l-1.5 14H7.5z" fill="#ffcf66"/><path d="M10 10V8a4 4 0 0 1 8 0v2" fill="none"/></g>`,
  },
  restaurant: {
    key: 'restaurant',
    // Bestek + bord + wijnglas
    patternSvg: `<g ${STROKE}><path d="M11 12v22 M8 12v8a3 3 0 0 0 6 0v-8 M21 12v22 M21 12c4 2 4 8 0 10"/><circle cx="48" cy="48" r="10"/><circle cx="48" cy="48" r="5.5"/><path d="M45 10h8c0 6-1.5 9-4 9s-4-3-4-9z M49 19v8 M45 27h8"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><circle cx="14" cy="14" r="10" fill="#fff4d6"/><circle cx="14" cy="14" r="5.5" fill="none"/></g>`,
  },
  neutraal: {
    key: 'neutraal',
    // Ster + cirkel + vonkje
    patternSvg: `<g ${STROKE}><path d="M18 12l2.4 5.2 5.6.7-4.1 3.8 1 5.5-4.9-2.7-4.9 2.7 1-5.5-4.1-3.8 5.6-.7z"/><circle cx="49" cy="47" r="7"/><path d="M48 12v8 M44 16h8"/></g>`,
    stickerSvg: `<g ${STICKER_STROKE}><path d="M14 4l2.8 6 6.4.8-4.7 4.4 1.2 6.4L14 18.4 8.3 21.6l1.2-6.4L4.8 10.8l6.4-.8z" fill="#ffcb21"/></g>`,
  },
};

const SLUG_TO_MOTIF: Readonly<Record<string, SectorMotifKey>> = {
  // Café
  cafe: 'cafe',
  'sportcafe-darts-biljart-pool': 'cafe',
  koffiebranderij: 'cafe',
  theezaak: 'cafe',
  // Bar / cocktailbar
  'bar-cocktailbar': 'bar',
  speciaalbierwinkel: 'bar',
  drankhandelaar: 'bar',
  // Bakker / patisserie
  bakker: 'bakker',
  'patisserie-taartenmaker': 'bakker',
  chocolatier: 'bakker',
  // Broodjeszaak / snackbar
  broodjeszaak: 'broodjeszaak',
  'snackbar-frituur': 'broodjeszaak',
  foodtruck: 'broodjeszaak',
  ijssalon: 'broodjeszaak',
  // Kaas & wijn
  kaaswinkel: 'kaas_wijn',
  wijnhandel: 'kaas_wijn',
  delicatessen: 'kaas_wijn',
  'zuivelboerderij-melk-kaas-yoghurt': 'kaas_wijn',
  // Kapper / barbier / schoonheid
  kapper: 'kapper',
  barbier: 'kapper',
  'ambulante-kapper': 'kapper',
  schoonheidssalon: 'kapper',
  nagelstudio: 'kapper',
  'pedicure-manicure': 'kapper',
  ontharing: 'kapper',
  'wenkbrauwen-en-wimpers': 'kapper',
  'visagie-make-up': 'kapper',
  // Restaurant / brasserie / pizzeria / tearoom
  restaurant: 'restaurant',
  brasserie: 'restaurant',
  pizzeria: 'restaurant',
  tearoom: 'restaurant',
  traiteur: 'restaurant',
  // Winkels
  'algemene-winkel': 'winkel',
  kledingwinkel: 'winkel',
  schoenwinkel: 'winkel',
  bloemist: 'winkel',
  boekhandel: 'winkel',
  speelgoedwinkel: 'winkel',
  'bio-zero-waste-winkel': 'winkel',
  'groente-en-fruit': 'winkel',
  hoevewinkel: 'winkel',
  slager: 'winkel',
  viswinkel: 'winkel',
  'exotische-winkel': 'winkel',
  dierenwinkel: 'winkel',
  'tuincentrum-lokaal': 'winkel',
  platenwinkel: 'winkel',
  'kringwinkel-tweedehands': 'winkel',
  'dagbladhandel-krantenwinkel': 'winkel',
  apotheek: 'winkel',
};

/**
 * Resolves the Cartoon sector motif set from a category slug (and optional business_type fallback).
 */
export function resolveSectorMotifKey(
  categorySlug?: string | null,
  businessType?: string | null,
): SectorMotifKey {
  const slug = (categorySlug ?? '').trim().toLowerCase();
  if (slug && SLUG_TO_MOTIF[slug]) {
    return SLUG_TO_MOTIF[slug]!;
  }
  if (slug.includes('broodjes') || slug.includes('frituur') || slug.includes('snack')) {
    return 'broodjeszaak';
  }
  if (slug.includes('bar') || slug.includes('cocktail')) {
    return 'bar';
  }
  if (slug.includes('bakker') || slug.includes('patiss')) {
    return 'bakker';
  }
  if (slug.includes('kaas') || slug.includes('wijn') || slug.includes('delicat')) {
    return 'kaas_wijn';
  }
  if (slug.includes('kapper') || slug.includes('barbier')) {
    return 'kapper';
  }
  if (slug.includes('restaurant') || slug.includes('brasserie') || slug.includes('pizz')) {
    return 'restaurant';
  }
  if (slug.includes('cafe') || slug.includes('koffie')) {
    return 'cafe';
  }
  if (slug.includes('winkel') || slug.includes('boetiek') || slug.includes('handel')) {
    return 'winkel';
  }

  // Broad business_type fallback
  switch ((businessType ?? '').trim().toLowerCase()) {
    case 'horeca':
      return 'cafe';
    case 'shop':
      return 'winkel';
    default:
      return 'neutraal';
  }
}

export function getSectorMotifDefinition(
  categorySlug?: string | null,
  businessType?: string | null,
): SectorMotifDefinition {
  return SECTOR_MOTIFS[resolveSectorMotifKey(categorySlug, businessType)];
}
