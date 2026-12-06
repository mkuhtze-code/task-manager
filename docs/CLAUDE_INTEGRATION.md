# Claude ↔ Dokkit day ledger

Dokkit is the system of record. Claude is an authenticated operational interface; it is not a second task database and it does not receive Supabase credentials.

## Connection model

Apply the migrations `supabase/migrations/20261130011350_claude_ledger_integrations.sql`, `supabase/migrations/20261202090000_claude_operational_scopes.sql`, `supabase/migrations/20261202120000_claude_travel_creation.sql`, and `supabase/migrations/20261202130000_claude_task_idempotency.sql`, and `supabase/migrations/20261202170000_allow_claude_meeting_source.sql` before enabling this integration. With Dokkit's `/app` base path, the API base URL is `https://dokkit.space/app`. Use a user-scoped Dokkit integration token. Each token belongs to one Dokkit user/workspace and has these scopes:

- `today:read` — read Today, its commitments, open work, travel presence and any trustworthy capacity snapshot.
- `tasks:read` — list tasks and their stored scheduling/status fields.
- `tasks:manage` — create directly requested tasks through Dokkit Capture and commit them after explicit user instruction. This does not grant deletion.
- `jobs:read` / `jobs:manage` — read jobs and create directly requested jobs through the existing job API.
- `meetings:read` / `meetings:manage` — read meetings and record directly requested meetings through the existing meeting API.
- `travel:read` / `travel:manage` — read trips and create trips with all calendar days in one idempotent transaction.
- `inbox:read` — read active Incoming batches and linked email metadata.
- `inbox:manage` — revise, dismiss, and explicitly approve/commit selected Incoming proposals. This does not grant direct task creation or deletion.

The token is shown once at creation. Dokkit stores only a SHA-256 hash. Revoke it immediately if it is exposed.

### Create a token

In Dokkit, open **Preferences → Integrations → Anthropic Claude** (`/app/integrations/claude`) and create a key. The page lists active keys and supports revocation. You can also use the authenticated API directly:

```http
POST /app/api/integrations/claude/keys
Authorization: Bearer <DOKKIT_SUPABASE_USER_ACCESS_TOKEN>
Content-Type: application/json

{"name":"Claude Desktop","expiresInDays":90}
```

The response contains `token` once. Save it in Claude's secure connector/secret configuration, not in a prompt, repository, or browser bundle. The session token above is only used to create/revoke credentials; all Claude API calls use the returned `dkt_live_...` token.

List and revoke keys with:

- `GET /app/api/integrations/claude/keys`
- `DELETE /app/api/integrations/claude/keys` with `{"id":"<key-id>"}`

### Request authentication

Every Claude endpoint requires:

```http
Authorization: Bearer dkt_live_<secret>
Content-Type: application/json
```

Never use `SUPABASE_SERVICE_ROLE_KEY` or a Supabase anon key as the Claude credential.

## Read the day

```http
GET /app/api/claude/v1/day?date=2026-11-30&timeZone=Pacific/Auckland
Authorization: Bearer dkt_live_<secret>
```

The date is a workspace-local `YYYY-MM-DD`; `timeZone` is an IANA name. The response contains:

