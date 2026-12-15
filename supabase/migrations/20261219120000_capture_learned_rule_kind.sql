-- Learned capture rules now carry what kind of correction they are.
--
-- A word fix, a person's name, a job alias, a place alias and a learned time
-- phrase are different evidence. The kind is display and review metadata: the
-- interpretation layer still applies one deterministic rule list, and the
-- existing origin/evidence gates are unchanged.
--
-- Safe to apply twice: the column uses if not exists, the check is dropped by
-- name before it is added, and every existing row reads as a word rule.

alter table public.capture_learned_rules
  add column if not exists kind text not null default 'word';

alter table public.capture_learned_rules
  drop constraint if exists capture_learned_rules_kind_check;

alter table public.capture_learned_rules
  add constraint capture_learned_rules_kind_check
  check (kind in ('word', 'name', 'job', 'place', 'time'));

comment on column public.capture_learned_rules.kind is
  'What the rule corrects: a word, a person name, a job alias, a place alias or a time phrase.';
