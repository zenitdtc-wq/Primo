import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { MemoryRouter } from 'react-router-dom';
import { flattenMessages } from '@/i18n/messages';
import nlMessages from '../../../i18n/nl.json';
import { CustomerChatSheet } from '@/components/chat/CustomerChatSheet';
import { OwnerChatInboxPanel } from '@/components/chat/OwnerChatInboxPanel';
import { OwnerChatSettingsPanel } from '@/components/chat/OwnerChatSettingsPanel';
import { VenueAboutTab } from '@/components/hub/VenueAboutTab';
import { LookProvider } from '@/components/looks/LookProvider';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { DEFAULT_CHAT_SETTINGS, normalizeChatPublicInfo } from '@/lib/chat';

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    })),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  },
}));

const messages = flattenMessages(nlMessages);

function wrap(node: React.ReactNode) {
  return (
    <MemoryRouter>
      <LocaleProvider>
        <IntlProvider locale="nl-BE" messages={messages}>
          <LookProvider lookSlug="cartoon">{node}</LookProvider>
        </IntlProvider>
      </LocaleProvider>
    </MemoryRouter>
  );
}

describe('P15 Chat v1 UI components', () => {
  it('shows "geen chat" notice when chat mode is off (W23 contract)', () => {
    render(
      wrap(
        <CustomerChatSheet
          venueId="v1"
          venueName="Café De Kroon"
          venueSlug="de-kroon"
          phone="014 00 00 00"
          whatsapp={null}
          address="Grote Markt 12, Turnhout"
          showAddress
          todayStatusLabel="Open tot 23:00"
          weeklyHours={[]}
          canBook
          canOrder
          locale="nl-BE"
          chatInfo={normalizeChatPublicInfo({ mode: 'off' })}
          userId="u1"
          profileDisplayName="Lotte"
          chatDisplayName="Lotte"
          following={false}
          myBookings={[]}
          myOrders={[]}
          onRequireLogin={vi.fn()}
          onDisplayNameSaved={vi.fn()}
          onFollowVenue={vi.fn(async () => undefined)}
        />,
      ),
    );
    expect(screen.getByTestId('chat-off-panel').textContent).toMatch(/geen chat/i);
  });

  it('requires login for guests and asks "Hoe mag de zaak je noemen?" on first chat use', () => {
    const { rerender } = render(
      wrap(
        <CustomerChatSheet
          venueId="v1"
          venueName="Café De Kroon"
          venueSlug="de-kroon"
          phone={null}
          whatsapp={null}
          address=""
          showAddress={false}
          todayStatusLabel="Open"
          weeklyHours={[]}
          canBook
          canOrder={false}
          locale="nl-BE"
          chatInfo={normalizeChatPublicInfo({ mode: 'open' })}
          userId={null}
          profileDisplayName=""
          chatDisplayName={null}
          following={false}
          myBookings={[]}
          myOrders={[]}
          onRequireLogin={vi.fn()}
          onDisplayNameSaved={vi.fn()}
          onFollowVenue={vi.fn(async () => undefined)}
        />,
      ),
    );
    expect(screen.getByTestId('chat-login-required')).toBeTruthy();

    rerender(
      wrap(
        <CustomerChatSheet
          venueId="v1"
          venueName="Café De Kroon"
          venueSlug="de-kroon"
          phone={null}
          whatsapp={null}
          address=""
          showAddress={false}
          todayStatusLabel="Open"
          weeklyHours={[]}
          canBook
          canOrder={false}
          locale="nl-BE"
          chatInfo={normalizeChatPublicInfo({ mode: 'open' })}
          userId="u1"
          profileDisplayName=""
          chatDisplayName={null}
          following={false}
          myBookings={[]}
          myOrders={[]}
          onRequireLogin={vi.fn()}
          onDisplayNameSaved={vi.fn()}
          onFollowVenue={vi.fn(async () => undefined)}
        />,
      ),
    );
    expect(screen.getByTestId('chat-display-name-prompt').textContent).toContain(
      'Hoe mag de zaak je noemen?',
    );
  });

  it('shows FAQ-first, sticky composer, PII warning, and hides response badge below 10 chats', () => {
    render(
      wrap(
        <CustomerChatSheet
          venueId="v1"
          venueName="Café De Kroon"
          venueSlug="de-kroon"
          phone="014 00 00 00"
          whatsapp={null}
          address="Grote Markt 12"
          showAddress
          todayStatusLabel="Open tot 23:00"
          weeklyHours={[]}
          canBook
          canOrder={false}
          locale="nl-BE"
          chatInfo={normalizeChatPublicInfo({
            mode: 'open',
            response_badge: { sample_count: 8, median_minutes: 30 },
          })}
          userId="u1"
          profileDisplayName="Lotte"
          chatDisplayName="Lotte"
          following={false}
          myBookings={[]}
          myOrders={[]}
          onRequireLogin={vi.fn()}
          onDisplayNameSaved={vi.fn()}
          onFollowVenue={vi.fn(async () => undefined)}
        />,
      ),
    );
    expect(screen.getByTestId('chat-faq-first')).toBeTruthy();
    expect(screen.queryByTestId('chat-response-badge')).toBeNull();
    const input = screen.getByTestId('chat-input');
    fireEvent.change(input, { target: { value: 'Bel mij op 0470 12 34 56' } });
    expect(screen.getByTestId('chat-pii-warning')).toBeTruthy();
  });

  it('wires P07g VenueAboutTab onAskVenue button with the typed search query', () => {
    const onAskVenue = vi.fn();
    render(
      wrap(
        <VenueAboutTab
          venueName="Café De Kroon"
          categoryLabel="Café"
          tagline="Welkom"
          address="Grote Markt 12"
          city="Turnhout"
          showAddress
          phone="014 00 00 00"
          whatsapp={null}
          todayStatusLabel="Open"
          weeklyHours={[]}
          offeringRows={[{ id: '1', name: 'Tripel Karmeliet' }]}
          onAskVenue={onAskVenue}
        />,
      ),
    );
    fireEvent.change(screen.getByTestId('about-offering-search'), {
      target: { value: 'glutenvrij bier' },
    });
    fireEvent.click(screen.getByTestId('about-ask-venue-btn'));
    expect(onAskVenue).toHaveBeenCalledWith('glutenvrij bier');
  });

  it('enforces viewer read-only UI and owner-only mode controls in owner chat panels', () => {
    render(
      wrap(
        <>
          <OwnerChatInboxPanel
            venueId="v1"
            venueName="Café De Kroon"
            role="viewer"
            locale="nl-BE"
            staffList={[]}
            chatSettings={DEFAULT_CHAT_SETTINGS}
          />
          <OwnerChatSettingsPanel
            venueId="v1"
            initialSettings={DEFAULT_CHAT_SETTINGS}
            isOwner={false}
            canEditQuickReplies
          />
        </>,
      ),
    );
    expect(screen.getByTestId('owner-chat-readonly-banner')).toBeTruthy();
    expect(screen.queryByTestId('owner-chat-new-btn')).toBeNull();
    expect((screen.getByTestId('chat-mode-off') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('chat-quick-reply-input')).toBeTruthy();
  });
});