- `periods`: the canonical Morning, Midday, Afternoon and Evening ranges.
- `commitments`: timed meetings and calendar events with their real start/end instants.
- `travel`: work-presence impact when a trip covers the requested date. Full trip/day/stop details, including explicit stop locations and linked Job context, are returned only when the credential also has `travel:read`; otherwise the day read exposes only the presence impact needed to explain capacity. No task or meeting is inferred from a stop.
- `dayPlan`: a read-only 14-day projection from the same deterministic multi-day allocation engine used by Today and Selected Day. It includes daily placements, fixed/provisional assignments, the requested day's free windows, and unplaced reasons.
- `openWork`: task IDs, titles, status, `updatedAt` for concurrency-safe task revision, per-task remaining estimate from stored estimate/logged fields, whether that estimate is known, period, explicit/inferred placement state, carry-forward and due state, plus Job and place context. Deadline clock values are exposed separately as `deadlineTime`, not as future work appointments. An inferred day-part is a presentation hint only; it does not write an intended time.
- `jobs`: job summary and open/today task counts with Job location context.
- `capacity`: available for today and future dates when saved work hours are present; historical dates or missing work-window settings return `null`. It includes `availableMins` after meeting/calendar and work-travel presence, `travelBlockedMins`, `recordedEstimateDemandMins`, `placedTaskEstimateMins`, `unestimatedTaskCount`, and the effective `workStart` / `workEnd`. A future-due task with no explicit `surface_date` remains visible in `openWork` as a reminder but is excluded from that day's demand; an explicit surface date makes it eligible from that date. Travel presence uses the same allocation as Today and only blocks work-relevant stops; leisure stops do not consume work capacity. `status` is `null` if any in-scope act has no stored estimate; it is not labelled clear or overloaded based on missing estimates. Do not infer a capacity number from task counts.

This endpoint is read-only. It does not expose other users' records or internal engine state. Its `writeContract` is scoped to Capture proposal batches: `reviewRequired` applies to those proposals. Explicitly confirmed task, job, meeting and trip writes are separate scope-gated tools; they do not make the day-read endpoint writable, and autonomous mutation remains disabled.

## Read Dokkit as operational memory

- `dokkit_assess_day_transitions` (`today:read`) returns the shared deterministic transition assessment for explicit timed Tasks, Meetings and Calendar commitments on a workspace-local date. It retains linked Job context and exposes Jobs with a matching scheduled date as date-only anchors; it does not invent Job appointment times or route evidence. Positive saved Trip-local Travel legs are included only when their stop order remains adjacent in the merged sequence; default-zero route fields remain unknown because their provenance is not persisted; use `dokkit_assess_travel_day` for the full Trip-local route assessment.
- `dokkit_read_working_context` (`tasks:read`) returns a bounded, evidence-based view of completed work over the last 30–365 days. It includes recent completed task examples, measured actual time versus estimates, and descriptive breakdowns by Job and task type.
- Missing actual durations remain missing; they are not counted as zero. Estimate comparisons use only completed records with both a positive estimate and measured actual time.
- This is descriptive history, not a prediction engine. Agents must not treat historical averages as guaranteed future durations or silently overwrite estimates.
- The tool is read-only and does not expose account preferences, security settings, credentials, or another user's records. Optional `jobId` filters the history to a Job owned by the authenticated workspace.

Dokkit is intended to be the shared operational memory for the human and their agents. The same completed work, Job links and time evidence visible in the app can inform agent reasoning; agents should not maintain a separate competing history.

## Manage Dokkit Incoming through MCP

The MCP server exposes these scoped Inbox operations:

- `dokkit_list_inbox` (`inbox:read`) — read the exact active batch count, proposal details, and linked email sender/subject metadata.
- `dokkit_revise_inbox_proposal` (`inbox:manage`) — revise a proposal's summary, surface/due date, intended time, estimate, job, location, or existing-task link. A revision returns the batch to `needs_review`; it does not write a task.
- `dokkit_dismiss_inbox_proposals` (`inbox:manage`) — exclude selected proposals. Dismissed proposals cannot be committed.
- `dokkit_approve_inbox_proposals` (`inbox:manage`) — approve selected external proposals and commit them to the task ledger. This is a real write and must only be called after an explicit user instruction to approve/add those exact items.
- `dokkit_list_tasks` (`tasks:read`) — read the task ledger.
- `dokkit_read_working_context` (`tasks:read`) — read bounded completed-work history and measured estimate patterns, with explicit sample limits and no inference from missing actuals.
- `dokkit_create_tasks` (`tasks:manage`) — optional raw-language task creation through Dokkit Capture.
- `dokkit_create_structured_tasks` (`tasks:manage`) — create tasks from agent-authored structured proposals without a second natural-language interpretation pass.
- `dokkit_list_subtasks` (`tasks:read`), `dokkit_create_subtask` and `dokkit_revise_subtask` (`tasks:manage`) — read, create and revise genuine child records under a parent task. Subtask creation uses the request UUID as its record ID for idempotent retries. No manual Incoming approval is required for the exact task request the user gave Claude.

