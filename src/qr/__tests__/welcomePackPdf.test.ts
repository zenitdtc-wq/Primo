import { describe, expect, it } from 'vitest';
import {
  BLEED_PT,
  buildWelcomePackCsv,
  generateSinglePrintItemPdf,
  generateWelcomePackPdf,
  hexToCmyk,
  isSkinOutOfCmykGamut,
} from '@/qr/welcomePackPdf';

describe('Phase 03c — Welcome Pack print-ready CMYK PDF & CSV (§16.7.21, §16.7.22)', () => {
  it('generates a 6-page print-ready PDF with 3 mm bleed, crop marks, CMYK only, embedded Type3 font & 100% K vector QR', () => {
    const pdf = generateWelcomePackPdf({
      venueName: 'Café De Linde',
      primoCode: '7K4Q2M',
      skinSlug: 'bistro',
      accentHex: '#E07A5F',
      address: 'Grote Markt 1',
      postcode: '2300',
      city: 'Turnhout',
    });

    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 6');

    // Exact 3 mm bleed boxes & trim boxes present on every page
    expect(text).toContain('/MediaBox [');
    expect(text).toContain('/BleedBox [');
    expect(text).toContain('/TrimBox [');
    expect(Math.round(BLEED_PT * 100) / 100).toBe(8.5);

    // Registration crop marks (1 1 1 1 K) & CMYK-only color operators (zero RGB rg/RG!)
    expect(text).toContain('1 1 1 1 K');
    expect(text).toContain('0 0 0 1 k'); // 100% pure K black QR modules
    expect(text).toContain('0 0 0 0 k'); // Pure white quiet zone
    expect(text).not.toMatch(/\d\s+\d\s+\d\s+rg\b/);
    expect(text).not.toMatch(/\d\s+\d\s+\d\s+RG\b/);

    // Self-contained embedded Type 3 vector font (no external system font dependency)
    expect(text).toContain('/Subtype /Type3');
    expect(text).toContain('/CharProcs');

    // Mirrored inside-glass window sticker on Page 2
    expect(text).toContain('-1 0 0 1 ');
    expect(text).toContain('%%EOF');
  });

  it('generates matching single-item A6 counter card & A4 table cards PDFs using the same Primo-code', () => {
    const spec = {
      venueName: 'Salon Velours',
      primoCode: '9M8N7P',
      skinSlug: 'salon',
    };
    const counter = new TextDecoder('latin1').decode(generateSinglePrintItemPdf(spec, 'toonbankkaart'));
    const tables = new TextDecoder('latin1').decode(generateSinglePrintItemPdf(spec, 'tafelkaartjes'));

    expect(counter).toContain('/Count 1');
    expect(counter).toContain('/BleedBox [');
    expect(counter).toContain('0 0 0 1 k');

    expect(tables).toContain('/Count 1');
    expect(tables).toContain('/BleedBox [');
    expect(tables).toContain('0 0 0 1 k');
  });

  it('exports print-shop CSV with Primo-code URL, address, skin & CMYK values, and flags out-of-gamut neon colors', () => {
    const csv = buildWelcomePackCsv([
      {
        venue_name: 'Café De Linde',
        primo_code: '7K4Q2M',
        address: 'Grote Markt 1',
        postcode: '2300',
        city: 'Turnhout',
        look_slug: 'bistro',
        accent_color: '#E07A5F',
        status: 'todo',
        delivery_method: null,
        delivered_at: null,
      },
    ]);

    expect(csv).toContain('venue_name,primo_code,short_code,url');
    expect(csv).toContain('7K4Q2M,PR 7K4Q 2M,https://primoapp.org/q/7K4Q2M?via=pakket');
    expect(csv).toContain('Grote Markt 1,2300,Turnhout,bistro,#E07A5F');

    expect(hexToCmyk('#000000')).toEqual([0, 0, 0, 1]);
    expect(isSkinOutOfCmykGamut('#00FF66')).toBe(true);
    expect(isSkinOutOfCmykGamut('#E07A5F')).toBe(false);
  });
});
