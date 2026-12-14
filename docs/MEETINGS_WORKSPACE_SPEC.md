# Meetings: one-page spec

Status: agreed scope, not built. One record per commitment, two shapes, one
workspace. The home screen leads with today. Each phase has one next step.

## Two shapes, one record

| | Meeting | Appointment |
| --- | --- | --- |
| What it is | A conversation with people | A fixed time and place that takes the day |
| Needs | People, notes or evidence, outcome | Time and place; notes optional |
| Examples | Client sit-down, booked Zoom call | Measure, inspection, delivery, dentist |
| Kind values | `meeting`, `call` | `appointment`, `inspection`, `booking`, `event`, `other` |
| Done | Notes and actions in, then mark done | One tap when it is over |

Both are rows in `meetings`, blocks in Today and Calendar, and take the same
capacity and clash rules. A booked call is a meeting: set the place to "Zoom",
"Phone" or an address.

A plain phone call made on the day is not a commitment and not kind `call`.
It is a note on the job, recorded there, so it does not take time on the day.
`call` means a call with an agreed time.

The existing `kind` already holds the choice, so there is no new field. The
Type select on the create sheet already offers Meeting and Appointment. The
working shape follows the kind:

- Meeting shape: `meeting`, and `call` when a time is agreed.
- Appointment shape: `appointment`, `inspection`, `booking`, `event`, `other`.

A missing kind reads as `meeting`. The shape decides the brief and the done
step, not what can be recorded. An appointment can still take notes, evidence
and actions. If a record needs the other shape, change its Type.

The Calendar keeps four layers. Appointments stay in the Meetings layer; the
block and the detail show the label. The fit read does not change.

## Home

- Today's commitments first, the next one named, later ones below.
- Outlook events in a separate read-only section on the same page.
- One row per record. A meeting row shows phase and open actions. An
  appointment row shows time, place and job.
- Done clears a record from Now, Today, Ahead and Unscheduled. It clears To
  close only when no actions are open. The record stays on the page under All
  and Past, on the job and in search.

## The page

One scroll, with the next step always on screen:

1. **Brief** — who, where, when; job name, photos, last notes, open actions,
   and the plan for this visit. An appointment brief is shorter: time, place,
   job, travel.
2. **Record** — notes, photos and voice, decisions, actions, job tasks ticked.
   An appointment needs only an optional note.
3. **Outcome** — summary (written by hand in slice 1), actions promoted to
   dated tasks, mark done.

The sticky next step changes with the shape and phase:

- Meeting, before: **Open brief**.
- Meeting, during or after: **Add notes and actions**.
- Appointment, before: **Open brief**.
- Appointment, after: **Mark done**, with **Add a note** beside it.

The job time prompt is not in slice 1. It shows after the visit ends, with the
default below.

## Done, against today's page

Today's page has three filters: **All**, **Ahead**, **Past**. A done record
has status `completed`. Today, time alone moves a record into Past: when its
end passes, it shows under **Needs follow-up** if actions are open, otherwise
under **Earlier**. Marking a past record done changes its label to Completed.
It does not change the group, because the record is already in Past. Marking a
future record done moves it out of the day at once.

Slice 1 makes done the gate, as agreed. One rule decides the group:

> A record is **closed** when its status is `completed` or `no_show` **and**
> it has no open actions. A cancelled record is not closed; it is removed.

- **Now, Today, Ahead, Unscheduled** hold only work that is not done. Marking
  done removes the record from all four at once, even before its time.
- **To close** is the one working group. It holds every past record that is
  not cancelled and not closed:
  - not marked done;
  - marked done with open actions;
  - `no_show` with open actions.
  The row says why: "Not marked done" or "2 open actions". A done record with
  no open actions does not enter To close.
- **Earlier** holds closed records: marked done or `no_show`, with no open
  actions.
- **Ahead** never shows a done record. **All** and **Past** always show it,
  under To close or Earlier. The All and Past counts include it.
- `cancelled` is a different status. A cancelled record shows in no group.
- Today's **Needs follow-up** group becomes **To close**. Its condition grows
  from "open actions" to "not closed". **Earlier** already exists. So the page
  keeps the same six groups: To close takes the place of Needs follow-up, and
  no second group is added.

The rule in one line: time moves a record to To close; done moves it out of the
day, and it lands in Earlier only when no actions are open.

So "leaves the list" means leaves Now, Today, Ahead and Unscheduled, and
leaves To close only when it is closed. It does not mean leaves the page. A
done record with open actions waits in To close until every action has a task.

The order stays as today: Now, Today, Ahead, Unscheduled, To close, Earlier.

The page recommends notes and actions before done. It does not block done,
because a visit with nothing to record is valid.

## Rules that never break

