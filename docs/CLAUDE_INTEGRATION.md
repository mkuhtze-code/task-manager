# Claude ↔ Dokkit day ledger

Dokkit is the system of record. Claude is an authenticated operational interface; it is not a second task database and it does not receive Supabase credentials.

## Connection model

Apply the migration `supabase/migrations/20261130011350_claude_ledger_integrations.sql` before enabling this integration. With Dokkit's `/app` base path, the API base URL is `https://dokkit.space/app`. Use a user-scoped Dokkit integration token. Each token belongs to one Dokkit user/workspace and has these scopes:

- `day:read` — read one day, its commitments, open work, job summary and any available capacity snapshot.
- `inbox:read` — read active Incoming batches and linked email metadata.
- `inbox:manage` — revise, dismiss, and explicitly approve/commit selected Incoming proposals. This is a write permission; Claude must only call approval or dismissal tools when the user explicitly instructs that action.
- `proposals:write` — submit source text or canonical Capture proposals for review.
- `proposals:commit` — commit Claude-originated task proposals only after explicit conversational confirmation; external sources such as email still require owner approval in Dokkit Incoming.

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
- `openWork`: task IDs, titles, status, per-task remaining estimate from stored estimate/logged fields, whether that estimate is known, period (only when an intended time exists), job and place.
- `jobs`: job summary and open/today task counts.
- `capacity`: available only for the actual current workspace day when saved work hours are present. It is `null` for historical/future days or when the work window is unavailable. When present, it includes `availableMins`, `recordedEstimateDemandMins`, `placedTaskEstimateMins`, `unestimatedTaskCount`, `workStart` and `workEnd`. `status` is `null` if any visible act has no stored estimate; it is not labelled clear or overloaded based on missing estimates. Do not infer a capacity number from task counts.

This endpoint is read-only. It does not expose other users' records or internal engine state.

## Manage Dokkit Incoming through MCP

The MCP server exposes these scoped Inbox operations:

- `dokkit_list_inbox` (`inbox:read`) — read the exact active batch count, proposal details, and linked email sender/subject metadata.
- `dokkit_revise_inbox_proposal` (`inbox:manage`) — revise a proposal's summary, surface/due date, intended time, estimate, job, location, or existing-task link. A revision returns the batch to `needs_review`; it does not write a task.
- `dokkit_dismiss_inbox_proposals` (`inbox:manage`) — exclude selected proposals. Dismissed proposals cannot be committed.
- `dokkit_approve_inbox_proposals` (`inbox:manage`) — approve the selected proposals and commit them to the task ledger in one operation. This is a real task write and must only be called after an explicit user instruction to approve/add those exact items.

Claude should distinguish review language ("show me", "check", "summarise", "what is this?") from authorisation ("approve these", "add these to Dokkit", "dismiss these test emails"). Reviewing alone never grants permission to mutate. If a proposal is ambiguous, blocked, or appears to duplicate existing work, Claude should explain the issue and ask before approval rather than guessing. After a successful operation, it must report the exact committed/dismissed/revised items and any failures. Approval is scoped to explicit proposal IDs in one batch; it does not approve the whole Inbox by default.

OAuth MCP sessions receive the current scope allow-list. Newly created legacy integration keys include `inbox:manage`; existing legacy keys retain their original scopes and must be recreated to gain Inbox management.

## Write proposals

Preferred input: send natural language so Dokkit's deterministic Capture interpreter can split and resolve the work:

```http
POST /app/api/claude/v1/proposals
Authorization: Bearer dkt_live_<secret>
Content-Type: application/json

{
  "rawText": "Call Morgan tomorrow at 10 about the Riverside inspection. Email the supplier for the revised quote."
}
```

The response is `status: needs_review`, a `proposalId`, a `reviewUrl`, and canonical proposal details. Nothing has been saved. The same Capture interpretation and job-resolution path used by typed/speech Capture is applied. Job and place links are grounded against the authenticated workspace; a model-supplied ID is not trusted as evidence.

For an agent that already has Capture-shaped output, submit:

```json
{
  "source": "agent",
  "batch": {
    "batchId": "caller-generated-id",
    "source": "agent",
    "rawText": "The source note...",
    "proposals": [
      {
        "proposalId": "p1",
        "operation": "create",
        "summary": "Call Morgan",
        "sourceText": "Call Morgan tomorrow at 10",
        "surfaceDate": "2026-12-01",
        "intendedTime": "10:00",
        "timeRole": "act",
        "confidence": 0.91
      }
    ]
  }
}
```