Structured task proposals must include one item per intended task, with explicit dates, time, estimate, Job ID and location where known. Original wording is retained as evidence and is not reparsed. A supplied Job ID is accepted only when it exists in the authenticated workspace graph; otherwise normal deterministic grounding may resolve it from the proposal text. Subtasks are created through the dedicated subtask tools rather than flattened into sibling tasks.

Claude should distinguish review language ("show me", "check", "summarise", "what is this?") from authorisation ("approve these", "add these to Dokkit", "dismiss these test emails"). Reviewing alone never grants permission to mutate. If a proposal is ambiguous, blocked, or appears to duplicate existing work, Claude should explain the issue and ask before approval rather than guessing. After a successful operation, it must report the exact committed/dismissed/revised items and any failures. Approval is scoped to explicit proposal IDs in one batch; it does not approve the whole Inbox by default.

OAuth MCP sessions receive the current server allow-list. New legacy keys receive the operational read scopes plus `tasks:manage` and `inbox:manage`. Existing legacy keys are migrated to `today:read` where they previously had `day:read`; the retired proposal scopes are removed. Existing keys do not receive `tasks:manage` automatically and must be recreated to gain direct task authority.

## Direct task execution

Use `dokkit_create_structured_tasks` when an agent has already interpreted the user's intent into typed task records. This path does not run `interpretCapture`; it validates the structured proposals against the authenticated workspace graph and commits them through Dokkit's shared task writer. Use `dokkit_create_tasks` only when an agent intentionally wants Dokkit's human-language Capture interpreter to process raw text. Use `dokkit_create_job` for direct job creation, `dokkit_create_meeting` for direct meeting recording, and `dokkit_create_trip` for trip creation. Each write tool requires an explicit user instruction and `confirmed: true`. The job, meeting, task and trip creation tools also require a stable UUID `requestId`; the server uses it as an idempotency key so a retried machine request cannot create a duplicate. Use `dokkit_create_tasks` when the user directly instructs Claude to create tasks. Use `dokkit_revise_task` for a confirmed edit to an existing open task; do not create a duplicate task to work around a missing revision. This is the authorisation boundary: a request to review, extract, summarise, or suggest work is not permission to write.

The tool accepts:

```json
{
  "rawText": "Call Morgan tomorrow at 10 about the Riverside inspection. Email the supplier for the revised quote.",
  "timeZone": "Pacific/Auckland",
  "requestId": "4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31",
  "confirmed": true
}
```

For the raw-text `dokkit_create_tasks` path, Dokkit runs its deterministic Capture interpreter and resolver before committing. For `dokkit_create_structured_tasks`, the LLM supplies the typed proposal records itself: Dokkit does not call `interpretCapture` or re-run natural-language/entity inference. It validates each supplied Job ID against the authenticated workspace graph, retains explicit location/date/time/estimate fields, then commits through the same `commitCaptureProposals` writer. A successful response includes commit status and per-proposal results. The agent must report actual created task IDs and any unresolved items.

For raw-text Capture, unresolved or blocked proposals remain uncommitted and must be clarified. For structured agent proposals, invalid workspace IDs, invalid fields, blocked items and updates that no longer target an open task are rejected or left uncommitted; Dokkit does not attempt to reinterpret the request. A transient failure returns the staged batch ID so the operation can be investigated or retried without inventing a second task.

This path does not require the user to open Incoming and manually approve work they explicitly asked Claude to create. The generic `dokkit_stage_proposals` and `dokkit_commit_approved_proposals` MCP tools are retired.