No invented summary, decision or time. The client never sees a private note.
One action makes one task. A meeting never shows twice or disappears. Outlook
stays read-only. Recording starts only after consent.

## Defaults for the three open choices

1. **Client contact: one shared `contacts` table.** Name, phone and email, one
   row per client. Meetings use it now; jobs link to it later. A per-meeting
   text field will drift, and the summary email must go to a trusted address.
   Build it with the email slice, not slice 1.
2. **Consent: a required tap before recording.** "Client agreed to recording"
   must be checked before the record control works. A visible bar shows the
   recording, and the record logs the consent time. The app may show a neutral
   sentence to say, but it does not claim legal cover. One tap creates
   evidence; a script is not legal advice.
3. **Time fallback: no time goes on the job without your answer.** The booking
   shows as "booked", never as actual. When the prompt ships in slice 5, a
   skipped prompt leaves the job with no time, and the record shows "Time not
   added" with one tap to add it later. Job cost must be true.

## First build slice: the workspace and the appointment

**Goal:** fix "a list, not a workspace" and make the appointment shape real.
No new services, no new field and no migration.

**In:** the done gate with To close, the one-scroll detail with the sticky next
step, the short appointment brief, the home row by shape, and the Type order.
**Out:** recording and transcript, summary email, contacts, series, join links,
brief reminders, the time prompt.

**Order and files:**

1. `lib/meetings/meetingSurface.ts` — add the closed rule and a `toClose`
   group. Keep `past` as every past record. Replace `pastNeedingFollowUp`
   with `toClose`. Add the cases to `lib/meetings/meetingSurface.test.ts` in
   the same step.
2. `app/meetings/page.tsx` — show Now, Today, Ahead, Unscheduled, To close,
   Earlier. Rename the Needs follow-up section. Keep the counts, and put To
   close before Earlier in the desktop register order.
3. `components/MeetingObjectLink.tsx` — show the reason on a To close row:
   "Not marked done" or "2 open actions".
4. `app/meetings/[meetingId]/page.tsx` — add the sticky next step and the
   **Mark done** tap. It sends `status: 'completed'` through
   `authedPatch('/api/meetings/:id')`. No API change.
   `components/meetings/MeetingRecordHero.tsx` — show the short appointment
   brief: time, place, job and travel.
5. `components/MeetingSheets.tsx` — lead with Meeting or Appointment; the
   other kinds follow.
6. `components/today/TodayPage.tsx` — today first, next named, rest below.
   The kind sets the row label and the detail line.
7. Calendar: no code. Check that an appointment shows its label and the fit
   read does not change.

**Checks:**

- `npx vitest run lib/meetings/meetingSurface.test.ts` — the closed rule and
  the cancelled case.
- `npx vitest run components/meetings/__tests__/meetingsLayer.test.tsx
  components/__tests__/meetingObjectExperience.test.tsx` — the rows and the
  record panel.
- `npm run typecheck`.
- One pass on `/meetings` with three records: a future one, a past one with
  no actions and a done one with one action.

**Acceptance:** a meeting and an appointment on the same day both block time.
Each leaves Now, Today, Ahead and Unscheduled when marked done. A done record
with open actions sits in To close; a done record with no open actions sits in
Earlier. An appointment with no notes is valid. The All, Ahead and Past
filters place each record as described. Nothing is invented. Focused tests
cover both shapes, the closed rule, the filters and the unchanged fit read.

## Job time (built)

After the visit ends, a record with a linked Job shows **Time on the job**. It
reads **Time not added** until you answer. One tap opens a minutes field filled
with the booked length. Your answer writes the actual time to the Job as one
done task: `actual_mins` and `logged_mins` equal your answer, and
`actual_source` is `measured`. The booked length is never written as actual.
The task uses the record id, so a second answer corrects the same row. A record
with no linked Job shows no prompt, because there is nothing to write to. A
record that is cancelled, has not ended or has no length shows no prompt.

## Client contacts (built)

One `contacts` table holds one row per client: name, phone and email. The
meeting record shows **Client**. A name is required; phone and email are
optional. The same name in another capitalisation finds the same row, so the
client does not split in two. A blank phone or email is filled from a later
answer, and a stored value is never overwritten. The meeting links to the row
with `contact_id`, and the record reads the phone and email from it. The job
and the summary email will link to the same row later. Nothing is invented: an
empty field stays empty, and the record says **No client added** until you add
one.

## Later slices

2. Brief delivery: on demand, 30–60 minutes before, or in the morning, set per
   meeting. Add the join link.
3. Recording, consent log, transcript from the room or the call.
4. Summary draft from transcript and notes with the source line for each
   claim; your approval; email through the service the project already uses.
5. Jobs link to the shared contact row, and series with "this one or the
   series".
