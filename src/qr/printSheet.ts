import { formatPrimoShortCode, qrMatrix } from '@/qr/generate';

/**
 * Client-side A6 vector PDF generator for Primo QR sheets (§16.7.19, §16.7.22).
 *
 * - Page size: A6 portrait (105 × 148 mm = 297.64 × 419.53 pt)
 * - Venue skin surround (background tone, diagonal shard, protruding title ribbon & sticker)
 * - QR itself is ALWAYS pure 100% black (0 0 0 rg) vector rectangles on a pure white card
 *   with a >= 4-module white quiet zone so every phone camera decodes reliably.
 * - Zero external dependencies, runs 100% client-side.
 */

export type PrintSheetVariant = 'counter_card' | 'membership_poster';

export interface PrintSheetInput {
  variant: PrintSheetVariant;
  venueName: string;
  skinSlug: string;
  url: string;
  shortCode: string;
  heading: string;
  subtitle: string;
  scanHint: string;
}

interface SkinRgb {
  bg: [number, number, number];
  shard: [number, number, number];
  accent: [number, number, number];
}

const SKIN_PALETTES: Record<string, SkinRgb> = {
  bistro: { bg: [0.99, 0.72, 0.19], shard: [0.95, 0.52, 0.14], accent: [0.99, 0.91, 0.73] },
  markt: { bg: [0.22, 0.73, 0.49], shard: [0.14, 0.56, 0.36], accent: [0.85, 0.96, 0.9] },
  salon: { bg: [0.15, 0.73, 0.71], shard: [0.09, 0.55, 0.56], accent: [0.84, 0.96, 0.96] },
  werkplaats: { bg: [0.36, 0.43, 0.95], shard: [0.24, 0.29, 0.79], accent: [0.88, 0.9, 0.99] },
  garage: { bg: [0.93, 0.35, 0.25], shard: [0.74, 0.22, 0.16], accent: [0.99, 0.87, 0.84] },
  atelier: { bg: [0.88, 0.44, 0.67], shard: [0.69, 0.29, 0.52], accent: [0.98, 0.88, 0.93] },
  ceremonie: { bg: [0.76, 0.62, 0.39], shard: [0.58, 0.45, 0.26], accent: [0.96, 0.93, 0.86] },
  sereen: { bg: [0.52, 0.66, 0.72], shard: [0.36, 0.49, 0.56], accent: [0.9, 0.94, 0.96] },
};

const INK_RGB: [number, number, number] = [0.063, 0.078, 0.165]; // #10142A
const A6_W = 297.64; // 105 mm in pt
const A6_H = 419.53; // 148 mm in pt

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString();
}

