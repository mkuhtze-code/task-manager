-- Add an optional join link to meetings (e.g. a video call URL).
alter table public.meetings add column if not exists join_url text;
alter table public.meetings add column if not exists join_link text;
