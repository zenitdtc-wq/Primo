import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import {
  QR_DARK_HEX,
  QR_LIGHT_HEX,
  QR_MIN_SCREEN_PX,
  QR_QUIET_ZONE_MODULES,
  buildMemberQrUrl,
  buildOrderQrUrl,
  buildVenueQrUrl,
  formatPrimoShortCode,
  qrMatrix,
  qrSvg,
} from '@/qr/generate';
import { generateA6QrPdf } from '@/qr/printSheet';

function rasterizeQrForDecode(url: string, scale = 4) {
  const { moduleCount, modules } = qrMatrix(url);
  const quiet = QR_QUIET_ZONE_MODULES;
  const total = moduleCount + quiet * 2;
  const width = total * scale;
  const height = width;
  const rgba = new Uint8ClampedArray(width * height * 4);
  rgba.fill(255); // Pure white quiet zone

  for (let r = 0; r < moduleCount; r += 1) {
    for (let c = 0; c < moduleCount; c += 1) {
      if (!modules[r]![c]) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const px = (c + quiet) * scale + dx;
          const py = (r + quiet) * scale + dy;
          const idx = (py * width + px) * 4;
          rgba[idx] = 0x10;
          rgba[idx + 1] = 0x14;
          rgba[idx + 2] = 0x2a;
          rgba[idx + 3] = 255;
        }
      }
    }
  }
  return { rgba, width, height };
}

describe('Phase 03b — QR engine (generate.ts) & A6 print sheet (printSheet.ts)', () => {
  it('renders EC-M SVG with #10142A on #FFFFFF, 4-module quiet zone, and >= 170px size', () => {
    const url = buildVenueQrUrl('7K4Q2M', 'raam');
    expect(url).toBe('https://primoapp.org/q/7K4Q2M?via=raam');
    expect(formatPrimoShortCode('7K4Q2M')).toBe('PR 7K4Q 2M');

    const svg = qrSvg(url, 120); // below 170 -> clamped to 170px
    expect(svg).toContain(`width="${QR_MIN_SCREEN_PX}"`);
    expect(svg).toContain(`height="${QR_MIN_SCREEN_PX}"`);
    expect(svg).toContain(`fill="${QR_DARK_HEX}"`);
    expect(svg).toContain(`fill="${QR_LIGHT_HEX}"`);

    const { moduleCount } = qrMatrix(url);
    const expectedTotal = moduleCount + QR_QUIET_ZONE_MODULES * 2;
    expect(svg).toContain(`viewBox="0 0 ${expectedTotal} ${expectedTotal}"`);
  });

  it('round-trips generated order, member, and venue QR codes through jsQR decoder (stock camera compatibility)', () => {
    const urls = [
      buildOrderQrUrl('9f8e7d6c5b4a3210fedcba9876543210'),
      buildMemberQrUrl('a1b2c3d4e5f60718293a4b5c6d7e8f90'),
      buildVenueQrUrl('7K4Q2M', 'toog'),
    ];

    for (const url of urls) {
      const { rgba, width, height } = rasterizeQrForDecode(url, 4);
      const decoded = jsQR(rgba, width, height, { inversionAttempts: 'dontInvert' });
      expect(decoded?.data).toBe(url);
    }
  });

  it('generates a valid client-side A6 PDF with venue skin surround and pure black vector QR', () => {
    const pdfBytes = generateA6QrPdf({
      variant: 'counter_card',
      venueName: 'Café De Linde',
      skinSlug: 'bistro',
      url: 'https://primoapp.org/q/7K4Q2M?via=toog',
      shortCode: '7K4Q2M',
      heading: 'Ben je er? Scan mij',
      subtitle: 'Open onze pagina of check in via Primo.',
      scanHint: 'Scan met je camera of met de Primo-app',
    });

    const text = new TextDecoder('latin1').decode(pdfBytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 297.64 419.53]'); // Exact A6 portrait
    expect(text).toContain('0 0 0 rg'); // Plain 100% black QR modules
    expect(text).toContain('1 1 1 rg'); // Pure white quiet zone card
    expect(text).toContain('(PR 7K4Q 2M)');
    expect(text).toContain('%%EOF');
  });
});
