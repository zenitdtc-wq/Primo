import type { DrawerMenuGroup } from '@/components/VenueActionDrawer';

export type OwnerActionId =
  | 'publish'
  | 'host'
  | 'practical'
  | 'pgPreview'
  | 'theme'
  | 'skin'
  | 'spot'
  | 'live'
  | 'promos'
  | 'kaart'
  | 'catalog'
  | 'print'
  | 'scan'
  | 'zaakqr'
  | 'agenda'
  | 'orders'
  | 'ochat'
  | 'bookset'
  | 'resources'
  | 'delivery'
  | 'staff'
  | 'details'
  | 'customers'
  | 'settings';

export type OwnerQuickTileIcon = 'mic' | 'bolt' | 'tag' | 'food' | 'users' | 'cog' | 'cal';

export interface OwnerQuickTileItem {
  id: OwnerActionId;
  labelId: string;
  icon: OwnerQuickTileIcon;
}

export interface OwnerMenuInput {
  businessType: string;
  hasSecondaryAppointment: boolean;
  isOwner: boolean;
  hasPrimoCode: boolean;
  isSober: boolean;
}

/**
 * Pure resolver for the owner PRIMO-menu matching public/demo/index.html OMENU groups:
 *   1. Mijn pagina  2. Uitstraling  3. Promotie  4. Organisatie  5. Overzicht
 *
 * Strictly includes ONLY features with real backing data/components in B1.
 * Unbuilt features (spot, live, portals, ochat, stats, huntEd, questEd, lastigO,
 * features, popups, sounds, reel prefs, bubble presets) are omitted until implemented.
 */
