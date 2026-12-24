# Backup and restore runbook

This runbook covers the backup of the live Docket database. It uses plain words.
The backup is a copy of the Dokkit app database, stored away from the database
itself. A weekly check proves that the newest copy can be loaded into a
throwaway database.

## Where the dumps are

- Private Supabase Storage bucket: `database-backups` in the Docket project.
- Optional second copy in the owner's own Google Drive, in the `Dokkit Backups`
  folder or a folder the owner picks. See **Google Drive copy** below.
- Each backup date has two compressed `pg_dump` custom-format files:
  - `...dokkit-docket-YYYY-MM-DD.dump`: all Dokkit app tables, functions,
    policies and data in the `public` schema, plus the migration history in
    `supabase_migrations`.
  - `...dokkit-docket-YYYY-MM-DD-auth-users.dump`: the `auth.users` rows only,
    so sign-in accounts survive a restore and foreign keys to `auth.users`
    stay valid.
- The newest 7 dates have names that start with `daily-set-`, for example
  `daily-set-dokkit-docket-2026-12-24.dump`. Grab both files for that date.
- Older dates have names that start with `archive-`. The job keeps 30 dates
  in total and deletes the oldest after each nightly run.
- The last backup time, size and dump name show on **Admin → Database**. The
  last restore check and its row counts show there too. These lines are read
  from two small JSON files in the same private bucket. No database table is
  used.

## How to list the dumps

In a browser: open the Supabase dashboard for the Docket project, then go to
**Storage → database-backups**. The file names sort by date.

From a terminal (needs the same repo secrets in the environment):

```sh
node -e "import('./scripts/lib/backupStorage.mjs').then(async s => { const c = s.readStorageConfig(); console.log((await s.listObjects(c, 'database-backups')).join('\n')); })"
```

## Who does what

- **GitHub Actions** runs the nightly backup at 02:15 UTC and the weekly restore
  check at 03:30 UTC on Sunday. A failed job sends GitHub's normal failure
  email to the repo owner. The job run log has the exact error.
- **The owner (mkuhtze)** adds the repo secrets and watches for failed workflow
  emails. He also decides whether to pay for Supabase's own backups or
  point-in-time recovery.
- **The owner** runs a restore into a new Supabase project if the live project
  is lost. Follow the steps below.
- **Any maintainer** can run either job by hand from GitHub **Actions →
  Nightly database backup → Run workflow** or **Weekly restore check → Run
  workflow**.

## Run the checks by hand

Backup now (the normal scheduled command):

```sh
BACKUP_DATABASE_URL="postgresql://..." \
NEXT_PUBLIC_SUPABASE_URL="https://<project>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="..." \
npm run backup:db
```

Save a dump to a local file without uploading it:

```sh
BACKUP_DATABASE_URL="postgresql://..." \
node scripts/backup-database.mjs --output ./daily-set-dokkit-docket-YYYY-MM-DD.dump
```

Restore check against a disposable database:

```sh
node scripts/restore-check.mjs \
  --latest \
  --database-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
```

Or check a dump file already on disk:

```sh
node scripts/restore-check.mjs \
  --file ./daily-set-dokkit-docket-YYYY-MM-DD.dump \
  --database-url "postgresql://postgres:postgres@127.0.0.1:54322/dokkit_restore_test"
```

The check reads the dump archive first, loads the app schema, auth users and
app data into the disposable database, then requires non-zero rows in the key
Dokkit tables. Dokkit has no `project` or `profile` table, so the check uses
the real tables that hold that data: `jobs` for projects and `user_settings`
for profiles.

## Restore to a new Supabase project

1. Create a new Supabase project in the same region if possible.
2. Open the new project's **Connect** panel and copy the Postgres session
   pooler connection string. Keep it private.
3. In the old project's **Storage → database-backups**, download both files
   whose names start with `daily-set-` for the same date:
   `daily-set-dokkit-docket-YYYY-MM-DD.dump` and
   `daily-set-dokkit-docket-YYYY-MM-DD-auth-users.dump`.
4. Check both files before you load them. They must not be empty:

   ```sh
   ls -l daily-set-dokkit-docket-YYYY-MM-DD*.dump
   pg_restore --list daily-set-dokkit-docket-YYYY-MM-DD.dump | head
   pg_restore --list daily-set-dokkit-docket-YYYY-MM-DD-auth-users.dump | head
   ```

5. Load them into the new project. The new project already has the Supabase
   `auth` schema. Load the app schema first, then the auth users, then the app
   data, then the constraints. Do not point this at a project that already
   holds live data.

   ```sh
   APP=daily-set-dokkit-docket-YYYY-MM-DD.dump
   AUTH=daily-set-dokkit-docket-YYYY-MM-DD-auth-users.dump
   DB="postgresql://..."
   pg_restore --no-owner --no-privileges --section=pre-data --dbname "$DB" "$APP"
   pg_restore --no-owner --no-privileges --dbname "$DB" "$AUTH"
   pg_restore --no-owner --no-privileges --section=data --dbname "$DB" "$APP"
   pg_restore --no-owner --no-privileges --section=post-data --dbname "$DB" "$APP"
   ```

