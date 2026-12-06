-- Recurring weekday work-location defaults and date-specific intentions.
-- These are separate so a one-day change never rewrites the recurring pattern.
alter table public.user_settings
  add column if not exists work_location_preferences jsonb not null default '{}'::jsonb,
  add column if not exists daily_work_location_overrides jsonb not null default '{}'::jsonb;

alter table public.user_settings
  drop constraint if exists user_settings_work_location_preferences_object_check,
  drop constraint if exists user_settings_daily_work_location_overrides_object_check;

alter table public.user_settings
  add constraint user_settings_work_location_preferences_object_check
    check (jsonb_typeof(work_location_preferences) = 'object'),
  add constraint user_settings_daily_work_location_overrides_object_check
    check (jsonb_typeof(daily_work_location_overrides) = 'object');
