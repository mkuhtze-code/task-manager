# Task offers

**Status:** current as of the offer build (2026-12-13)

A task offer is one task given by a manager to one teammate. The task is not
real for the teammate until they accept it. This is the first team action that
changes a person's own task list.

## Rules

- Only the owner or an admin may offer. A plain member cannot.
- The person who receives the offer must be an active member or the owner.
  Nobody can offer a task to themselves.
- The title is 1 to 140 characters. The notes are optional, up to 2000
  characters. The estimate is optional, a whole number of minutes from 0 to
  1440. No estimate means 15 minutes.
- Accept adds one task to the receiver's own list. The task has `source`
  `came_up` and `created_via` `team_offer`. The task belongs to the receiver
  only; the sender cannot see it after it is accepted.
- The offer is claimed before the task is written, so two taps cannot make two
  tasks. If the task write fails, the offer goes back to `pending`.
- Decline is for the receiver only. Cancel is for the sender or a manager.
- A closed offer stays as history. A receiver can be offered the same task
  again as a new offer.
- Each action writes a `team_activity` row: `task_offered`,
  `task_offer_accepted`, `task_offer_declined`, `task_offer_cancelled`. A
  failed log write never fails the action.
- The receiver gets one email after the offer row is saved. A failed email
  never removes the offer.

## API

| Route | Method | Purpose |
|---|---|---|
| `/api/teams/[teamId]/offers` | `GET` | The offers sent to the caller and the offers the caller sent |
| `/api/teams/[teamId]/offers` | `POST` | Offer a task: `{ targetUserId, title, notes?, suggestedMins? }` |
| `/api/teams/[teamId]/offers/[offerId]` | `POST` | Answer: `{ "action": "accept" }` or `{ "action": "decline" }` |
| `/api/teams/[teamId]/offers/[offerId]` | `DELETE` | Cancel an open offer as the sender or a manager |

`POST /offers` has a strict per-user rate limit. Accept returns the new task id.

## Data

`supabase/migrations/20261217120000_task_offers.sql` declares `task_offers`
(the live project already had the table from an older design) and widens the
`team_activity` action check.

The table has row level security. A person can read an offer sent to them, an
offer they sent, or any offer in a team where they are an active admin. There
is no insert, update or delete policy: the app writes with the service role
after its own checks. An OAuth client with a `client_id` claim gets no direct
access.

## Screen

The team screen has a `Task offers` card below the member list:

- the owner and admins see a form: teammate, task, minutes, notes;
- everyone sees `For you` (open offers with Accept and Decline) and
  `You sent` (open offers with Cancel).

## Not built

- no job link: an offer cannot carry a job yet, because a job belongs to one
  person and a link would show a job the receiver cannot open;
- no push notification, only the email;
- no expiry and no reminder;
- no offer from a plain member to another member;
- no place on the Today screen: an accepted task appears with the other tasks,
  with no special mark.
