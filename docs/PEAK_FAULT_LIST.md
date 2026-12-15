# Dokkit PEAK fault list — core daily path

This list covers the first PEAK pass and the second sweep after it. The first pass found 19 faults. The second sweep found 6 more. All 25 faults are now fixed. Each fixed fault below gives its PR and merge commit. The summaries show open and fixed counts.

## How this list was made

- Ran the real production build in Chromium at **390 × 844** (phone) and **1440 × 900** (desktop).
- Used the repository's visual-test backend stubs and fixture day (9 tasks, 4 jobs, 3 meetings, 1 trip, 16 history rows). No production data was read or written.
- Read the matching code for each fault to find the cause and the smallest fix.
- Files and lines below point to the current branch. Screenshots are in [`docs/peak-evidence/`](peak-evidence/).

## Severity scale

| Severity | Meaning |
| --- | --- |
| **3** | Loses or hides work, hides a save failure, changes what the owner meant, or makes a core number untrustworthy. |
| **2** | Causes a wrong tap or missed step, hides key information, or makes daily content hard to read on a phone. |
| **1** | Visible spacing, wording or polish defect with no lost work or wrong action. |

## Summary

### First pass

| Severity | Open | Fixed | Total |
| --- | ---: | ---: | ---: |
| 3 | 0 | 6 | 6 |
| 2 | 0 | 9 | 9 |
| 1 | 0 | 4 | 4 |
| **Total** | **0** | **19** | **19** |

### Second sweep

| Severity | Open | Fixed | Total |
| --- | ---: | ---: | ---: |
| 3 | 0 | 1 | 1 |
| 2 | 0 | 5 | 5 |
| 1 | 0 | 0 | 0 |
| **Total** | **0** | **6** | **6** |

**Overall:** 0 open, 25 fixed.

---

## Shared chrome and app open

### A1 — Floating create button covers content at rest on phone (severity 2)

- **Fix status:** Fixed in PR #752 (merge commit `742e1144591fa199ef6264fd549158a90fd15322`).
- **Where:** `app/shell.css:439-443` (`.surface-capture-fab`), `app/shell.css:62,75-76` (bottom padding only), `components/AppChrome.tsx:179-181`.
- **What the owner sees:** On Today at 390 × 844 with scroll at the top, the fixed Capture button covers the right half of the first task row. Measured at rest: button `x 254.9–374, y 696–748`; first row `x 57–361, y 702.9–774` — a 119 × 45 px overlap. On Travel the same fixed button covers the last line of the Daily mobility description. See [`today-phone-390.png`](peak-evidence/today-phone-390.png) and [`travel-phone-390.png`](peak-evidence/travel-phone-390.png).
- **Why it is wrong:** The page can scroll clear at the bottom, but the first screen is already under the button. Text and row actions are hidden until the owner scrolls.
- **Smallest fix:** Keep the button, but reserve clear space in the layout (or move it into a non-overlapping row) so the first card and body copy are never under it on Today and Travel.

### A2 — The same create action appears twice on Jobs, Meetings and Travel (severity 2)

- **Fix status:** Fixed in PR #753 (merge commit `f6f434a54349b1828db1c3908076ab459a0a06ee`).
- **Where:** `components/instrument/SurfaceInstrument.tsx:14` renders the instrument primary button; `components/AppChrome.tsx:52-56,179-181` renders a second fixed button using the registered label. Labels are registered in `app/jobs/page.tsx:116`, `app/meetings/page.tsx:102`, `app/travel/page.tsx:75`.
- **What the owner sees:** Travel shows **Plan trip** in the dark header card and a second **+ Plan trip** button floating over the page. Jobs shows **New job** twice. Meetings shows **Record** twice. See [`travel-phone-390.png`](peak-evidence/travel-phone-390.png).
- **Why it is wrong:** Two controls look like two different actions. They do the same thing, and the floating copy also covers content (A1).
- **Smallest fix:** Show the floating button on Today only, or show it only when the instrument's own primary button has scrolled out of view.

### A3 — Persistent header and trip lines are cut off on phone (severity 2)

