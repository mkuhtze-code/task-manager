# Teams permission matrix

One page. Who reads what. This is a spec, not a shipped feature.
It fits the existing team tables: `team_members` with `role` in
(`owner`, `admin`, `member`) and `status` in (`active`, ...).

## Status — the four decisions are settled

The four decisions at the end of this page are decided. Each one takes the most
private option that still lets a PM run a job: see job work, assign and reassign it,
and see when shared work is updated.

**Only the owner can change them.** Do not reopen them in review, in code, or in an
agent prompt. If a build seems to need a wider read, raise it to the owner and record
the change on this page. Do not widen a query to make a screen work.

## The two layers

| Layer | Holds | Who reads it |
|-------|-------|--------------|
| **Personal** | A person's Today, personal tasks, calendar, personal notes | That person only |
| **Shared project** | Job work inside one project | Members of that project |

The rule: **the PM sees job work, never the person's day.**

A push moves work from the shared layer into a person's personal layer. It is an
offer, not a window. The PM sees the offer and its state, and nothing else in
that day.

## Roles

- **Company role** (on `team_members`): `owner`, `admin`, `member`.
- **Project role** (new, on `project_members`): `pm`, `qs`, `builder`, `viewer`.

A person has one company role and one project role per project.
Project roles are per project. They never follow a person to another project.

## Matrix — what a project role reads

| Item | Owner | Admin | PM | QS | Builder |
|------|:-----:|:-----:|:--:|:--:|:-------:|
| Team settings, seats, invite | yes | yes | no | no | no |
| Billing | yes | no | no | no | no |
| Project list (name, client, address, dates) | yes | yes | yes | yes | own projects |
| Drive folder link | yes | yes | yes | yes | own projects |
| Job tasks: title, assignee, due, state | yes | yes | yes | yes | own projects |
| Pushed item: the worker's "can't" reason | yes | yes | yes | yes | own projects |
| Job minutes per person | payroll only ¹ | payroll only ¹ | yes | no | own only |
| Job minutes, project and trade totals | yes | yes | yes | yes | project total |
| Photos and file records on a job | yes | yes | yes | yes | own projects |
| Membership change log | yes | yes | no | no | no |
| **Any personal layer** | **no** | **no** | **no** | **no** | **no** |
| Whether a person has other work today | no | no | no | no | no |
| Minutes on personal tasks | no | no | no | no | no |

No role reads another person's personal layer. Not the owner. Not an admin.
Not a PM. Not an agent. There is no exception path.

¹ Payroll is the only reason for a per-person figure. It counts job minutes only.
A PM reads them to assign and check work. A QS reads totals, not names.

## Field rules

- A task with `job_id` set and a project membership is **shared**: text, due date,
  state, and minutes.
- `tasks.info` (the freeform note under a task) is **personal**. Keep it private even
  when the task is shared. Add a separate `shared_note` if the crew needs one.
- Minutes on a job task are shared. Minutes on a task with no job are personal and
  never enter a report.
- A commitment with no job (dentist, school pickup) is personal. It merges into the
  person's Today and leaves no trace in the shared layer.

## Push rules

1. A push creates an offer in the worker's personal layer with state `seen`.
2. States: `seen`, `accepted`, `started`, `done`, `can't`.
3. `can't` needs a short reason and flags the PM at once. This is the delay signal.
4. The PM sees the offer's title, project, due date, state, and any reason given.
5. The PM never sees what else is in that day, or that other items exist.
6. A push is queued offline. It lands when the phone gets signal, once.

## Case 1 — worker on two jobs

- Two project memberships. One personal Today, merged from both.
- Each PM sees only their own project's items and that project's minutes.
- Neither PM sees the person's load on the other job. Only the worker sees the full day.
- Do not share load across projects silently. If load balancing is needed, the worker
  can offer "free hours today" as an explicit, visible action.

## Case 2 — worker leaves a job

- Set `project_members.ended_at`. Do not delete the row.
- Completed items stay in the job history with the person's name.
- Open items return to the project's unassigned list and flag the PM.
- Minutes already logged stay on the job. The cost was spent.
- Access ends on the next request. The offline snapshot for that project is cleared.
- Personal notes they wrote stay theirs. Pushed items are job records and stay on the job.
- Rejoining creates a new membership. The history is job-scoped, so it is read again.

## Case 3 — reassigning a pushed item

- Only `pm` (or `admin`) can reassign, and only an item that is not `done`.
- The item leaves the first person's Today. It shows "reassigned to X by Y, at time,
  reason" for them.
- The new assignee gets a **new offer** (`seen`). No silent adds.
- Minutes already logged stay with the person who did the work.
- A `done` item is never reassigned. Make a new item instead.
- Reassignment is written to the membership change log.

## Case 4 — PM who is also a builder

- One account. On the project where they are PM, they read the shared layer as PM.
  Their own personal layer is still private, from everyone including them.
- On a project where they are only a builder, they hold only `builder` rights.
  PM rights from project A do not reach project B.
- If they are also a team `admin`, admin rights still do not read personal layers,
  and company-wide project access is a separate, logged action.

## Agents

- An agent token acts as the connecting user, for that request only.
- It holds the **intersection** of that user's company role and project memberships.
  Never the sum.
- It cannot read any personal layer, including the owner's.
- It can do what the person can do: push, reassign, read job records. Not more.

## How it is enforced

1. Row-level security in the database. UI hiding is not enforcement.
2. Every shared row carries `project_id`. Every personal row carries `owner_id`.
   A shared row with no project is a bug.
3. A query with no project scope fails. It never defaults to "all".
4. Membership changes, reassignments and admin reads of a job are logged.

## Decided decisions

Decided by the owner's standard, not case by case. Each answer is the option that
reveals less. Each one still lets a PM run the job.

| # | Decision | Option taken | Why |
|---|----------|--------------|-----|
| 1 | Does the QS see minutes per person? | **No.** Project and trade totals only. | Cost comes from trade totals. Naming a person's minutes is not needed to cost or run a job. |
| 2 | Do a leaver's personal notes stay private? | **Yes.** Always private, after leaving too. | A note written for oneself is a personal layer. The job keeps its own `shared_note`. |
| 3 | Reassignment: new offer or silent move? | **New offer.** The new assignee accepts or declines. | A silent move puts work on someone who never agreed, and shows them an item they did not ask for. |
| 4 | Do builders see each other's job minutes? | **No.** Own minutes and project total only. | A total lets the crew plan. Per-person figures invite comparison and would hide an honest "can't". |

What still works after these four: a PM sees every job task and its state, assigns and
reassigns it, sees the "can't" reason, and sees whether shared work is updated. Nothing
in a person's personal layer becomes visible.

### If one of these is wrong

The owner changes it here, with the date and the reason, and the matrix above changes
in the same commit. No other route.
