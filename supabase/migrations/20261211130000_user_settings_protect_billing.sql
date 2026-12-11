-- Close the billing and storage-quota holes on user_settings.
--
-- The RLS policy "own settings" gives a signed-in user full row access
-- (SELECT, INSERT, UPDATE, DELETE) to their own row. RLS does not protect
-- columns, so a client could set account_tier = 'premium' or
-- billing_status = 'active' and get paid features for free.
--
-- The same gap allowed a delete-then-insert path: the client deletes the
-- row, then inserts a new one with a raised storage_limit_bytes (and resets
-- the usage counter to 0, which also lifts the quota). The older storage
-- trigger covers UPDATE only, so it never saw the insert.
--
-- This guard covers INSERT and UPDATE:
--   * INSERT is forced back to the default billing state and the default
--     storage limit, and the usage counter is rebuilt from the media rows
--     that already exist, so deleting the row cannot reset metering.
--   * UPDATE keeps the old billing values. Storage values on UPDATE are
--     already restored by user_settings_protect_storage_bu.
--
-- Writes by service_role (the Stripe webhook, the storage adjuster) and by
-- the dashboard / SQL editor (no JWT role) are left alone.

CREATE OR REPLACE FUNCTION public.user_settings_protect_billing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recomputed_used bigint;
BEGIN
  -- Only signed-in clients and anonymous callers are untrusted here.
  IF COALESCE(auth.role(), '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.account_tier := 'free';
    NEW.billing_status := 'none';
    -- Matches the column default set in 20260923090000_storage_quota.sql.
    NEW.storage_limit_bytes := 32212254720;

    -- adjust_user_storage() seeds a new row with the first file's size and
    -- signals that with this flag. Any other insert must not set usage.
    IF COALESCE(current_setting('dokkit.storage_adjust', true), '') <> '1' THEN
      SELECT COALESCE(SUM(size_bytes), 0)
        INTO recomputed_used
        FROM (
          SELECT COALESCE(size_bytes, 0) AS size_bytes
            FROM public.meeting_media
           WHERE user_id = NEW.user_id
          UNION ALL
          SELECT COALESCE(size_bytes, 0) AS size_bytes
            FROM public.job_media
           WHERE user_id = NEW.user_id
        ) media;
      NEW.storage_used_bytes := recomputed_used;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  NEW.account_tier := OLD.account_tier;
  NEW.billing_status := OLD.billing_status;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_settings_protect_billing_biu ON public.user_settings;
CREATE TRIGGER user_settings_protect_billing_biu
  BEFORE INSERT OR UPDATE ON public.user_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.user_settings_protect_billing();
