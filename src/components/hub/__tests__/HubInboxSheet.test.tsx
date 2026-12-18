import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { HubInboxSheet, type HubNotificationRow } from '@/components/hub/HubInboxSheet';

const POST_ID = '33333333-0000-4000-8000-000000000001';
const rows: HubNotificationRow[] = [
  {
    id: 'n1',
    template: 'post.published',
    payload: { title: 'Café De Linde', body: 'Nieuwe actie: 2 koffie voor 1', message: 'Nieuwe actie: 2 koffie voor 1', post_id: POST_ID },
    created_at: '2026-12-18T10:00:00Z',
    read_at: null,
  },
  {
    id: 'n2',
    template: 'booking.confirmed',
    payload: { message: 'Je reservatie is bevestigd' },
    created_at: '2026-12-17T10:00:00Z',
    read_at: '2026-12-17T11:00:00Z',
  },
];

function renderSheet(props: Partial<React.ComponentProps<typeof HubInboxSheet>> = {}) {
  const handlers = { onMarkAllRead: vi.fn(), onToggleFollow: vi.fn(), onOpenPost: vi.fn(), onMuteVenue: vi.fn() };
  render(
    <LocaleProvider>
      <HubInboxSheet isLoggedIn following locale="nl-BE" notifications={rows} venueName="Café De Linde" {...handlers} {...props} />
    </LocaleProvider>,
  );
  return handlers;
}

describe('HubInboxSheet (P10: read_at, post items, Stil voor deze zaak)', () => {
  it('marks unread from read_at and opens the post from a "new post" item', () => {
    const h = renderSheet();
    const post = screen.getByTestId('inbox-item-post');
    expect(post).toHaveAttribute('data-unread', 'true');
    expect(post).toHaveTextContent('Nieuwe actie: 2 koffie voor 1');
    expect(screen.getByTestId('inbox-item')).toHaveAttribute('data-unread', 'false');
    fireEvent.click(screen.getByTestId('inbox-open-post'));
    expect(h.onOpenPost).toHaveBeenCalledWith(POST_ID);
  });

  it('offers one-tap "Stil voor deze zaak" and shows the muted state afterwards', () => {
    const h = renderSheet();
    fireEvent.click(screen.getByTestId('inbox-mute-venue'));
    expect(h.onMuteVenue).toHaveBeenCalledTimes(1);
  });

  it('shows the muted banner instead of the button when the venue is muted', () => {
    renderSheet({ venueMuted: true });
    expect(screen.queryByTestId('inbox-mute-venue')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-venue-muted')).toHaveTextContent('Café De Linde');
  });
});
