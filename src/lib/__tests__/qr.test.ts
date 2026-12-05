import { describe, expect, it } from 'vitest';
import { generateQrSvg } from '@/lib/qr';

describe('Bundled QR generator (DEPLOY.md §9, AGENTS.md)', () => {
  it('renders a black-on-white SVG QR code locally without external CDN calls', () => {
    const svg = generateQrSvg('https://primoapp.org/q/DEMO01');
    expect(svg).toContain('<svg');
    expect(svg).toContain('fill="#FFFFFF"');
    expect(svg).toContain('fill="#10142A"');
    expect(svg).toContain('<path');
  });
});
