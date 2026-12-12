# Teams read model (PR 10)

**Status:** current as of PR 10 (2026-12-12)
**Scope:** schema, RLS and read rules only. No routes and no UI.

## 1. Tables

`supabase/migrations/20261212120000_teams_read_model.sql` makes the repo the source of truth
for the two tables that only existed in the live project.

`public.teams`

| Column | Meaning |
|---|---|
| `id` | Team identity |
| `name` | Display name |
| `owner_id` | The person who created the team |
| `created_at`, `updated_at` | Times |

`public.team_members`

| Column | Meaning |
|---|---|
| `team_id`, `user_id` | One row per person per team |
| `role` | `owner`, `admin` or `member` |
| `status` | `active`, `invited` or `removed` |
| `joined_at` | When the person joined |

The migration is safe to apply twice: tables use `if not exists`, columns use
`add column if not exists`, and each policy is dropped before it is recreated. It does
not change existing rows.

## 2. RLS rules

Both tables have row level security on.

| Policy | Table | Rule |
|---|---|---|
| `teams read by members` | teams | select only when `is_team_member(id)` |
| `teams created by owner` | teams | insert only when `owner_id = auth.uid()` |
| `teams updated by admins` | teams | update by an owner or admin |
| `teams deleted by owner` | teams | delete by the owner |
| `team members read by team` | team_members | select when member of the team, or own row |
| `team members added by admins or owner` | team_members | insert by an admin, or the owner claiming the new team |
| `team members updated by admins` | team_members | update by an owner or admin |
| `team members removed by admins or self` | team_members | delete by an admin, or the person leaving |

The predicates `is_team_member`, `is_team_admin` and the new `is_team_owner` are
`security definer` with a fixed `search_path`, so a policy that reads `team_members`
does not recurse. All three return false for an OAuth client (`client_id` claim).

`is_team_member` and `is_team_admin` read `status = 'active'`. An invited or removed row
can therefore not read the team or act as an admin.

Not covered here: a team must never lose its last owner. That rule belongs to member
management (PR 12), because RLS alone cannot count rows safely.

## 3. Read model

`lib/teams/readModel.ts` is pure and takes a store:

- `listTeamsForUser(store, userId)` returns only teams with an active membership.
- `getTeamForUser(store, userId, teamId)` returns one team or null.
- `buildTeamReadModel` maps rows to a view: viewer role, capabilities, active seat
  count and the active member list.

Rules:

- an unknown or malformed role becomes `member`, so it grants nothing;
- owner can invite, manage members and delete the team;
- admin can invite and manage members, not delete the team;
- member has no management action;
- invited and removed rows are not seats and are not listed.

## 4. Entitlement

`lib/teams/entitlements.ts`:

- `resolveTeamEntitlements({ accountTier, billingStatus, teamsInUse })` returns
  `canCreateTeam`, the plan limits and the teams remaining.
- `canAddTeamMember({ entitlements, activeSeats })` says `no_team_plan` or
  `seat_limit_reached` with a reason.

The plan is provisional: one team, five active seats, entitlement-only. PR 16 owns the
final numbers. No billing object is created.

## 5. Tests

- `lib/teams/__tests__/schema.test.ts` — source checks on the migration: both tables,
  rerunnable columns, indexes, RLS on, all eight policies and their predicates, no
  `using (true)` and no anonymous access.
- `lib/teams/__tests__/readModel.test.ts` — active membership is the boundary; invited
  and removed people see nothing; capabilities per role; unknown role is safe; seats
  count active rows only; teams are ordered and scoped.
- `lib/teams/__tests__/entitlements.test.ts` — free, paid, trusted tester, grace,
  canceled, team count and seat limit.
- `lib/billing/_tests_/entitlements.test.ts` — `canCreateTeam` follows the paid plan.

These are source-level checks. They do not execute the policies. A live database run
is still needed before teams are signed off.

## 6. Not built in PR 10

No create, invite, member, job or offer flow. No route, no screen. No Supabase store
implementation: the first reader (PR 11) adds it against this interface.
