import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { VenueActionDrawer } from '@/components/VenueActionDrawer';
import { ALL_LOOKS, resolveLookCssVars } from '@/lib/looks';
import { contrastRatio, extractHexColors, normalizeHex, WCAG_AA_NORMAL } from '@/lib/contrast';
import nlMessages from '../../../i18n/nl.json';

function flattenMessages(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenMessages(v as Record<string, unknown>, key));
    } else {
      out[key] = String(v);
    }
  }
  return out;
}

const messages = flattenMessages(nlMessages as unknown as Record<string, unknown>);

describe('VenueActionDrawer sticky footer & Look AA contrast', () => {
  it('renders sticky footer when provided and omits it otherwise', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <IntlProvider locale="nl" messages={messages}>
        <VenueActionDrawer
          open
          title="Acties en nieuws"
          onClose={onClose}
          footer={
            <button type="submit" form="owner-post-form" data-testid="post-submit">
              Plaatsen
            </button>
          }
        >
          <p>Body content</p>
        </VenueActionDrawer>
      </IntlProvider>,
    );

    const drawer = screen.getByTestId('detail');
    expect(drawer.className).toContain('primo-drawer--has-footer');
    const footer = screen.getByTestId('detail-footer');
    expect(footer).toBeInTheDocument();
    expect(screen.getByTestId('post-submit')).toBeInTheDocument();

    rerender(
      <IntlProvider locale="nl" messages={messages}>
        <VenueActionDrawer open title="Agenda" onClose={onClose}>
          <p>No footer</p>
        </VenueActionDrawer>
      </IntlProvider>,
    );

    expect(screen.getByTestId('detail').className).not.toContain('primo-drawer--has-footer');
    expect(screen.queryByTestId('detail-footer')).not.toBeInTheDocument();
  });

  it('guarantees WCAG AA (>= 4.5:1) contrast in drawer head, footer, and primary CTA for every Look', () => {
    for (const look of ALL_LOOKS) {
      const vars = resolveLookCssVars(look);
      const isCartoon = look.slug === 'cartoon';
      const headBg = isCartoon ? '#FFFFFF' : normalizeHex(vars['--p-surface'] ?? '')!;
      const headText = isCartoon ? '#10142A' : normalizeHex(vars['--p-text'] ?? '')!;
      expect(headBg, `${look.slug} headBg`).toBeTruthy();
      expect(headText, `${look.slug} headText`).toBeTruthy();

      const headRatio = contrastRatio(headText, headBg);
      expect(
        headRatio,
        `Look "${look.slug}" drawer head/footer contrast (${headText} on ${headBg}) = ${headRatio}`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);

      const btnBgRaw = isCartoon ? '#FFCB21' : vars['--p-accent'] ?? '';
      const btnFg = isCartoon ? '#10142A' : normalizeHex(vars['--p-on-accent'] ?? '')!;
      const bgStops = extractHexColors(btnBgRaw);
      expect(bgStops.length, `${look.slug} button bg stops`).toBeGreaterThan(0);

      const minBtnRatio = Math.min(...bgStops.map((stop) => contrastRatio(btnFg, stop)));
      expect(
        minBtnRatio,
        `Look "${look.slug}" primary submit CTA contrast (${btnFg} on ${btnBgRaw}) = ${minBtnRatio}`,
      ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });
});
