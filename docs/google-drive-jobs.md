# Configurable Google Drive workspace for Jobs

Dokkit adapts to the user's existing Drive organisation. It does not impose a fixed folder taxonomy.

## Configuration model
- Connection: Google account authorisation, stored server-side with encrypted tokens.
- Root: a user-selected Drive folder with a stable provider folder ID and optional Shared Drive ID.
- Folder template: a versioned, user-defined nested tree.
- Routing rule: ordered criteria selecting a root and optional folder template for a Job.
- Job link: stable association between a Dokkit Job and a Drive folder.

## OAuth and permissions
The initial connection requests drive.file, not broad access to the user's entire Drive. This scope is intended for files created by Dokkit or explicitly opened/selected by the user through a future Google Picker flow. It is deliberately insufficient for silently crawling an existing Drive. Google Picker now grants explicit access to selected existing roots while retaining the narrow scope. Picker configuration requires `GOOGLE_DRIVE_PICKER_API_KEY` and `GOOGLE_DRIVE_PROJECT_NUMBER`; enable Google Picker API and Drive API, restrict the API key to the production/preview web origins and required APIs, and set the Google Cloud project number.

Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the deployment environment. Register the exact callback URI for every host that serves the app as an authorised redirect URI in the Google OAuth client (Web application type). The production app is served from `https://www.dokkit.space/app`, so register `https://www.dokkit.space/app/api/auth/google-drive/callback`; also add the apex host (`https://dokkit.space/...`) and any preview origin used for testing. Google returns `Error 400: redirect_uri_mismatch` when the origin in the browser is not in this list, because the app sends `<origin>/app/api/auth/google-drive/callback` exactly. The Connections page shows that address under the Connect button, and each connect attempt logs it as `[google-drive-connect] redirect_uri=...`. Set `GOOGLE_DRIVE_REDIRECT_URI` to pin the value when the server sees a different origin than the browser (proxy or apex/www mismatch); the pinned value is sent unchanged and must match an authorised redirect URI exactly. Enable the Google Drive API and configure the OAuth consent screen. CALENDAR_TOKEN_ENCRYPTION_KEY must be configured; Google tokens use the existing AES-256-GCM encryption envelope.

The Connections page has a **Check Google setup** button. It asks Google's token endpoint whether the configured client ID, client secret and return address agree, and it names the fault: address not registered (`redirect_uri_mismatch`), client rejected (`invalid_client`), configuration missing, or all correct (`invalid_grant`). The check sends no user data and never returns the secret. Use it before you change the Google console again.

## Configuration result

The OAuth callback returns to Connections with a result (`drive=connected`, `denied`, `invalid_state` or `error`) and the Drive settings panel states what happened. Disconnect applies only to the account the user chose. Roots keep their stable `route_key`, and the first root saved for a user becomes the default.

## Security
- OAuth state is random, short-lived, HttpOnly, SameSite=Lax and timing-safe validated.
- User identity is bound to the callback through a short-lived HttpOnly cookie.
- Google account email is verified through Google's userinfo endpoint.
- Access and refresh tokens are encrypted before persistence. The Picker endpoint returns only a short-lived access token to the authenticated browser session so Google Picker can present the user's explicit folder-selection UI; refresh tokens are never returned.
- Status exposes metadata only; all connection reads and mutations are scoped to the authenticated Dokkit user.
- Disconnect revokes the local connection credentials but retains Drive root and Job link metadata. It never deletes Drive files.


## Drive workspace configuration
The Preferences > Jobs & Drive section supports multiple selected roots, user-defined nested folder templates through a visual tree editor, and priority-ordered routing rules through a visual criteria builder. Folder layout names can be changed independently from stable keys; the editor validates the same nesting, count and key constraints as the deterministic configuration module. Routing rules expose Job name, client, location and Job type conditions; filled conditions are conjunctive.

Picker selection is verified server-side before a root is persisted. My Drive roots store no driveId; Shared Drive roots retain the provider driveId.

Job detail supports linking an existing Drive folder through Google Picker. The server re-verifies that the selected item is a folder visible to the selected connected account before writing the stable Drive folder ID to job_drive_links. Unlinking removes only the Dokkit association; the Drive folder and its contents are retained.

## Live Drive in Jobs

Two paths connect a Job to Drive. Both keep Drive IDs as the stable reference and never move or delete Drive files.

- **Existing folder:** Google Picker selection, verified server-side, then linked to the Job (`link_mode = existing`).
- **New Job folder:** `GET /api/jobs/{jobId}/drive-provision` returns a preview plan (resolved root, layout folders, Job folder name). `POST` to the same route creates the Job folder under the chosen root, creates or reuses each layout folder in parent-first order, and writes the link (`link_mode = provisioned`) with the applied template version. Repeating the call reuses existing folders by name, so it does not duplicate the tree.

The Job Drive panel shows the linked folder, its live contents, and the verification date. The Jobs portfolio shows every active root, its live subfolders (`POST /api/drive/browse`), and which folder already belongs to a Job. A folder that is not linked yet can create a Job from Drive in one step: the Job name comes from the folder name, then the folder is linked to it.

`POST /api/drive/browse` reads the direct children of a root or of a linked folder for the authenticated account. Reads and writes are scoped to the caller, the connection status is checked first, and a reconnect-required connection returns 409 instead of an empty folder.