## Incoming remains the external-information boundary

Email and other externally sourced proposals remain in Dokkit Incoming. Claude may read, revise, dismiss, and approve selected proposal IDs through the scoped Inbox tools. Approval must follow an explicit instruction to add/approve those exact items; reviewing or summarising an email is not consent. Inbox approval is a separate authority from direct task creation.

## Available operational tools

- `dokkit_list_tasks` (`tasks:read`) — read owner-scoped task records and their stored scheduling/status fields.
- `dokkit_read_working_context` (`tasks:read`) — read completed-work history, measured actuals and descriptive estimate patterns by Job and task type.
- `dokkit_create_tasks` (`tasks:manage`) — run explicitly requested raw-language task creation through Capture.
- `dokkit_create_structured_tasks` (`tasks:manage`) — commit LLM-interpreted task records directly, without a second language interpretation pass.
- `dokkit_list_subtasks` (`tasks:read`), `dokkit_create_subtask` and `dokkit_revise_subtask` (`tasks:manage`) — manage genuine child tasks under a parent task.
- `dokkit_create_job` (`jobs:manage`) — create a user-requested job through the existing job API and entitlement check; requires a stable UUID `requestId` for idempotency.
- `dokkit_create_meeting` (`meetings:manage`) — record a user-requested meeting through the existing meeting API and entitlement check; requires a stable UUID `requestId` for idempotency. For timed meetings, provide a workspace-local `startTime` (`YYYY-MM-DDTHH:mm`, without an offset) and its IANA `timeZone`; Dokkit converts the wall clock to UTC.

- `dokkit_set_trip_timezone` (`travel:manage`) — change a Trip's authoritative IANA timezone using its current `updatedAt` token and explicit confirmation. This changes how trip-local dates and clocks are interpreted; it never rewrites meeting UTC instants.
- `dokkit_create_trip` (`travel:manage`) — create a trip and all calendar days atomically using an idempotent UUID request key.
- `dokkit_read_day` (`today:read`) — read Today, meetings/calendar commitments, travel presence and the supported capacity snapshot.

There is no generic table/API proxy, arbitrary SQL interface, credential-management tool, or permanent-delete tool. Task revisions use a dedicated allow-listed endpoint, require explicit confirmation and a matching `updated_at` value, and cannot change task status or delete work.

## Example prompts

- "Read my Dokkit day and tell me what is committed, what remains open, and whether the returned capacity snapshot is available."
- "Read my working context for the last 180 days. Show which kinds of work take longer than estimated, but distinguish measured results from missing data."
- "Create a task to call the supplier tomorrow at 10 and link it to the Riverside job."
- "Create these three tasks from my notes and tell me which ones Dokkit successfully committed."
- "Review these incoming emails and show me what needs my approval; don't add anything yet."

## Safety boundary

- Read requests are scoped to the token owner.
- Direct task writes require an explicit user instruction and `tasks:manage`. Agents may bypass language interpretation with structured task proposals; Dokkit's owner-scoped validation, shared commit writer and persistence rules remain authoritative.
- Direct job creation requires an explicit user instruction and `jobs:manage`; direct meeting creation requires an explicit user instruction and `meetings:manage`. Both use the existing server-side domain APIs and entitlement checks.
- External email and other inbound information remains in Incoming and requires explicit owner approval through `inbox:manage`.
- No permanent-delete operation is exposed; there is no arbitrary database access.
- The app's task mutation and Capture commit paths remain authoritative.
- Never fabricate estimates, time windows, capacity, job links or place links. Missing evidence remains missing and must be reviewed.
- Agents should assess a trip day before recommending schedule changes. Use `dokkit_assess_travel_day` with the trip-day ID; the saved Trip timezone is authoritative. Use `dokkit_set_trip_timezone` only when the user explicitly asks to change it; do not infer a route from coordinates or reorder stops on the agent's own authority. Any proposed revision must use the existing versioned Travel mutation tools and explicit user authorisation.