- **Fix status:** Fixed in PR #758 (merge commit `c16462fe5389ffe0a71c5724162052953374856c`).
- **Where:** `components/ActiveTimerBar.tsx:53`, `app/components.css:317-323,364`; `components/TravelAwarenessBanner.tsx:130-133`, `app/surfaces.css:6784-6790`.
- **What the owner sees:** On every phone page the active task reads `Site visit — Bramble Close ...` (measured 172 px visible, 211 px needed; ellipsis). The trip banner reads `Drop samples at the Bristol depot · Meet the site man...` (measured 328 px visible, 443 px needed; ellipsis). See [`today-phone-390.png`](peak-evidence/today-phone-390.png), [`travel-phone-390.png`](peak-evidence/travel-phone-390.png).
- **Why it is wrong:** The owner loses the end of the active task name and the stop names in the context he uses on every screen.
- **Smallest fix:** Let the trip banner subtitle wrap to two lines. Give the timer title the remaining bar width, or allow it to wrap once, instead of the hard `max-width: 44vw` and `nowrap`.

### A4 — Internal "SHARED TRANSITION ENGINE" panel is shown to the owner (severity 2)

- **Fix status:** Fixed in PR #754 (merge commit `52370d93c8c02a7fcc69a2eb118f4be0024c4965`).
- **Where:** `components/transitions/SurfaceTransitionPanel.tsx:31-42` renders the eyebrow `SHARED TRANSITION ENGINE · <day>`, the title `WORKDAY MOVEMENT` / `COMMITMENT MOVEMENT`, the count `00 LINKS`, and the paragraph `No fixed-time commitments are recorded for this date. Flexible and date-only items remain outside the timed sequence.` It is mounted on Jobs mobile (`app/jobs/page.tsx:671`), Meetings mobile (`app/meetings/page.tsx:612`) and the Meetings desktop inspector (`app/meetings/page.tsx:494`).
- **What the owner sees:** At the bottom of the Jobs and Meetings phone pages, and in the Meetings desktop right panel, a large read-only block with developer wording: `SHARED TRANSITION ENGINE · 2026-03-02`, `WORKDAY MOVEMENT`, `00 LINKS`, `Read-only assessment. Saved route evidence is used only when adjacent; missing travel evidence remains unknown. No schedule or itinerary changes are made.` See [`jobs-phone-390.png`](peak-evidence/jobs-phone-390.png) and [`meetings-desktop-1440.png`](peak-evidence/meetings-desktop-1440.png).
- **Why it is wrong:** This is internal engine language, not owner language. On a day with no transitions it adds a long empty section to both lists and makes the app look unfinished.
- **Smallest fix:** Do not render the panel when there are no transitions. Replace the internal engine eyebrow and footnote with plain text, or hide the diagnostic panel behind the existing developer/debug path.

### A5 — Phone information text is 8–10.5 px across daily surfaces (severity 2)

- **Fix status:** Fixed in PR #759 (merge commit `fdb180992b776dc8dcbaf7fb5dbb117788ced403`).
- **Where:** Today kicks/labels 9–10 px (`app/today.css:533-539,552-559`); Meeting kickers 8 px and Next step label 9 px (`app/meetings/meetings.css:384-390,646-652`); Calendar event meta 8.5 px and weekday labels 8.5 px (`app/calendar/calendar.css:616-624,780`); Travel day metrics 9 px (`app/travel/travel.css:909-916`); Job header metric labels 8 px (`app/surfaces.css:4405`).
- **What the owner sees:** On phone, labels and secondary lines such as `PEOPLE`, `AGREED`, `FOLLOW-THROUGH`, `MEETING`, `NEXT STEP`, `read-only · clash`, `UNVERIFIED LEGS` and `COMMITTED` are very small. Measured computed sizes: 8 px, 8.5 px, 9 px, 10 px, 10.5 px. See [`meeting-phone-390.png`](peak-evidence/meeting-phone-390.png), [`calendar-day-390.png`](peak-evidence/calendar-day-390.png), [`travel-detail-390.png`](peak-evidence/travel-detail-390.png).
- **Why it is wrong:** The owner asked for no text too small to read on a phone. These labels carry record meaning, not decoration.
- **Smallest fix:** Raise information-bearing phone text to at least 11 px, with 12 px for body meta; keep the existing weight, spacing and look.

