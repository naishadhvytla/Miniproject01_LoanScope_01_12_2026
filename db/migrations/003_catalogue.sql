-- Loan catalogue: categories and products with their eligibility rules (PRD §6).

create table public.loan_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  -- Lucide icon name rendered in the mega-menu rail.
  icon text not null,
  tagline text not null,
  description text not null,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.loan_products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.loan_categories (id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  -- Mega-menu column: overview | by_amount | by_type | by_need | by_schemes | by_profession
  "group" text not null check ("group" in (
    'overview', 'by_amount', 'by_type', 'by_need', 'by_schemes', 'by_profession'
  )),
  -- 'product' pages can be assessed and applied for. 'guide' pages are
  -- informational (e.g. "Personal Loan Interest Rates") and point to a parent.
  kind text not null default 'product' check (kind in ('product', 'guide')),
  parent_id uuid references public.loan_products (id) on delete set null,
  description text not null,
  rules jsonb not null default '{}'::jsonb,
  content jsonb not null default '{}'::jsonb,
  sort_order smallint not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint loan_products_rules_is_object check (jsonb_typeof(rules) = 'object'),
  constraint loan_products_content_is_object check (jsonb_typeof(content) = 'object'),
  -- Assessable products must carry the core numeric rules. Full validation of
  -- the rules document is done with Zod in the admin editor (lib/catalogue/rules.ts).
  constraint loan_products_product_rules check (
    kind = 'guide' or rules ?& array[
      'min_amount', 'max_amount', 'min_tenure_months', 'max_tenure_months',
      'base_rate_min', 'base_rate_max', 'min_credit_score', 'max_foir'
    ]
  ),
  constraint loan_products_guide_parent check (kind = 'product' or parent_id is not null)
);

create index loan_products_category_idx on public.loan_products (category_id, "group", sort_order);
select app.add_updated_at_trigger('public.loan_categories');
select app.add_updated_at_trigger('public.loan_products');
