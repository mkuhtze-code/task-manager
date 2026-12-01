# Claude ↔ Dokkit day ledger

Dokkit is the system of record. Claude is an authenticated reader and proposal writer; it is not a second task database and it does not receive Supabase credentials.

## Connection model

Apply the migration `supabase/migrations/20261130011350_claude_ledger_integrations.sql` before enabling this integration. With Dokkit's `/app` base path, the API base URL is `https://dokkit.space/app`. Use a user-scoped Dokkit integration token. Each token belongs to one Dokkit user/workspace and has these scopes:

- `day:read` — read one day, its commitments, open work, job summary and any available capacity snapshot.
- `proposals:write` — submit source text or canonical Capture proposals for review.
- `proposals:commit` — commit a staged proposal only after the user explicitly approves the exact proposal.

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

## MCP

Dokkit exposes a Streamable HTTP-compatible JSON-RPC endpoint at `https://dokkit.space/app/api/mcp`. Configure a remote MCP client with the existing integration key:

```json
{
  "mcpServers": {
    "dokkit": {
      "url": "https://dokkit.space/app/api/mcp",
      "headers": { "Authorization": "Bearer dkt_live_…" }
    }
  }
}
```

ChatGPT/Claude custom connectors that support remote MCP can use this URL. Clients that cannot send an Authorization header are out of scope; OAuth is not implemented. Use the key created in Preferences → Integrations. The endpoint exposes exactly three tools:

- `dokkit_read_day` — requires `day:read`; reads the existing day endpoint and does not invent capacity.
- `dokkit_stage_proposals` — requires `proposals:write`; stages Capture proposals and never writes tasks.
- `dokkit_commit_approved_proposals` — requires `proposals:commit`; commits only after the user approved the exact proposal inside Dokkit.

No token, SQL, or user ID is accepted as a tool argument. User identity comes only from the bearer token. No raw SQL or arbitrary table-write tool is exposed.
