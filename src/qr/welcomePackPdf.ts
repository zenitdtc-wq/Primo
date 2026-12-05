import { buildVenueQrUrl, formatPrimoShortCode, qrMatrix } from '@/qr/generate';

/**
 * Print-ready CMYK + 3 mm bleed + crop marks + embedded vector font + 100% K vector QR
 * Welcome Pack PDF & CSV generator (§16.7.21, §16.7.22).
 *
 * Strictly lazy-loaded (`await import('@/qr/welcomePackPdf')`) so it never affects first-page bundle size.
 * Every color uses DeviceCMYK (`k`/`K`); QR modules are strictly 100% pure K (`0 0 0 1 k`)
 * on pure white (`0 0 0 0 k`) with a 4-module quiet zone.
 * Text uses a self-contained embedded PDF Type 3 vector font (`/Subtype /Type3`, `/CharProcs`)
 * so every glyph is embedded directly inside the PDF with zero external font dependencies.
 */

export const MM_TO_PT = 72 / 25.4;
export const BLEED_MM = 3;
export const BLEED_PT = BLEED_MM * MM_TO_PT; // 8.5039 pt
export const CROP_MARGIN_PT = 18; // Outer margin holding crop marks outside the 3 mm bleed

export type Cmyk = [number, number, number, number];

export interface WelcomePackVenueSpec {
  venueName: string;
  primoCode: string;
  skinSlug: string;
  accentHex?: string;
  address?: string;
  postcode?: string;
  city?: string;
}

export interface WelcomePackCsvRow {
  venue_name: string;
  primo_code: string;
  address: string;
  postcode: string;
  city: string;
  look_slug: string;
  accent_color: string;
  status: string;
  delivery_method: string | null;
  delivered_at: string | null;
}

export type WelcomePackSingleItem = 'raamsticker' | 'toonbankkaart' | 'tafelkaartjes' | 'stempelkaart';

interface SkinCmykPalette {
  bg: Cmyk;
  shard: Cmyk;
  accent: Cmyk;
}

const SKIN_CMYK: Record<string, SkinCmykPalette> = {
  bistro: { bg: [0, 0.28, 0.82, 0.01], shard: [0, 0.45, 0.86, 0.04], accent: [0, 0.08, 0.26, 0] },
  markt: { bg: [0.68, 0, 0.44, 0.16], shard: [0.74, 0, 0.48, 0.32], accent: [0.14, 0, 0.1, 0.02] },
  salon: { bg: [0.74, 0, 0.24, 0.18], shard: [0.8, 0, 0.26, 0.34], accent: [0.14, 0, 0.06, 0.02] },
  werkplaats: { bg: [0.62, 0.52, 0, 0.06], shard: [0.72, 0.62, 0, 0.18], accent: [0.12, 0.1, 0, 0.02] },
  garage: { bg: [0, 0.66, 0.76, 0.06], shard: [0, 0.72, 0.8, 0.22], accent: [0, 0.12, 0.16, 0] },
  atelier: { bg: [0, 0.54, 0.22, 0.1], shard: [0, 0.62, 0.26, 0.24], accent: [0, 0.12, 0.06, 0] },
  ceremonie: { bg: [0, 0.18, 0.48, 0.22], shard: [0, 0.24, 0.56, 0.38], accent: [0, 0.04, 0.12, 0.04] },
  sereen: { bg: [0.28, 0.08, 0, 0.26], shard: [0.36, 0.12, 0, 0.42], accent: [0.08, 0.03, 0, 0.04] },
};

const INK_CMYK: Cmyk = [0.72, 0.6, 0.3, 0.78]; // Deep navy print-safe ink
const PURE_BLACK_CMYK: Cmyk = [0, 0, 0, 1]; // 100% K ONLY for QR modules (never rich black!)
const PURE_WHITE_CMYK: Cmyk = [0, 0, 0, 0];

function f(n: number): string {
  return Number(n.toFixed(3)).toString();
}

function cmykFill(c: Cmyk): string {
  return `${f(c[0])} ${f(c[1])} ${f(c[2])} ${f(c[3])} k`;
}

function cmykStroke(c: Cmyk): string {
  return `${f(c[0])} ${f(c[1])} ${f(c[2])} ${f(c[3])} K`;
}

/**
 * Converts sRGB hex color to DeviceCMYK (0..1).
 */
