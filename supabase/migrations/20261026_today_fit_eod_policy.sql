-- Persist the user's Today fit strictness choice.
-- The default preserves Phase 1 behaviour for existing users.
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS today_fit_eod_policy text NOT NULL DEFAULT 'allow_start_carry';

ALTER TABLE public.user_settings
  ALTER COLUMN today_fit_eod_policy SET DEFAULT 'allow_start_carry';

UPDATE public.user_settings
SET today_fit_eod_policy = 'allow_start_carry'
WHERE today_fit_eod_policy IS NULL;

ALTER TABLE public.user_settings
  ALTER COLUMN today_fit_eod_policy SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.user_settings'::regclass
      AND conname = 'user_settings_today_fit_eod_policy_check'
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_today_fit_eod_policy_check
      CHECK (today_fit_eod_policy IN ('allow_start_carry', 'strict_finish'));
  END IF;
END $$;