## Inbound email

Apply migrations `supabase/migrations/20261201090000_inbound_email_mailboxes.sql` and `supabase/migrations/20261202150000_inbound_email_information_attachments.sql` before deploying the informational-email and attachment changes. In **Preferences → Integrations → Anthropic Claude**, the **Email into Dokkit** section creates a per-user address at `<random-local-part>@in.dokkit.space`. Forward or BCC work email to it. Messages are interpreted through the same deterministic Capture interpreter and staged as `integration_proposals` with source `email`; nothing is written until the owner approves in Dokkit.

Mailbox endpoints (session-authenticated):

- `GET /app/api/integrations/email/mailbox` — active address and allowlist.
- `POST /app/api/integrations/email/mailbox` — create one if absent.
- `PATCH /app/api/integrations/email/mailbox` — set `{ "allowFrom": ["person@example.com"] }` or `null` to accept any sender.
- `POST /app/api/integrations/email/mailbox/rotate` — deactivate the old address and issue a new one.

The Resend webhook is `POST /app/api/inbound/email`, subscribed to `email.received`. It verifies the raw request body using the Svix headers and `INBOUND_EMAIL_WEBHOOK_SECRET`. Resend's webhook event contains metadata only; Dokkit therefore retrieves the message body and attachment metadata from the Resend Receiving API using `RESEND_API_KEY`. Messages that do not produce an actionable Capture proposal are retained in the Incoming **Information** section; they are not silently discarded or converted into tasks. Messages with actionable proposals remain in **Awaiting your review**.\n\nAttachments are downloaded into a private `inbound-email-attachments` Storage bucket and linked to the inbound message. Processing is bounded to five attachments and 20 MB total per email, with a 10 MB per-file limit. Plain text, CSV and HTML attachments have a bounded text preview extracted; PDFs, images and Office documents are retained as originals for manual review and are not OCR/parsed yet. Attachment content is evidence only: it is not fed into Capture as an instruction and cannot create or update work by itself. All external proposals still require explicit owner approval. Configure:

- `INBOUND_EMAIL_DOMAIN=in.dokkit.space`
- `INBOUND_EMAIL_WEBHOOK_SECRET=<Resend signing secret>`
- `RESEND_API_KEY=<Resend API key for Receiving API>`

**Production operator step:** configure the MX record for `in.dokkit.space` in Resend before using inbound email. The PR does not configure DNS. Keep this on a dedicated subdomain; do not redirect the MX records for your existing business email domain.

## MCP OAuth

The remote MCP endpoint is:

`https://www.dokkit.space/app/api/mcp`

The MCP resource advertises Supabase Auth as its OAuth 2.1 authorization server through the protected-resource metadata endpoint:

`https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp`

Authorization server issuer:

`https://mmxazcmhckngolecgyxw.supabase.co/auth/v1`

### Supabase project configuration (operator step)

In the Supabase dashboard for project `mmxazcmhckngolecgyxw`:

1. Open **Authentication → OAuth Server** and enable the OAuth 2.1 server.
2. Set the **Authorization Path** to `/app/oauth/consent`. The Supabase Auth Site URL must resolve to the canonical Dokkit host `https://www.dokkit.space`; check existing Auth redirect behaviour before changing the Site URL.
3. Enable **Dynamic Client Registration** so Claude can register its MCP client. Review registered clients and user grants periodically.
4. Ensure OAuth authorization requests are configured to require user consent.

The consent UI is hosted at `https://www.dokkit.space/app/oauth/consent`. It checks the signed-in Dokkit session, displays the requesting client and the actual Dokkit capabilities, and requires an explicit approve or deny action. The login return path preserves the original authorization request.

### Claude setup

Add a custom remote MCP connector using the URL above. Choose **Sign in now**. For OAuth client identity, use **Claude's published identity** (recommended) or **Register automatically** if that is what the Claude client offers. Do not choose **No sign in** and do not add a fixed Authorization header.

