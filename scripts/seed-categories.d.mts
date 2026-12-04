export interface SeedBusinessType {
  slug: 'horeca' | 'appointment' | 'capacity' | 'shop' | 'mobile' | 'quote';
  name_nl: string;
  name_en: string;
  status: 'live' | 'coming_soon';
  sort_order: number;
}

export interface SeedCategoryRow {
  slug: string;
  name_nl: string;
  name_en: string;
  group_nl: string;
  group_en: string;
  business_type: string | null;
  extra_capabilities: string[];
  status: 'live' | 'coming_soon' | 'later' | 'excluded';
  pitch_nl: string;
  pitch_en: string;
  life_moments: string[];
  attention_nl: string | null;
  attention_verified: boolean;
  starter_allowed: boolean;
  regulated: boolean;
  tone: 'normal' | 'sober';
  look_slug: string;
  accent_color: string;
  popup_style: string;
  popup_skin: string | null;
  popup_motifs: string[];
  preorder_default: 'on_timed' | 'option_off' | 'off' | 'n/a';
  labels: {
    your_venue: {
      nl: string;
      en: string;
    };
  };
  default_services: unknown[];
  default_products: unknown[];
  extra_fields_schema: Record<string, unknown>;
  keywords: string[];
  sort_order: number;
}

export const BUSINESS_TYPES: SeedBusinessType[];
export function parseCsv(src: string): string[][];
export function parseTypeText(
  typeText: string,
  hoofdfunctie?: string,
): { business_type: string | null; extra_capabilities: string[] };
export function mapCategoryRow(row: string[], sortOrder: number): SeedCategoryRow;
export function loadCategoriesFromCsv(csvPath?: string): SeedCategoryRow[];
export function generateSeedMigrationSql(categories?: SeedCategoryRow[]): string;
