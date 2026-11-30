# Claude integration — Dokkit day ledger

Dokkit is the system of record. Claude can read the authenticated user's day and job register, then submit task proposals through the same Capture interpretation, resolution and commit contract used by the app.

Claude does not receive a Supabase credential, direct SQL access, or a second task store.

## 1. Create a machine credential

1. Sign in to Dokkit.
2. Open **Account → Claude access**.
3. Choose a label and access level.
4. Create the credential and copy the `dkc_…` secret immediately. It is shown once.
5. Store it in Claude's connector/tool secret store. Do not paste it into a prompt or commit it to a repository.

Credentials are scoped to one Dokkit user/workspace. Dokkit stores only a SHA-256 hash. Revoke a credential from the same Account section at any time.

Available scopes:

| Scope | Access |
|---|---|
| `read:day` | Selected date's open tasks, periods, meetings, calendar commitments and capacity snapshot |
| `read:jobs` | Job register and open-work summaries |
| `write:proposals` | Interpret and save a Capture-backed task proposal |
| `write:commit` | Commit a previously saved proposal after explicit approval; requires `write:proposals` |

The read/write preset grants all four. Read-only grants `read:day` and `read:jobs`.

## 2. HTTP contract

Base URL:

`https://dokkit.space`

Authenticate every request with:

```http
Authorization: Bearer dkc_YOUR_SECRET
Content-Type: application/json
```

### Tool: `read_day`

`GET /api/claude/v1/day?date=2026-11-30`

The date is optional and uses the workspace timezone. The response includes:

- Four day periods and their task/commitment IDs
- Open tasks with persisted schedule, job and location fields
- Meetings and external calendar commitments
- Flexible, blocked, waiting and other placement buckets
- Job summary when the credential also has `read:jobs`
- A capacity snapshot derived from configured work hours, actual commitments, untimed manual meetings, and persisted task estimates minus logged minutes

Capacity is explicitly labelled with its estimate basis. Unknown task estimates remain a separate count. This endpoint does not apply learned estimates or claim that a task fits.

Example:

```bash
curl "https://dokkit.space/api/claude/v1/day"   -H "Authorization: Bearer $DOKKIT_KEY"
```

### Tool: `read_jobs`

`GET /api/claude/v1/jobs`

Returns each job's name, client, location, open task count and recorded estimate minutes.

### Tool: `create_task_proposal`

`POST /api/claude/v1/proposals`

Request:

```json
{
  "text": "Call Jordan tomorrow at 2pm about the Riverside warranty",
  "date": "2026-11-30"
}
```

Dokkit runs the Capture interpretation and proposal resolver against the user's existing tasks and jobs. The response includes canonical proposal fields, blocked reasons, a proposal ID and an expiry time. No task is written by this call.

All Claude proposals are review-first. The caller must present the proposed title, date/time, duration, location and job link to the user. A proposal with no confirmed action returns `no_proposal`; do not invent a task from it.

### Tool: `commit_approved_proposal`

`POST /api/claude/v1/proposals/{proposalId}/commit`

Request:

```json
{ "approved": true }
```

Only call after the user has explicitly approved the exact proposal shown to them. Missing approval returns `409 needs_review`. Expired proposals return `410`. The commit endpoint reloads the server-stored proposal, validates task and job ownership, and calls `commitCaptureProposals` with the same single writer contract. Create operations use a stable idempotency ID; retries do not create duplicate tasks.

Supported task writes are create and resolver-confirmed update. Link-only and blocked proposals are not silently converted into tasks.

## 3. Suggested Claude tool definitions

Use these definitions in a Claude custom connector, MCP wrapper, or HTTP-capable tool runner. Keep `DOKKIT_KEY` in the connector's secret store.

```json
[
  {
    "name": "read_day",
    "description": "Read the user's Dokkit day ledger for today or a selected local date.",
    "method": "GET",
    "path": "/api/claude/v1/day",
    "query": {
      "date": { "type": "string", "format": "date", "required": false }
    }
  },
  {
    "name": "read_jobs",
    "description": "Read the user's Dokkit job register and open-work summaries.",
    "method": "GET",
    "path": "/api/claude/v1/jobs"
  },
  {
    "name": "create_task_proposal",
    "description": "Interpret text through Dokkit Capture and return a saved, review-first task proposal. Does not write a task.",
    "method": "POST",
    "path": "/api/claude/v1/proposals",
    "body": {
      "type": "object",
      "required": ["text"],
      "properties": {
        "text": { "type": "string", "maxLength": 12000 },
        "date": { "type": "string", "format": "date" }
      }
    }
  },
  {
    "name": "commit_approved_proposal",
    "description": "Commit a saved proposal only after the user explicitly approves the exact proposal.",
    "method": "POST",
    "path": "/api/claude/v1/proposals/{proposalId}/commit",
    "body": {
      "type": "object",
      "required": ["approved"],
      "properties": { "approved": { "const": true } }
    }
  }
]
```

## 4. Example prompts

- "Read my day and tell me what is already committed before you suggest another task."
- "Find the Riverside job and show me its open work."
- "Turn this email into a task proposal. Show me the proposed date, job link and source evidence; do not commit it."
- "I approve the exact task proposal. Commit it to Dokkit, then read the day again to confirm."

## 5. Safety, review and audit

- API keys are per-user, revocable, stored hashed, scope-checked and rate-limited.
- Every request rechecks account status. Revoked keys stop working immediately.
- Task proposals are stored server-side for 24 hours; clients cannot replace the server's canonical proposal payload at commit time.
- The commit endpoint validates referenced jobs and existing tasks belong to the credential owner.
- Task creates are written with `origin = 'claude'`; updates retain their original creation provenance. API actions are recorded in `claude_api_audit`.
- The server-side Supabase service role is never returned to Claude or the browser.
- Claude has no SQL, raw table, delete, or unconstrained mutation tool.
- If interpretation is blocked, ambiguous or empty, the safe result is a review response or no proposal—not a guessed write.

The initial write surface is task create/update through Capture. Meeting/job object creation is not exposed by this API version.