Agent selection/status flags and idempotency IDs are ignored. Proposals are revalidated and resolved against the user's current graph. Updates must target an open task in that workspace. Unsupported link operations remain blocked.

### Commit only after approval

Open the returned `reviewUrl` in Dokkit and present the full proposal (title, date/time, job/place and any ambiguity). The signed-in workspace owner must press **Approve these exact changes** on that page. Claude cannot cross this approval boundary with its machine token. Only after the page reports Approved, call:

```http
POST /app/api/claude/v1/proposals/<proposalId>/commit
Authorization: Bearer dkt_live_<secret>
Content-Type: application/json

{"confirmed":true}
```

Dokkit requires the proposal's server-recorded `approved` state, reloads the authorised task/job graph, revalidates the proposal, then calls the existing `commitCaptureProposals` authority. Task inserts/updates are user-scoped, idempotent, and audited with `created_via = 'claude'` or `agent`, according to the proposal source. There is no raw SQL, table-write tool, or alternate task store exposed to Claude.

The owner-only review page is `GET /app/api/integrations/claude/proposals/{proposalId}` and `POST /app/api/integrations/claude/proposals/{proposalId}/approve` is called only by the Dokkit review button using the user's session. A proposal expires after 24 hours. If the graph changes and the proposal no longer resolves safely, the commit endpoint returns `409` and requires a fresh proposal/review. Partial failures are returned per proposal; retry only the remaining review items.

## Claude tool definitions

Use these as the three tools in a Claude API/Claude Code tool adapter. The adapter should inject the bearer token from secure configuration and must not ask the model to repeat it.

```json
[
  {
    "name": "dokkit_read_day",
    "description": "Read the authenticated user's Dokkit day ledger for a local date. Capacity may be null when no trustworthy current-day snapshot is available.",
    "input_schema": {
      "type": "object",
      "properties": {
        "date": {"type": "string", "description": "YYYY-MM-DD in the workspace time zone"},
        "timeZone": {"type": "string", "description": "IANA time zone, e.g. Pacific/Auckland"}
      },
      "required": ["date", "timeZone"],
      "additionalProperties": false
    }
  },
  {
    "name": "dokkit_stage_proposals",
    "description": "Turn natural language or Capture-shaped agent output into a reviewable Dokkit proposal batch. This never writes tasks.",
    "input_schema": {
      "type": "object",
      "properties": {
        "rawText": {"type": "string"},
        "batch": {"type": "object"},
        "source": {"type": "string", "enum": ["agent"]}
      },
      "additionalProperties": false
    }
  },
  {
    "name": "dokkit_commit_approved_proposals",
    "description": "Commit a staged Dokkit proposal only after the user explicitly approves the exact proposal shown to them.",
    "input_schema": {
      "type": "object",
      "properties": {
        "proposalId": {"type": "string"},
        "confirmed": {"type": "boolean", "const": true}
      },
      "required": ["proposalId", "confirmed"],
      "additionalProperties": false
    }
  }
]
```

The JSON above uses Anthropic's standard tool-definition shape. Your trusted adapter performs the HTTP mapping:

| Tool | Dokkit request |
|---|---|
| `dokkit_read_day` | `GET /app/api/claude/v1/day?date={date}&timeZone={timeZone}` |
| `dokkit_stage_proposals` | `POST /app/api/claude/v1/proposals` with the tool input as JSON |
| `dokkit_commit_approved_proposals` | `POST /app/api/claude/v1/proposals/{proposalId}/commit` with `{"confirmed":true}` |

The adapter attaches the integration token as a bearer credential. Do not put the token in the tool input schema or conversation transcript.

## Example prompts

- "Read my Dokkit day and tell me what is committed, what remains open, and whether the returned capacity snapshot is available."
- "Turn this email into Capture proposals. Show me each proposed task, time and job link; don't save anything yet."
- "Move the revised supplier call into the afternoon proposal. Show me the final changes and wait for my approval."
- "After I approve the displayed proposal, commit it to Dokkit and report the created task IDs."

## Safety boundary

