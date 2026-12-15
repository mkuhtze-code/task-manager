# The smartest system Dokkit can become

For the owner. 15 December 2026. Code at `ac1793f1`.

This study reads the Dokkit repository, then compares named task, calendar, field-service, memory, agent, and voice systems. It asks one question: what should change so the day works for a trades owner who captures from a ute at 7am? It does not change app code, schema, or tests.

Standing rules used throughout:

- Never block a capture.
- Keep everything he captures.
- Tidy quietly and let him edit.
- Never ask questions during capture.
- Improve comprehension rather than loosen the gates.
- No new features during refinement work. Sharpening moves come first.

Costs are in NZD per month. I used the Reserve Bank of New Zealand rate on 15 December 2026: 1 NZD = 0.53445 USD, so 1 USD is about 1.87 NZD ([RBNZ](https://www.rbnz.govt.nz/statistics/series/exchange-and-interest-rates/exchange-rates-and-the-trade-weighted-index)). Prices are list prices and can change. They exclude existing Vercel and Supabase plans.

The reusable playbook is **The Quiet System**, at [`.agents/skills/dokkit-smart-system/SKILL.md`](../.agents/skills/dokkit-smart-system/SKILL.md). It sets ten rules and a binary check for capture, answers, previews, learning, and notifications.

## 1. What Dokkit already does smart

Dokkit is strongest on the web capture path and the day model. The weak parts are mostly where another surface bypasses that path.

**Capture is already guarded.** `interpretCapture` applies learned words once, cleans the transcript, runs deterministic speech semantics, adds day anchors, and returns editable proposals (`lib/capture/interpret.ts:310`). Model enrichment can add suggestions but cannot create a task or write to the database (`app/api/enrich-capture/route.ts`). Review is the gate before work enters Today.

**A bad parse does not lose the words.** If no proposal is ready, `ensureCaptureKept` makes one raw draft card. The draft has no date, time, job, place, or estimate (`lib/capture/draftFallback.ts:53`, `:92`). Blocked lines stay beside it, unselected with a reason. `CaptureSheet` enters review when a proposal is reviewable and keeps blocked items as separate evidence (`components/CaptureSheet.tsx:1406`).

**There is one task writer.** `commitCaptureProposals` is the sole persistence path for Capture proposals (`lib/capture/commit.ts:140`). It uses stable idempotency IDs, writes selected items sequentially, keeps failed items available for retry, and refuses unsupported updates or link writes. It never re-reads the source text to guess again. Web offline work also keeps drafts, a queue, and `saved`, `queued`, or `failed` states ([OFFLINE_ARCHITECTURE.md](OFFLINE_ARCHITECTURE.md)).

**Learning is narrow on purpose.** `learnedLexicon` promotes rules only with evidence: one explicit correction, three accepted corrections, or three agreeing observed examples. It needs at least four characters, allows at most 200 rules, matches whole tokens, runs one left-to-right pass, and drops equal-evidence conflicts (`lib/capture/learnedLexicon.ts:83`). Typed and speech capture share those server-backed rules.

**Day order comes from stored evidence.** Today and Live Day use estimated duration, fixed commitments, free windows, day-part, carry history, and task status. `lib/thinking/v3/liveDay.ts` builds free windows, packs protected work first, and marks carry-eligible overflow. It does not treat inferred durations as measured. `prediction_log` records done, partial, carry, skip, and expired outcomes; only clean `done` rows with measured minutes train duration ([OUTCOME_LOOP.md](architecture/OUTCOME_LOOP.md)).

**Jobs, places, and travel are grounded.** Proposal resolution checks exact or unique job and saved-place matches, with aliases and job codes, and leaves ambiguous links unlinked (`lib/capture/resolve.ts:528`). Route evidence stores provider, source, departure time, and duration. The Google Routes call uses `TRAFFIC_AWARE_OPTIMAL` (`lib/routing/routeEvidence.ts:105`). Unknown legs stay unknown; the day route notes say "Unknown route legs remain unknown; no zero-minute travel assumptions were made" (`lib/mobility/dailyRoute.ts:178`).

**Authority is separated from suggestions.** The CPU orchestration layer runs brains as observers. It executes only an ACT decision with authority and a registered executor (`lib/cpu/index.ts`). Claude and MCP access is scoped. Day reads are read-only. Direct task, job, meeting, or trip creation requires an explicit user instruction and `confirmed: true` ([CLAUDE_INTEGRATION.md](CLAUDE_INTEGRATION.md)). `dokkit_read_working_context` returns bounded completed-work evidence over 30 to 365 days; it is history, not a hidden memory store.

### State of play

| Status | What it is |
| --- | --- |
| Exists on web | Typed and speech capture, review, raw-draft fallback, one commit writer, offline queue, learned lexicon, LiveDay packing, route evidence, meeting Undo, scoped MCP. |
| Half built | Native Android capture bypasses review; learned time phrases live only in browser `localStorage`; outcomes are not surfaced; learned rules use last sync wins; Android Jobs is a placeholder and Travel is read-only; the only Vercel cron is the error digest. |
| Missing | General task-edit Undo, a next-task answer, impact preview for job date changes, scheduled delivery for "remind me" captures, durable Android queue, and attachment OCR. |

## 2. Where Dokkit is still dumb today

### 2.1 A messy 7am note from the ute

He opens native Android Today and taps Capture. He speaks or types:

> "Came up at Riverside, invoice due Friday, call supplier about the pump, pick up brackets, and the Henderson quote is still waiting."

`TodayScreen.kt` sends the trimmed text to `repository.captureTask` with a request ID (`android/app/src/main/java/com/dokkit/app/ui/today/TodayScreen.kt:272`). `NativeTodayRepository.captureTask` inserts it directly into `tasks` (`.../data/remote/NativeTodayRepository.kt:102`). The row gets:

- `text` = the whole sentence;
- `status` = `pending`;
- `source` = `came_up`;
- `estimate_mins` = `15`;
- `due_today` = `true`;
- `capture_request_id` = the generated ID.

There is no split into tasks, no job link to Riverside or Henderson, no date parse for Friday, no review, and no edit step. The whole dump becomes one 15-minute task due today. With no signal, the insert throws. The text stays in the dialog for retry, with no durable queue. The README says native capture has no semantic parsing or offline queue yet ([android/README.md](../android/README.md)).

The interpreter is not the problem. Web capture can keep this dump, split it, mark uncertainty, and send it to review. Native Android writes around that path, and the ute is the main capture place.

### 2.2 "What should I do next"

`isQueryUtterance` matches the words "should I" (`lib/engine/interaction.ts:74`). "What should I do next" contains them. `processInteractionCore` therefore treats the text as a query and calls `answerFeasibility` (`lib/engine/interaction.ts:416`, `:435`).

`answerFeasibility` answers whether one request can fit. It takes remaining capacity, meetings, and an estimate. If no estimate is on the action, it uses 15 minutes for a task. For a visit it uses 30 or 45 minutes plus travel, defaulting to a 20-minute round trip (15 on a trip day) (`lib/engine/interactionAnswer.ts:72`). It returns a fit state and reasons such as a meeting in 40 minutes or too little workable time left.

That suits "can I fit a call before lunch?". It is not "what should I do next?". It does not call the LiveDay order, rank open tasks, or name one task. The day model already places tasks in windows in `liveDay.ts`, but this path does not use it. A second gap sits beside it: a captured "remind me" becomes a task with a time field. The delivery code I found only reads `status = 'active'` tasks and sends timer pings via `check-task-timers` (`app/api/check-task-timers/route.ts:31`). The repo's only Vercel cron is the error digest (`vercel.json`). No code path found turns a future `intended_time` into a notification. I did not execute the exact sentence, so the precise spoken reply is code-read only.

### 2.3 Changing a job date

On the job page, `saveJob` updates `jobs.scheduled_date` directly (`app/jobs/[jobId]/page.tsx:283`). If the date changed, it first opens the transition review and calls `/api/transitions/job-date-preview`. That endpoint reads the job and other date-only jobs, then returns:

- `impacts: []`;
- `dateOnlyChanges` with the job's old and new date;
- an empty sequence;
- `persistedRecordsChanged: false`.

See `app/api/transitions/job-date-preview/route.ts:44` and `:55`. The note says it is a date-only job anchor. The route does not check linked tasks, meetings, travel stops, or timed commitments. When the owner confirms, only the job row is saved. A linked task keeps its old `surface_date` or `intended_time`. A linked meeting keeps its old start. A travel stop stays on the old day. The day plan changes underneath, but no linked work was reviewed or moved. There is no job-date Undo; recovery means editing the date back. Calendar meeting moves have a real Undo (`app/calendar/page.tsx:486`).

### 2.4 Other half-built edges

- **Learned time phrases are local only.** "After smoko" to 10:00 lives in `localStorage` under `dokkit:captureTimePhrases:` (`lib/capture/learnedTimePhrases.ts:73`). A rule from the ute phone misses the office browser.
- **Outcome learning stops at Today.** All five outcomes reach the prediction ledger, but Meetings, Travel, and Jobs do not write carry or skip, and no surface shows the read model ([OUTCOME_LOOP.md](architecture/OUTCOME_LOOP.md)).
- **Android is a thin client.** Jobs is a placeholder, Travel is read-only, and native proposals and offline queue do not exist ([android/README.md](../android/README.md)).
- **Reminder promise is not delivered.** Capture understands "remind me" phrasing (`lib/capture/captureSemantics.ts`), but the only scheduled nudge code sends active-timer alerts. A reminder can become a task with a time and no alert.

## 3. What the best systems teach

Each verdict is about the one idea worth copying, not the whole product. "Proven" means there is clear operating evidence or a sound, visible mechanism. "Overhyped" means the claim is stronger than the mechanism. "Wrong for Dokkit" means it conflicts with capture-first, owner-edited, low-setup work.

| System and source | What it succeeds at | One idea worth copying | Verdict for Dokkit |
| --- | --- | --- | --- |
| [Todoist](https://www.todoist.com/help/todoist/features/use-task-quick-add-in-todoist-va4Lhpzz) | Natural-language quick add parses dates, times, projects, and labels in one line. | Parse the sentence into visible fields, then let the owner save. | Proven for quick add; skip cloud-first reminders. |
| [Things](https://culturedcode.com/things/support/articles/2803579/) | Calm capture, short Today list, keyboard speed. | One capture box and a small, ordered day, not a database. | Proven. |
| [OmniFocus](https://support.omnigroup.com/documentation/omnifocus/universal/4.10.1/en/perspectives/) | Perspectives and review keep a large list trustworthy. | A periodic review shows stale and unplaced work. | Proven for planning; wrong as a capture gate. |
| [Linear](https://linear.app/docs/triage) | Triage holds new items for accept, merge, decline, or priority. | A review queue before work becomes active. | Proven. Matches Dokkit review cards. |
| [Motion](https://help.usemotion.com/tasks-events-and-auto-scheduling-101/what-is-auto-scheduling-and-how-to-auto-schedule-your-tasks-in-motion) | Auto-schedules tasks into calendar gaps and replays the plan. | Show each task with its real window and a reason. | Overhyped when silent; visible placement is worth copying. |
| [Reclaim](https://help.reclaim.ai/en/articles/17125050-buffer-agent-overview-auto-schedule-travel-meeting-prep-and-breaks) | Protects buffers, travel, prep, habits, and tasks. | Treat transit and buffers as real time, not leftovers. | Proven for buffers; automatic full-day control is overhyped. |
| [Superhuman](https://help.superhuman.com/article/582-achieving-inbox-zero) | Fast keyboard actions, split inbox, reminders, undo send. | Fast action plus Undo beside every destructive step. | Proven for speed and Undo; inbox zero is overhyped. |
| [Apple Reminders](https://support.apple.com/guide/reminders/add-dates-or-locations-to-reminders-remnd4b206fb/mac) | Low-friction capture with time and location triggers. | Capture first; date, time, and place are optional attributes added after. | Proven. |
| [TickTick](https://ticktick.com/features?language=en) | Quick capture, calendar, reminders, habits, timers. | Inline date and time tokens with Today and calendar views. | Proven for capture; all-in-one bundle is wrong for Dokkit. |
| [Notion](https://www.notion.com/help/guides/accomplish-more-with-connected-project-management) | Flexible databases, templates, links, AI. | One canonical record with views and linked jobs. | Wrong as a Dokkit task model: setup burden lands on the owner. |
| [Calendly](https://calendly.com/help/scheduling-faq) | Booking links show real availability and write once. | Offer only real open slots, then write through one path. | Proven for booking; low value now. |
| [Google Calendar scheduling](https://support.google.com/calendar/answer/10729749) | Working hours, appointment schedules, free/busy. | Use one calendar as the truth for fixed time. | Proven. |
| [Fantastical](https://flexibits.com/fantastical/help/adding-events-and-tasks) | Natural-language event and task entry with clear views. | Show the parsed sentence as a card before saving. | Proven. |
| [ServiceTitan](https://www.servicetitan.com/features/dispatch-software) | Dispatch board, technician mobile flow, job status, capacity. | A job move shows schedule and capacity effects before save. | Proven for dispatch teams; too heavy for a solo tool. |
| [Jobber](https://help.getjobber.com/en/articles/route-optimization-new-schedule) | Route optimization, mobile scheduling. | Order the day by route; owner adjusts stops. | Proven. |
| [Housecall Pro](https://help.housecallpro.com/en/articles/3181752-how-to-create-a-job) | Fast job creation, photo or video from the phone. | Attach photo or voice evidence at capture. | Proven; lower priority than parity. |
| [Procore](https://support.procore.com/procore-mobile-android/user-guide/daily-log-android) | Offline mobile logs sync on reconnect. | Keep phone entry local; replay without duplicates. | Proven. Urgent for Android. |
| [Buildertrend](https://buildertrend.com/project-management/daily-logs/) | Daily logs and client updates tied to schedule. | One update log explains schedule changes. | Wrong for Dokkit now: no client portal, quiet automation wanted. |
| [ChatGPT memory](https://help.openai.com/en/articles/8590148-memory-in-chatgpt) | Saved memories and projects carry context. | Let the owner view, edit, and delete every memory. | Proven with visible controls; silent memory is overhyped. |
| [Claude memory](https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context) | Project-scoped context and past chat search. | Scope memory to one job and cite it. | Proven. Dokkit's bounded context follows this. |
| [Gemini personalisation](https://support.google.com/gemini/answer/16598625) | Chat history and connected apps inform answers. | Give one clear privacy switch and data-use statement. | Proven control; free API data trains products, so paid or off is safe ([pricing](https://ai.google.dev/gemini-api/docs/pricing)). |
| [Background agents: Codex Cloud](https://developers.openai.com/codex/cloud), [Copilot coding agent](https://docs.github.com/en/copilot/concepts/coding-agent/coding-agent), [Anthropic](https://www.anthropic.com/engineering/building-effective-agents) | Agents work in isolated environments and return changes. | Sandbox the work; require a visible diff before any write. | Proven for reviewed code; wrong for silent ledger writes. |
| [Learning from corrections: Reflexion](https://arxiv.org/html/2303.11366), [MemGPT](https://arxiv.org/html/2310.08560) | Feedback and tiered memory can improve later attempts. | Keep learning scoped and inspectable; one correction does not fix every context. | Proven for narrow rules; self-rewriting memory is overhyped. |
| [Google Recorder](https://support.google.com/pixelphone/answer/16267698) | On-device transcription and editable text. | Save recording or raw text first; transcribe and edit. | Proven. |
| [Otter](https://help.otter.ai/hc/en-us/articles/25983095114519-Action-Items-Overview) | Consolidates action items and links to the transcript. | Link every action to its exact source line. | Proven; copy source links, not auto-assignment. |
| [Android speech recognition](https://developer.android.com/reference/android/speech/SpeechRecognizer) | System speech input with minimal UI. | Use as input; keep text editable and local. | Proven as input; noise comprehension is overhyped. |
| [Whisper](https://cdn.openai.com/papers/whisper.pdf) | Robust transcription across noise and accents. | Store confidence and raw audio; a bad transcript never silently becomes a task. | Proven for transcription; "no review needed" is overhyped. |

Two findings shape the notification rules. Three scheduled delivery windows a day reduced stress compared with always-on alerts in a 237-person trial, while switching alerts off raised anxiety ([Pielot et al., 2019](https://www.sciencedirect.com/science/article/pii/S0747563219302596)). Adaptive timing cut response time by 49.7% when messages waited for interruptible moments ([Ho et al., 2018](https://www.sciencedirect.com/science/article/pii/S1574119217304388)). Interruptions also cost time and errors ([Mark et al.](https://academic.oup.com/joh/article/65/1/e12408/7479297)). A useful nudge is quiet, timed to a real event, and easy to stop.

## 4. Ranked moves scored against the skill

I scored each move against The Quiet System: Keep, Show, Undo, Cost, and Fit. Running costs use these prices checked on 15 December 2026:

- **Deepgram:** Nova-3 monolingual streaming is $0.0048/min promo (regular $0.0077); Flux English is $0.0065/min; $200 credit ([Deepgram pricing](https://deepgram.com/pricing)). Dokkit calls `nova-2` (`lib/speech/sttUpstream.ts:81`), which the page does not list; confirm the account rate. At 20 min/day (600 min/month), that rate is about NZD $5.40, or $8.65 at regular price. Move 1 adds no STT minutes if capture volume stays the same.
- **Google Routes Pro:** traffic-aware requests have 5,000 free calls per month, then $10 per 1,000. Route Matrix is billed per origin-destination element ([Google Maps pricing](https://developers.google.com/maps/billing-and-pricing/pricing)). One 5-stop matrix per workday is about 550 elements a month: NZD $0. Above 5,000, 1,000 elements cost about NZD $18.70.
- **Gemini 3.1 Flash Lite:** paid standard is $0.25 per 1M input tokens and $1.50 per 1M output tokens. Free-tier content is used to improve Google products ([pricing](https://ai.google.dev/gemini-api/docs/pricing)). At 1,500 input and 300 output tokens per tidy, 300 tidies cost about NZD $0.46. At 1,000 tidies with 2,000 input tokens, it is about NZD $1.80.
- **Existing infrastructure:** Vercel, Supabase, and FCM are already in use. No added plan tier for small volumes.

| Rank | Move | Gain (1-5) | Effort | NZD/month running | Risk | Data needed | Type |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Put native Android capture on the shared capture path, with a durable queue | 5 | L | $0 incremental | M | Raw captures, review batch, stable IDs, device queue | **Sharpening** |
| 2 | Answer "what next" from the existing day model | 5 | M | $0 | M | Open tasks, estimates, windows, meetings, travel, carry evidence | **Sharpening** |
| 3 | Preview and undo the effects of a job date change | 4 | M | $0 | M | Job, linked tasks, meetings, travel, conflicts, before/after snapshot | **Sharpening** |
| 4 | Make learned time phrases cross-device and conflict-safe | 3 | S-M | $0 | M | Accepted phrase-to-time rules, owner, revision | **Sharpening** |
| 5 | Finish the "remind me" delivery promise | 4 | M | $0 at current push volume | M-H | Intended time, due date, device tokens, quiet hours, delivery log | **Sharpening (new delivery plumbing)** |
| 6 | Quiet tidying suggestions for merges and estimates | 3 | L | About $0.50-$2 | H | Captures, open tasks, corrections, before/after snapshots | **New feature - on hold** |
| 7 | Leave-now nudge from appointments and live traffic | 4 | L | $0 typical; NZD $18.70 per extra 1,000 elements | H | Coordinates, fixed times, buffers, route evidence, device notification | **New feature - on hold** |

### 1. Native Android on the shared capture path, with a durable offline queue (Sharpening)

This removes the 7am failure directly. The web pipeline already keeps raw text, proposes edits, resolves jobs, and commits with idempotency. Android should use that contract, not insert raw text into `tasks`. Use one proposal contract. Store captures on the device first. Replay with the same request ID. Show raw drafts on parse failure. Never ask during capture.

- **Skill check:** Keep passes because every capture is local first. Show passes through review cards. Undo is editing before commit; task-edit Undo is still missing. Cost is zero in new API use. No new fields.
- **Main risk:** two parsers drift apart. Use the existing interpreter or server endpoint; do not build a second rule set in Kotlin. Test airplane mode and app kill.

### 2. Answer "what next" from the existing day model (Sharpening)

Answer this question from the LiveDay order, not the feasibility stub. Return one task, its window, stored estimate, travel if relevant, and the ranking evidence. If estimate or travel is unknown, say so. Keep `answerFeasibility` for fit questions such as "can I fit a call before lunch?". Write no new planner; read the existing model.

- **Skill check:** Keep and Undo pass because it writes nothing. Show passes because every number has a source. Fit passes because the planner exists. Cost is zero.
- **Main risk:** the first task is confidently wrong. Show why it ranked, allow "not this one", and test against his next choice. Do not fill 15 minutes when the estimate is unknown.

### 3. Preview and undo a job date change (Sharpening)

The route and review shell exist. When a job date changes, preview linked tasks, meetings, travel stops, and other jobs. List each affected item with old and new values. Let him move or keep each item. Store a before snapshot and an undo token. Confirm writes only previewed rows. Undo restores every changed row, matching calendar meeting Undo. If a table cannot be checked, say "impact unknown", not "no impact".

- **Skill check:** Keep passes because no data is lost. Show passes because the preview is complete. Undo must cover all rows, not just the job. Cost is zero.
- **Main risk:** a move silently changes the meaning of work. Keep each item separate; never auto-move unapproved tasks. Test the preview against the actual write on a copied job.

### 4. Make learned time phrases cross-device and conflict-safe (Sharpening)

"After smoko" is useful only if it follows him from ute to office. Move the rule to a shared store or merge it into the existing learned-rule path. Include source, evidence count, owner, and revision. On conflict, keep the old value and show both. Never overwrite by last sync. Keep the rule list editable.

- **Skill check:** Keep passes. Show passes with a visible rule. Undo by delete. Fit is sharpening because a local learner exists. Cost is negligible.
- **Main risk:** a phrase has two meanings. Require whole-token matching and conflict rejection. Lower priority because it fixes one phrase class, not the capture path.

### 5. Finish the "remind me" delivery promise (Sharpening, with new plumbing)

Capture extracts a reminder request and a time. Delivery does not exist for future task times. Add a scheduled check for tasks with an intended time, through FCM or web push, with one send per task-time pair and quiet hours. If a reminder cannot be scheduled, say so before saving and still keep the task. If this counts as a new feature, keep it out of the top three until the freeze lifts.

- **Skill check:** Keep and Show pass; Undo is editing or clearing the time. The current cron only reads active tasks, so this needs a new check or cron entry. Risk is duplicate pings and annoyance.
- **Main risk:** more notifications than he wants. Batch, default quiet, and log deliveries. Never send speculative or overdue pings without a clear reason.

### 6. Quiet tidying suggestions for merges and estimates (New feature - on hold)

A background pass could suggest duplicate tasks, a better estimate, or a likely job link, using Gemini paid tier. Suggestions go to a quiet review lane with accept, edit, ignore, and Undo after accept. It never rewrites a task directly. This breaks the no-new-features rule and adds model cost. Keep it on hold.

- **Skill check:** Keep can pass if accept is required. Show passes with citations. Undo passes with a snapshot. Cost is about NZD $0.50-$2 a month. Risk is high: wrong merges are easy to miss.
- **Main risk:** the model invents certainty. Try deterministic rules first. Do not start before moves 1 to 3.

### 7. Leave-now nudge from appointments and live traffic (New feature - on hold)

Dokkit stores job coordinates, route evidence, and traffic-aware durations. A future nudge could use them to warn before a fixed job or meeting. It needs reliable calendars, buffers, current location, and a delivery path, and it adds interruptions. Google Routes cost is usually inside the free tier; heavy matrix use can exceed it. Keep on hold.

- **Skill check:** Keep passes. Show passes if it names the appointment and drive time. Undo is only "stop this nudge". Fit is new. False alarms train the owner to ignore alerts.
- **Main risk:** traffic changes after the message. Send one update, not a stream. No nudge without a fixed time he confirmed.

## 5. The three moves to do first

### Move 1: Android capture parity and durable queue

**One-week experiment.** For seven days, make every capture on Android, at least ten a day. Include three airplane-mode captures from the ute and two with the app killed after save. Use his real notes.

**What proves it.** All captures are kept. Airplane-mode notes appear once after reconnect. Kill-after-save notes survive. No question appears before the raw text is saved. Every parsed or unclear line reaches review or a raw draft. For the same ten web phrases, Android creates no job, date, or estimate the web path does not. Review takes under 20 seconds a note; failed parses still leave editable text.

**Result rule.** If any capture is lost or duplicated, stop. Fix the queue and idempotency before adding anything else.

### Move 2: "What next" from the day model

**One-week experiment.** At 7am each workday, with real tasks loaded, ask "what should I do next". Before acting, he writes his own first choice, then compares it with the answer. Do this for seven days, including two days with a fixed meeting and travel.

**What proves it.** The top task matches his own first choice on at least 5 of 7 days. Every answer names a task, real time window, estimate basis, travel if relevant, and at least one reason from his data. It never offers a task that cannot fit before a fixed commitment. Unknown duration or travel is stated. Rejecting the suggestion changes nothing.

**Result rule.** If he has to re-order in his head every time, the output is not yet a "what next" answer. Keep feasibility as a separate question and fix the ranking evidence.

### Move 3: Job date change preview and Undo

**One-week experiment.** Pick three upcoming jobs with linked tasks, meetings, or travel. Copy the affected rows first. Move each job date by one workday. Check the preview, choose move or keep per item, confirm, then press Undo.

**What proves it.** Every linked task, meeting, travel stop, and conflicting job appears with old and new values. Nothing changes before Confirm. "Keep" rows stay unchanged. "Move" rows go to the chosen date with no hidden edits. Undo restores every changed row to its exact pre-change value. Zero unlisted changes. If a table cannot be checked, the preview says unknown, not "no impact".

**Result rule.** Any hidden change fails the experiment. The endpoint cannot report `impacts: []` when linked work exists.

## 6. What must never happen

| Must never happen | Current guard | Rule and check |
| --- | --- | --- |
| A wrong memory quietly rewrites his tasks. | Deterministic learned lexicon drops conflicts and needs explicit or repeated evidence; model output cannot write; one commit writer; memory is read-only context. | No memory or agent may edit task text, date, job, estimate, or state. Corrections produce a visible rule and future-only proposal. Check: change a rule, confirm existing tasks are byte-identical. |
| A capture gets lost. | `ensureCaptureKept` makes a raw draft; web queue is durable; commit retries idempotently; Android keeps text in the dialog on failure, without a queue. | Save raw locally before parsing or network. Never block capture on a question, login, or retry. Check: airplane mode, kill, reconnect, one item; 100 of 100 kept. |
| A suggestion cannot be undone. | Calendar meeting moves have Undo; subtask and observation toggles have Undo; accepted task edits lack a general Undo. | Every accepted change returns Undo for the exact rows changed. A suggestion with no Undo is not allowed to write. Check: before and after rows match after Undo; partial failures remain retryable. |
| A suggestion writes before the owner accepts it. | Review cards and explicit `confirmed: true` for agent writes; no automatic model writes found. | Model and agent output fill a proposal only. No background process commits. Check: run with the writer disabled and confirm proposals stay pending. |
| Unknown data turns into a confident number. | Raw draft has null date, time, job, estimate; route evidence can be unknown; unknown travel legs are not zero. | Unknown stays null or "unknown". Defaults are labelled assumptions and never stored as measured facts. Check: no input date or estimate yields blanks, not today or 15 minutes. |
| A reminder is promised and never fires. | Capture parses reminder words into a task; only active timers have delivery code; the only Vercel cron is the error digest. | Either schedule real delivery with a delivery record, or tell the owner before saving that no alert will fire. Check: create a reminder two minutes ahead and receive exactly one alert. |
| A learning rule silently overwrites another device. | Server lexicon exists; time phrases are local only; docs admit last sync wins. | Cross-device rules carry a revision and show conflicts. No silent last-write-wins. Check: edit the same rule on two devices; second shows conflict. |
| A gate is loosened to increase capture. | Review, blocked reasons, and authority gates are explicit. | Improve parsing, evidence, and source matching. Do not reduce confirmation when confidence is low. Check: every blocked ambiguous item remains unselected until the owner resolves it. |

## Closing

- **Skill:** **The Quiet System** - [`.agents/skills/dokkit-smart-system/SKILL.md`](../.agents/skills/dokkit-smart-system/SKILL.md).
- **Top three moves:** (1) native Android capture on the shared capture path with a durable queue; (2) "what next" answered from the LiveDay model; (3) job date change with a complete preview and Undo.
- **PR:** [PR #776](https://github.com/mkuhtze-code/task-manager/pull/776)

### What I could not check

- I did not run the web app, a test suite, or the Android app. `node_modules` is not installed in this checkout, so runtime behaviour and Gradle compilation were not tested.
- The exact reply to "what should I do next" is from code reading, not a live utterance.
- The reminder-delivery gap is from repository code search. An external scheduler or deployment setting outside this repo could call `check-task-timers` differently.
- No live owner data was used for the experiments. They are proposed seven-day tests, not results.
- Prices are a snapshot from 15 December 2026. Deepgram streaming rates shown are promotional; Dokkit uses `nova-2`, so confirm the account rate before relying on a monthly number.
- The PR has not been reviewed or merged.
