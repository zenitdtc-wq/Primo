import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const BUSINESS_TYPES = [
  { slug: 'horeca', name_nl: 'Horeca', name_en: 'Food & drink', status: 'live', sort_order: 1 },
  { slug: 'appointment', name_nl: 'Afspraak', name_en: 'Appointment', status: 'live', sort_order: 2 },
  { slug: 'shop', name_nl: 'Winkel', name_en: 'Shop', status: 'live', sort_order: 3 },
  { slug: 'capacity', name_nl: 'Capaciteit', name_en: 'Capacity', status: 'coming_soon', sort_order: 4 },
  { slug: 'mobile', name_nl: 'Aan huis', name_en: 'Mobile / At home', status: 'coming_soon', sort_order: 5 },
  { slug: 'quote', name_nl: 'Aanvraag + offerte', name_en: 'Quote & request', status: 'coming_soon', sort_order: 6 },
];

const GROUP_EN = {
  'Eten & drinken': 'Food & drink',
  Voedingswinkels: 'Food shops',
  'Schoonheid & wellness': 'Beauty & wellness',
  'Aan huis (persoonlijk)': 'At home (personal)',
  'Mode & textiel': 'Fashion & textiles',
  'Auto & mobiliteit': 'Auto & mobility',
  'Huis & tuin': 'Home & garden',
  'Speciaalzaken & retail': 'Specialty & retail',
  Dieren: 'Pets & animals',
  'Events & levensmomenten': 'Events & life moments',
  'Les & begeleiding': 'Lessons & coaching',
  'Zakelijke diensten': 'Business services',
  'Zorg (later)': 'Care (later)',
  Uitgesloten: 'Excluded',
  'Vrije tijd & spel': 'Leisure & play',
  'Sport & beweging': 'Sports & movement',
  'Van de boer': 'From the farm',
};