---

## Today

### T1 — Task duration ignores the entered estimate and disagrees across the same screen (severity 3)

- **Fix status:** Fixed in PR #746 (merge commit `49f651b5aa2af06df1bd6bfaba3f1789b542053e`).
- **Where:** `lib/dayFit.ts:161-169` blends the entered estimate with a learned suggestion; `lib/thinking/v3/liveDay.ts:743` stores that value as `estimatedRemainingMins`; `components/today/TodayPeriodBoard.tsx:216-220,559` shows it in the row and action sheet; `components/today/CompletionDurationPrompt.tsx:83` shows the raw estimate; `lib/today/taskRowModels.ts:118-123` hides the adjustment when it is under 5 minutes or 15%.
- **What the owner sees:**
  - Order oak skirting has an entered estimate of 15m. Today row and action sheet show **18m**; the completion question says **Planned 15m**.
  - Call plumber has an entered estimate of 10m. Today row shows **15m**, then **19m** after one other task is completed.
  - Load the van has an entered estimate of 20m. Today row shows **22m**, then **24m**.
  - Active task Site visit shows **25m left** in the top timer bar and **10m** in the Today row at the same moment.
  - See [`today-phone-390.png`](peak-evidence/today-phone-390.png), [`today-task-sheet-390.png`](peak-evidence/today-task-sheet-390.png), [`completion-question-390.png`](peak-evidence/completion-question-390.png).
- **Why it is wrong:** The owner cannot trust any duration. The same task gives different answers in three places, and the number moves after unrelated work.
- **Smallest fix:** Show the entered remaining estimate (`remainingForThis`) as the headline duration in the row, action sheet and completion question. When the learned plan differs, show it only as an explicit `Estimate 15m → Plan 18m` note with no hidden threshold.

### T2 — A task with a 90m estimate becomes "Duration unknown" after another task is completed (severity 3)

- **Fix status:** Fixed in PR #749 (merge commit `fac80aa58fc85586dd428411d14a8793e2f29b57`).
- **Where:** `components/today/TodayPeriodBoard.tsx:216-220`. `taskDuration` returns `Duration unknown` when the planner value is `<= 0`, even when `row.remainingForThis` (entered estimate minus logged time) is still positive.
- **What the owner sees:** After completing Order oak skirting, the active Site visit row reads `9a · Bramble Close bathroom · Duration unknown`, while the top timer bar still says `25m left`. The fixture task has `estimate_mins: 90`. See [`today-after-complete-390.png`](peak-evidence/today-after-complete-390.png).
- **Why it is wrong:** A known estimate is shown as missing, right after the owner completes a task. He cannot tell whether he has 25 minutes or no estimate.
- **Smallest fix:** Use `row.remainingForThis` when the planner value is missing or zero and an estimate exists. Never show `Duration unknown` for a task with `estimate_mins > 0`; show `0m` or `over` as the true state.

### T3 — Trip line runs words together on Today (severity 1)

- **Fix status:** Fixed in PR #756 (merge commit `86232d7f9f82968745b43e080bc98290619b10bf`).
- **Where:** `components/today/TodayLiveShell.tsx:40-46`. The label span and the link are adjacent with no space or gap.
- **What the owner sees:** `On trip todayBristol site week →` on phone and desktop. See [`today-phone-390.png`](peak-evidence/today-phone-390.png).
- **Why it is wrong:** Two separate pieces of text look like one misspelt word. Desktop Today has the same line.
- **Smallest fix:** Add a space or a CSS gap between the label and the link.

---

## Capture and completion

### C1 — Capture drops the clock time "at 9", puts the day word "tomorrow" in the Time field, and saves no time (severity 3)