### Token validation and permissions

Supabase issues OAuth access tokens using authorization-code flow with PKCE and refresh-token rotation. Dokkit validates each token with Supabase Auth, requires the OAuth `client_id` claim, checks the user's account remains active, and derives the workspace user ID from the validated token. Ordinary first-party browser session tokens are not accepted as MCP credentials. Conversely, OAuth client tokens are rejected by the ordinary Dokkit `verifyUser` API guard and the two account-initialization endpoints; they are accepted only by the dedicated MCP API routes.

Supabase currently supports standard OIDC scopes rather than custom API scopes. OAuth consent is therefore a connection-level grant; Dokkit enforces the actual API boundary in its MCP server. Legacy `dkt_live_` credentials are additionally filtered by their stored API scopes: `tools/list` only advertises tools covered by the credential, and `tools/call` checks the required scope again before dispatch. OAuth tokens receive only the fixed MCP allow-list below, never general Dokkit API or database access. The current server exposes these bounded operations:

- `dokkit_read_day` (`today:read`) — read Today, commitments, open work and supported capacity.
- `dokkit_assess_day_transitions` (`today:read`) — assess explicit timed Tasks, Meetings, Calendar commitments and fixed-time Trip-local Travel stops with the shared deterministic transition engine. It preserves linked Job context, date-only Job anchors and unknown route evidence; use `dokkit_assess_travel_day` for the full Trip-local work-window assessment.
- `dokkit_list_tasks` (`tasks:read`) — read owner-scoped tasks. Supply a local date/timeZone when reading a specific day; carried tasks expose `isCarriedForward: true`, preserve the original time as `storedIntendedTime`, and return `intended_time: null` so stale times are not treated as live placements.
- `dokkit_revise_task` (`tasks:manage`) — revise one open task after explicit confirmation, using its current `updated_at` as an optimistic-concurrency guard and a stable UUID `requestId` for retry safety. It can change task content, estimate, dates, intended time, action/event role, location, Job and trigger condition; it cannot change status, delete tasks, or access account/security/preferences.
- `dokkit_create_tasks` (`tasks:manage`) — directly create user-requested tasks through Capture and commit in one operation.
- `dokkit_list_jobs` (`jobs:read`) — read jobs.
- `dokkit_create_job` (`jobs:manage`) — create a job after explicit user instruction; requires a stable UUID `requestId` for idempotency.
- `dokkit_create_meeting` (`meetings:manage`) — record a meeting after explicit user instruction; requires a stable UUID `requestId` for idempotency.
- `dokkit_create_trip` (`travel:manage`) — create a trip and all of its calendar days atomically; a UUID request key makes retries safe.
- `dokkit_list_meetings` (`meetings:read`) — read meetings and attendees in a bounded workspace-local date range. Always supply an IANA `timeZone`; results retain the UTC instant and add `startTimeLocal`, `timeZone`, and `titleTimeMismatch` so title/time disagreements are visible.
- `dokkit_list_travel_records` (`travel:read`) — read typed Trip vault evidence (flight, accommodation, ground transport, reservation, activity, insurance, correspondence, note, other).
- `dokkit_create_travel_record` (`travel:manage`) — create a typed vault record with stable UUID requestId and explicit confirmation. It does not create an itinerary stop.
- `dokkit_revise_travel_record` (`travel:manage`) — revise a vault record using expectedUpdatedAt and explicit confirmation. Supports provider-neutral booking status transitions (unconfirmed → held/confirmed → changed/cancelled/completed), provider label and status note. Cancelled/completed records are terminal. User-stated status never becomes provider verification. Trip/day/activity links are checked against workspace ownership.
- `dokkit_list_travel_disruptions` (`travel:read`) — read Trip disruption history and deterministic impact snapshots.
- `dokkit_report_travel_disruption` (`travel:manage`) — record a user-directed delay, cancellation, schedule change, missed connection, booking change, closure or weather disruption; returns a Trip-timezone-aware impact preview. Requires stable requestId and confirmed:true. Does not mutate bookings or itinerary; no user-entered report is provider-verified.
- `dokkit_update_travel_disruption` (`travel:manage`) — acknowledge, resolve or dismiss a reported disruption using expectedUpdatedAt and explicit confirmation; resolved/dismissed reports are terminal and itinerary/booking data is untouched.
- `dokkit_list_travel` (`travel:read`) — read trips, days and stops in a bounded date range.
- `dokkit_assess_travel_day` (`travel:read`) — run the same deterministic day-sequence feasibility engine used by Travel, including meetings interpreted in the Trip's saved IANA timezone and known route evidence. A caller-supplied timezone cannot override the saved Trip clock. It returns the exact ordered stop/meeting sequence with per-item timing, route confidence, slack/latest departure, plus day-level feasibility. It is read-only, preserves itinerary order and never turns missing route evidence into zero.
- `dokkit_create_trip` (`travel:manage`) — create a trip and its full date range atomically.
- `dokkit_list_inbox` (`inbox:read`) — read Incoming batches and linked email metadata.
- `dokkit_revise_inbox_proposal`, `dokkit_dismiss_inbox_proposals`, and `dokkit_approve_inbox_proposals` (`inbox:manage`) — manage selected external proposals. Approval is a real task write and requires the user's explicit instruction.

