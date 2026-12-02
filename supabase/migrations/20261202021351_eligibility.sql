-- =============================================================================
-- Eligibility assessments and model predictions (PRD §7, §16).
--
-- The gate triggers that refuse assessments without a valid report are added
-- in the Milestone 6 migration, together with their tests.
-- =============================================================================

create table public.eligibility_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  report_id uuid not null references public.credit_reports (id) on delete cascade,
  product_id uuid not null references public.loan_products (id) on delete cascade,
  status text not null check (status in ('eligible', 'conditionally_eligible', 'not_eligible')),
  -- [{rule, expected, actual, message}] — exact gates that failed (PRD §7 step 1)
  failed_rules jsonb not null default '[]'::jsonb,
  -- [{type: 'lower_amount' | 'co_applicant' | 'secured_option', ...}]
  conditions jsonb not null default '[]'::jsonb,
  requested_amount numeric(14, 2),
  requested_tenure_months smallint,
  -- Hash of the profile + report inputs, so a profile change forces a recompute.
  inputs_hash text not null,
  model_version text,
  -- Assessments expire with the report they were based on.
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eligibility_failed_rules_is_array check (jsonb_typeof(failed_rules) = 'array'),
  constraint eligibility_conditions_is_array check (jsonb_typeof(conditions) = 'array')
);
create index eligibility_user_product_idx
  on public.eligibility_assessments (user_id, product_id, created_at desc);
select private.add_updated_at_trigger('public.eligibility_assessments');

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
  -- {positive: [{feature, label, value, impact}], negative: [...]}
  shap jsonb not null default '{}'::jsonb,
  -- [{changes: [{feature, from, to}], outcome}]
  counterfactuals jsonb not null default '[]'::jsonb,
  narrative text,
  model_version text not null,
  latency_ms integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.add_updated_at_trigger('public.predictions');

alter table public.eligibility_assessments enable row level security;
alter table public.predictions enable row level security;

create policy "eligibility_assessments: owner or staff can read"
  on public.eligibility_assessments for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

create policy "predictions: readable with assessment"
  on public.predictions for select
  to authenticated
  using (exists (
    select 1 from public.eligibility_assessments a
    where a.id = assessment_id
      and (a.user_id = (select auth.uid()) or (select private.is_staff()))
  ));

grant select on public.eligibility_assessments, public.predictions to authenticated;
grant all on public.eligibility_assessments, public.predictions to service_role;