- **Fix status:** Fixed in PR #745 (merge commit `581cbda06ebe391a330cda250b30594d6653bb82`).
- **Where:** `components/CaptureSheet.tsx:1731` uses `proposal.intendedTime ?? String(proposal.legacyFields?.temporalRaw ?? '')` as the Time input value. The saved task request from the review screen was: `due_date: "2026-03-03"`, `intended_time: null`, `text: "Call the plumber about the Kilmore leak at 9"`, `estimate_mins: 20`.
- **What the owner sees:** Typing `Call the plumber about the Kilmore leak tomorrow at 9 for 20 minutes` and tapping **Review day dump** gives:
  - Title: `Call the plumber about the Kilmore leak at 9`
  - Day: `2026-03-03`
  - Time field: `tomorrow`
  - Period: `No fixed period`
  - Minutes: `20`
  - See [`capture-review-390.png`](peak-evidence/capture-review-390.png).
- **Why it is wrong:** A clear 9am time is parsed out of the title and then lost. A day word appears in a field labelled Time. Saving creates the task for tomorrow with `intended_time: null`, so the 9am reminder never happens. This is the capture-changes-meaning class the owner rates highest.
- **Smallest fix:** Put `09:00` into `intended_time` when the phrase contains `at 9` (or any clock time). Never fall back to the raw temporal phrase in the Time input; leave it blank with `No fixed time` when no clock time was found. Keep the title as captured.

**Completion question:** The question appears after **Mark as done** and its options (Less / About right / Longer / Skip) work. The only fault found there is its "Planned" value disagreeing with Today (T1). No new question or gate was added.

**Task detail / task note:** Opened from the Today action sheet. The task note under **Notes** autosaves on blur; `components/TaskInfo.tsx:44-46` and `lib/today/taskActions.ts:136-145` show a browser alert on a failed save. No fault recorded there in this pass.

---

## Calendar and Travel

### K1 — Calendar phone event context is clipped (severity 2)

- **Fix status:** Fixed in PR #760 (merge commit `ef772cbebac90800856553e6405636dce9b938c0`).
- **Where:** `components/calendar/CalendarViews.tsx:334-341` builds one meta line; `app/calendar/calendar.css:616-624` sets `8.5px`, `white-space: nowrap`, `text-overflow: ellipsis`.
- **What the owner sees:** In phone day view, Supplier call meta is `10:00a · Bristol depot · read-only · clash` with 135 px visible and 161 px needed. Bramble design review is `10:30a · Bramble Close, Bath · read-only · clash` with 135 px visible and 191 px needed. The `read-only · clash` end is cut off. See [`calendar-day-390.png`](peak-evidence/calendar-day-390.png).
- **Why it is wrong:** The owner cannot see which events clash or which are read-only from the block itself. The clash strip above does not label each block.
- **Smallest fix:** Allow the meta line to wrap to two lines, or move the clash/read-only state to a short badge. Raise the size to at least 11 px.

### K2 — Many phone tap targets are under 44 px (severity 2)

- **Fix status:** Fixed in PR #755 (merge commit `ab6b2f68398224bd8cb42f0fad00f3c73ed9cd43`).
- **Where and measured:**
  - Calendar month day buttons: 22 × 22 px; event chips: 24 × 24 px (`app/calendar/calendar.css:931-936`, `components/calendar/CalendarViews.tsx:713`). See [`calendar-month-390.png`](peak-evidence/calendar-month-390.png).
  - Calendar layer/filter buttons: 32–34 px high (`app/calendar/calendar.css:89` toolbar area; measured `calendar-layer` 34 px, `calendar-layers__action` 32 px).
  - Travel **Open in Maps ↗**: 90 × 18 px (`components/TripStopRow.tsx:90`, `app/travel/travel.css:467-475`); **Mark complete**: 38 × 34 px (`components/TripStopRow.tsx:66-68`); timezone trigger: 176 × 30 px (`app/travel/travel.css:709-721`). See [`travel-detail-390.png`](peak-evidence/travel-detail-390.png).
  - Job task complete circles: 32–38 × 34 px (`components/TaskCard.tsx:198-205`). Today commitment **Edit**: 41 × 29 px (`components/today/TodayPeriodBoard.tsx:405`).
- **Why it is wrong:** Small targets near each other cause missed taps or opening the wrong day/stop. The owner has to tap twice.
- **Smallest fix:** Keep the visual size, but add an invisible or padded hit area so every control's tap box is at least 44 × 44 px.

### K3 — Travel detail repeats "Drive unknown" and jargon (severity 1)