function pdfEscape(raw: string): string {
  // Replace non-WinAnsi characters safely and escape PDF string delimiters
  const asciiSafe = raw
    .normalize('NFC')
    .replace(/[^\x20-\xFF]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  return `(${asciiSafe})`;
}

function rgbFill(c: [number, number, number]): string {
  return `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} rg`;
}

function rgbStroke(c: [number, number, number]): string {
  return `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} RG`;
}

function buildPdfBytes(contentStream: string): Uint8Array {
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(A6_W)} ${fmt(A6_H)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let body = header;

  for (const obj of objects) {
    offsets.push(body.length);
    body += obj;
  }

  const xrefOffset = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const full = body + xref + trailer;
  const bytes = new Uint8Array(full.length);
  for (let i = 0; i < full.length; i += 1) {
    bytes[i] = full.charCodeAt(i) & 0xff;
  }
  return bytes;
}

/**
 * Generates an A6 PDF as Uint8Array for either the venue's Primo-code counter card
 * or the membership poster.
 */
export function generateA6QrPdf(input: PrintSheetInput): Uint8Array {
  const palette = SKIN_PALETTES[input.skinSlug] ?? SKIN_PALETTES.bistro!;
  const { moduleCount, modules } = qrMatrix(input.url);
  const quiet = 4;
  const totalModules = moduleCount + quiet * 2;

  // White card holding the QR code (centered)
  const cardW = 216;
  const cardH = 248;
  const cardX = (A6_W - cardW) / 2;
  const cardY = 82;

  // QR area inside white card: 164pt (~58 mm > 2.5 cm spec minimum!) including 4-module quiet zone
  const qrBoxSize = 164;
  const qrX = (A6_W - qrBoxSize) / 2;
  const qrY = cardY + 62;
  const modPt = qrBoxSize / totalModules;

  const ops: string[] = [];

  // 1. Venue skin background
  ops.push(rgbFill(palette.bg));
  ops.push(`0 0 ${fmt(A6_W)} ${fmt(A6_H)} re f`);

  // 2. Diagonal shard accent (DESIGN_STANDARD skin surround)
  ops.push(rgbFill(palette.shard));
  ops.push(`0 0 m ${fmt(A6_W)} 0 l ${fmt(A6_W)} 150 l 0 240 l h f`);

  ops.push(rgbFill(palette.accent));
  ops.push(`0 ${fmt(A6_H - 72)} m ${fmt(A6_W)} ${fmt(A6_H - 36)} l ${fmt(A6_W)} ${fmt(A6_H)} l 0 ${fmt(A6_H)} l h f`);

  // 3. Venue title ribbon (protruding top pill)
  ops.push(rgbFill(INK_RGB));
  ops.push(`28 ${fmt(A6_H - 64)} ${fmt(A6_W - 56)} 34 re f`);
  ops.push('1 1 1 rg');
  ops.push(`BT /F2 15 Tf 42 ${fmt(A6_H - 52)} Td ${pdfEscape(input.venueName.slice(0, 32))} Tj ET`);

  // 4. Heading line
  ops.push(rgbFill(INK_RGB));
  ops.push(`BT /F2 14 Tf 34 ${fmt(A6_H - 92)} Td ${pdfEscape(input.heading.slice(0, 40))} Tj ET`);

  // 5. Crisp white QR card with dark outline + shadow
  ops.push(rgbFill(INK_RGB));
  ops.push(`${fmt(cardX + 4)} ${fmt(cardY - 4)} ${fmt(cardW)} ${fmt(cardH)} re f`);
  ops.push('1 1 1 rg');
  ops.push(`${fmt(cardX)} ${fmt(cardY)} ${fmt(cardW)} ${fmt(cardH)} re f`);
  ops.push(rgbStroke(INK_RGB));
  ops.push('2.2 w');
  ops.push(`${fmt(cardX)} ${fmt(cardY)} ${fmt(cardW)} ${fmt(cardH)} re S`);

  // 6. Pure white QR quiet-zone background + 100% pure black vector QR modules
  ops.push('1 1 1 rg');
  ops.push(`${fmt(qrX)} ${fmt(qrY)} ${fmt(qrBoxSize)} ${fmt(qrBoxSize)} re f`);

  ops.push('0 0 0 rg');
  for (let r = 0; r < moduleCount; r += 1) {
    const row = modules[r]!;
    for (let c = 0; c < moduleCount; c += 1) {
      if (!row[c]) continue;
      const x = qrX + (c + quiet) * modPt;
      // PDF y-axis grows upward, so row 0 is at the top of the QR box
      const y = qrY + qrBoxSize - (r + quiet + 1) * modPt;
      ops.push(`${fmt(x)} ${fmt(y)} ${fmt(modPt + 0.05)} ${fmt(modPt + 0.05)} re f`);
    }
  }

  // 7. Large short code + clean link directly under QR
  const displayCode =
    input.variant === 'counter_card' ? formatPrimoShortCode(input.shortCode) : input.shortCode;
  ops.push(rgbFill(INK_RGB));
  ops.push(`BT /F2 18 Tf ${fmt(cardX + 42)} ${fmt(cardY + 34)} Td ${pdfEscape(displayCode)} Tj ET`);
  ops.push(`BT /F1 9 Tf ${fmt(cardX + 26)} ${fmt(cardY + 16)} Td ${pdfEscape(input.url.replace(/^https?:\/\//, ''))} Tj ET`);

  // 8. Footer instructions band
  ops.push('1 1 1 rg');
  ops.push(`24 22 ${fmt(A6_W - 48)} 46 re f`);
  ops.push(rgbStroke(INK_RGB));
  ops.push('1.6 w');
  ops.push(`24 22 ${fmt(A6_W - 48)} 46 re S`);

  ops.push(rgbFill(INK_RGB));
  ops.push(`BT /F2 10 Tf 34 50 Td ${pdfEscape(input.scanHint.slice(0, 48))} Tj ET`);
  ops.push(`BT /F1 8.5 Tf 34 34 Td ${pdfEscape(input.subtitle.slice(0, 56))} Tj ET`);

  return buildPdfBytes(ops.join('\n'));
}

export function downloadA6QrPdf(input: PrintSheetInput, filename: string): void {
  const bytes = generateA6QrPdf(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
