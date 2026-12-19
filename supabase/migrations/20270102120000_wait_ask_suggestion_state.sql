-- One-time receipts for the quiet new-ask window suggestion on Today.
-- The columns update an existing wait row only. No ask is sent or created.

alter table public.waiting_items
  add column if not exists ask_window_seen_at timestamptz,
  add column if not exists ask_window_confirmed_at timestamptz;