- **Fix status:** Fixed in PR #762 (merge commit `5f201e95a2a9945f0f8a93e9d322238f763cdc04`).
- **Where:** `components/TripDayPanel.tsx:80-96` shows `0m KNOWN DRIVE` / `2 UNVERIFIED LEGS` and then `Drive unknown`; `components/TripStopRow.tsx:83-84` adds `drive time unverified` on every stop; `lib/travel/driveLegs.ts:38` defines `Drive unknown`; each gap row repeats `drive unknown`.
- **What the owner sees:** `Drive unknown`, then `Drive unknown` again for each leg, plus `drive time unverified` under every stop. See [`travel-detail-390.png`](peak-evidence/travel-detail-390.png).
- **Why it is wrong:** The same missing value is stated three ways and at least twice on the same screen. The wording is technical, not the owner's language.
- **Smallest fix:** State the missing drive time once for the day in plain words ("Travel time not set yet") and remove the repeated per-stop line. Keep the values and layout.

---

## Jobs and clients

### J1 — Job task rows say "No estimate" under tasks that have estimates (severity 2)

- **Fix status:** Fixed in PR #757 (merge commit `a3f6ab160ec71e2a0b0d32a98cb1f7f46ae50c44`).
- **Where:** `components/jobs/JobWorkPlan.tsx:75-89` renders `TaskCard` without `sequentialFit`; `components/TaskCard.tsx:67` defaults it to `'unknown_estimate'`; `components/TaskCard.tsx:249-254` shows the `No estimate` cue.
- **What the owner sees:** On Holloway extension, Call plumber (10m), Chase invoice (10m) and Price up glazing (45m) each show `No estimate` next to the duration. See [`job-phone-390.png`](peak-evidence/job-phone-390.png).
- **Why it is wrong:** The page contradicts itself in the same row. It also makes real estimates look untrusted.
- **Smallest fix:** Pass the real fit into `TaskCard` from `JobWorkPlan`, or only show `No estimate` when `task.estimate_mins <= 0`.

### J2 — Editing a client or job can fail with no message (severity 3)

- **Fix status:** Fixed in PR #747 (merge commit `c578e9795e004881869d097504ca69218233dc97`).
- **Where:** `components/JobSheets.tsx:244-258` calls `onSave(...)` and ignores its result; `components/JobSheets.tsx:409-417` only renders an error set for an empty name; `app/jobs/[jobId]/page.tsx:283-299` returns `false` on a failed update without showing anything.
- **What the owner sees:** In **Edit job**, change Client and tap **Save**. When the save request fails, the sheet stays open, the field keeps the new value, and no error, alert or notice appears. Observed with a 500 response: `alertText: null`, `dialogOpen: true`, `clientValue: "Holloway Builders"`.
- **Why it is wrong:** This is a silent save failure. The owner believes the client was saved; it was not. If he closes the sheet, the change is gone.
- **Smallest fix:** Make `onSave` return a success flag or Promise. Await it in `JobEditSheet`, show the failure in the sheet with `role="alert"`, keep the sheet open, and close only on success.

### J3 — Job header shows "Travel2" with no gap (severity 1)

- **Fix status:** Fixed in PR #763 (merge commit `0e9bbd565209d56d3786c7d83b58e00835bc4e61`).
- **Where:** `components/JobTripPill.tsx:72` passes `count` to `PillReveal`; `components/PillReveal.tsx:90-93` renders the label and `<span className="pill-reveal-count">` next to each other. No `.pill-reveal-count` rule exists in CSS; `docs/CSS_C0_INVENTORY.md:164` records that `pill-reveal.css` was deleted.
- **What the owner sees:** At the top of a job page: `Travel2` and `Drive`. See [`job-desktop-1440.png`](peak-evidence/job-desktop-1440.png) (same control on phone).
- **Why it is wrong:** The count reads as part of the word. The matching popover also has no layout styling, so it drops into normal flow instead of opening as a panel.
- **Smallest fix:** Add a small gap/margin for `.pill-reveal-count` and minimal positioning styles for `.pill-reveal-panel`, matching the existing pill look.

