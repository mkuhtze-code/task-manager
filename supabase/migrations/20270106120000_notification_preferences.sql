-- Notification preferences and delivery ledger.
--
-- Adds the per-type switches, quiet hours and reminder times that both the
-- web Preferences screen and the Android app read, plus a service-role-only
-- ledger used by the web push tick for dedupe, snooze and stale cancels.

alter table public.user_settings
  add column if not exists notify_tasks boolean not null default true,
  add column if not exists notify_meetings boolean not null default true,
  add column if not exists notify_incoming boolean not null default true,
  add column if not exists notify_daily_plan boolean not null default true,
  add column if not exists quiet_hours_enabled boolean not null default true,
  add column if not exists quiet_start time not null default '21:00',
  add column if not exists quiet_end time not null default '07:00',
  add column if not exists daily_plan_time time not null default '08:00',
  add column if not exists task_reminder_time time not null default '09:00',
  add column if not exists meeting_reminder_mins int not null default 15;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_settings_meeting_reminder_mins_check'
  ) then
    alter table public.user_settings
      add constraint user_settings_meeting_reminder_mins_check
      check (meeting_reminder_mins in (5, 10, 15, 30, 60));
  end if;
end $$;

create table if not exists public.notification_ledger (
  user_id uuid not null references auth.users(id) on delete cascade,
  dedupe_key text not null,
  kind text not null check (kind in ('task', 'meeting', 'incoming', 'daily_plan')),
  entity_id uuid,
  fired_at timestamptz,
  snoozed_until timestamptz,
  active boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, dedupe_key)
);

create index if not exists notification_ledger_by_user_updated
  on public.notification_ledger (user_id, updated_at desc);

alter table public.notification_ledger enable row level security;

-- No client policies: the ledger is read and written only by the service-role
-- notification tick and the signed notification action endpoint.