6. Check the key tables in the new project with SQL or `psql`:

   ```sql
   select 'tasks' as name, count(*) from public.tasks
   union all select 'meetings', count(*) from public.meetings
   union all select 'jobs', count(*) from public.jobs
   union all select 'user_settings', count(*) from public.user_settings
   union all select 'integration_proposals', count(*) from public.integration_proposals;
   ```

   Every count must be non-zero. Compare them with the last restore check line
   on Admin → Database if you have it.
7. Point the app at the new project: set `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in the Vercel
   project settings, then redeploy from GitHub `main`.
8. Check that sign-in works in the new project. The `auth.users` rows are
   restored, but auth sessions and OAuth identity links are not. Users may need
   to reset their password or reconnect Google sign-in. If auth user insert
   fails because the new project has a different auth schema, use Supabase
   Auth admin tools, sign-in links or invites to recreate users.
9. Open the app and check one task, one job and one meeting. Check that a new
   capture saves.
10. Copy any Storage files you still need from the old project if it is
    reachable. Storage objects are not part of the database dump.

## Google Drive copy (optional)

**Admin → Database → Google Drive backup** can copy the same nightly dump
files to the owner's own Google Drive. This puts a copy off the Supabase
platform. The Supabase bucket backup still runs on its own every night.

How it works:

- It uses the existing Google Drive connection with the narrow `drive.file`
  scope. If no Google Drive account is connected, the switch stays off and
  the page says "Connect Google Drive to use this."
- Turn on **Also back up to Google Drive**. Dokkit makes a folder named
  `Dokkit Backups` the first time, or use **Choose folder** to pick another
  folder with Google Picker. Dokkit only writes inside that folder and never
  reads or changes files outside it.
- A Vercel cron calls `/app/api/backups/drive` at 03:00 UTC, after the 02:15
  UTC Supabase bucket backup. It uploads the newest dump pair with the owner's
  saved Google refresh token. The cron needs the normal production deploy; if
  `CRON_SECRET` is set, Vercel sends it as a Bearer token.
- **Back up to Drive now** runs the same copy by hand so the owner can test it
  in seconds.
- Each copy is the two dump files for the newest date, named
  `daily-set-dokkit-docket-YYYY-MM-DD.dump` and
  `daily-set-dokkit-docket-YYYY-MM-DD-auth-users.dump`, plus a plain text file
  `Dokkit Backups README.txt` with the date, privacy note and restore steps.
- Rotation keeps 30 backup dates. The newest 7 are named `daily-set-*`, older
  ones are renamed `archive-*`, and older dates beyond 30 are deleted. Dokkit
  marks every file it creates. It never renames or deletes a file without
  that marker, even if the name looks like a dump.
- Privacy: a backup file contains all of the account's data. It lives in the
  owner's own Google Drive and is visible to whoever can see that Drive.
  Dokkit does not create sharing links. Keep the folder private.
- If Google permission is revoked or expires, the Admin page says "Google
  Drive needs reconnecting" and the Supabase bucket backup keeps working.
  Reconnect Google Drive in **Connections**, then use **Back up to Drive now**.
- The setting is stored in the existing `admin_system_settings` table under
  key `drive_backup`. No database schema change is needed.

To restore from Google Drive, download the two `daily-set-*` files for one date
and follow **Restore to a new Supabase project** below. The README in the
folder also lists the commands.

## What this backup does not cover

- Supabase Auth sessions and OAuth identity links. `auth.users` rows are in
  the companion dump, but sessions and provider links are not.
- Supabase Storage files, such as inbound email attachments and media. Copy
  them separately.
- Supabase's own daily backups and point-in-time recovery (PITR). Those are a
  paid Supabase plan feature and only the owner can choose them.
- Secrets in Vercel and GitHub. Keep a private copy in a password manager.

## Changes to backups or restore checks

The code lives in:

- `scripts/backup-database.mjs` and `scripts/restore-check.mjs`
- `scripts/lib/backupPlan.mjs` and `scripts/lib/backupStorage.mjs`
- `.github/workflows/backup-database.yml` and
  `.github/workflows/restore-check.yml`
- `lib/admin/backupStatus.ts` (Admin → Database status line)
- `lib/backups/driveRotation.ts`, `lib/backups/driveSettings.ts`,
  `lib/backups/googleDriveBackup.ts` and `lib/backups/driveBackupRunner.ts`
  (optional Google Drive copy)
- `app/api/admin/backups/drive/route.ts` (settings and manual button),
  `app/api/backups/drive/route.ts` (Vercel cron) and `vercel.json`
