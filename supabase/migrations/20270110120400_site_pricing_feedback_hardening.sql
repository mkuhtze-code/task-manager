-- SEC-L-01: site_pricing public read must not expose updated_by or hidden prices.
-- Public reads only see live rows and only non-sensitive columns.
-- Admin reads/writes use the service role and bypass RLS/column grants.

revoke select on table public.site_pricing from anon, authenticated;
grant select (id, pricing_live, monthly_price, yearly_price, trial_days, currency, updated_at)
  on table public.site_pricing to anon, authenticated;

drop policy if exists "site_pricing public read" on public.site_pricing;
drop policy if exists "site_pricing public read live" on public.site_pricing;
create policy "site_pricing public read live" on public.site_pricing
  for select
  to anon, authenticated
  using (pricing_live = true);

-- SEC-L-21: feedback inserts require a signed-in user who owns the row.
-- Anonymous contact goes through /api/contact (service role).
drop policy if exists "users can submit feedback" on public.feedback;
create policy "users can submit feedback" on public.feedback
  for insert
  to authenticated
  with check (auth.uid() = user_id);
