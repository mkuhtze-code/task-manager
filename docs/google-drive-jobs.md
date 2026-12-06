# Configurable Google Drive workspace for Jobs

Dokkit adapts to the user's existing Drive organisation. It does not impose a fixed folder taxonomy.

## Configuration model
- Connection: Google account authorisation, stored server-side with encrypted tokens.
- Root: a user-selected Drive folder with a stable provider folder ID and optional Shared Drive ID.
- Folder template: a versioned, user-defined nested tree.
- Routing rule: ordered criteria selecting a root and optional folder template for a Job.
- Job link: stable association between a Dokkit Job and a Drive folder.

## OAuth and permissions
The initial connection requests drive.file, not broad access to the user's entire Drive. This scope is intended for files created by Dokkit or explicitly opened/selected by the user through a future Google Picker flow. It is deliberately insufficient for silently crawling an existing Drive. The next integration pass must use Google Picker to let the user grant access to selected existing roots and must not widen scopes without a clear product need.

Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the deployment environment. Register https://dokkit.space/app/api/auth/google-drive/callback as an authorised redirect URI (and the matching preview URI when testing previews) in the Google OAuth client. Enable the Google Drive API and configure the OAuth consent screen. CALENDAR_TOKEN_ENCRYPTION_KEY must be configured; Google tokens use the existing AES-256-GCM encryption envelope.

## Security
- OAuth state is random, short-lived, HttpOnly, SameSite=Lax and timing-safe validated.
- User identity is bound to the callback through a short-lived HttpOnly cookie.
- Google account email is verified through Google's userinfo endpoint.
- Access and refresh tokens are encrypted before persistence and never returned to browser clients.
- Status exposes metadata only; all connection reads and mutations are scoped to the authenticated Dokkit user.
- Disconnect revokes the local connection credentials but retains Drive root and Job link metadata. It never deletes Drive files.
