---
name: dokkit-smart-system
description: Build or review a Dokkit capture, planning, assistant, learning, or notification flow so nothing is lost, every suggestion is explainable, and every change is reversible.
---

# The Quiet System

Use this playbook when you design, build, or review any Dokkit flow. It is a delivery test, not a product speech. If a flow fails a check, do not ship it. Do not use vague words such as "seamless", "intuitive", "smart", "effortless", or "delightful". Write the trigger, the visible action, the stored data, and the result.

## Rules of a great system

1. **Capture accepts first; understanding comes second.** Save raw text or an audio reference before any network call, parse, or validation. Return the saved state in one action. A parse failure still leaves an editable raw draft on the device. No question appears before that save. A failed send keeps the draft and retries under a stable request ID. Test: 100 captures on airplane mode; none lost when the app is killed.

2. **Source stays attached to every claim.** Store or link the raw text, source span, or audio. Mark inferred fields as inferred. Unknown is blank or null. Never invent a date, job, place, or estimate. The review card shows the source phrase that caused each field. Test: a clear input with no date and no job produces null values, not defaults.

3. **One writer; no silent writes.** Task writes go through one domain writer with a stable idempotency key. A model or agent can fill a proposal but cannot insert or update rows. Review is required before creation unless the owner gave an explicit, scoped instruction. Preview lists every row and value that will change. Test: two submits with the same key produce one row; disabling the writer stops all task writes.

4. **A dependent change is explicit.** A date, location, or estimate change lists every affected task, meeting, travel stop, and job. Each item gets a move or keep choice. An empty "no impact" result is valid only after all linked tables were checked. No hidden cascade. Test: the rows changed after Confirm match the preview exactly.

5. **Every write has undo.** An owner can ignore, edit, or accept a suggestion. Accept returns one Undo that restores the prior state of every row changed in that action. No destructive merge happens without a stored snapshot. Test: compare rows before and after Undo; any difference fails.

6. **Learn only from stated or repeated evidence.** One explicit correction is enough. An observed rule needs three agreeing examples. Conflicting rules are dropped, not guessed. Rules match whole tokens in one pass. Each rule shows `phrase -> value`, scope, origin, evidence count, edit, and delete. A rule changes future captures only; it never rewrites existing tasks. Cross-device rules use a server revision; no silent last-write-wins overwrite. Test: a conflict leaves the old value unchanged.

7. **Answer from the day's evidence.** "What should I do next" returns a task, its time window, its duration, travel time when relevant, and the reason. Use the existing day order. If duration, route, or window is unknown, say unknown; never present a 15-minute default as measured fact. A feasibility question answers fit only. Test: every number in an answer traces to stored evidence or is labelled as an assumption.

8. **A promise must fire, or not be made.** "Remind me" creates a notification at the stated local time. If delivery cannot be scheduled, say so before saving and still keep the captured task. Routine or speculative nudges are batched and respect quiet hours. Every scheduled message has a delivery record and a one-tap stop. Test: two scheduler ticks send one notification.

9. **The phone and the web obey the same rules; offline is normal.** Native and web capture reach the same interpreter, review, and commit contract. The queue is durable and replays with an idempotency key. The screen shows Saved, Queued, or Failed. No core behaviour exists on only one surface. Test: capture in airplane mode, kill the app, reconnect, and find exactly one item.

10. **Sharpen before add.** Fix the parser, evidence, preview, undo, or parity before adding automation. Do not loosen a confirmation gate to raise capture volume. Label every proposal Sharpening or New. While the feature freeze holds, rank New below Sharpening. Do not build a new field, page, or agent when an existing control can be completed.

## Check a screen or flow

Run a static read and a one-week real-data test.

**Capture**
- One submit action saves raw text or audio before parsing or network access.
- No question appears during capture. Unknown fields stay null.
- Parse failure still yields an editable raw card. Blocked lines stay visible as evidence.
- Airplane mode, app kill, and reconnect yield exactly one item under a stable key.
- The raw source is one tap away and matches what the owner typed or said.

**Suggestion or answer**
- Shows the source phrase and each field it will write.
- Accept, edit, and ignore are separate; ignore writes nothing.
- "What next" names the task, window, duration, travel, and basis. Unknowns are stated.
- Model or agent output never calls a writer; it fills a proposal only.

**Change or preview**
- Every linked row appears with before and after. "No impact" follows explicit checks of tasks, meetings, travel, and jobs.
- Nothing changes before Confirm. Move or keep choices are saved per item.
- Undo restores all changed rows exactly. Partial failure leaves failed items retryable.
- Background jobs and memories never trigger writes.

**Learning**
- A correction produces a visible `phrase -> value` rule with origin and evidence count.
- A conflict leaves the value unchanged. The rule can be edited and deleted.
- Past tasks are unaffected. A second device gets the same rule or shows a conflict.

**Notification**
- It fires only at a time the owner asked for or opted into.
- Duplicate scheduler ticks do not duplicate delivery.
- Off means no write and a clear message.

**Scores.** Score 1 to 5 for each: Keep (nothing lost), Show (explainable), Undo (reversible), Cost (effort and NZD/month), Fit (sharpening or new). Any score of 1 on Keep, Show, or Undo fails. State the FX rate, price source, and date for every running cost. A new feature stays on hold while the freeze holds.

## Failure patterns

- **Fix later:** catch a parse error and drop the raw text. Fail.
- **Helpful default:** set 15 minutes or today because the field is missing. Fail.
- **Memory whisper:** an assistant remembers a preference and edits or moves tasks. Fail.
- **Empty preview:** a job date changes and the preview reports no affected tasks. Fail.
- **Learn by overwrite:** the newest device replaces a conflicting rule without notice. Fail.
- **Auto run:** a background agent merges or deletes without a visible proposal. Fail.
- **Reminder that never fires:** capture says remind me, but no scheduled delivery exists. Fail.