const NAME_EN_BY_SLUG = {
  cafe: 'Café',
  'bar-cocktailbar': 'Bar / cocktail bar',
  restaurant: 'Restaurant',
  brasserie: 'Brasserie',
  pizzeria: 'Pizzeria',
  'snackbar-frituur': 'Snack bar / chip shop',
  broodjeszaak: 'Sandwich shop',
  tearoom: 'Tearoom',
  ijssalon: 'Ice cream parlour',
  foodtruck: 'Food truck',
  traiteur: 'Caterer',
  bakker: 'Bakery',
  'patisserie-taartenmaker': 'Patisserie / cake maker',
  slager: 'Butcher',
  viswinkel: 'Fishmonger',
  kaaswinkel: 'Cheese shop',
  'groente-en-fruit': 'Greengrocer',
  'exotische-winkel': 'World food store',
  delicatessen: 'Delicatessen',
  chocolatier: 'Chocolatier',
  'bio-zero-waste-winkel': 'Organic / zero-waste shop',
  theezaak: 'Tea shop',
  koffiebranderij: 'Coffee roastery',
  wijnhandel: 'Wine shop',
  speciaalbierwinkel: 'Craft beer shop',
  drankhandelaar: 'Beverage merchant',
  kapper: 'Hairdresser',
  barbier: 'Barber',
  schoonheidssalon: 'Beauty salon',
  nagelstudio: 'Nail studio',
  'pedicure-manicure': 'Pedicure / manicure',
  ontharing: 'Hair removal',
  'wenkbrauwen-en-wimpers': 'Brows & lashes',
  'visagie-make-up': 'Make-up artist',
  wellnessmassage: 'Wellness & therapeutic massage',
  zonnecentrum: 'Tanning studio',
  tattoo: 'Tattoo studio',
  piercing: 'Piercing studio',
  sauna: 'Sauna',
  wellnesscentrum: 'Wellness centre',
  'yoga-pilates-studio': 'Yoga / pilates studio',
  'personal-trainer': 'Personal trainer',
  dansschool: 'Dance school',
  'ambulante-kapper': 'Mobile hairdresser',
  'pedicure-aan-huis': 'Mobile pedicure',
  'schoonheidsspecialist-aan-huis': 'Mobile beautician',
  kledingwinkel: 'Clothing boutique',
  maatkleding: 'Tailor / bespoke clothing',
  bruidsmode: 'Bridal wear',
  'naaister-retouches': 'Seamstress / alterations',
  schoenwinkel: 'Shoe shop',
  'schoenmaker-sleutelmaker': 'Cobbler / locksmith',
  juwelier: 'Jeweller',
  opticien: 'Optician',
  'textielverkoper-stoffen': 'Fabric & textile shop',
  bandenzaak: 'Tyre centre',
  'garage-onderhoud': 'Car garage / maintenance',
  'car-detailing': 'Car detailing',
  'mobiele-car-detailing': 'Mobile car detailing',
  'car-wash-handwas': 'Hand car wash',
  fietsenmaker: 'Bike repair shop',
  taxi: 'Taxi service',
  'ceremonieel-vervoer': 'Ceremonial transport',
  rijschool: 'Driving school',
  'verhuur-aanhangwagens': 'Trailer rental',
  schoonmaak: 'Cleaning service',
  raamwasser: 'Window cleaner',
  tuinonderhoud: 'Garden maintenance',
  'hovenier-tuinaanleg': 'Landscaper',
  elektricien: 'Electrician',
  'loodgieter-sanitair': 'Plumber / plumbing',
  'verwarming-ketelonderhoud': 'Heating & boiler service',
  schilder: 'Painter & decorator',
  klusjesman: 'Handyman',
  dakwerker: 'Roofer',
  'schrijnwerker-maatmeubelen': 'Carpenter / custom furniture',
  'vloerder-tegelzetter': 'Tiler / flooring specialist',
  slotenmaker: 'Locksmith',
  ongediertebestrijding: 'Pest control',
  verhuisfirma: 'Moving company',
  schoorsteenveger: 'Chimney sweep',
  'kleine-bouwwerken': 'Small construction works',
  'kleine-loonwerker-particulieren': 'Small agricultural contractor',
  mazouthandelaar: 'Heating oil supplier',
  bloemist: 'Florist',
  boekhandel: 'Bookshop',
  speelgoedwinkel: 'Toy shop',
  'hobby-wol-en-brei': 'Hobby / yarn & knitting shop',
  dierenwinkel: 'Pet shop',
  'tuincentrum-lokaal': 'Local garden centre',
  platenwinkel: 'Record shop',
  'kringwinkel-tweedehands': 'Thrift / second-hand shop',
  'drukkerij-graveerwerk': 'Print shop / engraving',
  trimsalon: 'Pet grooming salon',
  'hondenuitlaatdienst-dierenoppas': 'Dog walker / pet sitter',
  dierenpension: 'Pet boarding',
  hondenschool: 'Dog training school',
  feestzaal: 'Event venue / banquet hall',
  'dj-muziek': 'DJ / live music',
  fotograaf: 'Photographer',
  'verhuur-feestmateriaal-tenten': 'Party & tent rental',
  'animatie-kinderfeestjes': 'Kids party entertainment',
  weddingplanner: 'Wedding planner',
  begrafenisondernemer: 'Funeral director',
  grafsteenhouwer: 'Monumental mason',
  bijles: 'Tutoring',
  muziekles: 'Music lessons',
  'kookles-workshops': 'Cooking classes / workshops',
  'coach-loopbaanbegeleiding': 'Career coach',
  taalles: 'Language classes',
  'grafisch-ontwerper': 'Graphic designer',
  webdesigner: 'Web designer',
  'it-hulp-aan-huis': 'Home IT support',
  vertaler: 'Translator',
  boekhouder: 'Accountant',
  kinesitherapeut: 'Physiotherapist',
  osteopaat: 'Osteopath',
  dietist: 'Dietitian',
  podoloog: 'Podiatrist',
  'erotische-diensten-escort': 'Erotic services / escort',
  'grote-ketens-en-ondernemingen': 'Large chains & corporations',
  dagbladhandel: 'Newsagent / stationery shop',
  'algemene-winkel': 'General specialty store',
  'indoor-speeltuin': 'Indoor playground',
  'indoor-speelpark': 'Indoor adventure park (trampoline, climbing)',
  arcadehal: 'Family arcade (no gambling)',
  bowling: 'Bowling alley',
  speelautomatenhal: 'Slot machine hall / casino (gambling)',
  manege: 'Riding school / stables',
  apotheek: 'Pharmacy',
  sportcafe: 'Sports café (darts, billiards, pool)',
  sporthal: 'Sports hall / sports centre',
  sportclub: 'Sports club / football club',
  'padel-tennis': 'Padel / tennis club',
  fitness: 'Gym / fitness centre',
  klimzaal: 'Climbing / bouldering gym',
  zwembad: 'Swimming pool',
  zwemschool: 'Swimming school',
  hoevewinkel: 'Farm shop',
  fruitteler: 'Fruit grower (strawberries, cherries, apples)',
  pluktuin: 'Pick-your-own garden',
  'hoeve-ijs': 'Farm ice cream',
  zuivelboerderij: 'Dairy farm (milk, cheese, yoghurt)',
  groentepakket: 'Vegetable box / farm subscription',
  hoeveslagerij: 'Farm butcher / meat boxes',
  imker: 'Beekeeper',
};