- Read requests are scoped to the token owner.
- Writes are proposals first; there is no silent commit or arbitrary database access.
- The app's task mutation and Capture commit paths remain authoritative.
- Claude's task proposal endpoint does not create a meeting or job; those require their own reviewed domain workflow. Desktop email drop supports task, meeting and explicit new-job review through the matching Capture/Meeting/Job flows. Those require their own typed review and existing domain-specific commit paths; do not disguise them as ordinary tasks.
- Never fabricate estimates, time windows, capacity, job links or place links. Missing evidence remains missing and must be reviewed.


## Inbound email

Apply migration `supabase/migrations/20261201090000_inbound_email_mailboxes.sql`. In **Preferences → Integrations → Anthropic Claude**, the **Email into Dokkit** section creates a per-user address at `<random-local-part>@in.dokkit.space`. Forward or BCC work email to it. Messages are interpreted through the same deterministic Capture interpreter and staged as `integration_proposals` with source `email`; nothing is written until the owner approves in Dokkit.

Mailbox endpoints (session-authenticated):

- `GET /app/api/integrations/email/mailbox` — active address and allowlist.
- `POST /app/api/integrations/email/mailbox` — create one if absent.
- `PATCH /app/api/integrations/email/mailbox` — set `{ "allowFrom": ["person@example.com"] }` or `null` to accept any sender.
- `POST /app/api/integrations/email/mailbox/rotate` — deactivate the old address and issue a new one.

The Resend webhook is `POST /app/api/inbound/email`, subscribed to `email.received`. It verifies the raw request body using the Svix headers and `INBOUND_EMAIL_WEBHOOK_SECRET`. Resend's webhook event contains metadata only; Dokkit therefore retrieves the message body from the Resend Receiving API using `RESEND_API_KEY`. Attachments are ignored. Configure:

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

- `dokkit_read_day` — read the authenticated user's day, commitments, open work and supported capacity (`day:read`).
- `dokkit_list_jobs` — read the authenticated user's jobs (`jobs:read`).
- `dokkit_list_inbox` — read the exact count and active Incoming proposal batches, with linked inbound email sender/subject metadata (`inbox:read`). This is read-only: it cannot approve, dismiss or commit incoming work.
- `dokkit_list_meetings` — read meetings and attendees in a bounded date range (`meetings:read`).
- `dokkit_list_travel` — read trips, days and stops in a bounded date range (`travel:read`).
- `dokkit_stage_proposals` — stage Capture proposals; no task writes occur (`proposals:write`).
- `dokkit_commit_approved_proposals` — commit Claude-originated task proposals after explicit conversational confirmation; email and other external proposals remain gated by owner approval in Dokkit Incoming.

All data access is owner-scoped. The server never accepts a user ID, SQL, or credential as a tool argument. The MCP registry is an explicit allow-list: account/profile, authentication, security, preferences, notifications, billing, entitlements, and connection administration are intentionally not registered. Unknown tool names fail closed. The current deployment supports direct task creation and updates through the shared Capture engine after explicit conversational confirmation. This exception is limited to batches with source `claude` and valid OAuth credentials; email and other external sources remain gated by the persisted owner-approved state. Direct job, meeting and travel mutations are not yet enabled and must be added as individually authorised domain operations rather than opening a generic API proxy. Existing `dkt_live_` integration keys remain supported for legacy non-OAuth clients and can be revoked independently. Migration `20261201110000_restrict_oauth_tokens_to_mcp.sql` adds restrictive RLS policies to every existing public table and `storage.objects`, denying direct Data API and Storage API access to JWTs carrying `client_id`. It also closes direct `SECURITY DEFINER` RPC paths and makes RLS entitlement predicates return false for OAuth clients. Ordinary Dokkit API guards reject OAuth tokens. Normal first-party sessions have no `client_id` and are unaffected; Dokkit's MCP server uses service-role access only after validating the OAuth token and resolving its owner. New public tables and new `SECURITY DEFINER` functions must preserve this restriction when added.

### Discovery and challenge

Unauthenticated MCP requests return HTTP 401 with a `WWW-Authenticate: Bearer resource_metadata=...` challenge. The protected-resource metadata identifies the Supabase authorization server. The OAuth server metadata is discovered at:

`https://mmxazcmhckngolecgyxw.supabase.co/.well-known/oauth-authorization-server/auth/v1`

OAuth authorization uses the Supabase consent API methods `getAuthorizationDetails`, `approveAuthorization`, and `denyAuthorization`; Dokkit does not implement its own token issuer.