**Client coverage:** There is no separate Client record or Client page. The client is a plain text field inside **Edit job** (`components/JobSheets.tsx:305-315`) and is shown as context on Jobs and Job pages. J2 is the fault found on that path. No new Client feature was built.

---

## Meetings and notes

### M1 — Meeting note edits are not saved when the owner taps outside the Notes panel (severity 3)

- **Fix status:** Fixed in PR #748 (merge commit `59b2336af90b3f03001c851a11292069b4545007`).
- **Where:** `components/PillReveal.tsx:42-56` closes the panel on an outside `mousedown`; `app/meetings/[meetingId]/page.tsx:1040-1049` saves only on textarea `onBlur`. When the panel closes on mousedown, the textarea unmounts before a blur save runs.
- **What the owner sees:** Open **Notes** on a meeting, edit the note, then tap elsewhere on the page (the normal way to finish on a phone). The Notes panel closes. No save request is sent. With a network log: `OUTSIDE_PATCHES []`. Pressing Tab instead sends one PATCH. The edited text remains only in memory; leaving or reloading the page loses it. See [`meeting-notes-390.png`](peak-evidence/meeting-notes-390.png).
- **Why it is wrong:** This is silent lost work. Nothing tells the owner the note was not saved.
- **Smallest fix:** Save when the Notes panel closes (including outside tap and Escape), or add an explicit Save inside the panel and keep the draft until it succeeds. Do not rely on `onBlur` alone.

### M2 — Meeting note save failure is shown 900 px above where the owner is typing (severity 3)

- **Fix status:** Fixed in PR #750 (merge commit `3b4b25f01eea5e8fc2fdc582a4bd035c5a0d92ea`).
- **Where:** `app/meetings/[meetingId]/page.tsx:353-369` puts the failure into the page `error` state; `app/meetings/[meetingId]/page.tsx:763-766` renders it at the top of `.content`, above the record sections.
- **What the owner sees:** Scroll to Notes and press Tab to save. With a failed save, an alert exists but is out of view: viewport height 844, page scroll 1401, alert top at **−897 px**. No message is visible near the Notes field; the text stays in the textarea. See [`meeting-phone-390.png`](peak-evidence/meeting-phone-390.png).
- **Why it is wrong:** The owner cannot see that the save failed. This behaves as a silent failure on the screen he is using.
- **Smallest fix:** Show the note error inline next to the Notes field (with `role="alert"`), or scroll/focus the error region; do not rely on an off-screen banner at the top.

### M3 — A saved meeting note is hidden behind a closed Notes button (severity 2)

- **Fix status:** Fixed in PR #761 (merge commit `818dc53f6e2979571ae27baa6374bd5f22755eb3`).
- **Where:** `app/meetings/[meetingId]/page.tsx:1033-1050` puts the note textarea inside `<PillReveal label="Notes">`. `PillReveal` starts closed (`components/PillReveal.tsx:28`).
- **What the owner sees:** The fixture meeting has `notes: "Agreed to move the soil pipe run under the floor."` The loaded body text does not contain that sentence on phone or desktop. The Notes section shows only a `Notes` button; the text appears after tapping it. See [`meeting-phone-390.png`](peak-evidence/meeting-phone-390.png) and [`meeting-notes-390.png`](peak-evidence/meeting-notes-390.png).
- **Why it is wrong:** A note he already saved looks missing, so he may write it again or assume it was lost.
- **Smallest fix:** Show the saved note text inline in the Notes card (with an Edit action), and keep the editor open when editing.

### M4 — Meeting "Next step" repeats information already on the record (severity 1)

- **Fix status:** Fixed in PR #764 (merge commit `cedef996fa25412f092be7fa96b1e1787fb5dbd7`).
- **Where:** `components/meetings/MeetingNextStep.tsx:30-36` and `lib/meetings/nextStep.ts:73-79`. Before the meeting ends it always returns `Open brief` with `Time, place and job for this visit.`
- **What the owner sees:** The record directly below already shows `Mon 2 Mar · 9:30a → 10:15a`, `Bramble Close, Bath`, and `Bramble Close bathroom`. The sticky bar still says **Next step: Time, place and job for this visit. / Open brief**, which jumps to the same visible block. See [`meeting-phone-390.png`](peak-evidence/meeting-phone-390.png).
- **Why it is wrong:** It suggests key facts are missing when they are present, and the "next step" is a scroll to what is already on screen.
- **Smallest fix:** When time, place and job are all present, make the next step the real next action (for example, "Add notes" after it starts) or drop the repeated instruction.