export function hexToCmyk(hex: string): Cmyk {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0, 0.45, 0.58, 0.12];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 0.999) return [0, 0, 0, 1];
  const c = (1 - r - k) / (1 - k);
  const m = (1 - g - k) / (1 - k);
  const y = (1 - b - k) / (1 - k);
  return [
    Number(c.toFixed(3)),
    Number(m.toFixed(3)),
    Number(y.toFixed(3)),
    Number(k.toFixed(3)),
  ];
}

/**
 * Flags neon/high-saturation RGB colors that shift noticeably in CMYK offset printing (§16.7.21).
 */
export function isSkinOutOfCmykGamut(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  // Pure electric greens/blues/magentas above 92% saturation & high brightness are outside ISO Coated v2 gamut
  return sat > 0.92 && max > 235 && (g > 220 || b > 235);
}

// ---------------------------------------------------------------------------
// Self-contained embedded Type 3 geometric vector font (100% embedded inside PDF)
// Coordinates on 0..600 width × 0..700 cap-height grid (FontMatrix 0.001).
// ---------------------------------------------------------------------------
const STROKE_GLYPHS: Record<string, string> = {
  ' ': '',
  '0': '100 100 m 500 100 l 500 600 l 100 600 l h 100 100 m 500 600 l S',
  '1': '200 500 m 320 600 l 320 100 l 180 100 m 460 100 l S',
  '2': '100 500 m 100 600 l 500 600 l 500 380 l 100 100 l 500 100 l S',
  '3': '100 600 m 500 600 l 500 350 l 220 350 l 500 350 m 500 100 l 100 100 l S',
  '4': '120 600 m 120 320 l 500 320 l 420 600 m 420 100 l S',
  '5': '500 600 m 100 600 l 100 360 l 500 360 l 500 100 l 100 100 l S',
  '6': '500 600 m 100 600 l 100 100 l 500 100 l 500 350 l 100 350 l S',
  '7': '100 600 m 500 600 l 240 100 l S',
  '8': '100 100 m 500 100 l 500 600 l 100 600 l h 100 350 m 500 350 l S',
  '9': '500 350 m 100 350 l 100 600 l 500 600 l 500 100 l 100 100 l S',
  A: '80 100 m 300 600 l 520 100 l 160 280 m 440 280 l S',
  B: '100 100 m 100 600 l 440 600 l 480 480 l 420 360 l 100 360 l 420 360 m 500 230 l 440 100 l 100 100 l S',
  C: '500 540 m 420 600 l 160 600 l 100 500 l 100 200 l 160 100 l 420 100 l 500 160 l S',
  D: '100 100 m 100 600 l 380 600 l 500 480 l 500 220 l 380 100 l h S',
  E: '500 600 m 100 600 l 100 100 l 500 100 l 100 350 m 420 350 l S',
  F: '500 600 m 100 600 l 100 100 l 100 360 m 420 360 l S',
  G: '500 540 m 420 600 l 140 600 l 100 500 l 100 200 l 140 100 l 500 100 l 500 330 l 320 330 l S',
  H: '100 600 m 100 100 l 500 600 m 500 100 l 100 350 m 500 350 l S',
  I: '180 600 m 420 600 l 300 600 m 300 100 l 180 100 m 420 100 l S',
  J: '460 600 m 460 160 l 360 100 l 160 100 l 100 180 l S',
  K: '100 600 m 100 100 l 500 600 m 100 340 l 500 100 l S',
  L: '100 600 m 100 100 l 500 100 l S',
  M: '80 100 m 80 600 l 300 260 l 520 600 l 520 100 l S',
  N: '100 100 m 100 600 l 500 100 l 500 600 l S',
  O: '160 100 m 440 100 l 500 200 l 500 500 l 440 600 l 160 600 l 100 500 l 100 200 l h S',
  P: '100 100 m 100 600 l 440 600 l 500 500 l 500 400 l 440 320 l 100 320 l S',
  Q: '160 100 m 440 100 l 500 200 l 500 500 l 440 600 l 160 600 l 100 500 l 100 200 l h 360 220 m 540 60 l S',
  R: '100 100 m 100 600 l 440 600 l 500 500 l 500 400 l 440 320 l 100 320 l 320 320 m 500 100 l S',
  S: '500 540 m 420 600 l 160 600 l 100 520 l 100 400 l 500 300 l 500 180 l 420 100 l 160 100 l 100 160 l S',
  T: '60 600 m 540 600 l 300 600 m 300 100 l S',
  U: '100 600 m 100 180 l 180 100 l 420 100 l 500 180 l 500 600 l S',
  V: '80 600 m 300 100 l 520 600 l S',
  W: '60 600 m 160 100 l 300 360 l 440 100 l 540 600 l S',
  X: '100 600 m 500 100 l 500 600 m 100 100 l S',
  Y: '80 600 m 300 340 l 520 600 l 300 340 m 300 100 l S',
  Z: '100 600 m 500 600 l 100 100 l 500 100 l S',
  '-': '140 350 m 460 350 l S',
  '.': '260 100 m 340 100 l 340 180 l 260 180 l h f',
  ',': '300 160 m 240 40 l S',
  ':': '260 440 m 340 440 l 340 500 l 260 500 l h f 260 140 m 340 140 l 340 200 l 260 200 l h f',
  '/': '120 100 m 480 600 l S',
  '?': '140 500 m 200 600 l 420 600 l 480 500 l 480 420 l 300 320 l 300 240 l S 270 100 m 330 100 l 330 160 l 270 160 l h f',
  '!': '300 600 m 300 240 l S 270 100 m 330 100 l 330 160 l 270 160 l h f',
  '&': '480 100 m 140 480 l 240 600 l 380 520 l 120 260 l 200 100 l 420 100 l 500 240 l S',
  '+': '120 350 m 480 350 l 300 170 m 300 530 l S',
  '=': '120 430 m 480 430 l 120 270 m 480 270 l S',
  '(': '380 620 m 220 480 l 220 220 l 380 80 l S',
  ')': '220 620 m 380 480 l 380 220 l 220 80 l S',
};

