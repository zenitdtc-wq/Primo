import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';

/**
 * Bundled QR code generator (never CDN — DEPLOY.md §9, OPEN_CHECKS #31).
 * Always black on white with a 4-module quiet zone (AGENTS.md hard rule).
 */
export function generateQrSvg(payload: string, cellSize = 6, marginModules = 4): string {
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  const marginPx = cellSize * Math.max(4, marginModules);
  const rawSvg = qr.createSvgTag({ cellSize, margin: marginPx, scalable: true });
  return rawSvg.replace('<svg ', '<svg role="img" style="background:#ffffff;color:#000000" ');
}

/**
 * Bundled QR code decoder (never CDN — DEPLOY.md §9, OPEN_CHECKS #31).
 */
export function decodeQrFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  const result = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
  return result?.data ?? null;
}