const YOUR_VENUE_EN_MAP = {
  'Jouw café': 'Your café',
  'Jouw bar': 'Your bar',
  'Jouw restaurant': 'Your restaurant',
  'Jouw brasserie': 'Your brasserie',
  'Jouw pizzeria': 'Your pizzeria',
  'Jouw frituur': 'Your chip shop',
  'Jouw broodjeszaak': 'Your sandwich shop',
  'Jouw tearoom': 'Your tearoom',
  'Jouw ijssalon': 'Your ice cream parlour',
  'Jouw foodtruck': 'Your food truck',
  'Jouw traiteurzaak': 'Your catering business',
  'Jouw bakkerij': 'Your bakery',
  'Jouw patisserie': 'Your patisserie',
  'Jouw slagerij': 'Your butcher shop',
  'Jouw viswinkel': 'Your fish shop',
  'Jouw kaaswinkel': 'Your cheese shop',
  'Jouw groentewinkel': 'Your greengrocer',
  'Jouw winkel': 'Your shop',
  'Jouw delicatessenzaak': 'Your delicatessen',
  'Jouw chocolaterie': 'Your chocolaterie',
  'Jouw theezaak': 'Your tea shop',
  'Jouw koffiebranderij': 'Your coffee roastery',
  'Jouw wijnhandel': 'Your wine shop',
  'Jouw bierwinkel': 'Your beer shop',
  'Jouw drankenhandel': 'Your drinks merchant',
  'Jouw kapsalon': 'Your hair salon',
  'Jouw barbershop': 'Your barbershop',
  'Jouw schoonheidssalon': 'Your beauty salon',
  'Jouw nagelstudio': 'Your nail studio',
  'Jouw praktijk': 'Your practice',
  'Jouw zaak': 'Your business',
  'Jouw studio': 'Your studio',
  'Jouw massagepraktijk': 'Your massage practice',
  'Jouw zonnecentrum': 'Your tanning studio',
  'Jouw tattooshop': 'Your tattoo studio',
  'Jouw sauna': 'Your sauna',
  'Jouw wellness': 'Your wellness centre',
  'Jouw dansschool': 'Your dance school',
  'Jouw boetiek': 'Your boutique',
  'Jouw bruidszaak': 'Your bridal boutique',
  'Jouw schoenwinkel': 'Your shoe shop',
  'Jouw juwelierszaak': 'Your jewellery shop',
  'Jouw optiekzaak': 'Your optician',
  'Jouw bandencentrale': 'Your tyre centre',
  'Jouw garage': 'Your garage',
  'Jouw car wash': 'Your car wash',
  'Jouw fietsenwinkel': 'Your bike shop',
  'Jouw rijschool': 'Your driving school',
  'Jouw bloemenzaak': 'Your florist',
  'Jouw boekhandel': 'Your bookshop',
  'Jouw speelgoedwinkel': 'Your toy shop',
  'Jouw dierenwinkel': 'Your pet shop',
  'Jouw tuincentrum': 'Your garden centre',
  'Jouw platenzaak': 'Your record shop',
  'Jouw drukkerij': 'Your print shop',
  'Jouw trimsalon': 'Your grooming salon',
  'Jouw dierenpension': 'Your pet boarding',
  'Jouw hondenschool': 'Your dog school',
  'Jouw feestzaal': 'Your event hall',
  'Jouw fotostudio': 'Your photo studio',
  'Jouw krantenwinkel': 'Your newsagent',
  'Jouw speeltuin': 'Your indoor playground',
  'Jouw speelpark': 'Your adventure park',
  'Jouw arcadehal': 'Your arcade',
  'Jouw bowling': 'Your bowling alley',
  'Jouw manege': 'Your riding school',
  'Jouw apotheek': 'Your pharmacy',
  'Jouw sportcafé': 'Your sports café',
  'Jouw sporthal': 'Your sports hall',
  'Jouw club': 'Your club',
  'Jouw fitness': 'Your gym',
  'Jouw klimzaal': 'Your climbing gym',
  'Jouw zwembad': 'Your swimming pool',
  'Jouw zwemschool': 'Your swim school',
  'Jouw hoevewinkel': 'Your farm shop',
  'Jouw fruitbedrijf': 'Your fruit farm',
  'Jouw pluktuin': 'Your pick-your-own garden',
  'Jouw hoeve-ijs': 'Your farm ice cream',
  'Jouw zuivelboerderij': 'Your dairy farm',
  'Jouw boerderij': 'Your farm',
  'Jouw hoeveslagerij': 'Your farm butcher',
  'Jouw imkerij': 'Your apiary',
};