function sanitizeGlyphText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 .,:/?!&+=()-]/g, ' ');
}

function pdfStringHex(text: string): string {
  const safe = sanitizeGlyphText(text);
  let hex = '';
  for (let i = 0; i < safe.length; i += 1) {
    hex += safe.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return `<${hex}>`;
}

interface PdfPageSpec {
  trimWidthPt: number;
  trimHeightPt: number;
  stream: string;
}

/**
 * Draws registration crop marks outside the 3 mm bleed on all 4 corners of the trim box.
 */
function drawCropMarks(trimW: number, trimH: number): string {
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;
  const tx1 = CROP_MARGIN_PT + trimW;
  const ty1 = CROP_MARGIN_PT + trimH;
  const gap = BLEED_PT + 2; // Start marks cleanly outside the 3 mm bleed
  const len = 8;

  return [
    'q',
    '1 1 1 1 K', // Registration black in CMYK
    '0.35 w',
    // Bottom-left
    `${f(tx0 - gap - len)} ${f(ty0)} m ${f(tx0 - gap)} ${f(ty0)} l S`,
    `${f(tx0)} ${f(ty0 - gap - len)} m ${f(tx0)} ${f(ty0 - gap)} l S`,
    // Bottom-right
    `${f(tx1 + gap)} ${f(ty0)} m ${f(tx1 + gap + len)} ${f(ty0)} l S`,
    `${f(tx1)} ${f(ty0 - gap - len)} m ${f(tx1)} ${f(ty0 - gap)} l S`,
    // Top-left
    `${f(tx0 - gap - len)} ${f(ty1)} m ${f(tx0 - gap)} ${f(ty1)} l S`,
    `${f(tx0)} ${f(ty1 + gap)} m ${f(tx0)} ${f(ty1 + gap + len)} l S`,
    // Top-right
    `${f(tx1 + gap)} ${f(ty1)} m ${f(tx1 + gap + len)} ${f(ty1)} l S`,
    `${f(tx1)} ${f(ty1 + gap)} m ${f(tx1)} ${f(ty1 + gap + len)} l S`,
    'Q',
  ].join('\n');
}

/**
 * Draws a crisp 100% K black vector QR code with 4-module pure white quiet zone.
 */
function drawVectorQrCmyk(url: string, x: number, y: number, boxSizePt: number): string {
  const { moduleCount, modules } = qrMatrix(url);
  const quiet = 4;
  const total = moduleCount + quiet * 2;
  const modPt = boxSizePt / total;

  const lines: string[] = [
    'q',
    cmykFill(PURE_WHITE_CMYK),
    `${f(x)} ${f(y)} ${f(boxSizePt)} ${f(boxSizePt)} re f`,
    cmykFill(PURE_BLACK_CMYK), // 0 0 0 1 k — strictly 100% pure K black!
  ];

  for (let r = 0; r < moduleCount; r += 1) {
    const row = modules[r]!;
    for (let c = 0; c < moduleCount; c += 1) {
      if (!row[c]) continue;
      const mx = x + (c + quiet) * modPt;
      const my = y + boxSizePt - (r + quiet + 1) * modPt;
      lines.push(`${f(mx)} ${f(my)} ${f(modPt + 0.04)} ${f(modPt + 0.04)} re f`);
    }
  }

  lines.push('Q');
  return lines.join('\n');
}

function drawText(text: string, fontSizePt: number, x: number, y: number, color: Cmyk): string {
  return [
    cmykFill(color),
    cmykStroke(color),
    `BT /F1 ${f(fontSizePt)} Tf ${f(x)} ${f(y)} Td ${pdfStringHex(text)} Tj ET`,
  ].join('\n');
}

function buildWindowStickerPage(spec: WelcomePackVenueSpec, mirrored: boolean): PdfPageSpec {
  const trimW = 120 * MM_TO_PT;
  const trimH = 120 * MM_TO_PT;
  const palette = SKIN_CMYK[spec.skinSlug] ?? SKIN_CMYK.bistro!;
  const bx0 = CROP_MARGIN_PT - BLEED_PT;
  const by0 = CROP_MARGIN_PT - BLEED_PT;
  const bw = trimW + BLEED_PT * 2;
  const bh = trimH + BLEED_PT * 2;
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;

  const url = buildVenueQrUrl(spec.primoCode, 'raam');
  const shortCode = formatPrimoShortCode(spec.primoCode);
  // Window sticker QR >= 40 mm (48 mm = ~136 pt, readable from ~1 m)
  const qrSize = 48 * MM_TO_PT;

  const content: string[] = [];
  content.push('q');
  if (mirrored) {
    const mediaW = trimW + CROP_MARGIN_PT * 2;
    content.push(`-1 0 0 1 ${f(mediaW)} 0 cm`);
  }

  // Full-bleed skin background + diagonal shard
  content.push(cmykFill(palette.bg));
  content.push(`${f(bx0)} ${f(by0)} ${f(bw)} ${f(bh)} re f`);
  content.push(cmykFill(palette.shard));
  content.push(
    `${f(bx0)} ${f(by0)} m ${f(bx0 + bw)} ${f(by0)} l ${f(bx0 + bw)} ${f(by0 + bh * 0.38)} l ${f(bx0)} ${f(by0 + bh * 0.56)} l h f`,
  );

  // Title ribbon
  content.push(cmykFill(INK_CMYK));
  content.push(`${f(tx0 + 18)} ${f(ty0 + trimH - 46)} ${f(trimW - 36)} 28 re f`);
  content.push(drawText(spec.venueName.slice(0, 26), 11, tx0 + 28, ty0 + trimH - 36, PURE_WHITE_CMYK));

  // White card + pure black vector QR
  const cardW = qrSize + 28;
  const cardH = qrSize + 52;
  const cardX = tx0 + (trimW - cardW) / 2;
  const cardY = ty0 + 52;

  content.push(cmykFill(PURE_WHITE_CMYK));
  content.push(`${f(cardX)} ${f(cardY)} ${f(cardW)} ${f(cardH)} re f`);
  content.push(cmykStroke(INK_CMYK));
  content.push('1.8 w');
  content.push(`${f(cardX)} ${f(cardY)} ${f(cardW)} ${f(cardH)} re S`);

  content.push(drawVectorQrCmyk(url, cardX + 14, cardY + 38, qrSize));
  content.push(drawText(shortCode, 12, cardX + 34, cardY + 18, INK_CMYK));
  content.push(drawText(url.replace(/^https?:\/\//, ''), 6.5, cardX + 14, cardY + 6, INK_CMYK));

  // Bottom callout
  content.push(
    drawText(
      mirrored ? 'SCAN EN VOEG ONS TOE (BINNENKANT GLAS)' : 'SCAN EN VOEG ONS TOE OP PRIMO',
      7.5,
      tx0 + 24,
      ty0 + 24,
      INK_CMYK,
    ),
  );
  content.push('Q');
  content.push(drawCropMarks(trimW, trimH));

  return { trimWidthPt: trimW, trimHeightPt: trimH, stream: content.join('\n') };
}

function buildCounterCardA6Page(spec: WelcomePackVenueSpec): PdfPageSpec {
  const trimW = 105 * MM_TO_PT;
  const trimH = 148 * MM_TO_PT;
  const palette = SKIN_CMYK[spec.skinSlug] ?? SKIN_CMYK.bistro!;
  const bx0 = CROP_MARGIN_PT - BLEED_PT;
  const by0 = CROP_MARGIN_PT - BLEED_PT;
  const bw = trimW + BLEED_PT * 2;
  const bh = trimH + BLEED_PT * 2;
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;

  const url = buildVenueQrUrl(spec.primoCode, 'toog');
  const shortCode = formatPrimoShortCode(spec.primoCode);
  const qrSize = 54 * MM_TO_PT; // > 2.5 cm spec min

  const content: string[] = [
    cmykFill(palette.bg),
    `${f(bx0)} ${f(by0)} ${f(bw)} ${f(bh)} re f`,
    cmykFill(palette.shard),
    `${f(bx0)} ${f(by0)} m ${f(bx0 + bw)} ${f(by0)} l ${f(bx0 + bw)} ${f(by0 + bh * 0.36)} l ${f(bx0)} ${f(by0 + bh * 0.56)} l h f`,
    cmykFill(INK_CMYK),
    `${f(tx0 + 18)} ${f(ty0 + trimH - 48)} ${f(trimW - 36)} 30 re f`,
    drawText(spec.venueName.slice(0, 24), 11, tx0 + 26, ty0 + trimH - 37, PURE_WHITE_CMYK),
    drawText('BEN JE ER? SCAN MIJ', 11, tx0 + 28, ty0 + trimH - 72, INK_CMYK),
  ];

  const cardW = qrSize + 28;
  const cardH = qrSize + 58;
  const cardX = tx0 + (trimW - cardW) / 2;
  const cardY = ty0 + 76;

  content.push(
    cmykFill(PURE_WHITE_CMYK),
    `${f(cardX)} ${f(cardY)} ${f(cardW)} ${f(cardH)} re f`,
    cmykStroke(INK_CMYK),
    '2 w',
    `${f(cardX)} ${f(cardY)} ${f(cardW)} ${f(cardH)} re S`,
    drawVectorQrCmyk(url, cardX + 14, cardY + 44, qrSize),
    drawText(shortCode, 13, cardX + 34, cardY + 22, INK_CMYK),
    drawText(url.replace(/^https?:\/\//, ''), 6.8, cardX + 16, cardY + 8, INK_CMYK),
    cmykFill(PURE_WHITE_CMYK),
    `${f(tx0 + 18)} ${f(ty0 + 20)} ${f(trimW - 36)} 40 re f`,
    cmykStroke(INK_CMYK),
    '1.4 w',
    `${f(tx0 + 18)} ${f(ty0 + 20)} ${f(trimW - 36)} 40 re S`,
    drawText('SCAN MET CAMERA OF PRIMO-APP', 8, tx0 + 26, ty0 + 42, INK_CMYK),
    drawText('VASTE CODE VOOR ALTIJD', 7, tx0 + 26, ty0 + 28, INK_CMYK),
    drawCropMarks(trimW, trimH),
  );

  return { trimWidthPt: trimW, trimHeightPt: trimH, stream: content.join('\n') };
}

function buildTableCardsA4SheetPage(spec: WelcomePackVenueSpec): PdfPageSpec {
  // A4 portrait holding 8 × A7 table cards (2 cols × 4 rows), same permanent Primo-code (?via=tafel)
  const trimW = 210 * MM_TO_PT;
  const trimH = 297 * MM_TO_PT;
  const palette = SKIN_CMYK[spec.skinSlug] ?? SKIN_CMYK.bistro!;
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;
  const url = buildVenueQrUrl(spec.primoCode, 'tafel');
  const shortCode = formatPrimoShortCode(spec.primoCode);

  const cellW = trimW / 2;
  const cellH = trimH / 4;
  const qrSize = 32 * MM_TO_PT; // > 25 mm spec min

  const content: string[] = [
    cmykFill(PURE_WHITE_CMYK),
    `${f(tx0 - BLEED_PT)} ${f(ty0 - BLEED_PT)} ${f(trimW + BLEED_PT * 2)} ${f(trimH + BLEED_PT * 2)} re f`,
  ];

  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const cx = tx0 + col * cellW;
      const cy = ty0 + row * cellH;
      content.push(
        cmykFill(palette.accent),
        `${f(cx + 6)} ${f(cy + 6)} ${f(cellW - 12)} ${f(cellH - 12)} re f`,
        cmykStroke(INK_CMYK),
        '1 w',
        `${f(cx + 6)} ${f(cy + 6)} ${f(cellW - 12)} ${f(cellH - 12)} re S`,
        drawText(spec.venueName.slice(0, 20), 8.5, cx + 16, cy + cellH - 26, INK_CMYK),
        drawVectorQrCmyk(url, cx + 16, cy + 28, qrSize),
        drawText(shortCode, 9.5, cx + qrSize + 28, cy + 72, INK_CMYK),
        drawText('SCAN MET CAMERA', 6.5, cx + qrSize + 28, cy + 54, INK_CMYK),
        drawText('OF PRIMO-APP', 6.5, cx + qrSize + 28, cy + 42, INK_CMYK),
        drawText(url.replace(/^https?:\/\//, ''), 5.5, cx + 16, cy + 14, INK_CMYK),
      );
    }
  }

  content.push(drawCropMarks(trimW, trimH));
  return { trimWidthPt: trimW, trimHeightPt: trimH, stream: content.join('\n') };
}

function buildStampCardPage(spec: WelcomePackVenueSpec): PdfPageSpec {
  // Paper backup stamp card: 85 × 55 mm (§16.7.21)
  const trimW = 85 * MM_TO_PT;
  const trimH = 55 * MM_TO_PT;
  const palette = SKIN_CMYK[spec.skinSlug] ?? SKIN_CMYK.bistro!;
  const bx0 = CROP_MARGIN_PT - BLEED_PT;
  const by0 = CROP_MARGIN_PT - BLEED_PT;
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;
  const url = buildVenueQrUrl(spec.primoCode, 'kaart');
  const shortCode = formatPrimoShortCode(spec.primoCode);
  const qrSize = 27 * MM_TO_PT; // >= 25 mm spec min

  const content: string[] = [
    cmykFill(palette.bg),
    `${f(bx0)} ${f(by0)} ${f(trimW + BLEED_PT * 2)} ${f(trimH + BLEED_PT * 2)} re f`,
    cmykFill(PURE_WHITE_CMYK),
    `${f(tx0 + 8)} ${f(ty0 + 8)} ${f(trimW - 16)} ${f(trimH - 16)} re f`,
    drawText(spec.venueName.slice(0, 18), 8, tx0 + 14, ty0 + trimH - 22, INK_CMYK),
    drawText('STEMPELKAART', 6.5, tx0 + 14, ty0 + trimH - 34, INK_CMYK),
    drawVectorQrCmyk(url, tx0 + trimW - qrSize - 14, ty0 + 26, qrSize),
    drawText(shortCode, 7, tx0 + trimW - qrSize - 12, ty0 + 14, INK_CMYK),
  ];

  // 10 paper stamp boxes (2 rows × 5 cols)
  for (let i = 0; i < 10; i += 1) {
    const r = Math.floor(i / 5);
    const c = i % 5;
    const sx = tx0 + 14 + c * 24;
    const sy = ty0 + 62 - r * 28;
    content.push(cmykStroke(INK_CMYK), '0.9 w', `${f(sx)} ${f(sy)} 18 18 re S`);
  }

  content.push(drawCropMarks(trimW, trimH));
  return { trimWidthPt: trimW, trimHeightPt: trimH, stream: content.join('\n') };
}

function buildStaffGuideA4Page(spec: WelcomePackVenueSpec): PdfPageSpec {
  const trimW = 210 * MM_TO_PT;
  const trimH = 297 * MM_TO_PT;
  const palette = SKIN_CMYK[spec.skinSlug] ?? SKIN_CMYK.bistro!;
  const tx0 = CROP_MARGIN_PT;
  const ty0 = CROP_MARGIN_PT;
  const url = buildVenueQrUrl(spec.primoCode, 'pakket');
  const shortCode = formatPrimoShortCode(spec.primoCode);
  const qrSize = 48 * MM_TO_PT;

  const content: string[] = [
    cmykFill(PURE_WHITE_CMYK),
    `${f(tx0 - BLEED_PT)} ${f(ty0 - BLEED_PT)} ${f(trimW + BLEED_PT * 2)} ${f(trimH + BLEED_PT * 2)} re f`,
    cmykFill(palette.bg),
    `${f(tx0 - BLEED_PT)} ${f(ty0 + trimH - 80)} ${f(trimW + BLEED_PT * 2)} ${f(80 + BLEED_PT)} re f`,
    drawText('ZO WERKT PRIMO - TEAMGIDS', 16, tx0 + 28, ty0 + trimH - 42, INK_CMYK),
    drawText(spec.venueName.slice(0, 36), 11, tx0 + 28, ty0 + trimH - 64, INK_CMYK),
    drawText('1. HANG DE RAAMSTICKER AAN DE DEUR OF HET RAAM.', 9.5, tx0 + 28, ty0 + trimH - 125, INK_CMYK),
    drawText('2. ZET DE A6 TOONBANKKAART NAAST DE KASSA.', 9.5, tx0 + 28, ty0 + trimH - 150, INK_CMYK),
    drawText('3. KLANTEN SCANNEN MET CAMERA OF PRIMO-APP.', 9.5, tx0 + 28, ty0 + trimH - 175, INK_CMYK),
    drawText('4. OPEN STUDIO -> SCANNEN VOOR STEMPELS EN CODES.', 9.5, tx0 + 28, ty0 + trimH - 200, INK_CMYK),
    drawText('JOUW VASTE PRIMO-CODE (VERANDERT NOOIT):', 10, tx0 + 28, ty0 + 260, INK_CMYK),
    drawVectorQrCmyk(url, tx0 + 28, ty0 + 100, qrSize),
    drawText(shortCode, 16, tx0 + 28 + qrSize + 24, ty0 + 180, INK_CMYK),
    drawText(url.replace(/^https?:\/\//, ''), 9, tx0 + 28 + qrSize + 24, ty0 + 152, INK_CMYK),
    drawCropMarks(trimW, trimH),
  ];

  return { trimWidthPt: trimW, trimHeightPt: trimH, stream: content.join('\n') };
}

/**
 * Assembles a valid multi-page PDF-1.4 binary with:
 * - Embedded Type 3 vector font (`/Subtype /Type3`, `/CharProcs`)
 * - DeviceCMYK color space only
 * - Exact `/MediaBox`, `/BleedBox` (3 mm), and `/TrimBox` per page
 */
function assembleMultiPagePdf(pages: PdfPageSpec[]): Uint8Array {
  // Build Type 3 embedded glyph objects for printable ASCII 32..95 (and fallback)
  const usedChars = Object.keys(STROKE_GLYPHS);
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length; // 1-based PDF object number
  };

  // Reserve slots 1 (Catalog) and 2 (Pages)
  addObj(''); // 1
  addObj(''); // 2

  // 3..N: CharProc streams for embedded Type 3 font
  const charProcEntries: string[] = [];
  const widthMap = new Map<number, number>();
  const diffEntries: string[] = [];

  for (const ch of usedChars) {
    const code = ch.charCodeAt(0);
    const glyphName = `g${code}`;
    const width = ch === ' ' ? 320 : 620;
    const strokes = STROKE_GLYPHS[ch] ?? '';
    const glyphStream = `${width} 0 0 0 600 700 d1\n65 w\n1 J\n1 j\n${strokes}`;
    const objId = addObj(
      `<< /Length ${glyphStream.length} >>\nstream\n${glyphStream}\nendstream`,
    );
    charProcEntries.push(`/${glyphName} ${objId} 0 R`);
    widthMap.set(code, width);
    diffEntries.push(`${code} /${glyphName}`);
  }

  const firstChar = 32;
  const lastChar = 95;
  const widthsArray: number[] = [];
  for (let code = firstChar; code <= lastChar; code += 1) {
    widthsArray.push(widthMap.get(code) ?? 320);
  }

  const charProcsId = addObj(`<< ${charProcEntries.join(' ')} >>`);
  const encodingId = addObj(`<< /Type /Encoding /Differences [ ${diffEntries.join(' ')} ] >>`);
  const fontId = addObj(
    [
      '<<',
      '/Type /Font',
      '/Subtype /Type3',
      '/Name /F1',
      '/FontBBox [0 0 620 700]',
      '/FontMatrix [0.001 0 0 0.001 0 0]',
      `/CharProcs ${charProcsId} 0 R`,
      `/Encoding ${encodingId} 0 R`,
      `/FirstChar ${firstChar}`,
      `/LastChar ${lastChar}`,
      `/Widths [ ${widthsArray.join(' ')} ]`,
      '>>',
    ].join('\n'),
  );

  // Page objects
  const pageIds: number[] = [];
  for (const p of pages) {
    const contentId = addObj(
      `<< /Length ${p.stream.length} >>\nstream\n${p.stream}\nendstream`,
    );
    const mediaW = p.trimWidthPt + CROP_MARGIN_PT * 2;
    const mediaH = p.trimHeightPt + CROP_MARGIN_PT * 2;
    const b0 = CROP_MARGIN_PT - BLEED_PT;
    const bx1 = CROP_MARGIN_PT + p.trimWidthPt + BLEED_PT;
    const by1 = CROP_MARGIN_PT + p.trimHeightPt + BLEED_PT;
    const tx0 = CROP_MARGIN_PT;
    const ty0 = CROP_MARGIN_PT;
    const tx1 = CROP_MARGIN_PT + p.trimWidthPt;
    const ty1 = CROP_MARGIN_PT + p.trimHeightPt;

    const pageId = addObj(
      [
        '<<',
        '/Type /Page',
        '/Parent 2 0 R',
        `/MediaBox [0 0 ${f(mediaW)} ${f(mediaH)}]`,
        `/BleedBox [${f(b0)} ${f(b0)} ${f(bx1)} ${f(by1)}]`,
        `/TrimBox [${f(tx0)} ${f(ty0)} ${f(tx1)} ${f(ty1)}]`,
        `/Resources << /Font << /F1 ${fontId} 0 R >> >>`,
        `/Contents ${contentId} 0 R`,
        '>>',
      ].join('\n'),
    );
    pageIds.push(pageId);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [ ${pageIds.map((id) => `${id} 0 R`).join(' ')} ] /Count ${pageIds.length} >>`;

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let out = header;

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefStart = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    out += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) {
    bytes[i] = out.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Generates the complete 6-page print-ready Welcome Pack PDF for a venue (§16.7.22):
 * 1) Window sticker (outside)   2) Window sticker (mirrored inside-glass)
 * 3) A6 counter card            4) A4 sheet of 8× A7 table cards
 * 5) Paper stamp card (85×55mm) 6) A4 "Zo werkt Primo" staff sheet
 */
export function generateWelcomePackPdf(spec: WelcomePackVenueSpec): Uint8Array {
  return assembleMultiPagePdf([
    buildWindowStickerPage(spec, false),
    buildWindowStickerPage(spec, true),
    buildCounterCardA6Page(spec),
    buildTableCardsA4SheetPage(spec),
    buildStampCardPage(spec),
    buildStaffGuideA4Page(spec),
  ]);
}

/**
 * Generates a single print-ready item PDF for owner self-printing (§16.7.22).
 */
export function generateSinglePrintItemPdf(
  spec: WelcomePackVenueSpec,
  item: WelcomePackSingleItem,
): Uint8Array {
  switch (item) {
    case 'raamsticker':
      return assembleMultiPagePdf([buildWindowStickerPage(spec, false)]);
    case 'tafelkaartjes':
      return assembleMultiPagePdf([buildTableCardsA4SheetPage(spec)]);
    case 'stempelkaart':
      return assembleMultiPagePdf([buildStampCardPage(spec)]);
    default:
      return assembleMultiPagePdf([buildCounterCardA6Page(spec)]);
  }
}

function csvCell(value: string | null | undefined): string {
  const s = value ?? '';
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Builds the print-shop CSV for Admin → Welkomstpakketten (§16.7.22).
 */
export function buildWelcomePackCsv(rows: ReadonlyArray<WelcomePackCsvRow>): string {
  const header = [
    'venue_name',
    'primo_code',
    'short_code',
    'url',
    'address',
    'postcode',
    'city',
    'skin_slug',
    'accent_hex',
    'accent_cmyk',
    'status',
    'delivery_method',
    'delivered_at',
  ].join(',');

  const lines = rows.map((r) => {
    const cmyk = hexToCmyk(r.accent_color || '#E07A5F');
    const cmykStr = `C${Math.round(cmyk[0] * 100)} M${Math.round(cmyk[1] * 100)} Y${Math.round(cmyk[2] * 100)} K${Math.round(cmyk[3] * 100)}`;
    return [
      r.venue_name,
      r.primo_code,
      formatPrimoShortCode(r.primo_code),
      buildVenueQrUrl(r.primo_code, 'pakket'),
      r.address,
      r.postcode,
      r.city,
      r.look_slug,
      r.accent_color,
      cmykStr,
      r.status,
      r.delivery_method ?? '',
      r.delivered_at ?? '',
    ]
      .map(csvCell)
      .join(',');
  });

  return [header, ...lines].join('\r\n');
}

export function triggerFileDownload(bytes: Uint8Array | string, mimeType: string, filename: string): void {
  let blob: Blob;
  if (typeof bytes === 'string') {
    blob = new Blob([bytes], { type: mimeType });
  } else {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    blob = new Blob([copy.buffer], { type: mimeType });
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
