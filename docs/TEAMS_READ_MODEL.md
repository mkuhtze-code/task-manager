# Teams read model (PR 10)

**Status:** current as of PR 16 (2026-12-12)
**Scope:** schema, RLS and read rules only. No routes and no UI.

## 1. Owner truth

`public.teams.owner_id` is the only place ownership lives.

- A membership role is `admin` or `member`. It never grants ownership.
- The owner is an admin through `owner_id`, with or without a membership row.
- A legacy `owner` membership row is converted to `admin` by the migration, so the
  owner keeps every power and loses nothing. Before that, a team with no `owner_id`
  takes its earliest active owner row as the owner. A team with no active owner row
  stays ownerless and has no owner powers.
- An admin cannot become the owner: no role can grant it, and only the owner may
  update the team row.
- The owner can change `owner_id`. That is a hand-over by the owner, not an admin
  path. The app offers no transfer action in PR 10.

## 2. Tables

`supabase/migrations/20261212120000_teams_read_model.sql` makes the repo the source of truth
for the two tables that only existed in the live project.

`public.teams`

| Column | Meaning |
|---|---|
| `id` | Team identity |
| `name` | Display name |
| `owner_id` | The owner, and the only owner truth |
| `created_at`, `updated_at` | Times |

`public.team_members`

| Column | Meaning |
|---|---|
| `team_id`, `user_id` | One row per person per team |
| `role` | `admin` or `member` |
| `status` | `active`, `invited` or `removed` |
| `joined_at` | When the person joined |

The migration is safe to apply twice: tables use `if not exists`, columns use
`add column if not exists`, every policy on both tables is cleared first, and the
role update is a no-op after the first run. It changes live rows in two ways:

- a team with no `owner_id` takes the earliest active `owner` row as its owner;
- a legacy `owner` role row becomes `admin`, and any other unknown role becomes
  `member`.

It also clears every older policy on both tables. Policies are OR'd, so a stale
permissive rule with another name would otherwise survive beside the new set.

## 3. RLS rules

Both tables have row level security on.

| Policy | Table | Rule |
|---|---|---|
| `teams read by members` | teams | select when the owner (direct `owner_id`) or an active member |
| `teams created by owner` | teams | insert only by a paid person, as themselves |
| `teams updated by owner` | teams | update by the owner only |
| `teams deleted by owner` | teams | delete by the owner |
| `team members read by team` | team_members | select when an active member, the owner, or own row |
| `team members added by admins` | team_members | insert by an admin or the owner |
| `team members updated by admins` | team_members | update by an admin or the owner |
| `team members removed by admins or self` | team_members | delete by an admin, the owner, or the person leaving |
| `deny oauth clients direct data api access` | both | restrictive: no row for a `client_id` claim |

The predicates `is_team_owner`, `is_team_member` and `is_team_admin` are
`security definer` with a fixed `search_path`, so a policy that reads `team_members`
does not recurse. All three return false for an OAuth client (`client_id` claim).
Both tables also carry the restrictive `client_id` rule that the 20261201110000
migration added to every table that existed then. These tables are newer, so the
team migration adds it. A `client_id` claim now gets no direct Data API row,
including the person's own membership row.

The team read policy compares `owner_id = auth.uid()` directly instead of calling
`is_team_owner`. A SELECT policy also checks rows returned by `INSERT ... RETURNING`.
The helper's subquery cannot see the row being inserted yet, so the helper form
rejected team creation with a return row. The direct compare accepts the new row,
and a later `select` still goes through the same rule.

- `is_team_owner` reads `teams.owner_id`.
- `is_team_member` reads an `active` row only.
- `is_team_admin` is true for the owner or an active `admin` row.

Not covered here: a team must never lose its last owner. The owner cannot lose
access, because access comes from `owner_id`, not a row. Transferring ownership is
a deliberate owner action and is not built in PR 10.

## 4. Read model

`lib/teams/readModel.ts` is pure and takes a store:

- `listTeamsForUser(store, userId)` returns teams the person owns or actively joined.
- `getTeamForUser(store, userId, teamId)` returns one team or null.
- `buildTeamReadModel` reads `owner_id` first, then the viewer's row.

Rules:

