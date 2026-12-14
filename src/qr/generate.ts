import qrcode from 'qrcode-generator';

/**
 * Shared Primo QR engine (§16.7.19).
 * - Error correction M
 * - Quiet zone >= 4 modules
 * - Dark #10142A on pure #FFFFFF white regardless of venue skin (contrast > 15:1)
 * - Minimum display size 170 px on screen
 * - Never embeds personal data, items, or prices — only a clean URL / token.
 */

export const QR_DARK_HEX = '#10142A';
export const QR_LIGHT_HEX = '#FFFFFF';
export const QR_QUIET_ZONE_MODULES = 4;
export const QR_MIN_SCREEN_PX = 170;

export interface QrMatrix {
  moduleCount: number;
  modules: boolean[][];
}

/**
 * Computes the boolean QR module matrix using error-correction level M.
 */
export function qrMatrix(url: string): QrMatrix {
  const payload = url.trim();
  if (!payload) {
    throw new Error('QR payload must not be empty');
  }

  const qr = qrcode(0, 'M');
  qr.addData(payload, 'Byte');
  qr.make();

  const moduleCount = qr.getModuleCount();
  const modules: boolean[][] = [];
  for (let row = 0; row < moduleCount; row += 1) {
    const line: boolean[] = [];
    for (let col = 0; col < moduleCount; col += 1) {
      line.push(qr.isDark(row, col));
    }
    modules.push(line);
  }
  return { moduleCount, modules };
}

/**
 * Renders a crisp inline SVG with:
 * - Error correction M
 * - Quiet zone of 4 modules
 * - Dark #10142A modules on #FFFFFF background
 * - Minimum 170px screen size
 */
export function qrSvg(url: string, size = 220): string {
  const { moduleCount, modules } = qrMatrix(url);
  const quiet = QR_QUIET_ZONE_MODULES;
  const totalModules = moduleCount + quiet * 2;
  const pixelSize = Math.max(QR_MIN_SCREEN_PX, Math.round(size));

  const pathSegments: string[] = [];
  for (let r = 0; r < moduleCount; r += 1) {
    const row = modules[r]!;
    let c = 0;
    while (c < moduleCount) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < moduleCount && row[c]) {
        c += 1;
      }
      const runLen = c - start;
      pathSegments.push(`M${start + quiet},${r + quiet}h${runLen}v1h-${runLen}z`);
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" role="img" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${totalModules} ${totalModules}" shape-rendering="crispEdges" style="display:block;max-width:100%;height:auto;background:${QR_LIGHT_HEX}">`,
    `<rect width="${totalModules}" height="${totalModules}" fill="${QR_LIGHT_HEX}"/>`,
    `<path d="${pathSegments.join('')}" fill="${QR_DARK_HEX}"/>`,
    `</svg>`,
  ].join('');
}

/**
 * Formats a 6-char Primo-code as "PR 7K4Q 2M" (§16.7.22).
 */
export function formatPrimoShortCode(code: string): string {
  const clean = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const six = clean.startsWith('PR') && clean.length === 8 ? clean.slice(2) : clean;
  if (six.length === 6) {
    return `PR ${six.slice(0, 4)} ${six.slice(4, 6)}`;
  }
  return clean;
}

export function buildMemberQrUrl(token: string): string {
  return `https://primoapp.org/m/${encodeURIComponent(token.trim())}`;
}

export function buildOrderQrUrl(token: string): string {
  return `https://primoapp.org/c/${encodeURIComponent(token.trim())}`;
}

export function buildVenueQrUrl(code: string, via?: string): string {
  const clean = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const six = clean.startsWith('PR') && clean.length === 8 ? clean.slice(2) : clean;
  const base = `https://primoapp.org/q/${encodeURIComponent(six)}`;
  return via ? `${base}?via=${encodeURIComponent(via)}` : base;
}

/**
 * Builds a WhatsApp share fallback URL (`https://wa.me/?text=...`).
 */
export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Renders a crisp high-contrast QR (#10142A on #FFFFFF with 4-module quiet zone)
 * onto an HTMLCanvasElement for print-ready PNG download (raam / toog).
 */
export function renderQrToCanvas(
  canvas: HTMLCanvasElement,
  url: string,
  size = 1024,
): void {
  const { moduleCount, modules } = qrMatrix(url);
  const quiet = QR_QUIET_ZONE_MODULES;
  const totalModules = moduleCount + quiet * 2;
  const pixelSize = Math.max(QR_MIN_SCREEN_PX, Math.round(size));
  const cell = Math.max(1, Math.floor(pixelSize / totalModules));
  const renderedSize = cell * totalModules;
  const offset = Math.floor((pixelSize - renderedSize) / 2);

  canvas.width = pixelSize;
  canvas.height = pixelSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.fillStyle = QR_LIGHT_HEX;
  ctx.fillRect(0, 0, pixelSize, pixelSize);

  ctx.fillStyle = QR_DARK_HEX;
  for (let r = 0; r < moduleCount; r += 1) {
    const row = modules[r]!;
    for (let c = 0; c < moduleCount; c += 1) {
      if (row[c]) {
        ctx.fillRect(offset + (c + quiet) * cell, offset + (r + quiet) * cell, cell, cell);
      }
    }
  }
}

/**
 * Returns a PNG data URL of a crisp black-on-white QR code with quiet zone.
 */
export function qrPngDataUrl(url: string, size = 1024): string {
  const canvas = document.createElement('canvas');
  renderQrToCanvas(canvas, url, size);
  return canvas.toDataURL('image/png');
}