---

## Quote coverage

There is no Quote screen, Quote object or Quote action in this repository. Quotes exist only as task text (for example "Quote review — Ashworth" or "Price up the glazing") and as a Drive folder preset named "Quotes & orders" (`components/GoogleDriveWorkspaceSettings.tsx:18`).

This is a capability gap for the owner, not a defect in an existing Quote surface. No Quote feature was built in this pass.

## Coverage notes and limits

- **Checked at 390 × 844:** Today (initial view, full day list, action sheet, completion question, task detail, More tools panel), typed capture (empty, typed, review, save request), Jobs list, Job detail (Tasks, Evidence, More), Meetings list, Meeting detail (notes closed and open, failed note save), Calendar day and month, Travel list and trip detail, Job Edit job client field with failed save.
- **Checked at 1440 × 900:** Today (including More tools panel), Calendar day and week, Jobs list, Job detail, Meetings list, Meeting detail, Travel list, Travel detail.
- **Not exercised in this pass:** Voice dictation was present (`components/MicButton.tsx`, `components/CaptureSheet.tsx:1599-1601`) but no microphone/speech run was made, so no voice fault is claimed. First-paint timing and loading speed were not measured; no blank screen appeared in the fixture runs. Task-note save failure was read in code, not forced in the browser. Quote has no surface to test. Real production data and security grants were not touched.
- **Screenshot note:** A full-page screenshot can place fixed bottom bars mid-page. A1 and the Travel overlap are measured in the 390 × 844 viewport, not taken from a full-page artifact.

---

## Second sweep — settings, search, teams, notes, notifications, lost connection, long idle, phone keyboard, big day

The second sweep used the same production build, stubs and fixture day at 390 × 844 and 1440 × 900. It added 6 faults: 1 severity 3 and 5 severity 2. All 6 are fixed.

### S1 — A big day hides 21 of 37 tasks on Today (severity 3)

- **Fix status:** Fixed in PR #766 (merge commit `34612023b42b6ad3f4802e98a2d7158306f43de7`).
- **Where:** `lib/thinking/v3/multiDay.ts` allocation eligibility spreads tasks anchored to the start day to later days; `components/today/TodayPage.tsx:2619` filters Today to today-assigned ids.
- **What the owner sees:** With 37 open tasks due today, Today renders only about 16. The other 21 disappear from the day without moving to a visible future list. See [`sweep2-big-day-fixed-390.png`](peak-evidence/sweep2-big-day-fixed-390.png) and [`sweep2-big-day-fixed-list-390.png`](peak-evidence/sweep2-big-day-fixed-list-390.png).
- **Why it is wrong:** The owner loses sight of work that belongs to today.
- **Smallest fix:** Never allocate tasks with `due_today` or a surface or due date on or before the start day to later days. Keep them on Today as overflow.

### S2 — Quick search shows `Invalid Date` for clock-only meeting times (severity 2)

- **Fix status:** Fixed in PR #767 (merge commit `ff00f87bc5c6eea1879b3e1f3a670066099dd627`).
- **Where:** `components/DesktopQuickSwitcher.tsx:114` passed `meeting.start_time` to `new Date().toLocaleDateString()`.
- **What the owner sees:** Searching Bramble shows `Invalid Date · Bramble Close, Bath` for a meeting whose `start_time` is `09:30`. See [`sweep2-quick-search-fixed-1440.png`](peak-evidence/sweep2-quick-search-fixed-1440.png).
- **Why it is wrong:** A record row shows an error string instead of the meeting time.
- **Smallest fix:** Format valid dates as dates and show clock-only values as `HH:MM`.

### S3 — Theme save failure reverts with no message (severity 2)