- owner: invite, manage members, delete the team;
- admin: invite and manage members, not delete the team;
- member: no management action;
- an unknown role becomes `member`; a legacy `owner` row reads as `admin`;
- invited and removed rows are not seats and are not listed;
- the owner always holds one of the five seats, with or without a membership row;
- only `owner_id` marks a member as the owner in the list.

## 5. Entitlement

`lib/teams/entitlements.ts`:

- `resolveTeamEntitlements({ accountTier, billingStatus, teamsInUse })` returns
  `canCreateTeam`, the plan limits and the teams remaining.
- `canAddTeamMember({ entitlements, activeSeats })` says `no_team_plan` or
  `seat_limit_reached` with a reason.

The plan is provisional: one team, five active seats, entitlement-only. PR 16 owns the
final numbers. No billing object is created.

The team insert policy also asks `public.user_is_pro()`, so a free account cannot
create a team through the Data API even though the app would not offer the action.
`activeSeats` counts the owner even when no row exists, so removing the owner's row
cannot free a seat. The accept route enforces the five-seat limit in a database
function (PR 13). The create and invite routes check it in the service. Direct Data
API writes are not covered; PR 16 owns any stronger rule.

## 6. Tests

- `lib/teams/__tests__/schema.test.ts` — source checks on the migration: both tables,
  rerunnable columns, the two-role rule, the legacy row conversion, the eight rules,
  the two OAuth restrictions, no policy that names an owner role, and no anonymous
  access.
- `lib/teams/__tests__/readModel.test.ts` — ownership comes from `owner_id`, an admin
  cannot become the owner, a legacy owner row is only an admin, the owner reads without
  a row, capabilities per role, the owner always counts as a seat, teams are scoped and
  ordered.
- `lib/teams/__tests__/acceptMigration.test.ts` — source checks on the atomic accept
  function: the team lock, the seat count, the invited-only update and the grants.
- `lib/teams/__tests__/entitlements.test.ts` — free, paid, trusted tester, grace,
  canceled, team count and seat limit.
- `lib/billing/_tests_/entitlements.test.ts` — `canCreateTeam` follows the paid plan.

`scripts/test-teams-rls.mjs` runs the migration and `supabase/tests/teams_rls.sql` on a
real PostgreSQL server. It builds a Supabase-shaped `auth` schema, the legacy team
shape with an `owner` row and no `owner_id`, then checks every actor: owner, admin,
member, invited, removed, outsider, free account and OAuth client. It applies the
migration twice, so a rerun must hold. The CI job `Team RLS (real Postgres)` runs it
against PostgreSQL 16 on every push and pull request.

`scripts/test-team-accept-atomic.mjs` runs the atomic accept check on the same kind
of disposable PostgreSQL. It starts two accepts at once with one free seat and
checks that one joins, one gets `full`, and the team holds five seats. It also
checks that only the service role may call the function.

`scripts/test-teams-rls-supabase.mjs` runs the same scenario on a disposable hosted
Supabase project. It uses the hosted `auth.users` table and the hosted `auth.uid()` and
`auth.jwt()` functions, not stubs. It applies `supabase/schema.sql` and the 49 older
migrations, so the older restrictive OAuth policy exists on the app tables before the
team migration runs. It then seeds hosted auth users and the shared legacy fixture
(`supabase/tests/teams_rls_legacy.sql`) and runs the scenario twice.
The run passed on PostgreSQL 17.12. The script refuses a project that is not empty and
needs `ALLOW_TEAMS_RLS_SUPABASE=1`. Delete the project after the run.

The first real run found two defects, both fixed:

- team creation through `INSERT ... RETURNING` failed because the SELECT policy
  called `is_team_owner`, whose subquery cannot see the new row. The policy now
  compares `owner_id` directly.
- an OAuth client could read its own membership row, because the older restrictive
  `client_id` policy was never added to these newer tables. Both tables now carry it.

## 7. Not built in PR 10

PR 10 added no create, invite, member, job or offer flow, and no route or screen. The
Supabase store that the read model needs arrived with PR 11.

## 8. Create and invite (PR 11)

Two service-role routes use the read model:

- `POST /api/teams` creates the caller's team. The body is `{ name }`. The name is
  trimmed and must be 1 to 100 characters. The caller must have a team plan and no
  team yet. The caller becomes `owner_id`; no membership row is needed.
