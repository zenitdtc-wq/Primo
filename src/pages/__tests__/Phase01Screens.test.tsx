import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';

function wrap(ui: React.ReactNode, locale: 'nl-BE' | 'en' = 'nl-BE') {
  return (
    <LocaleProvider initialLocale={locale}>
      <MemoryRouter>{ui}</MemoryRouter>
    </LocaleProvider>
  );
}

describe('Phase 01 Screens', () => {
  it('LandingPage contains zero Turnhout copy and labels demo venues as Voorbeeld', () => {
    const { container } = render(wrap(<LandingPage />));
    expect(container.textContent).not.toMatch(/turnhout/i);
    expect(screen.getByText('Voorbeeld')).toBeInTheDocument();
    expect(screen.getByText('Jouw zaak, jouw eigen app.')).toBeInTheDocument();
  });

  it('LoginPage renders pigeon video background, pauses under reduced motion, and toggles 6-digit code form', () => {
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });

    const { container } = render(wrap(<LoginPage />));
    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe('/media/login_slow.mp4');
    expect(video?.getAttribute('poster')).toBe('/media/login_poster.jpg');
    expect(pauseSpy).toHaveBeenCalled();

    expect(screen.getByLabelText('Een product van OnePigeon')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ik heb al een code' }));
    expect(screen.getByLabelText('Code van 6 cijfers')).toBeInTheDocument();
    pauseSpy.mockRestore();
  });
});
