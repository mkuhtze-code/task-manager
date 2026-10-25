-- Stage 5: due dates must not reuse surface_date, which hides future tasks.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS due_date date;

COMMENT ON COLUMN public.tasks.due_date IS
  'Optional deadline date. Does not control task visibility; surface_date remains the hide-until field.';
