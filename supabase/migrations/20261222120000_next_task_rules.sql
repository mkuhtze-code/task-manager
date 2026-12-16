-- Next-task owner rules.
--
-- Each row is one plain preference: before_task_id comes before after_task_id
-- for this owner. Evidence count grows when the same preference repeats.
-- The writing function keeps the old value when the reverse pair already
-- exists. Every read and write is owner-scoped by RLS. Team roles grant no
-- access to another user's rules or tasks.

create table if not exists public.next_task_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  before_task_id uuid not null references public.tasks(id) on delete cascade,
  after_task_id uuid not null references public.tasks(id) on delete cascade,
  before_label text not null default '',
  after_label text not null default '',
  evidence_count integer not null default 1 check (evidence_count >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint next_task_rules_user_pair_unique
    unique (user_id, before_task_id, after_task_id),
  constraint next_task_rules_distinct_tasks
    check (before_task_id <> after_task_id)
);

create index if not exists next_task_rules_user_updated_idx
  on public.next_task_rules (user_id, updated_at desc);

alter table public.next_task_rules enable row level security;

drop policy if exists "Users can read their next task rules" on public.next_task_rules;
create policy "Users can read their next task rules"
  on public.next_task_rules for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can add their next task rules" on public.next_task_rules;
create policy "Users can add their next task rules"
  on public.next_task_rules for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their next task rules" on public.next_task_rules;
create policy "Users can update their next task rules"
  on public.next_task_rules for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their next task rules" on public.next_task_rules;
create policy "Users can delete their next task rules"
  on public.next_task_rules for delete
  to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.next_task_rules to authenticated;
revoke all on public.next_task_rules from anon;

create or replace function public.record_next_task_preference(
  p_before uuid,
  p_after uuid,
  p_before_label text default '',
  p_after_label text default ''
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_existing public.next_task_rules%rowtype;
  v_row public.next_task_rules%rowtype;
  v_before_label text;
  v_after_label text;
begin
  if v_user is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_before is null or p_after is null or p_before = p_after then
    return jsonb_build_object('status', 'ignored', 'message', 'Choose two different open tasks.');
  end if;

  if not exists (
    select 1 from public.tasks
    where id = p_before and user_id = v_user and status <> 'done'
  ) or not exists (
    select 1 from public.tasks
    where id = p_after and user_id = v_user and status <> 'done'
  ) then
    raise exception 'Both tasks must belong to the owner and stay open.' using errcode = '42501';
  end if;

  -- A conflicting signal never overwrites the old value.
  select * into v_existing
  from public.next_task_rules
  where user_id = v_user
    and before_task_id = p_after
    and after_task_id = p_before
  limit 1;
  if found then
    return jsonb_build_object(
      'status', 'conflict',
      'rule', to_jsonb(v_existing),
      'message', 'Kept the earlier order rule. Remove or reverse it in Preferences to change it.'
    );
  end if;

  select coalesce(nullif(trim(p_before_label), ''), text, 'Task')
    into v_before_label
    from public.tasks
    where id = p_before and user_id = v_user;
  select coalesce(nullif(trim(p_after_label), ''), text, 'Task')
    into v_after_label
    from public.tasks
    where id = p_after and user_id = v_user;

  insert into public.next_task_rules (
    user_id, before_task_id, after_task_id, before_label, after_label, evidence_count
  )
  values (
    v_user, p_before, p_after, coalesce(v_before_label, 'Task'), coalesce(v_after_label, 'Task'), 1
  )
  on conflict (user_id, before_task_id, after_task_id)
  do update set
    evidence_count = public.next_task_rules.evidence_count + 1,
    before_label = excluded.before_label,
    after_label = excluded.after_label,
    updated_at = now()
  returning * into v_row;

  return jsonb_build_object('status', 'saved', 'rule', to_jsonb(v_row));
end;
$$;

revoke all on function public.record_next_task_preference(uuid, uuid, text, text) from public;
revoke all on function public.record_next_task_preference(uuid, uuid, text, text) from anon;
grant execute on function public.record_next_task_preference(uuid, uuid, text, text) to authenticated;

comment on table public.next_task_rules is
  'Owner-scoped plain ordering rules learned from Not this one and owner reorder. Conflicting automatic signals keep the old rule.';
