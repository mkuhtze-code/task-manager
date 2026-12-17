-- Admin console: admin roles (owner, admin, support).
--
-- A user who is not in public.admins has the role `user`.
-- The earliest admin becomes `owner` so the console always has an owner.
-- Additive and safe to apply twice.

alter table public.admins add column if not exists role text not null default 'admin';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.admins'::regclass
      and conname = 'admins_role_check'
  ) then
    alter table public.admins
      add constraint admins_role_check check (role in ('owner', 'admin', 'support'));
  end if;
end
$$;

update public.admins
set role = 'owner'
where role = 'admin'
  and not exists (select 1 from public.admins where role = 'owner')
  and created_at = (select min(created_at) from public.admins);
