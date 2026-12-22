import { isTakeawayFirstHoreca, type VenueBookingSettings } from '@/lib/bookingCore';
import type { ShopSettings } from '@/lib/shopCore';
import type { CategoryTone } from '@/lib/categories';

export type HubDrawerAction =
  | 'book'
  | 'order'
  | 'hold'
  | 'mybook'
  | 'stamps'
  | 'chat'
  | 'inbox'
  | 'hours'
  | 'mycode'
  | 'follow'
  | 'studio';

export interface HubMenuGroup {
  id: 'do' | 'forYou' | 'info';
  labelId: string;
  items: Array<{
    id: string;
    labelId: string;
    hintId?: string;
    action: HubDrawerAction;
  }>;
}

export interface HubSectionsConfig {
  isSober: boolean;
  isHoreca: boolean;
  isShop: boolean;
  isAppointment: boolean;
  isTakeawayFirst: boolean;
  canBook: boolean;
  canOrder: boolean;
  canHold: boolean;
  showCrowdGauge: boolean;
  showStampCard: boolean;
  showReel: boolean;
  showSecondaryCta: boolean;
  primaryAction: 'book' | 'order' | 'hours';
  secondaryAction: 'book' | 'order' | 'hold' | 'mybook' | 'hours' | null;
  menuGroups: HubMenuGroup[];
}

export interface HubSectionsInput {
  businessType: string;
  categorySlug?: string | null;
  tone: CategoryTone;
  showPrimeurs: boolean;
  bookingSettings: VenueBookingSettings;
  shopSettings: ShopSettings;
  hasSecondaryAppointment: boolean;
  hasLoyaltyProgram: boolean;
  hasProducts: boolean;
  hasServices: boolean;
  hasOpeningHours: boolean;
  canOpenStudio: boolean;
}

/**
 * Central sector visibility resolver for /v/:slug (P07b #8 + P07c #5).
 * Primary & secondary CTAs follow sector + enabled venue capabilities:
 *  - Takeaway-first horeca (broodjeszaak, snackbar-frituur, pizzeria, ijssalon):
 *    "Bestel & haal af" first; table reservation ONLY if explicitly enabled.
 *  - Café / bar / restaurant: table reservation first when enabled, else ordering.
 *  - Shop (bakker, kaas & wijn, winkel): ordering first, hold/appointment secondary.
 *  - Appointment (kapper, barbier, wellness): appointment booking first.
 */