export function parseCsv(src) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      // ignore CR
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

const TOKEN_TO_TYPE = {
  horeca: 'horeca',
  afspraak: 'appointment',
  capaciteit: 'capacity',
  winkel: 'shop',
  'aan huis': 'mobile',
  offerte: 'quote',
  'aanvraag + offerte': 'quote',
};

const TOKEN_TO_CAPABILITY = {
  terugkerend: 'recurring',
  verhuur: 'rental',
  levering: 'delivery',
  evenementen: 'events',
  horeca: 'horeca',
  afspraak: 'appointment',
  capaciteit: 'capacity',
  winkel: 'shop',
  'aan huis': 'mobile',
  offerte: 'quote',
};

/**
 * Maps CSV "Type" text + "Hoofdfunctie" into business_type + extra_capabilities[] (PRIMO_SPEC.md §4).
 */
export function parseTypeText(typeText, hoofdfunctie = '') {
  const raw = (typeText ?? '').trim();
  if (!raw || raw === '—' || raw === '-') {
    return { business_type: null, extra_capabilities: [] };
  }

  let businessType = null;
  let extraTokens = [];

  if (/^aanvraag\s*\+\s*offerte/i.test(raw)) {
    businessType = 'quote';
    const rest = raw.replace(/^aanvraag\s*\+\s*offerte/i, '').trim();
    if (rest.startsWith('+')) {
      extraTokens = rest
        .slice(1)
        .split('+')
        .map((t) => t.trim())
        .filter(Boolean);
    }
  } else {
    const parts = raw
      .split('+')
      .map((t) => t.trim())
      .filter(Boolean);
    const firstKey = (parts[0] ?? '').toLowerCase();
    businessType = TOKEN_TO_TYPE[firstKey] ?? null;
    extraTokens = parts.slice(1);
  }

  if (!businessType) {
    throw new Error(`Unknown business type token in CSV Type="${typeText}"`);
  }

  const caps = [];
  for (const token of extraTokens) {
    const mapped = TOKEN_TO_CAPABILITY[token.toLowerCase()];
    if (!mapped) {
      throw new Error(`Unknown extra capability token "${token}" in CSV Type="${typeText}"`);
    }
    if (mapped !== businessType && !caps.includes(mapped)) {
      caps.push(mapped);
    }
  }

  if (/vooraf aanvragen/i.test(hoofdfunctie) && !caps.includes('prerequest')) {
    caps.push('prerequest');
  }

  return { business_type: businessType, extra_capabilities: caps };
}

