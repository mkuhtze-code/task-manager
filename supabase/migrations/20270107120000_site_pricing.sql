-- Website pricing settings for the public Dokkit marketing site.
--
-- One row only (id = 1). The public site reads this table with the anon key
-- at runtime, so the pricing page can be shown or hidden without a redeploy.
-- Default is hidden: pricing_live is false when no row exists or the column
-- is false.
--
-- Reads: anon and authenticated may select the row.
-- Writes: no anon/authenticated write policy. The admin server route writes
-- with the service role after requireAdmin + owner permission checks.
-- Values mirror the app's Stripe pricing defaults: NZD 12 monthly (14 day
-- trial) and NZD 99 yearly. Changing these values does not change Stripe.

create table if not exists public.site_pricing (
  id int primary key default 1 check (id = 1),
  pricing_live boolean not null default false,
  monthly_price numeric(10, 2) not null default 12 check (monthly_price >= 0),
  yearly_price numeric(10, 2) not null default 99 check (yearly_price >= 0),
  trial_days int not null default 14 check (trial_days >= 0 and trial_days <= 365),
  currency text not null default 'NZD' check (currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.site_pricing (id) values (1) on conflict (id) do nothing;

alter table public.site_pricing enable row level security;

drop policy if exists "site_pricing public read" on public.site_pricing;
create policy "site_pricing public read" on public.site_pricing
  for select to anon, authenticated using (true);

-- Restrictive OAuth-client deny rule used by the admin tables. The public
-- site uses the anon key and is not affected by this authenticated rule.
drop policy if exists "deny oauth clients direct data api access" on public.site_pricing;
create policy "deny oauth clients direct data api access" on public.site_pricing
  as restrictive for all to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);
