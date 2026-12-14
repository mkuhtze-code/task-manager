# Assigned work: jobs and meetings

**Status:** current as of 2026-12-13

A manager gives one job or one meeting to one teammate. The item appears in the
teammate's own workspace at once. There is no accept step: the manager pushes
the work.

## Why this shape

The largest team tools all put the owner on the item, not in an accept queue.

- Linear, Asana, Basecamp, ClickUp and GitHub Issues use an assignee field.
  The person is notified and the item appears in their own list ("My tasks").
- Asana and Notion show the item in the assignee's My tasks; the manager tracks
  the work through status and assignee views.
- Basecamp and Asana allow reassignment; none of the six products reviewed
  offers a general "decline this assignment" step.
- Meetings are events with an attendee list, not only a task. A calendar invite
  is a separate flow from task assignment.

Dokkit adapts this to its own workspace rule: every person owns their own
records. So the manager's job or meeting is **copied** into the teammate's
workspace, and a `team_work_assignments` row records who gave what to whom.
The manager keeps the original row private. The manager sees the copy's
progress on the team screen.

## Rules

- Only the owner or an admin may give work. A plain member cannot.
- The target must be an active member, or the owner. Nobody can give work to
  themselves.
- The source job or meeting must belong to the caller. Another person's row
  returns 404, never a copy.
- A job copy keeps the name, client, place, coordinates and planned day.
- The open tasks of the source job (status `pending` or `active`) are copied
  too, in order. Each copy is `pending`, linked to the new job, with source
  `came_up` and `created_via` `team_job`. Done tasks are not copied. Files and
  notes are not copied.
- A person cannot get the same job or meeting twice while the first one is
  open. A partial unique index on `(team_id, kind, source_id, target_user_id)`
  where `status = 'open'` enforces this, and the API returns 409.
  After a cancel, the manager can give the item again.
- A meeting copy keeps the text, kind, duration, start time, place and notes.
  It is `scheduled`, and its source is `team`.
- The assignment row is saved first. Then the copy is written. If the copy
  fails, the assignment row is removed. If the activity log or the email
  fails, the work stays.
- Cancel is for the sender or a manager. A cancelled assignment stays as
  history. The copy in the teammate's workspace is not deleted.
- Each action writes a `team_activity` row: `work_assigned` or
  `work_cancelled`.
- The teammate gets one email after the copy is saved.

## API

| Route | Method | Purpose |
|---|---|---|
| `/api/teams/[teamId]/work` | `GET` | Work given to the caller, work the caller gave, and the caller's own jobs and meetings |
| `/api/teams/[teamId]/work` | `POST` | Give work: `{ kind: "job" \| "meeting", targetUserId, itemId }` |
| `/api/teams/[teamId]/work/[assignmentId]` | `DELETE` | Cancel an open assignment as the sender or a manager |

`POST /work` has a strict per-user rate limit.

`GET /work` returns:

```json
{
  "incoming": [],
  "sent": [],
  "assignable": { "jobs": [], "meetings": [] }
}
```

Each assignment has `kind`, `title`, `status`, `statusLabel`, `progress`,
`scheduledDate`, `startsAt` and the names of both people. A job shows
`progress` as done and total tasks on the copy. A job with every task done
reads `Done`.

## Data

`supabase/migrations/20261218120000_team_work_assignments.sql` declares
`team_work_assignments`, the read policy, the OAuth deny rule, the two new
activity actions, and the `team` meeting source.

The table has row level security. A person can read a row sent to them, a row
they sent, or any row in a team where they are an active admin. There is no
insert, update or delete policy: the app writes with the service role after
its own checks.

## Screen

The team screen has an `Assigned work` card below `Task offers`:

- the owner and admins get a form: Kind (Job or Meeting), Teammate, then the
  item from their own list;
- everyone sees `For you` (work given to them, with progress);
- a sender sees `You gave` (with progress and Cancel while open).

## Not built

- The copy does not bring files, photos or observations. It does not bring
  done tasks either.
- The receiver cannot send the work back. The sender can cancel, and the copy
  stays.
- No push notification, only the email.
- No due date, reminder or calendar invite.
- The manager sees task progress, not the teammate's file or note activity.
