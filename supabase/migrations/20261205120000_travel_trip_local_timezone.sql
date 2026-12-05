-- Give every trip its own authoritative IANA timezone.
-- Existing trips inherit the workspace timezone once; future workspace setting
-- changes must not silently move an already-planned destination's clock.
alter table public.trips
  add column if not exists time_zone text;

update public.trips t
set time_zone = coalesce(nullif(us.timezone, ''), 'UTC')
from public.user_settings us
where us.user_id = t.user_id
  and t.time_zone is null;

update public.trips
set time_zone = 'UTC'
where time_zone is null;

alter table public.trips
  alter column time_zone set default 'UTC',
  alter column time_zone set not null;

create or replace function public.create_trip_with_days(
  p_user_id uuid,
  p_request_id uuid,
  p_name text,
  p_start_date date,
  p_end_date date,
  p_intent text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_trip public.trips%rowtype;
  v_existing boolean := false;
  v_day_count integer := 0;
  v_time_zone text := 'UTC';
begin
  if p_end_date < p_start_date then
    raise exception 'Trip end date must not be before start date';
  end if;

  if p_intent not in ('work', 'personal') then
    raise exception 'Trip intent must be work or personal';
  end if;

  select coalesce(nullif(timezone, ''), 'UTC')
    into v_time_zone
  from public.user_settings
  where user_id = p_user_id;

  if v_time_zone is null then
    v_time_zone := 'UTC';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_user_id::text || ':' || p_request_id::text, 0)
  );

  select * into v_trip
  from public.trips
  where user_id = p_user_id
    and integration_request_id = p_request_id;

  if found then
    v_existing := true;
    if v_trip.name is distinct from p_name
      or v_trip.start_date is distinct from p_start_date
      or v_trip.end_date is distinct from p_end_date
      or v_trip.intent is distinct from p_intent then
      raise exception 'Idempotency key was already used for different trip details';
    end if;
  else
    insert into public.trips (
      user_id, name, start_date, end_date, intent, integration_request_id, time_zone
    ) values (
      p_user_id, p_name, p_start_date, p_end_date, p_intent, p_request_id, v_time_zone
    )
    returning * into v_trip;
  end if;

  insert into public.trip_days (trip_id, date, day_start, day_end)
  select
    v_trip.id,
    day_date::date,
    case when p_intent = 'work' then time '07:30' else time '08:00' end,
    case when p_intent = 'work' then time '17:00' else time '20:00' end
  from generate_series(
    p_start_date::timestamp,
    p_end_date::timestamp,
    interval '1 day'
  ) as generated(day_date)
  where not exists (
    select 1 from public.trip_days existing_day
    where existing_day.trip_id = v_trip.id
      and existing_day.date = day_date::date
  );

  get diagnostics v_day_count = row_count;

  return jsonb_build_object(
    'tripId', v_trip.id,
    'name', v_trip.name,
    'startDate', v_trip.start_date,
    'endDate', v_trip.end_date,
    'intent', v_trip.intent,
    'timeZone', v_trip.time_zone,
    'daysCreated', v_day_count,
    'alreadyExisted', v_existing
  );
end;
$$;

revoke all on function public.create_trip_with_days(uuid, uuid, text, date, date, text)
  from public, anon, authenticated;
grant execute on function public.create_trip_with_days(uuid, uuid, text, date, date, text)
  to service_role;
