-- Eligibility assessments and model predictions (PRD §7).

create table public.eligibility_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  report_id uuid not null references public.credit_reports (id) on delete cascade,
  product_id uuid not null references public.loan_products (id) on delete cascade,
  status text not null check (status in ('eligible', 'conditionally_eligible', 'not_eligible')),
  failed_rules jsonb not null default '[]'::jsonb,
  conditions jsonb not null default '[]'::jsonb,
  requested_amount numeric(14, 2),
  requested_tenure_months smallint,
  inputs_hash text not null,
  model_version text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eligibility_failed_rules_is_array check (jsonb_typeof(failed_rules) = 'array'),
  constraint eligibility_conditions_is_array check (jsonb_typeof(conditions) = 'array')
);
create table public.predictions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null unique references public.eligibility_assessments (id) on delete cascade,
  approval_prob numeric(5, 4) not null check (approval_prob between 0 and 1),
  default_prob numeric(5, 4) not null check (default_prob between 0 and 1),
  risk_band text not null check (risk_band in ('low', 'medium', 'high')),
  max_safe_amount numeric(14, 2) not null check (max_safe_amount >= 0),
  recommended_amount numeric(14, 2),
  recommended_tenure smallint,
  predicted_rate numeric(6, 3) not null,
  shap jsonb not null default '{}'::jsonb,
  counterfactuals jsonb not null default '[]'::jsonb,
  narrative text,
  model_version text not null,
  latency_ms integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index eligibility_user_product_idx
  on public.eligibility_assessments (user_id, product_id, created_at desc);

select app.add_updated_at_trigger('public.eligibility_assessments');
select app.add_updated_at_trigger('public.predictions');