export function resolveOwnerMenuGroups(input: OwnerMenuInput): DrawerMenuGroup[] {
  const isHoreca = input.businessType === 'horeca';
  const isShop = input.businessType === 'shop';
  const isAppointment = input.businessType === 'appointment';
  const hasProducts = isHoreca || isShop;
  const hasBookings = !isShop || input.hasSecondaryAppointment;

  const myPageItems = [
    ...(input.isOwner
      ? [
          {
            id: 'publish',
            labelId: 'ownerApp.menuRow.publish',
            hintId: 'ownerApp.menuRow.publishHint',
          },
        ]
      : []),
    {
      id: 'host',
      labelId: 'ownerApp.menuRow.host',
      hintId: 'ownerApp.menuRow.hostHint',
    },
    {
      id: 'practical',
      labelId: 'ownerApp.menuRow.practical',
      hintId: 'ownerApp.menuRow.practicalHint',
    },
    {
      id: 'pgPreview',
      labelId: 'ownerApp.menuRow.pgPreview',
      hintId: 'ownerApp.menuRow.pgPreviewHint',
    },
  ];

  const appearanceItems = [
    {
      id: 'theme',
      labelId: 'ownerApp.menuRow.theme',
      hintId: 'ownerApp.menuRow.themeHint',
    },
    {
      id: 'skin',
      labelId: 'ownerApp.menuRow.skin',
      hintId: 'ownerApp.menuRow.skinHint',
    },
  ];

  const promotionItems = [
    ...(!input.isSober
      ? [
          {
            id: 'spot',
            labelId: 'ownerApp.menuRow.spot',
            hintId: 'ownerApp.menuRow.spotHint',
          },
          {
            id: 'live',
            labelId: 'ownerApp.menuRow.live',
            hintId: 'ownerApp.menuRow.liveHint',
          },
          {
            id: 'promos',
            labelId: 'ownerApp.menuRow.promos',
            hintId: 'ownerApp.menuRow.promosHint',
          },
        ]
      : []),
    ...(hasProducts
      ? [
          {
            id: 'kaart',
            labelId: isShop ? 'ownerApp.menuRow.shopCatalog' : 'ownerApp.menuRow.kaart',
            hintId: 'ownerApp.menuRow.kaartHint',
          },
        ]
      : []),
    ...(isAppointment || input.hasSecondaryAppointment
      ? [
          {
            id: 'catalog',
            labelId: 'ownerApp.menuRow.services',
            hintId: 'ownerApp.menuRow.servicesHint',
          },
        ]
      : []),
    ...(input.hasPrimoCode
      ? [
          {
            id: 'print',
            labelId: 'ownerApp.menuRow.print',
            hintId: 'ownerApp.menuRow.printHint',
          },
        ]
      : []),
  ];

  const organizationItems = [
    {
      id: 'scan',
      labelId: 'ownerApp.menuRow.scan',
      hintId: 'ownerApp.menuRow.scanHint',
    },
    ...(input.hasPrimoCode
      ? [
          {
            id: 'zaakqr',
            labelId: 'ownerApp.menuRow.zaakqr',
            hintId: 'ownerApp.menuRow.zaakqrHint',
          },
        ]
      : []),
    ...(hasBookings
      ? [
          {
            id: 'agenda',
            labelId: 'ownerApp.menuRow.agenda',
            hintId: 'ownerApp.menuRow.agendaHint',
          },
        ]
      : []),
    ...(hasProducts
      ? [
          {
            id: 'orders',
            labelId: 'ownerApp.menuRow.orders',
            hintId: 'ownerApp.menuRow.ordersHint',
          },
        ]
      : []),
    {
      id: 'ochat',
      labelId: 'ownerApp.menuRow.ochat',
      hintId: 'ownerApp.menuRow.ochatHint',
    },
    {
      id: 'bookset',
      labelId: 'ownerApp.menuRow.bookset',
      hintId: 'ownerApp.menuRow.booksetHint',
    },
    {
      id: 'resources',
      labelId: isHoreca ? 'horeca.tablePlanTitle' : 'studio.resources',
      hintId: 'ownerApp.menuRow.resourcesHint',
    },
    ...(isShop
      ? [
          {
            id: 'delivery',
            labelId: 'shop.deliverySettingsTitle',
            hintId: 'ownerApp.menuRow.deliveryHint',
          },
        ]
      : []),
    ...(input.isOwner
      ? [
          {
            id: 'staff',
            labelId: 'ownerApp.menuRow.staff',
            hintId: 'ownerApp.menuRow.staffHint',
          },
        ]
      : []),
  ];

  const overviewItems = [
    {
      id: 'details',
      labelId: 'ownerApp.menuRow.details',
      hintId: 'ownerApp.menuRow.detailsHint',
    },
    ...(input.isOwner
      ? [
          {
            id: 'customers',
            labelId: 'customerCard.title',
            hintId: 'ownerApp.menuRow.customersHint',
          },
        ]
      : []),
    {
      id: 'settings',
      labelId: 'ownerApp.menuRow.settings',
      hintId: 'ownerApp.menuRow.settingsHint',
    },
  ];

  const groups: DrawerMenuGroup[] = [
    { id: 'myPage', labelId: 'ownerApp.menuGroup.myPage', items: myPageItems },
    { id: 'appearance', labelId: 'ownerApp.menuGroup.appearance', items: appearanceItems },
    ...(promotionItems.length > 0
      ? [{ id: 'promotion', labelId: 'ownerApp.menuGroup.promotion', items: promotionItems }]
      : []),
    { id: 'organization', labelId: 'ownerApp.menuGroup.organization', items: organizationItems },
    { id: 'overview', labelId: 'ownerApp.menuGroup.overview', items: overviewItems },
  ];

  return groups;
}

/**
 * Resolves the backed quick action tiles for the bottom of ownerHome() (2-column grid).
 * Includes Spotlight & Live moment (P07e-lite) for non-sober venues; omits unbuilt Portaal.
 */
export function resolveOwnerQuickTiles(input: OwnerMenuInput): OwnerQuickTileItem[] {
  const isHoreca = input.businessType === 'horeca';
  const isShop = input.businessType === 'shop';
  const tiles: OwnerQuickTileItem[] = [];

  if (!input.isSober) {
    tiles.push({
      id: 'spot',
      labelId: 'ownerApp.quickSpot',
      icon: 'mic',
    });
    tiles.push({
      id: 'live',
      labelId: 'ownerApp.quickLive',
      icon: 'bolt',
    });
    tiles.push({
      id: 'promos',
      labelId: 'ownerApp.quickPromos',
      icon: 'tag',
    });
  }

  if (isHoreca || isShop) {
    tiles.push({
      id: 'kaart',
      labelId: isShop ? 'ownerApp.quickCatalog' : 'ownerApp.quickMenu',
      icon: 'food',
    });
  } else {
    tiles.push({
      id: 'catalog',
      labelId: 'studio.services',
      icon: 'cal',
    });
  }

  tiles.push({
    id: 'pgPreview',
    labelId: 'ownerApp.quickPreview',
    icon: 'users',
  });

  tiles.push({
    id: 'settings',
    labelId: 'ownerApp.quickStudio',
    icon: 'cog',
  });

  return tiles;
}