- `POST /api/teams/[teamId]/members` invites one person. The body is
  `{ email, role? }`, where `role` is `admin` or `member`. The caller must be the owner
  or an active admin. The email must belong to a Dokkit account.

The invite checks the seat limit with `canAddTeamMember` and the model's
`activeSeats`, using the owner's plan. The owner always holds a seat, so a full team
cannot take another invite. An invited row is not a seat until the person joins.

The team insert also fills the live legacy `teams.created_by` column with the owner
id. The live table declares that column NOT NULL and the repo never did, so a create
failed with a database error. `20261216120000_teams_created_by.sql` declares the
column for a fresh database, gives old rows their owner and relaxes the rule.

A write that throws on a team route is saved to `error_logs` with `logError`, so
`/app/admin/errors` shows it with the user id and the database `code`, `details`
and `hint`. The route labels are `teams:create`, `teams:invite`,
`teams:invite-accept`, `teams:invite-decline`, `teams:invite-resend`,
`teams:invite-cancel`, `teams:member-role` and `teams:member-remove`. The invite
label saves a masked email, never the full address.

A removed person can be invited again. An active member or an existing invite
returns a conflict. The duplicate check runs before the seat check, so a full team
still says that the person is already invited.

An invite does not hold a seat, so a team can have more pending invites than free
seats. The accept route checks the seat count again when a person joins (atomic in
PR 13).

`lib/teams/store.ts` implements `TeamReadStore` plus the writes the routes need.
`lib/teams/service.ts` holds the rules and takes a store, so tests use an in-memory
store and no network. Route tests mock the auth check and the store.

Not built in PR 11: no accept or decline flow, no membership list route, no screen, no
invite email, and no live Supabase or browser run. The route code is checked with
mocked tests only.

The one-team limit and the create and invite seat checks are route checks, not
database rules. Two concurrent create requests from the same paid account can both
pass. The accept route uses a database rule (PR 13). PR 16 owns any stronger rule.
The email lookup pages the auth admin list until its last page.

## 9. Accept an invite (PR 12, atomic in PR 13)

`POST /api/teams/[teamId]/members/accept` has no body. The caller must hold an
`invited` row for that team. The route never reads a user id from the body.

- No row, or a removed row -> 404.
- An active row -> 409; the caller is already a member.
- The route reads the team and the owner's plan. A free owner plan -> 403.
- The service calls `public.accept_team_invite`, and the database does the seat
  check and the write in one transaction.
- The function locks the team row first. Two accepts for one team wait in turn.
  It counts every active row, plus the owner when they have no active row.
  Invited and removed rows do not count. A full team -> 409, and the row stays
  `invited`.
- The function sets the row to `active` only if it is still `invited`, and sets
  `joined_at` to the join time.
- Returns 200 with the team read model. The caller now appears as an active member
  and `activeSeats` includes them.

Only the service role may execute the function. Direct Data API calls cannot skip
the plan check or pass a different seat limit. A different account still cannot
accept another person's invite, because the service passes the verified caller id.
That account has no row on the team, so the route returns 404 with "This invite is
not for this account. Sign in with the email address that received the invite."
The invite list is keyed to the caller, so the wrong account also sees an empty
list with the same hint to check the address.

Not built in PR 12 or PR 13: no decline flow and no invite email. PR 14 adds the
invite list route and the Account screen. The guarantee covers the accept route. A
missing or non-positive seat limit fails closed. A direct Data API insert of an
active row by an admin is outside the guarantee; PR 16 owns a stronger database
rule.

## 10. Pending invites (PR 14)

`GET /api/teams/invites` has no body and returns:

```json
{
  "invites": [
    { "teamId": "...", "teamName": "Crew", "role": "member" }
  ]
}
```

The caller comes from `verifyUser`; the route reads no user id from the request.
The service keeps only the caller's rows with status `invited`, so active and
removed rows are not listed. It loads the team names from `teams`, sorts by name,
and skips a missing team. A legacy `owner` role reads as `admin`.

In the app, Account has a Teams section. It lists each pending invite with the
role and an Accept button. Accept calls the existing
`POST /api/teams/[teamId]/members/accept`; the list supplies the team id, so the
person needs no invite link. A rejected accept shows the server message and leaves
the invite in the list. The empty state says `No pending invites.`

