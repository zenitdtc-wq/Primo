import { qrSvg } from '@/qr/generate';

/**
 * Bundled QR code generator (never CDN — DEPLOY.md §9, OPEN_CHECKS #31).
 * Delegates to the shared Phase 03b QR engine (`src/qr/generate.ts`):
 * EC level M, quiet zone 4 modules, dark #10142A on white.
 *
 * NOTE: jsQR is intentionally NOT statically imported here so it never enters
 * the first-page bundle (§16.7.19). Scanning loads jsQR lazily inside src/qr/Scanner.tsx.
 */
export function generateQrSvg(payload: string, size = 220): string {
  return qrSvg(payload, size);
}
