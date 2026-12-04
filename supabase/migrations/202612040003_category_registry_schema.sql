-- Phase 02 — Categorieregister: business_types, categories, category_waitlist, venue_suggestions.
-- Spec references: PRIMO_SPEC.md §4, §9, §10, §11, §11.2.1.

-- ---------------------------------------------------------------------------
-- 1. business_types (§4)
-- ---------------------------------------------------------------------------
CREATE TABLE public.business_types (
  slug text PRIMARY KEY CHECK (slug IN ('horeca', 'appointment', 'capacity', 'shop', 'mobile', 'quote')),
  name_nl text NOT NULL,
  name_en text NOT NULL,
  status text NOT NULL CHECK (status IN ('live', 'coming_soon')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2. categories (§4, §9, §11.2.1)
-- ---------------------------------------------------------------------------
CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name_nl text NOT NULL,
  name_en text NOT NULL DEFAULT '',
  group_nl text NOT NULL,
  group_en text NOT NULL DEFAULT '',
  business_type text REFERENCES public.business_types(slug) ON DELETE RESTRICT,
  extra_capabilities text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL CHECK (status IN ('live', 'coming_soon', 'later', 'excluded')),
  pitch_nl text NOT NULL DEFAULT '',
  pitch_en text NOT NULL DEFAULT '',
  life_moments text[] NOT NULL DEFAULT '{}'::text[],
  attention_nl text,
  attention_verified boolean NOT NULL DEFAULT false,
  starter_allowed boolean NOT NULL DEFAULT true,
  regulated boolean NOT NULL DEFAULT false,
  tone text NOT NULL DEFAULT 'normal' CHECK (tone IN ('normal', 'sober')),
  look_slug text NOT NULL DEFAULT 'bistro',
  accent_color text NOT NULL DEFAULT '#E07A5F',
  popup_style text NOT NULL DEFAULT 'Speels',
  popup_skin text,
  popup_motifs text[] NOT NULL DEFAULT '{}'::text[],
  preorder_default text NOT NULL DEFAULT 'n/a' CHECK (preorder_default IN ('on_timed', 'option_off', 'off', 'n/a')),
  labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  default_services jsonb NOT NULL DEFAULT '[]'::jsonb,
  default_products jsonb NOT NULL DEFAULT '[]'::jsonb,
  extra_fields_schema jsonb NOT NULL DEFAULT '{}'::jsonb,
  keywords text[] NOT NULL DEFAULT '{}'::text[],
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_categories_excluded_type CHECK (
    (status = 'excluded' AND business_type IS NULL)
    OR (status <> 'excluded' AND business_type IS NOT NULL)
  )
);

CREATE INDEX idx_categories_status_group ON public.categories (status, group_nl, sort_order);
CREATE INDEX idx_categories_business_type ON public.categories (business_type);
CREATE INDEX idx_categories_keywords ON public.categories USING GIN (keywords);

CREATE OR REPLACE FUNCTION public.touch_categories_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_categories_updated_at ON public.categories;
CREATE TRIGGER trg_touch_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.touch_categories_updated_at();

-- ---------------------------------------------------------------------------
-- 3. category_waitlist (§4)
-- ---------------------------------------------------------------------------
CREATE TABLE public.category_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  business_name text NOT NULL CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 120),
  contact_name text NOT NULL CHECK (char_length(btrim(contact_name)) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 2 AND 120),
  is_starter boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_category_waitlist_category ON public.category_waitlist (category_id, created_at DESC);
CREATE INDEX idx_category_waitlist_created ON public.category_waitlist (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. venue_suggestions ("Tip een zaak", §4, §11)
-- ---------------------------------------------------------------------------
CREATE TABLE public.venue_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name text NOT NULL CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 120),
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 2 AND 120),
  contact text,
  suggested_by_email text CHECK (
    suggested_by_email IS NULL OR suggested_by_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  suggested_by_user uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_venue_suggestions_created ON public.venue_suggestions (created_at DESC);
CREATE INDEX idx_venue_suggestions_category ON public.venue_suggestions (category_id);
