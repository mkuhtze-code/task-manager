# Configurable Google Drive workspace for Jobs

Dokkit's Google Drive integration adapts to the user's existing Drive organisation. It must not impose a fixed Dokkit folder taxonomy.

## Configuration model

- **Connection** — Google account authorisation. OAuth credentials are stored server-side only and encrypted at the application layer.
- **Root** — an existing Drive folder selected by the user. A root has a stable Drive folder ID, optional Shared Drive ID, a user-facing name and an optional routing key.
- **Folder template** — a versioned, user-defined tree of folder names and stable keys. Templates can be reused and changed without changing the identity of already-linked Drive folders.
- **Routing rule** — ordered criteria selecting a root and optional folder template for a Job. A rule with empty criteria is an explicit catch-all.
- **Job link** — stable association between a Dokkit Job and an existing or Dokkit-provisioned Drive folder.

## Routing behaviour

Routing is deterministic. Enabled rules are evaluated by ascending numeric priority; stable rule ID breaks ties. The first matching rule wins. No matching rule means no automatic routing. Dokkit must never silently guess a root.

The initial rule evaluator supports job name, client, location text and a future-compatible job type criterion. Missing job data does not satisfy a non-empty criterion.

## Folder layout behaviour

Folder layouts are arbitrary nested trees, not hardcoded categories such as Plans or Orders. Stable node keys are distinct from display names, so a user can rename a folder without losing its logical identity. Layout validation limits names, depth and total node count before provisioning.

Changing a template does not automatically reorganise an existing Drive folder. Applying a changed template to a linked Job is an explicit operation with a preview of folders to create, retain or leave untouched.

## Drive compatibility

- My Drive has no Shared Drive ID.
- Shared Drives store their Drive ID explicitly.
- Persist provider IDs, never reconstructed paths, as identity.
- Provider requests must use the Google Drive API's all-drives flags when applicable.
- Existing folders can be linked without moving or renaming their contents.
- Shared Drive migration/relinking is an explicit workflow; do not assume folder IDs survive copying or moving between Drives.

## Existing Dokkit files

The existing job_media and job_folders model remains intact. It continues to support files captured directly in Dokkit. Drive links add an external document workspace; they do not silently migrate or delete existing media.

## Security

The google_drive_connections table has RLS enabled and intentionally has no authenticated client policy. Only server-side routes using the service role may read/write its token fields. Tokens must be encrypted with the existing CALENDAR_TOKEN_ENCRYPTION_KEY encryption mechanism before persistence. Tokens must never be returned in API responses or exposed to browser code.

Configuration tables are user-scoped by RLS. Server mutations must additionally verify that every referenced connection, root, template and Job belongs to the authenticated user.