`components/__tests__/teamInvites.test.tsx` covers the list, the accept action,
the rejected accept and the empty state with mocked fetches. The screen was
checked in a browser with a mock session and mock invites. No live Supabase run
or live invite flow was made.

Not built in PR 14: no decline flow, no invite email, no active team list, no
member list and no team screen. PR 15 adds the active team list.

## 11. Your teams (PR 15)

`GET /api/teams` returns the teams the caller owns or actively belongs to:

```json
{
  "teams": [
    { "teamId": "...", "teamName": "Crew", "role": "owner" }
  ]
}
```

The caller comes from `verifyUser`; the route reads no user id from the request.
`role` is `owner`, `admin` or `member`. Ownership comes from `teams.owner_id`, so
an owner sees the team without a membership row. Invited and removed rows are not
listed. A missing team is skipped. The response has `Cache-Control: no-store`.

The service reuses `listTeamsForUser`, so the same scope guards this list. It
maps each team to the narrow fields the screen needs and sorts by name.

In Account, the Teams section has two cards: `Your teams` and `Team invites`.
After a successful accept, the invite leaves its card and the active list loads
again, so the joined team appears without a page reload. A failed accept keeps
the invite and shows the server message.

`components/__tests__/teamsPanel.test.tsx` covers the active list, the accept
move and both empty states with mocked fetches. `lib/teams/__tests__/service.test.ts`
covers the owned and active scope, and `app/api/teams/route.test.ts` covers the
GET route. The screen was checked in a production build with a mock session,
mock teams and mock invites. No live Supabase run or live invite flow was made.

Not built in PR 15: no team screen, no member list, no decline flow and no invite
email.

## 12. Invite email (PR 16)

After `inviteTeamMember` saves the `invited` row, the invite route passes
`sendTeamInviteEmail` to the service. The service sends one email after the
write. If the email fails, the service logs the error and the invite stays. The
route still returns 201.

The email uses the existing Resend helper. It has the team name, the role, and a
link to `${NEXT_PUBLIC_APP_URL}/app/account?section=teams`. `appBaseUrl()` adds
the `/app` base path, so the link opens the app and not the marketing site. The
Account page opens the Teams section from that query. The email contains no team secret and no invite
token. The recipient can only accept after signing in to their own account. If
the recipient is signed out, `/app/account` shows the sign-in and sign-up screen
(AuthScreen), so a new invitee can make an account and then accept.

Configuration: `RESEND_API_KEY`, `EMAIL_FROM` and `NEXT_PUBLIC_APP_URL`. If the
email settings are missing, the send fails and the invite is still saved.

Tests cover the email content and link, HTML escaping, a failed send, the sender
being called after the row is saved, and the invite surviving a failed send. No
live email was sent.

## 13. Team screen (PR 17)

`GET /api/teams/[teamId]` returns one team the caller owns or actively belongs
to. The service uses `getTeamForUser`, so an outsider gets 404. The response has
`Cache-Control: no-store`.

Each member has `userId`, `role`, `isOwner`, `isViewer`, `joinedAt`, and the
`email` and `displayName` from the auth user. If the auth lookup fails, both are
null. The owner is always in the list, even when they have no membership row.
The owner is listed first, then admins, then members.

The Account `Your teams` rows link to `/teams/[teamId]`. The team screen shows
the name, the viewer role, the active seat count and the member list. It is
read-only in PR 17.

Tests cover the owner row, member names, email fallback, outsider access, the
route status codes and the screen view. No live Supabase run was made.

## 14. Member roles and removal (PR 18)

The owner can change any member between `admin` and `member`, and can remove
any member. An admin can change or remove a member, but not another admin. The
owner cannot be changed or removed, and nobody can change or remove themselves.

`PATCH /api/teams/[teamId]/members/[memberId]` with `{ "role": "admin" }` or
`{ "role": "member" }` changes a role. `DELETE` on the same path removes the
member. Both return the fresh team and `Cache-Control: no-store`.

Removal sets the row to `removed`. The row and its history stay, the seat is
freed, and the person loses access. A removed person can be invited again.

