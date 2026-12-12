# Teams read model (PR 10)

**Status:** current as of PR 10 (2026-12-12)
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
| `teams read by members` | teams | select when an active member or the owner |
| `teams created by owner` | teams | insert only by a paid person, as themselves |
| `teams updated by owner` | teams | update by the owner only |
| `teams deleted by owner` | teams | delete by the owner |
| `team members read by team` | team_members | select when an active member, the owner, or own row |
| `team members added by admins` | team_members | insert by an admin or the owner |
| `team members updated by admins` | team_members | update by an admin or the owner |
| `team members removed by admins or self` | team_members | delete by an admin, the owner, or the person leaving |

The predicates `is_team_owner`, `is_team_member` and `is_team_admin` are
`security definer` with a fixed `search_path`, so a policy that reads `team_members`
does not recurse. All three return false for an OAuth client (`client_id` claim).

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
The five-seat limit is not enforced in the database yet; the create and invite route
in PR 11 checks it, and PR 16 owns any stronger rule.

## 6. Tests

- `lib/teams/__tests__/schema.test.ts` — source checks on the migration: both tables,
  rerunnable columns, the two-role rule, the legacy row conversion, all eight policies
  and their predicates, no policy that names an owner role, and no anonymous access.
- `lib/teams/__tests__/readModel.test.ts` — ownership comes from `owner_id`, an admin
  cannot become the owner, a legacy owner row is only an admin, the owner reads without
  a row, capabilities per role, seats count active rows only, teams are scoped and
  ordered.
- `lib/teams/__tests__/entitlements.test.ts` — free, paid, trusted tester, grace,
  canceled, team count and seat limit.
- `lib/billing/_tests_/entitlements.test.ts` — `canCreateTeam` follows the paid plan.

These are source-level checks. They do not execute the policies. A live database run
is still needed before teams are signed off.

## 7. Not built in PR 10

No create, invite, member, job or offer flow. No route, no screen. No Supabase store
implementation: the first reader (PR 11) adds it against this interface.
