import { STANDARD_LOOKS, getLookBySlug } from '@/lib/looks';
import type { HubInfoPart, HubListRow, HubPrimeurSummary } from '@/components/looks/LookHubRenderer';

export interface LookReferenceSampleFixture {
  lookSlug: string;
  name: string;
  categoryLabel: string;
  tagline: string;
  ctaPrimary: string;
  ctaSecondary: string;
  primeur: HubPrimeurSummary | null;
  listTitle: string;
  listRows: HubListRow[];
  infoParts: HubInfoPart[];
}

const REFERENCE_DETAILS: Readonly<
  Record<
    string,
    {
      primeur: HubPrimeurSummary | null;
      listTitle: string;
      listRows: HubListRow[];
      infoParts: HubInfoPart[];
    }
  >
> = {
  bistro: {
    primeur: {
      kicker: 'Primeur',
      title: 'Wintercocktail: Speculoos Sour',
      meta: '28 van 40 willen proeven · nog 4 dagen',
      progressPct: 70,
      ctaLabel: 'Dit wil ik proeven',
    },
    listTitle: 'Vandaag op de kaart',
    listRows: [
      { id: 'b1', name: 'Croque De Linde', subtitle: 'met huisgemaakte ham', price: '€ 13,50' },
      { id: 'b2', name: 'Soep van de dag', subtitle: 'met brood', price: '€ 6,50' },
      { id: 'b3', name: 'Kaaskroketten', subtitle: '2 stuks, slaatje', price: '€ 14,00' },
    ],
    infoParts: [
      { label: 'Open', value: 'di–zo · 9u–22u' },
      { label: 'Stempelkaart', value: '3 van 10' },
    ],
  },
  markt: {
    primeur: {
      kicker: 'Vooraf aanvragen',
      title: 'Kerstbrood met amandelspijs',
      meta: '64 aangevraagd · afhalen vanaf 23 dec',
      progressPct: 80,
      ctaLabel: 'Vraag aan',
    },
    listTitle: 'Uit de oven',
    listRows: [
      { id: 'm1', name: 'Desembrood', subtitle: '800 g, volkoren', price: '€ 4,20' },
      { id: 'm2', name: 'Croissants', subtitle: 'per 4', price: '€ 5,60' },
      { id: 'm3', name: 'Rijsttaart', subtitle: 'groot, 8 pers.', price: '€ 16,00' },
    ],
    infoParts: [
      { label: 'Afhalen', value: 'di–za · 6u30–18u' },
      { label: 'Bestellen', value: 'voor 16u, morgen klaar' },
    ],
  },
  salon: {
    primeur: {
      kicker: 'Nieuw',
      title: 'Winterritueel: scrub & warme stenen',
      meta: '19 geïnteresseerd · vanaf januari',
      progressPct: 55,
      ctaLabel: 'Hou me op de hoogte',
    },
    listTitle: 'Behandelingen',
    listRows: [
      { id: 's1', name: 'Gelnagels', subtitle: '60 min', price: '€ 45' },
      { id: 's2', name: 'Gelaatsverzorging', subtitle: '75 min', price: '€ 70' },
      { id: 's3', name: 'Wimperlift', subtitle: '45 min', price: '€ 55' },
    ],
    infoParts: [
      { label: 'Eerstvolgend vrij', value: 'morgen 14u30' },
      { label: 'Stempelkaart', value: '5 van 8' },
    ],
  },
  werkplaats: {
    primeur: {
      kicker: 'Werkwijze',
      title: "Stuur 3 foto's, krijg binnen 48u een prijs",
      meta: 'Offerte gratis · geldig 30 dagen',
      progressPct: null,
      ctaLabel: 'Start je aanvraag',
    },
    listTitle: 'Wat we doen',
    listRows: [
      { id: 'w1', name: 'Keuring & AREI', subtitle: 'woning en verkoop', price: 'vanaf € 150' },
      { id: 'w2', name: 'Laadpaal plaatsen', subtitle: 'incl. keuring', price: 'op offerte' },
      { id: 'w3', name: 'Renovatie', subtitle: 'volledige installatie', price: 'op offerte' },
    ],
    infoParts: [
      { label: 'Werkgebied', value: 'Kempen + 25 km' },
      { label: 'Gemiddeld', value: 'offerte in 2 dagen' },
    ],
  },
  garage: {
    primeur: {
      kicker: 'Primeur',
      title: 'Keramische coating, 5 jaar bescherming',
      meta: '12 van 15 aanvragen · start februari',
      progressPct: 80,
      ctaLabel: 'Ik wil dit',
    },
    listTitle: 'Pakketten',
    listRows: [
      { id: 'g1', name: 'Basis', subtitle: 'buiten + velgen', price: '€ 35' },
      { id: 'g2', name: 'Premium', subtitle: 'binnen & buiten', price: '€ 89' },
      { id: 'g3', name: 'Showroom', subtitle: 'volledige detailing', price: '€ 249' },
    ],
    infoParts: [
      { label: 'Vandaag vrij', value: '3 slots' },
      { label: 'Wasbeurtenkaart', value: '4 van 10' },
    ],
  },
  atelier: {
    primeur: {
      kicker: 'Primeur',
      title: 'First flush Darjeeling 2027',
      meta: '31 aanvragen · beperkte oogst, max. 50',
      progressPct: 62,
      ctaLabel: 'Reserveer 50 g',
    },
    listTitle: 'Proeverijen',
    listRows: [
      { id: 'a1', name: 'Groene thee uit Japan', subtitle: 'vr 17 jan · 19u', price: '8 plaatsen' },
      { id: 'a2', name: 'Oolong & chocolade', subtitle: 'za 25 jan · 15u', price: '5 plaatsen' },
      { id: 'a3', name: 'Kennismaking', subtitle: 'elke 1e zondag', price: 'gratis' },
    ],
    infoParts: [
      { label: 'Winkel', value: 'wo–za · 10u–18u' },
      { label: 'Partner', value: 'Chocolaterie Noor' },
    ],
  },
  ceremonie: {
    primeur: {
      kicker: 'Trouwpakket met partners',
      title: 'Jurk · boeket · haar & make-up · fotograaf',
      meta: 'Samen met Bloemen Sofie, Studio Lume en Foto Jens',
      progressPct: null,
      ctaLabel: 'Bekijk het pakket',
    },
    listTitle: 'Afspraken',
    listRows: [
      { id: 'c1', name: 'Eerste pasbeurt', subtitle: '90 min, met begeleiding', price: 'gratis' },
      { id: 'c2', name: 'Maatwerk & retouches', subtitle: 'na keuze jurk', price: 'op maat' },
      { id: 'c3', name: 'Accessoires', subtitle: 'sluier, schoenen', price: 'vanaf € 60' },
    ],
    infoParts: [
      { label: 'Enkel op afspraak', value: 'di–za' },
      { label: 'Moment', value: 'Trouwen' },
    ],
  },
  sereen: {
    primeur: null,
    listTitle: 'Hoe wij u helpen',
    listRows: [
      { id: 'se1', name: 'Eerste gesprek', subtitle: 'bij u thuis of bij ons' },
      { id: 'se2', name: 'Afscheid op maat', subtitle: 'ceremonie, muziek, bloemen' },
      { id: 'se3', name: 'Koffietafel', subtitle: 'samen met lokale traiteurs' },
    ],
    infoParts: [
      { label: 'Bereikbaar', value: '24 op 24, 7 op 7' },
      { label: 'Partners', value: 'bloemist, traiteur' },
    ],
  },
  start: {
    primeur: {
      kicker: 'Wachtlijst',
      title: '38 mensen wachten al',
      meta: 'Gelnagels 24 · Manicure 9 · Nail art 5',
      progressPct: 76,
    },
    listTitle: 'Diensten (richtprijs)',
    listRows: [
      { id: 'st1', name: 'Gelnagels', subtitle: 'aan huis, 60 min', price: '± € 40' },
      { id: 'st2', name: 'Manicure', subtitle: '45 min', price: '± € 25' },
      { id: 'st3', name: 'Nail art', subtitle: 'per nagel', price: '± € 3' },
    ],
    infoParts: [
      { label: 'Status', value: 'Nog niet gestart' },
      { label: 'Werkgebied', value: 'Kempen' },
    ],
  },
};

export function getLookReferenceSample(lookSlug: string): LookReferenceSampleFixture {
  const look = getLookBySlug(lookSlug);
  const det = REFERENCE_DETAILS[look.slug] ?? REFERENCE_DETAILS.bistro!;
  return {
    lookSlug: look.slug,
    name: look.sample.name ?? look.name,
    categoryLabel: look.sample.category_label ?? look.bestFor,
    tagline: look.sample.tagline ?? '',
    ctaPrimary: look.sample.cta_primary ?? 'Reserveer',
    ctaSecondary: look.sample.cta_secondary ?? 'Meer info',
    primeur: det.primeur,
    listTitle: det.listTitle,
    listRows: det.listRows,
    infoParts: det.infoParts,
  };
}

export const ALL_REFERENCE_SAMPLES: ReadonlyArray<LookReferenceSampleFixture> = STANDARD_LOOKS.map(
  (l) => getLookReferenceSample(l.slug),
);