- **Fix status:** Fixed in PR #768 (merge commit `7af300b90df7a7be995020b714fbd607e5f5832a`).
- **Where:** `saveTheme` in `app/preferences/page.tsx` reverted the theme when `persistUserSettings` returned an error, with no status message.
- **What the owner sees:** With the settings write returning 500, tapping Dark puts the theme back to light and shows nothing.
- **Why it is wrong:** The saved choice fails silently, so the owner cannot tell why the setting did not stick.
- **Smallest fix:** Keep the previous theme, show an inline alert with the error, and clear it on the next successful save. See [`sweep2-preferences-theme-error-fixed-390.png`](peak-evidence/sweep2-preferences-theme-error-fixed-390.png).

### S4 — Test notification sticks on Sending when the connection drops (severity 2)

- **Fix status:** Fixed in PR #769 (merge commit `56ae3375e7f1f270405f3f58d257da88ea82656e`).
- **Where:** `sendTestNotification` in `app/preferences/page.tsx` had no `try/catch` and called `res.json()` directly.
- **What the owner sees:** Tapping Send test with a failed connection leaves the status on `Sending test notification...` and no error. See [`sweep2-preferences-notif-error-fixed-390.png`](peak-evidence/sweep2-preferences-notif-error-fixed-390.png).
- **Why it is wrong:** A failed notification send looks like it is still in progress.
- **Smallest fix:** Catch fetch and JSON errors and show a clear connection message.

### S5 — Team phone labels are 9–10 px and controls 30–38 px (severity 2)

- **Fix status:** Fixed in PR #770 (merge commit `333a16353428032b576e270a1eaae5901aa9cb09`).
- **Where:** `app/teams/[teamId]/team.css` sets `.team-you` 9 px, `.team-field > span`, `.team-offer-heading` and `.team-activity-time` 10 px, `.team-action` 10 px with 30 px height, and inputs 38 px.
- **What the owner sees:** On the team screen at 390 px, labels are too small and action buttons are hard to tap. See [`sweep2-team-phone-fixed-390.png`](peak-evidence/sweep2-team-phone-fixed-390.png).
- **Why it is wrong:** Daily content is hard to read and small adjacent controls cause missed taps.
- **Smallest fix:** At 520 px and below, raise small labels to 11 px and make inputs, invite buttons and member actions at least 44 px tall.

### S6 — Settings phone eyebrow is 9.5 px and controls are under 44 px (severity 2)

- **Fix status:** Fixed in PR #771 (merge commit `2777acadf2f30eac7597a729fe870fcd0bf8bf11`).
- **Where:** `app/preferences/preferences.css` sets the hero eyebrow to 9.5 px; nav links are 36 px, segmented and day buttons 30–36 px, selects 38 px and Save 40 px.
- **What the owner sees:** On Preferences at 390 px, the eyebrow is too small and many controls are below the 44 px tap target. See [`sweep2-preferences-phone-fixed-390.png`](peak-evidence/sweep2-preferences-phone-fixed-390.png).
- **Why it is wrong:** Daily settings are hard to read and tap on a phone.
- **Smallest fix:** At 760 px and below, set the eyebrow to 11 px and lift controls to at least 44 px.

## Capability gaps found in the second sweep

- **Recurring tasks:** No recurring task editor, repeat field or recurrence model exists in the app. Work-location weekday preferences are the only repeating setting. No recurring feature was built.
- **Notes list:** No notes list route or component exists. Notes live on meetings and tasks. No notes list feature was built.
- **User notifications list:** No user-facing notifications list exists. Only an admin page exists at `app/admin/notifications/page.tsx`. No new list feature was built.

## Second sweep coverage notes and limits

- **Phone keyboard open:** At 390 × 500, the capture sheet keeps the primary `Review day dump` button visible. The secondary `Time, place, job…` row sits below the fold. A real soft keyboard was not simulated in Chromium, so no blocking keyboard fault is claimed.
- **Long idle:** Reviewed `hooks/useNow.ts` and `hooks/useActiveTask.ts`; timers derive elapsed time from `started_at` and refresh on focus and poll. No fault recorded and no long idle browser run was made.
- **Phone screenshots:** Second-sweep captures are at 390 × 844 (or 1440 × 900 for quick search) and live in [`docs/peak-evidence/`](peak-evidence/).
