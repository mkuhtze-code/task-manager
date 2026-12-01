-- Add an idempotent, transactional server-side trip creation path for MCP.
-- The request key is scoped to the workspace owner and is never exposed as a
-- general-purpose database write interface.

alter table public.trips
  add column if not exists integration_request_id uuid;

create unique index if not exists trips_user_integration_request_id_uidx
  on public.trips (user_id, integration_request_id)
  where integration_request_id is not null;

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
begin
  if p_end_date < p_start_date then
    raise exception 'Trip end date must not be before start date';
  end if;

  if p_intent not in ('work', 'personal') then
    raise exception 'Trip intent must be work or personal';
  end if;

  -- Serialize retries with the same owner/request key. The function runs in
  -- one transaction, so the trip and all of its day rows succeed or roll back.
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
      user_id, name, start_date, end_date, intent, integration_request_id
    ) values (
      p_user_id, p_name, p_start_date, p_end_date, p_intent, p_request_id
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
    'daysCreated', v_day_count,
    'alreadyExisted', v_existing
  );
end;
$$;

revoke all on function public.create_trip_with_days(uuid, uuid, text, date, date, text)
  from public, anon, authenticated;
grant execute on function public.create_trip_with_days(uuid, uuid, text, date, date, text)
  to service_role;