export function resolveHubSections(input: HubSectionsInput): HubSectionsConfig {
  const isSober = input.tone === 'sober';
  const isHoreca = input.businessType === 'horeca';
  const isShop = input.businessType === 'shop';
  const isAppointment = input.businessType === 'appointment';
  const isMobileOrQuote = input.businessType === 'mobile' || input.businessType === 'quote';
  const isTakeawayFirst = isHoreca && isTakeawayFirstHoreca(input.categorySlug);

  const canBook =
    !isSober &&
    (isHoreca
      ? Boolean(input.bookingSettings.table_reservations_enabled)
      : !isShop || input.hasSecondaryAppointment);

  const canOrder =
    !isSober &&
    ((isHoreca &&
      (input.bookingSettings.live_menu_enabled ||
        input.bookingSettings.order_collect_enabled ||
        input.hasProducts)) ||
      (isShop &&
        (input.shopSettings.pickup_enabled ||
          input.shopSettings.delivery_enabled ||
          input.hasProducts)));
  const canHold = !isSober && isShop && input.shopSettings.hold_enabled;

  // Match public/demo/index.html: crowd gauge shown on physical venues (horeca/shop/appointment/capacity),
  // hidden on sober, mobile, and quote venues.
  const showCrowdGauge = !isSober && !isMobileOrQuote;
  const showStampCard = !isSober && input.showPrimeurs && input.hasLoyaltyProgram;
  const showReel = !isSober && input.showPrimeurs;

  const primaryAction: 'book' | 'order' | 'hours' = isSober
    ? 'hours'
    : isShop
      ? 'order'
      : isTakeawayFirst
        ? canOrder
          ? 'order'
          : canBook
            ? 'book'
            : 'hours'
        : isHoreca
          ? canBook
            ? 'book'
            : canOrder
              ? 'order'
              : 'hours'
          : 'book';

  const secondaryAction: 'book' | 'order' | 'hold' | 'mybook' | 'hours' | null = isSober
    ? 'hours'
    : isShop
      ? canHold
        ? 'hold'
        : input.hasSecondaryAppointment
          ? 'mybook'
          : null
      : isHoreca
        ? primaryAction === 'order'
          ? canBook
            ? 'book'
            : null
          : primaryAction === 'book'
            ? canOrder
              ? 'order'
              : null
            : null
        : isAppointment && input.hasServices
          ? 'mybook'
          : canBook
            ? 'mybook'
            : null;

  const doItems: HubMenuGroup['items'] = [];
  if (canBook) {
    doItems.push({
      id: 'book',
      labelId:
        isAppointment || isShop ? 'mvp.bookingKindAppointment' : 'mvp.bookingKindTable',
      hintId: 'hub.menuHintBook',
      action: 'book',
    });
    doItems.push({
      id: 'mybook',
      labelId: 'booking.mine',
      hintId: 'hub.menuHintMyBook',
      action: 'mybook',
    });
  }
  if (canOrder) {
    doItems.push({
      id: 'order',
      labelId: isShop ? 'cta.shopOrder' : 'horeca.orderCollectTitle',
      hintId: isShop ? 'hub.menuHintShopOrder' : 'hub.menuHintHorecaOrder',
      action: 'order',
    });
  }
  if (canHold) {
    doItems.push({
      id: 'hold',
      labelId: 'shop.holdAction',
      hintId: 'hub.menuHintHold',
      action: 'hold',
    });
  }
  if (!isSober) {
    doItems.push({
      id: 'mycode',
      labelId: 'qr.myCode.title',
      hintId: 'hub.menuHintMyCode',
      action: 'mycode',
    });
  }

  const forYouItems: HubMenuGroup['items'] = [];
  if (showStampCard) {
    forYouItems.push({
      id: 'stamps',
      labelId: 'hub.stampCard',
      hintId: 'hub.menuHintStamps',
      action: 'stamps',
    });
  }
  forYouItems.push({
    id: 'follow',
    labelId: 'hub.follow',
    hintId: 'hub.menuHintFollow',
    action: 'follow',
  });

  const infoItems: HubMenuGroup['items'] = [
    {
      id: 'chat',
      labelId: 'chat.sendMessage',
      hintId: 'chat.menuHint',
      action: 'chat',
    },
    {
      id: 'hours',
      labelId: 'hub.practical',
      hintId: 'hub.menuHintHours',
      action: 'hours',
    },
    {
      id: 'inbox',
      labelId: 'hub.notifications',
      hintId: 'hub.menuHintInbox',
      action: 'inbox',
    },
  ];
  if (input.canOpenStudio) {
    infoItems.push({
      id: 'studio',
      labelId: 'mvp.openStudio',
      action: 'studio',
    });
  }

  const menuGroups: HubMenuGroup[] = [
    ...(doItems.length > 0
      ? [{ id: 'do' as const, labelId: 'hub.menuSectionDo', items: doItems }]
      : []),
    ...(forYouItems.length > 0
      ? [{ id: 'forYou' as const, labelId: 'hub.menuSectionForYou', items: forYouItems }]
      : []),
    { id: 'info' as const, labelId: 'hub.menuSectionInfo', items: infoItems },
  ];

  return {
    isSober,
    isHoreca,
    isShop,
    isAppointment,
    isTakeawayFirst,
    canBook,
    canOrder,
    canHold,
    showCrowdGauge,
    showStampCard,
    showReel,
    showSecondaryCta: secondaryAction !== null,
    primaryAction,
    secondaryAction,
    menuGroups,
  };
}