function mapStatus(rawStatus) {
  const key = (rawStatus ?? '').trim().toLowerCase();
  if (key === 'live') return 'live';
  if (key === 'binnenkort') return 'coming_soon';
  if (key === 'later') return 'later';
  if (key === 'uitgesloten') return 'excluded';
  throw new Error(`Unknown CSV Status="${rawStatus}"`);
}

function mapPreorderDefault(rawPreorder) {
  const key = (rawPreorder ?? '').trim().toLowerCase();
  if (key.startsWith('aan')) return 'on_timed';
  if (key.startsWith('optie')) return 'option_off';
  if (key === 'uit') return 'off';
  return 'n/a';
}

function splitList(raw) {
  const clean = (raw ?? '').trim();
  if (!clean || clean === '—' || clean === '-') return [];
  return clean
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildKeywords(fields) {
  const bag = new Set();
  for (const text of fields) {
    if (!text) continue;
    const normalized = text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    for (const token of normalized.split(/[^a-z0-9]+/)) {
      if (token.length >= 2) {
        bag.add(token);
      }
    }
  }
  return [...bag].sort();
}

export function mapCategoryRow(row, sortOrder) {
  const [
    groupNlRaw,
    nameNlRaw,
    typeRaw,
    statusRaw,
    hoofdfunctieRaw,
    levensmomentRaw,
    aandachtspuntRaw,
    primoStartRaw,
    slugRaw,
    lookRaw,
    accentRaw,
    ,
    ,
    ,
    yourVenueNlRaw,
    popupStyleRaw,
    popupMotifRaw,
    popupSkinRaw,
    preorderRaw,
  ] = row.map((v) => (v ?? '').trim());

  const slug = slugRaw.toLowerCase();
  const status = mapStatus(statusRaw);
  const { business_type, extra_capabilities } = parseTypeText(typeRaw, hoofdfunctieRaw);

  if (status === 'excluded' && business_type !== null) {
    throw new Error(`Excluded category "${slug}" must have null business_type`);
  }
  if (status !== 'excluded' && business_type === null) {
    throw new Error(`Non-excluded category "${slug}" must have a business_type`);
  }

  // PRIMO_SPEC.md §9: Massage category text "wellness en therapeutische massage".
  const name_nl = slug === 'wellnessmassage' ? 'Wellness- en therapeutische massage' : nameNlRaw;
  const name_en = NAME_EN_BY_SLUG[slug] ?? name_nl;
  const group_nl = groupNlRaw;
  const group_en = GROUP_EN[group_nl] ?? group_nl;

  const isExcluded = status === 'excluded';
  const starterRawLower = primoStartRaw.toLowerCase();
  const starter_allowed = !isExcluded && starterRawLower.startsWith('ja');
  const regulated =
    !isExcluded && (starterRawLower.includes('vergunning') || group_nl.toLowerCase().startsWith('zorg'));
  const tone = popupStyleRaw.toLowerCase() === 'sereen' || lookRaw.toLowerCase() === 'sereen' ? 'sober' : 'normal';

  const look_slug = lookRaw ? lookRaw.toLowerCase() : 'bistro';
  const accent_color = /^#[0-9a-fA-F]{6}$/.test(accentRaw) ? accentRaw.toUpperCase() : '#E07A5F';
  const popup_style = popupStyleRaw && popupStyleRaw !== '—' ? popupStyleRaw : tone === 'sober' ? 'Sereen' : 'Vakwerk';
  const popup_skin = popupSkinRaw && popupSkinRaw !== '—' ? popupSkinRaw : null;
  const popup_motifs = splitList(popupMotifRaw);
  const preorder_default = mapPreorderDefault(preorderRaw);
  const life_moments = splitList(levensmomentRaw);

  const yourVenueNl = yourVenueNlRaw && yourVenueNlRaw !== '—' ? yourVenueNlRaw : 'Jouw zaak';
  const yourVenueEn = YOUR_VENUE_EN_MAP[yourVenueNl] ?? 'Your business';

  const hoofdfunctieClean = hoofdfunctieRaw && hoofdfunctieRaw !== '—' ? hoofdfunctieRaw : '';
  const pitch_nl = isExcluded
    ? ''
    : slug === 'wellnessmassage'
      ? `Wellness- en therapeutische massage: ${hoofdfunctieClean}.`
      : hoofdfunctieClean
        ? `${yourVenueNl} op Primo: ${hoofdfunctieClean}.`
        : `${yourVenueNl} op Primo.`;

  const pitch_en = isExcluded
    ? ''
    : slug === 'wellnessmassage'
      ? 'Wellness and therapeutic massage: appointments and returning clients on Primo.'
      : `${yourVenueEn} on Primo (${group_en.toLowerCase()}).`;

  const attention_nl = aandachtspuntRaw && aandachtspuntRaw !== '—' ? aandachtspuntRaw : null;

  const keywords = buildKeywords([
    slug,
    name_nl,
    nameNlRaw,
    name_en,
    group_nl,
    group_en,
    hoofdfunctieClean,
    ...life_moments,
    yourVenueNl,
    yourVenueEn,
  ]);

  return {
    slug,
    name_nl,
    name_en,
    group_nl,
    group_en,
    business_type,
    extra_capabilities,
    status,
    pitch_nl,
    pitch_en,
    life_moments,
    attention_nl,
    attention_verified: false,
    starter_allowed,
    regulated,
    tone,
    look_slug,
    accent_color,
    popup_style,
    popup_skin,
    popup_motifs,
    preorder_default,
    labels: {
      your_venue: {
        nl: yourVenueNl,
        en: yourVenueEn,
      },
    },
    default_services: [],
    default_products: [],
    extra_fields_schema: {},
    keywords,
    sort_order: sortOrder,
  };
}

export function loadCategoriesFromCsv(csvPath = path.resolve('seed/categories.csv')) {
  const src = fs.readFileSync(csvPath, 'utf8');
  const parsed = parseCsv(src);
  if (parsed.length < 2) {
    throw new Error('seed/categories.csv appears empty');
  }
  const dataRows = parsed.slice(1);
  const categories = dataRows.map((row, idx) => mapCategoryRow(row, idx + 1));

  const seen = new Set();
  for (const cat of categories) {
    if (seen.has(cat.slug)) {
      throw new Error(`Duplicate category slug: ${cat.slug}`);
    }
    seen.add(cat.slug);
  }
  return categories;
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sqlTextArray(arr) {
  if (!arr || arr.length === 0) return "'{}'::text[]";
  return `ARRAY[${arr.map(sqlLiteral).join(', ')}]::text[]`;
}

function sqlJsonb(obj) {
  return `${sqlLiteral(JSON.stringify(obj))}::jsonb`;
}

export function generateSeedMigrationSql(categories = loadCategoriesFromCsv()) {
  const lines = [];
  lines.push('-- Phase 02 — Categorieregister: idempotent seed of business_types & categories + venues.category_id FK.');
  lines.push('-- Generated from seed/categories.csv via scripts/seed-categories.mjs (--write-migration).');
  lines.push('-- Verify sync with: node scripts/seed-categories.mjs --check');
  lines.push('');

  lines.push('INSERT INTO public.business_types (slug, name_nl, name_en, status, sort_order)');
  lines.push('VALUES');
  lines.push(
    BUSINESS_TYPES.map(
      (bt) =>
        `  (${sqlLiteral(bt.slug)}, ${sqlLiteral(bt.name_nl)}, ${sqlLiteral(bt.name_en)}, ${sqlLiteral(bt.status)}, ${bt.sort_order})`,
    ).join(',\n'),
  );
  lines.push('ON CONFLICT (slug) DO UPDATE SET');
  lines.push('  name_nl = EXCLUDED.name_nl,');
  lines.push('  name_en = EXCLUDED.name_en,');
  lines.push('  status = EXCLUDED.status,');
  lines.push('  sort_order = EXCLUDED.sort_order;');
  lines.push('');

  lines.push('INSERT INTO public.categories (');
  lines.push('  slug, name_nl, name_en, group_nl, group_en, business_type, extra_capabilities,');
  lines.push('  status, pitch_nl, pitch_en, life_moments, attention_nl, attention_verified,');
  lines.push('  starter_allowed, regulated, tone, look_slug, accent_color, popup_style,');
  lines.push('  popup_skin, popup_motifs, preorder_default, labels, default_services,');
  lines.push('  default_products, extra_fields_schema, keywords, sort_order');
  lines.push(')');
  lines.push('VALUES');
  lines.push(
    categories
      .map(
        (c) =>
          `  (${sqlLiteral(c.slug)}, ${sqlLiteral(c.name_nl)}, ${sqlLiteral(c.name_en)}, ${sqlLiteral(c.group_nl)}, ${sqlLiteral(c.group_en)}, ${sqlLiteral(c.business_type)}, ${sqlTextArray(c.extra_capabilities)}, ${sqlLiteral(c.status)}, ${sqlLiteral(c.pitch_nl)}, ${sqlLiteral(c.pitch_en)}, ${sqlTextArray(c.life_moments)}, ${sqlLiteral(c.attention_nl)}, ${sqlLiteral(c.attention_verified)}, ${sqlLiteral(c.starter_allowed)}, ${sqlLiteral(c.regulated)}, ${sqlLiteral(c.tone)}, ${sqlLiteral(c.look_slug)}, ${sqlLiteral(c.accent_color)}, ${sqlLiteral(c.popup_style)}, ${sqlLiteral(c.popup_skin)}, ${sqlTextArray(c.popup_motifs)}, ${sqlLiteral(c.preorder_default)}, ${sqlJsonb(c.labels)}, ${sqlJsonb(c.default_services)}, ${sqlJsonb(c.default_products)}, ${sqlJsonb(c.extra_fields_schema)}, ${sqlTextArray(c.keywords)}, ${c.sort_order})`,
      )
      .join(',\n'),
  );
  lines.push('ON CONFLICT (slug) DO UPDATE SET');
  lines.push('  name_nl = EXCLUDED.name_nl,');
  lines.push('  name_en = EXCLUDED.name_en,');
  lines.push('  group_nl = EXCLUDED.group_nl,');
  lines.push('  group_en = EXCLUDED.group_en,');
  lines.push('  business_type = EXCLUDED.business_type,');
  lines.push('  extra_capabilities = EXCLUDED.extra_capabilities,');
  lines.push('  status = EXCLUDED.status,');
  lines.push('  pitch_nl = EXCLUDED.pitch_nl,');
  lines.push('  pitch_en = EXCLUDED.pitch_en,');
  lines.push('  life_moments = EXCLUDED.life_moments,');
  lines.push('  attention_nl = EXCLUDED.attention_nl,');
  lines.push('  starter_allowed = EXCLUDED.starter_allowed,');
  lines.push('  regulated = EXCLUDED.regulated,');
  lines.push('  tone = EXCLUDED.tone,');
  lines.push('  look_slug = EXCLUDED.look_slug,');
  lines.push('  accent_color = EXCLUDED.accent_color,');
  lines.push('  popup_style = EXCLUDED.popup_style,');
  lines.push('  popup_skin = EXCLUDED.popup_skin,');
  lines.push('  popup_motifs = EXCLUDED.popup_motifs,');
  lines.push('  preorder_default = EXCLUDED.preorder_default,');
  lines.push('  labels = EXCLUDED.labels,');
  lines.push('  keywords = EXCLUDED.keywords,');
  lines.push('  sort_order = EXCLUDED.sort_order;');
  lines.push('');

  lines.push('-- ---------------------------------------------------------------------------');
  lines.push('-- Migrate public.venues.category_id from free-text slug to uuid FK -> categories(id)');
  lines.push('-- ---------------------------------------------------------------------------');
  lines.push('DO $$');
  lines.push('DECLARE');
  lines.push('  v_col_type text;');
  lines.push('BEGIN');
  lines.push("  SELECT data_type INTO v_col_type");
  lines.push('  FROM information_schema.columns');
  lines.push("  WHERE table_schema = 'public' AND table_name = 'venues' AND column_name = 'category_id';");
  lines.push('');
  lines.push("  IF v_col_type = 'text' THEN");
  lines.push('    ALTER TABLE public.venues ADD COLUMN category_uuid uuid REFERENCES public.categories(id) ON DELETE RESTRICT;');
  lines.push('');
  lines.push('    UPDATE public.venues v');
  lines.push('    SET category_uuid = c.id');
  lines.push('    FROM public.categories c');
  lines.push('    WHERE lower(btrim(coalesce(v.category_id, \'\'))) = c.slug');
  lines.push('       OR lower(btrim(coalesce(v.category_id, \'\'))) = lower(c.name_nl);');
  lines.push('');
  lines.push('    -- Fallback for any legacy row without an explicit slug match: match first live category of its business_type.');
  lines.push('    UPDATE public.venues v');
  lines.push('    SET category_uuid = (');
  lines.push('      SELECT c.id FROM public.categories c');
  lines.push("      WHERE c.business_type = v.business_type AND c.status <> 'excluded'");
  lines.push('      ORDER BY c.sort_order ASC LIMIT 1');
  lines.push('    )');
  lines.push('    WHERE v.category_uuid IS NULL;');
  lines.push('');
  lines.push('    ALTER TABLE public.venues DROP COLUMN category_id;');
  lines.push('    ALTER TABLE public.venues RENAME COLUMN category_uuid TO category_id;');
  lines.push('  END IF;');
  lines.push('END $$;');
  lines.push('');
  lines.push('CREATE INDEX IF NOT EXISTS idx_venues_category_id ON public.venues (category_id);');
  lines.push('');
  lines.push('CREATE OR REPLACE FUNCTION public.guard_venue_category()');
  lines.push('RETURNS trigger');
  lines.push('LANGUAGE plpgsql');
  lines.push('SET search_path = public, pg_temp');
  lines.push('AS $$');
  lines.push('DECLARE');
  lines.push('  v_status text;');
  lines.push('BEGIN');
  lines.push('  IF NEW.category_id IS NULL THEN');
  lines.push('    RETURN NEW;');
  lines.push('  END IF;');
  lines.push('  SELECT status INTO v_status FROM public.categories WHERE id = NEW.category_id;');
  lines.push("  IF v_status = 'excluded' THEN");
  lines.push("    RAISE EXCEPTION 'Venues cannot reference an excluded category' USING ERRCODE = '42501';");
  lines.push('  END IF;');
  lines.push('  RETURN NEW;');
  lines.push('END;');
  lines.push('$$;');
  lines.push('');
  lines.push('DROP TRIGGER IF EXISTS trg_venues_guard_category ON public.venues;');
  lines.push('CREATE TRIGGER trg_venues_guard_category');
  lines.push('  BEFORE INSERT OR UPDATE OF category_id ON public.venues');
  lines.push('  FOR EACH ROW EXECUTE FUNCTION public.guard_venue_category();');
  lines.push('');

  return `${lines.join('\n')}`;
}

const DEFAULT_MIGRATION_PATH = path.resolve(
  'supabase/migrations/202612040004_category_registry_seed_and_venues_fk.sql',
);

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const args = new Set(process.argv.slice(2));
  const categories = loadCategoriesFromCsv();
  const sql = generateSeedMigrationSql(categories);

  if (args.has('--check')) {
    if (!fs.existsSync(DEFAULT_MIGRATION_PATH)) {
      console.error(`Missing seed migration: ${DEFAULT_MIGRATION_PATH}`);
      process.exit(1);
    }
    const existing = fs.readFileSync(DEFAULT_MIGRATION_PATH, 'utf8');
    if (existing !== sql) {
      console.error('Seed migration is out of sync with seed/categories.csv. Run: node scripts/seed-categories.mjs --write-migration');
      process.exit(1);
    }
    console.log(`Seed migration OK: ${categories.length} categories and ${BUSINESS_TYPES.length} business types in sync.`);
  } else if (args.has('--write-migration')) {
    fs.writeFileSync(DEFAULT_MIGRATION_PATH, sql, 'utf8');
    console.log(`Wrote ${DEFAULT_MIGRATION_PATH} (${categories.length} categories, ${BUSINESS_TYPES.length} business types).`);
  } else {
    console.log(sql);
  }
}
