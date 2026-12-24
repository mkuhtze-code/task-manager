# Backup and recovery

The working backup and restore runbook is
[docs/operations/BACKUP_AND_RESTORE.md](../operations/BACKUP_AND_RESTORE.md).

## Current setup

| Component | Backup mechanism | Notes |
|-----------|------------------|-------|
| Dokkit app database (`public` schema + migration history) and `auth.users` rows | Nightly GitHub Actions `pg_dump` to the private Supabase Storage bucket `database-backups` | Two files per date: app dump and `-auth-users.dump`. Newest 7 dates are named `daily-set-*`. 30 dates are kept. |
| Restore proof | Weekly GitHub Actions restore into a throwaway local Supabase Postgres | Checks non-zero rows in tasks, meetings, jobs (projects), user_settings (profiles) and integration_proposals. |
| Backup status | Admin → Database status line read from small JSON files in the same private bucket | No database table is added. |
| Off-platform copy (optional) | Vercel cron at 03:00 UTC copies the newest dump pair and README to the owner's own Google Drive folder; manual button too | Uses the existing `drive.file` Google Drive connection. Keeps 30 dates, newest 7 `daily-set-*`, deletes only files Dokkit created. Setting stored in `admin_system_settings` key `drive_backup`; no schema change. |
| Supabase Postgres provider backups / PITR | Not enabled (plan-dependent) | Owner decision. Supabase reports no downloadable backups and PITR is disabled for this project. |
| Supabase Auth sessions / OAuth links and Storage objects | Not in the dumps | Sessions and provider links may need reconnecting. Storage files must be copied separately. |
| GitHub | Source of truth for code | |
| Vercel env vars | Manual export / password manager | Document critical keys offline securely. |
| Stripe | Stripe-hosted billing history | Customer/sub ids also in Dokkit tables. |

## Targets (launch stage — not enterprise SLA)

| Metric | Target |
|--------|--------|
| RPO | ≤ 24 hours for the app database (nightly dump) |
| RTO | ≤ 8 hours for core Auth + Today (best effort, single-operator) |

## Restore drill

The weekly workflow proves the newest dump loads and has key data. For a full
restore to a new Supabase project, follow the steps in the runbook above.
After any restore: verify Auth login, one task CRUD, billing summary, webhook
health, and that Storage files were copied if needed.

## If production DB disappeared tonight

1. Follow the restore runbook: load the newest `daily-set-*` dump into a new
   Supabase project.
2. Recreate Auth users and copy needed Storage files.
3. Redeploy app from GitHub `main` on Vercel with the new Supabase values.
4. Confirm env vars present.
5. Reconcile Stripe → `billing_*` / `user_settings` if drift (webhook replay / support tools).
6. Notify users only if data loss window is material.