The team screen shows the actions only when the viewer may use them. Remove is
two steps: `Remove`, then `Confirm remove`. The screen sends the request and
shows the returned team, or the service error.

Tests cover owner promotion, admin limits, the owner and self guards, the seat
count after removal, access loss, stale writes, route status codes and the
screen actions. No live Supabase run was made.

## 15. Pending invites for managers (PR 19)

`GET /api/teams/[teamId]` now includes `pendingInvites` when the caller can
manage members. A plain member gets an empty list. Each invite has `userId`,
`role`, `email` and `displayName`.

`POST /api/teams/[teamId]/invites/[memberId]` sends the invite email again. The
row does not change. If the email fails, the response has
`{ "emailSent": false }` and the invite stays. `DELETE` on the same path marks
the invite `removed` and returns the remaining invites.

The team screen shows a `Pending invites` card to the owner and admins. It
shows `Resend` and a two-step `Cancel invite`. The empty state is
`No pending invites.`

Tests cover manager-only visibility, resend success and failure, cancel, denied
acceptance after cancel, route status codes and the screen actions. No live
Supabase run was made.

## 16. Decline an invite (PR 20)

The invited person can decline their own invite from Account Teams. The caller
never sends a user id: the service uses the session user.

`POST /api/teams/[teamId]/members/decline` marks the invited row `removed` and
returns `{ "declined": true }` with `Cache-Control: no-store`. The invite
leaves the Account list and the manager's pending list. The person can be
invited again. An active member gets 409; a missing or removed invite gets 404.

The Account invite row has `Decline` and then `Confirm decline`, with `Keep` to
cancel. The Accept button is hidden while the person confirms.

Tests cover the successful decline, the pending-list removal, the active and
missing guards, the route status codes, and the screen confirmation. No live
Supabase run was made.

## 17. Seat use and plan limit (PR 21)

`GET /api/teams/[teamId]` now includes `seatLimit`, read from the owner's plan
through `resolveTeamEntitlements`. The value is 5 on the current paid plan and
0 when the plan has no team seats.

The team screen shows `N of M seats used.` When the active seats reach the
limit it also shows `All seats are in use. Remove a member to free one.` A plan
with no seats shows `This team has no seat allowance on the current plan.`

Invites already stop at the same limit in `inviteTeamMember`; this layer only
makes the count visible. Tests cover the limit on the read, the normal count
and the full-team message. No live Supabase run was made.

## 18. Activity log (PR 22)

`public.team_activity` stores one row per completed action: `team_created`,
`member_invited`, `invite_accepted`, `invite_declined`, `role_changed`,
`member_removed` and `invite_cancelled`. A row has the team, the actor, the
optional target, the action, the optional role and the time.

The service writes the row after the action succeeds. A failed log write is
logged and does not fail the action or undo its change. A resend changes no
state and is not logged.

`GET /api/teams/[teamId]` returns the latest 20 rows as `activity`, newest
first. Each entry has the action, role, time, and the name or email of the actor
and target. The team screen shows an `Activity` card to every active member and
the owner. It says `No activity yet.` when the list is empty.

The table has row level security. An active member or the owner can read a
team's rows; the Data API has no insert, update or delete policy, and OAuth
clients are denied. The app writes with the service role.

Tests cover the role-change record, names in the read, a failed log write that
keeps the action, the screen text, and the migration rules. No live Supabase run
was made, so the migration and its policies were not applied to a database in
this layer.

## 19. Setup forms (PR 23)

The Account Teams section has a `New team` form: one name field and
`Create team`. The form calls `POST /api/teams` with `{ name }`, then the team
list reloads, so the new row comes from the server. An error stays in the form
and keeps the typed name.

The team screen has an invite form above the pending list, for the owner and
admins only. It sends an email and a role (`Member` or `Admin`) to
`POST /api/teams/[teamId]/members`. The form makes its own request, so an error
stays in the form and keeps the typed email. On success the email field clears,
the new invite joins the pending list from the route's `member` value, and the
screen says `Invite sent to <email>.`

The form is hidden when every seat is in use, because the route rejects the
invite at the seat limit. The invite is still not a seat until the person
accepts.

Tests cover the create request and list reload, the invite request and pending
row, both error paths, and the hidden form at the seat limit. No live Supabase
run was made.