All data access is owner-scoped. The server never accepts a user ID, SQL, or credential as a tool argument. The MCP registry is an explicit allow-list: account/profile, authentication, security, preferences, notifications, billing, entitlements, and connection administration are intentionally not registered. Unknown tool names fail closed. The current deployment supports direct task creation and updates through the shared Capture engine after explicit conversational confirmation. Direct task, job and meeting creation is available to OAuth sessions and newly issued legacy keys with the corresponding manage scopes; external sources remain gated by the persisted owner-approved state. Trip creation uses a server-only, owner-scoped RPC with an idempotency key and a transaction that creates the trip and all calendar days together. Other travel mutations remain unavailable through MCP. Existing `dkt_live_` integration keys remain supported for legacy non-OAuth clients and can be revoked independently. Migration `20261201110000_restrict_oauth_tokens_to_mcp.sql` adds restrictive RLS policies to every existing public table and `storage.objects`, denying direct Data API and Storage API access to JWTs carrying `client_id`. It also closes direct `SECURITY DEFINER` RPC paths and makes RLS entitlement predicates return false for OAuth clients. Ordinary Dokkit API guards reject OAuth tokens. Normal first-party sessions have no `client_id` and are unaffected; Dokkit's MCP server uses service-role access only after validating the OAuth token and resolving its owner. New public tables and new `SECURITY DEFINER` functions must preserve this restriction when added.

### Discovery and challenge

Unauthenticated MCP requests return HTTP 401 with a `WWW-Authenticate: Bearer resource_metadata=...` challenge. The protected-resource metadata identifies the Supabase authorization server. The OAuth server metadata is discovered at:

`https://mmxazcmhckngolecgyxw.supabase.co/.well-known/oauth-authorization-server/auth/v1`

OAuth authorization uses the Supabase consent API methods `getAuthorizationDetails`, `approveAuthorization`, and `denyAuthorization`; Dokkit does not implement its own token issuer.

### Travel disruption awareness in day reads

When an MCP token has both `today:read` and `travel:read`, `dokkit_read_day` includes active Trip disruption evidence in its Travel context. `dokkit_assess_day_transitions` carries the same evidence and deterministic impact into the shared workspace-day assessment. The UI's authenticated day-transition endpoint supplies the same signals to Today, Jobs and Meetings. Open and acknowledged disruptions are included when linked to the requested Trip day or when their next fixed Trip activity falls on that day. Evidence provenance remains explicit; route and transfer time are never inferred. These reads do not mutate any record.
