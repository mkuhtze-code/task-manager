-- Persist a reviewed stop order independently for each workspace date.
alter table public.user_settings
  add column if not exists daily_mobility_route_orders jsonb not null default '{}'::jsonb;

alter table public.user_settings
  drop constraint if exists user_settings_daily_mobility_route_orders_object_check;

alter table public.user_settings
  add constraint user_settings_daily_mobility_route_orders_object_check
    check (jsonb_typeof(daily_mobility_route_orders) = 'object');
