# Dokkit Full Security Audit — December 2026

**Date:** 27 December 2026 (NZT)
**Revision audited:** `aaf2ca77` (`main`, PR #905)
**Scope:** User privacy, admin privacy and security, team security and privacy, system-wide security, repo health, and authority / Supabase security.
**Live targets checked:** `https://www.dokkit.space`, `https://www.dokkit.space/app`, `/app/api/*`, marketing repo `mkuhtze-code/dokkit-site`, Supabase project Docket (`mmxazcmhckngolecgyxw`) via repo schema only.
**Change made:** Documentation only. This file is the only change. No app code, config, dependency, migration or data was changed.
**Method:** Read-only review of the code, config, migrations and docs on `main`. Safe unauthenticated HTTP checks (response headers, status codes, empty-body POST to the public error logger) against the live app. No accounts were attacked, no brute force, no auth bypass attempts, no destructive or intrusive tests. The live database was **not** connected to; everything that needs the live Docket catalog is in the verification checklist at the end.

Severity scale:

| Level | Meaning |
|---|---|
| **Critical** | Unauthenticated access to other users' data, or a leaked live secret. None found. |
| **High** | Account takeover, or a lower admin role can do owner-level harm. |
| **Medium** | Real gap with a clear abuse path, but needs a condition (a compromised session, a leaked token, a specific actor, or a misconfiguration). |
| **Low** | Small gap, hardening item, or defence-in-depth improvement. |
| **Info** | Observation, intended behaviour, or item that needs live confirmation. |

---

## 1. Executive summary

Dokkit's core boundaries are stronger than most apps at this stage:

- Every table created in `schema.sql` or a migration has Row Level Security (RLS) enabled.
- Every non-public API route requires a verified Supabase session, an admin check, a signed webhook or a cron secret. A live probe of the protected routes returned 401 or 403.
- Stripe and Resend webhooks verify signatures. OAuth flows use random state, HttpOnly/Secure cookies, PKCE and AES-256-GCM token encryption.
- No secrets are committed to git, and no service-role key reaches the browser.
- Admin pages fetch data only through `/api/admin/*`, and all 32 admin routes call `requireAdmin` on the server.

The real risks are concentrated in **admin role boundaries**, a **few Data API paths that bypass app rules**, and **the Android shell**.

**Counts:** **0 Critical, 2 High, 15 Medium, 24 Low, 9 Info.**

### Top 5 fixes first

1. **`SEC-H-01` — Support role can suspend or reactivate any account.** `app/api/admin/account-status/route.ts:40` calls `requireAdmin(req)` with no permission and no destructive-action guard. `support` has only `view`, `users.export`, `users.signin_link` in `lib/admin/permissions.ts:29`. Fix the route to require `users.write`.
2. **`SEC-H-02` — Support and admin can mint a sign-in link for any active user.** `app/api/admin/users/[userId]/sign-in-link/route.ts:16-50` returns a live magic link to the caller. No re-auth, no user notice. That is account takeover with one click. Make it owner-only, require step-up auth and notify the target user.
3. **`SEC-M-09` — OAuth/MCP tokens get every MCP scope, not the scopes the user approved.** `lib/claudeAuth.ts:72` always returns `ALL_SCOPES` for OAuth tokens (plus `tasks:delete` when that one claim is present). A read-only token becomes write-all.
4. **`SEC-M-07` — `team_members` RLS lets a team admin bypass invites, seat limits and role rules** through the Supabase Data API (`supabase/migrations/20261212120000_teams_read_model.sql:249-280`).
5. **`SEC-M-05` — Any installed Android app can push tokens into Dokkit's WebView through `dover://session`.** `AndroidManifest.xml` exports `MainActivity` with a `dover://session` filter and `WebShellUrlPolicy.kt` accepts `access_token`/`refresh_token` on that URI. That is session fixation.

Close runners-up: hardcoded owner email/UUID shipped in the client bundle (`SEC-M-02`), support role can export full user content (`SEC-M-01`), and account deletion leaves files in other storage buckets (`SEC-M-03`).

---

## 2. Area status matrix

| Area | Status | Why |
|---|---|---|
| User privacy | **Needs attention** | Storage cleanup on delete misses two buckets (`SEC-M-03`). Android stores tokens and task text unencrypted with backup on (`SEC-M-04`). Logging and redaction are clean. |
| Admin privacy and security | **Needs attention** | Role permission gap on a legacy route (`SEC-H-01`), sign-in-link takeover path (`SEC-H-02`), export too open to support (`SEC-M-01`), hardcoded owner bypass in client bundle (`SEC-M-02`). Every route is server-checked and audited. |
| Team security and privacy | **Needs attention** | `team_members` Data API policy bypasses invite/seat/role rules (`SEC-M-07`), invite account oracle (`SEC-M-08`). No cross-team IDOR found; owner truth and atomic accept are solid. |
| System-wide security | **Needs attention** | MCP scope over-grant and no rate limit (`SEC-M-09`, `SEC-M-10`), spoofable cron headers (`SEC-M-11`). Auth, webhooks, OAuth, uploads and redirects are solid. |
| Repo health | **Needs attention** | Debug-signed APK trusted by App Links (`SEC-M-12`), minor dependency drift, actions pinned by tag. No committed secrets; backups and restore checks exist. |
| Authority and Supabase | **Needs attention** | 7 tables miss the OAuth deny policy (`SEC-M-13`), 4 live-only tables and 2 buckets have no repo definition (`SEC-M-14`, `SEC-M-15`). All repo tables have RLS on; owner policies are tight. |
| Marketing site (`dokkit-site`) | **Needs attention** | No security headers beyond HSTS, no CI, and an unsafe default app origin fallback (`SEC-L-17`, `SEC-L-18`). |

---

## 3. Findings by severity

Every finding gives the evidence, a realistic abuse path, and a concrete fix. Line numbers refer to the audited revision `aaf2ca77`.

### High

#### SEC-H-01 — Support role can suspend or reactivate any account
- **Area:** Admin
- **Evidence:** `app/api/admin/account-status/route.ts:40` calls `requireAdmin(req)` with no permission argument. Lines 46-69 update `account_status` and call `auth.admin.signOut(userId, 'global')`. `lib/admin/permissions.ts:29` gives `support` only `['view', 'users.export', 'users.signin_link']`. The newer route `app/api/admin/users/[userId]/status/route.ts:14` correctly calls `requireAdmin(req, 'users.write')` and `guardDestructive`. The legacy route skips both. Tests only cover the newer route (`app/api/admin/__tests__/routes.test.ts:200-213`).
- **Abuse:** A support operator (or a stolen support session) sends `POST /app/api/admin/account-status` with `{"userId":"<owner or any user>","status":"terminated"}`. The only self-protection is `userId === access.userId`, so support can lock out the owner or another admin, or reactivate a terminated account.
- **Fix:** Call `requireAdmin(req, 'users.write')`, add `guardDestructive`, block terminating owners/admins from a lower role, and delete this duplicate route or make it delegate to `users/[userId]/status`.

#### SEC-H-02 — Support and admin can mint a sign-in link for any active user
- **Area:** Admin / account takeover
- **Evidence:** `app/api/admin/users/[userId]/sign-in-link/route.ts:16` requires `users.signin_link`. `lib/admin/permissions.ts:30-31` grants that permission to both `support` and `admin`. Lines 33-50 call `supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })` and return `data.properties.action_link` in the response. There is no step-up authentication, no approval and no notice to the user. The audit row records only `{ created: true }`.
- **Abuse:** A compromised or rogue admin session asks for a link for any customer and signs in as that customer. They can read every task, meeting, job, travel record and email attachment. The target user is never told.
- **Fix:** Make sign-in links owner-only (remove from `support` and `admin`), require a fresh re-auth or second factor, require a reason, email the target user whenever a link is generated, and send an alert to all owners. Prefer a consented impersonation mode over raw magic links.

### Medium

#### SEC-M-01 — Support can bulk-export full user content and read titles
- **Area:** Admin privacy
- **Evidence:** `lib/admin/permissions.ts:31` grants `users.export` to `support`. `app/api/admin/users/[userId]/export/route.ts:13-57` selects `*` from `user_settings`, tasks, jobs, meetings, trips and feedback and returns a JSON download. `app/api/admin/users/[userId]/route.ts:33-36` returns up to 200 task titles and 200 meeting texts to any admin role; `.../data/route.ts:26-31` returns recent titles. Secret-shaped fields are redacted by `redactExport` (`lib/admin/consoleData.ts:94-108`).
- **Abuse:** A support operator downloads every customer's tasks, meetings, jobs, trips and feedback. Credentials are stripped, personal content is not. The downloaded file has no expiry or watermark.
- **Fix:** Restrict content export to `owner` (or explicit break-glass with user consent), keep `support` on counts and account metadata only, add a per-export expiry/watermark, and notify the user on export. The existing rate limit, audit event and `Cache-Control: no-store` are good and should stay.

#### SEC-M-02 — Hardcoded owner identity and email-based owner bypass shipped to the browser
- **Area:** Admin authority / user privacy
- **Evidence:** `lib/billing/owner.ts:8-12` hardcodes `OWNER_USER_ID = '08939142-…'` and `OWNER_EMAIL = 'mkuhtze@gmail.com'`. `lib/admin/requireAdmin.ts:36-38` grants `owner` when either the user id or the email matches, before checking `public.admins`. `app/admin/layout.tsx:16,43-50` imports `isOwnerAccount` in a `'use client'` file, so the owner email and id ship in the public JS bundle. The same helper also bypasses billing gates.
- **Abuse:** (1) Anyone can read the owner's personal email and auth UUID from the Next.js client chunks. (2) Privilege depends on an email match, so if the email can be re-registered or an unverified federated email collides, that account becomes owner. (3) Revoking the `admins` row does not remove the bypass.
- **Fix:** Remove the email match. Grant owner only from `admins.role`. If a break-glass bypass is needed, put it in a server-only env var and log every use. In the client, derive admin access from an API call, not a hardcoded identity.

#### SEC-M-03 — Account deletion leaves files in other storage buckets and backups
- **Area:** User privacy / retention
- **Evidence:** `app/api/account/delete-account/route.ts:18,81-105,146-149` calls `removeUserMedia` for `dokkit-media` only, then deletes the auth user. `lib/integrations/inboundEmailAttachments.ts:5` stores inbound attachments in `inbound-email-attachments` under `<userId>/...`; `lib/travel/travelVaultStorage.ts:8` stores travel documents in `travel-docs` under `<userId>/...`. DB rows cascade, storage objects do not. Copies in the `database-backups` bucket remain according to retention.
- **Abuse / impact:** A deleted user's email attachments and travel documents stay in private storage and are retrievable by anyone with service-role or ops access. That contradicts a deletion promise.
- **Fix:** Remove `<userId>/` prefixes from every bucket the app uses (`dokkit-media`, `inbound-email-attachments`, `travel-docs`) before deleting the auth user. Document backup retention and the maximum time until backups age out. Add a deletion job that re-checks orphaned prefixes.

#### SEC-M-04 — Android stores session tokens and task text unencrypted, with backups enabled
- **Area:** User privacy / Android
- **Evidence:** `android/app/src/main/java/com/dokkit/app/widgets/WidgetStore.kt:14-15` stores the Supabase `session` (access and refresh tokens) and a `cache` of task/meeting titles in plain `SharedPreferences`. `android/app/src/main/AndroidManifest.xml` sets `android:allowBackup="true"` with no `dataExtractionRules`.
- **Abuse:** `adb backup` on an unlocked or debuggable device, or a cloud backup restore, exposes live refresh tokens and task content. A local backup is enough to keep a session after the user removes the app.
- **Fix:** Set `allowBackup="false"` or add `dataExtractionRules` that exclude `dokkit_widgets`. Store the session with `EncryptedSharedPreferences` / Android Keystore. Do not cache task text in preferences if the widget can read it through the existing RLS session instead.

#### SEC-M-05 — Exported activity accepts token injection through `dover://session`
- **Area:** System-wide / Android session security
- **Evidence:** `AndroidManifest.xml` exports `MainActivity` with a `dover://app|open|session` intent filter. `android/app/src/main/java/com/dokkit/app/web/WebShellUrlPolicy.kt` `authReturnFor` accepts `access_token`/`refresh_token` on `dover://session`. `MainActivity.kt` `authRedirectFor` → `loadAuthSeed` writes those tokens into the WebView's Supabase `localStorage` key (`SupabaseSessionSeedBuilder`).
- **Abuse:** Any installed app launches `dover://session?access_token=<attacker token>&refresh_token=<attacker token>`. Dokkit signs the victim into the attacker's account (session fixation), or with a crafted token pair attempts to overwrite the stored session. Work the victim then records lands in an account the attacker controls.
- **Fix:** Remove token-bearing custom-scheme handling. Accept only verified HTTPS App Links (`www.dokkit.space/app...`) and only the PKCE `code` flow. Keep `dover://open` for internal navigation only, and never accept credentials over a custom scheme.

#### SEC-M-06 — WebView JS bridges expose the session to any page or frame; third-party cookies on
- **Area:** System-wide / Android
- **Evidence:** `MainActivity.kt:228-245` adds `DokkitWidgetsNative`, `DokkitShareFilesNative` and `DokkitVoiceSourcesNative` with no origin or frame check, and sets `CookieManager.setAcceptThirdPartyCookies(webView, true)` at line 230. `WidgetsBridge.kt:17-18,47` exposes `currentSession()` / `publishSession()`; `SYNC_SESSION_SCRIPT` reads the Supabase token from `localStorage` and hands it to native. Only main-frame navigation is URL-checked.
- **Abuse:** Any XSS on an app page, or a hostile third-party iframe inside the WebView, calls `window.DokkitWidgetsNative.currentSession()` and exfiltrates the full Supabase session. Third-party cookies widen tracking and CSRF surface.
- **Fix:** Remove `currentSession()` from the JS bridge (native can read its own store). Inject bridges only after checking the frame host is `www.dokkit.space` with path `/app/...`, and register them per-page with `addDocumentStartJavaScript` guarded by origin. Set third-party cookies to `false`.

#### SEC-M-07 — `team_members` RLS lets a team admin bypass invite consent, seat limits and role rules
- **Area:** Team security
- **Evidence:** `supabase/migrations/20261212120000_teams_read_model.sql:253` (`team members added by admins`: `with check (public.is_team_admin(team_id))`) and `:257` (`team members updated by admins`: `using/with check is_team_admin`). `team_members.status` defaults to `'active'` (`:40`). The API enforces invite-only, seat limit and "only the owner manages admins" in `lib/teams/service.ts` and `accept_team_invite`, but those rules are app-layer only.
- **Abuse:** A team admin uses the public Supabase anon key plus his own JWT to `POST /rest/v1/team_members` with `{team_id, user_id: <target>, role: 'admin', status: 'active'}`. That adds a person without consent, exceeds the 5-seat cap (not checked in RLS), and promotes them to admin. He can also `PATCH` an existing row to demote a fellow admin, which the API forbids. `supabase/tests/teams_rls.sql` currently asserts admin promotion through the Data API as expected behaviour.
- **Fix:** Revoke insert/update/delete on `team_members` from `authenticated` and move all writes to service role, or split the policy: insert only with `status = 'invited'` and for the invitee accepting their own invite; update only `role = 'member' and status = 'active'/'invited'`, never change `user_id`/`team_id`, and only by the owner for role changes. Add a negative RLS test.

#### SEC-M-08 — Invite flow reveals whether an email has a Dokkit account
- **Area:** Team privacy
- **Evidence:** `lib/teams/service.ts:188-190` returns `404 "No Dokkit account uses that email."` when `findUserIdByEmail` misses (it scans all auth users with service role, `lib/teams/store.ts:139-160`). Existing invited/active users get `409`. `app/api/teams/[teamId]/members/route.ts:80-90` passes this through.
- **Abuse:** Any paid user who owns a team can probe arbitrary email addresses to learn who uses Dokkit. The 20 invites/hour/team rate limit slows this but does not stop a slow enumeration.
- **Fix:** Return one generic response ("If that address has an account, the invite was created.") for all three cases, and do not expose "no account" vs "already invited" in status or body.

#### SEC-M-09 — OAuth/MCP tokens receive every MCP scope, not the approved scopes
- **Area:** System-wide / MCP authority
- **Evidence:** `lib/claudeAuth.ts:72` returns `explicitOAuthDeleteScope(token) ? [...ALL_SCOPES, 'tasks:delete'] : ALL_SCOPES` for any token with a `client_id` claim. `ALL_SCOPES` (line 10) includes `tasks:manage`, `jobs:manage`, `meetings:manage`, `travel:manage` and `inbox:manage`. `explicitOAuthDeleteScope` (lines 13-19) only looks for `tasks:delete`; the other granted scopes are never read. `app/api/mcp/route.ts:110-116` accepts the token if any scope matches.
- **Abuse:** A user approves an OAuth client that only asked for read access. Dokkit then lets that client call every write tool on the user's tasks, jobs, meetings, travel and inbox. A leaked read-only token becomes a full write token.
- **Fix:** Read the token's actual granted `scope`/`scopes` claim after `auth.getUser` verification, map it to `ClaudeScope`, and enforce `requiredScope` on the token's scopes in `app/api/mcp/route.ts` (currently `authenticateAnyScope` accepts any scope and the handler never re-checks). Also verify the claim against the stored OAuth consent if Supabase exposes it.

#### SEC-M-10 — MCP server has no rate limiting
- **Area:** System-wide / abuse
- **Evidence:** `app/api/mcp/route.ts` calls `authenticateAnyScope` at line 216 and never calls `checkRateLimit` (0 matches in the file). Every other expensive route uses the shared limiter.
- **Abuse:** A leaked `dkt_live_` token or OAuth token can loop day-reads, travel assessments and mass task creation as fast as the server allows, running up database and Google Maps / route costs.
- **Fix:** Add `checkRateLimit('mcp:' + auth.userId)` (strict for writes) after authentication, and a per-token limit keyed by `tokenId` when present.

#### SEC-M-11 — Spoofable Vercel cron headers authorize backup and error-digest routes when `CRON_SECRET` is unset
- **Area:** System-wide / cron
- **Evidence:** `lib/admin/errorDigest.ts:30-43` treats any request with `x-vercel-cron-schedule` or `user-agent: vercel-cron/...` as a cron call. `app/api/check-error-digest/route.ts:84-87` accepts it, and `app/api/backups/drive/route.ts:12-20` falls back to it when `CRON_SECRET` is missing.
- **Abuse:** Anyone can send those headers to trigger the Google Drive backup at will and trigger the admin error digest email (capped at one per UTC day). If `CRON_SECRET` is unset in production, this is an open trigger.
- **Fix:** Fail closed: require `CRON_SECRET`/`CRON_CHECK_SECRET` in the `Authorization: Bearer` header (Vercel supports this natively) and delete the header-only fallback.

#### SEC-M-12 — Release APK is debug-signed when signing secrets are absent, and App Links pins the debug key
- **Area:** Repo / Android supply chain
- **Evidence:** `android/app/build.gradle.kts:93-103` falls back to the debug signing config if release secrets are missing; `isMinifyEnabled = false`. `.github/workflows/main.yml:56-68` generates a known-password (`android`) CI debug keystore. `dokkit-site/public/.well-known/assetlinks.json` (live at `https://www.dokkit.space/.well-known/assetlinks.json`, 200) pins only the debug certificate fingerprint `B6:FB:87:…`; its README says the published APK is debug-signed.
- **Abuse:** Anyone who obtains the cached debug keystore or generates a key they can convince the build to use can sign an APK that Android trusts for Dokkit App Links. Debug builds are not release integrity. The rolling GitHub release distributes this APK.
- **Fix:** Require the release keystore (fail the build if absent), enable minify/shrink, add the release fingerprint to `assetlinks.json`, and stop publishing a debug-signed APK.

#### SEC-M-13 — OAuth/MCP clients bypass the MCP-only boundary on 7 tables
- **Area:** Supabase authority
- **Evidence:** `supabase/migrations/20261201110000_restrict_oauth_tokens_to_mcp.sql:19-45` adds a restrictive `deny oauth clients direct data api access` policy to every public table that existed on 1 Dec 2026. Seven client-accessible tables created after that migration never got it: `drive_roots`, `drive_folder_templates`, `drive_routing_rules`, `job_drive_links` (`20261206193000_google_drive_job_workspace.sql`), `next_task_rules` (`20261222120000_next_task_rules.sql`), `entity_aliases` (`20270103120000_entity_aliases.sql`), `pattern_actions` (`20270109120000_pattern_actions.sql`). `pattern_actions` only revokes `anon`.
- **Abuse:** An OAuth/MCP access token (which does not have `client_id = null`) can call the Supabase Data API directly on those tables, bypassing the bounded MCP tool surface even though RLS still limits rows to the same user.
- **Fix:** Add the restrictive OAuth deny policy to those seven tables (or re-run the Dec 1 loop for all public tables). Add the live check from the checklist to migration CI.

#### SEC-M-14 — Four app-used tables have no schema or RLS definition in the repo
- **Area:** Supabase authority
- **Evidence:** `billing_customers`, `billing_events`, `billing_subscriptions` are read/written in `app/api/billing/webhook/route.ts:11-56` and `lib/admin/businessMetrics.ts`; `engine_evidence_events` is written in `lib/engine/persist.ts:168`. No file in `supabase/schema.sql` or `supabase/migrations/` creates them. `docs/compliance/launch-checklist.md:7` cites `20260926_billing_schema_and_pro_rls.sql`, which is not in the repo.
- **Abuse / impact:** RLS and policies for these tables can only be confirmed live. If any of them has RLS disabled or a broad policy, billing state or engine evidence could be read or changed with the anon key.
- **Fix:** Pull their live definitions into a migration, enable RLS with no client policies (service role only), and run checklist section E.

#### SEC-M-15 — `travel-docs` and `database-backups` buckets have no definition in the repo
- **Area:** Supabase authority / storage
- **Evidence:** `lib/travel/travelVaultStorage.ts:8` uses bucket `travel-docs` (client uploads with the user session; the error text tells the owner to run `20261006_travel_vault_storage.sql`, a file not in the repo). `lib/backups/googleDriveBackup.ts:27` uses `database-backups`. Neither bucket nor its policies appear anywhere in `supabase/`.
- **Abuse / impact:** `database-backups` holds full database dumps. `travel-docs` holds passports, tickets and booking documents. If either bucket is public, has no policies, or has a broad policy, the impact is severe. This can only be confirmed live.
- **Fix:** Add both buckets and their policies to a migration (`public = false`, no client policies on `database-backups`, own-prefix policies + size/type limits on `travel-docs`, OAuth deny on `storage.objects`). Run checklist section H now.

### Low

#### SEC-L-01 — `site_pricing` public read exposes `updated_by` and hidden prices
- **Area:** Admin privacy / Supabase
- **Evidence:** `supabase/migrations/20270107120000_site_pricing.sql:30-31` creates `site_pricing public read` for `select to anon, authenticated using (true)`. The row has `updated_by uuid references auth.users(id)` and is readable while `pricing_live = false`.
- **Abuse:** Anyone with the public anon key queries `/rest/v1/site_pricing?select=updated_by,monthly_price,yearly_price,pricing_live` and reads an admin's user UUID and unpublished prices.
- **Fix:** Expose pricing through a view/RPC that returns only `pricing_live`, prices, trial days, currency and `updated_at`, or `revoke select (updated_by, pricing_live) on public.site_pricing from anon, authenticated`, or filter `pricing_live = true` for public reads.

#### SEC-L-02 — Admin search returns emails without an audit event
- **Area:** Admin privacy
- **Evidence:** `app/api/admin/search/route.ts:22-52` calls `loadAdminUsers()` and returns `label: u.email` and team names, but never calls `writeAdminAudit`. `users/route.ts:36-45` does audit `users.list`. An action name `search.query` already exists in `lib/admin/audit.ts:57`.
- **Abuse:** An admin can enumerate all user emails through search with no record in `admin_audit_events`.
- **Fix:** Write a `search.query` audit event with the query and result count, or mask emails like other surfaces.

#### SEC-L-03 — Legacy admin-role fallback widens every admin to `admin`
- **Area:** Admin authority
- **Evidence:** `lib/admin/requireAdmin.ts:48-64`: if `select('user_id, role')` errors because the role migration is missing, the fallback treats every `admins` row as `role: 'admin'`.
- **Abuse:** On an environment without `20261226120100_admin_roles.sql`, intended `support` accounts get `users.write`, `users.delete`, `credits.write`, etc.
- **Fix:** Fail closed (403/503) or default the fallback to the least-privileged role (`support`) until the migration is applied.

#### SEC-L-04 — Admin audit writes are best-effort and never block an action
- **Area:** Admin security
- **Evidence:** `lib/admin/audit.ts:43-96` catches every failure and only logs it; callers ignore the result. If `admin_audit_events` is missing or the insert fails, destructive actions still succeed with no audit row.
- **Abuse:** No direct attacker gain, but the trail can silently disappear for role changes, deletes, sign-in links, exports and pricing edits.
- **Fix:** For high-risk actions require the audit insert to succeed before returning success, or emit an external alert when it fails.

#### SEC-L-05 — Android WebView opens arbitrary `intent:` URIs
- **Area:** System-wide / Android
- **Evidence:** `MainActivity.kt:564-566` calls `Intent.parseUri(url, Intent.URI_INTENT_SCHEME)` for any `intent:` URL. `WebShellUrlPolicy.kt` `decisionFor` returns `OPEN_EXTERNAL` for every scheme other than `javascript`, `about/blob/data`, `dover`, `http`, `https`.
- **Abuse:** A link to `intent:...` in rendered user content (a task title, note or email) can launch an arbitrary exported component on the device.
- **Fix:** Allow only `http`, `https`, `mailto` and `tel` in `openExternal`. Block `intent:`, `file:` and `content:`.

#### SEC-L-06 — Invites never expire; removed members keep copies of work and can still resolve offers
- **Area:** Team privacy
- **Evidence:** `team_members` has no `expires_at` (`20261212120000_teams_read_model.sql:34-41`). `removeMember` only sets `status = 'removed'` (`lib/teams/store.ts:230-240`). Work copied into a member's own jobs/meetings/tasks (`lib/teams/workAssignments.ts`, `taskOffers.ts`) is not revoked. `acknowledgePushedTask` / `declinePushedTask` do not check current membership, only `task.user_id` and `offer.target_user_id`. Their own membership row stays readable (`:243-251`).
- **Abuse:** A removed worker keeps assigned job details, tasks and notes indefinitely and can still resolve a pending offer. Pending invites never time out.
- **Fix:** Add invite expiry (e.g. cancel pending invites after 14 days). On removal, cancel open assignments/offers and detach pushed tasks. Make offer acknowledge/decline verify active membership (decline can stay allowed).

#### SEC-L-07 — Team activity log and member emails visible to plain members
- **Area:** Team privacy
- **Evidence:** `getTeamDetail` returns every member's email and display name plus the last 20 `team_activity` rows with actor/target emails to any active member (`lib/teams/service.ts:383-445`). `team_activity read by team` allows any active member (`20261214120000_team_activity.sql:59`). The permission matrix in `docs/TEAMS_PERMISSION_MATRIX.md` lists membership change logs as owner/admin only.
- **Abuse:** A regular member sees who was invited, removed or promoted and their email addresses.
- **Fix:** Filter activity for non-managers in `getTeamDetail` (or restrict the RLS policy to `is_team_admin`), and decide whether colleagues' emails should be visible to members.

#### SEC-L-08 — Several team mutation routes have no rate limit
- **Area:** Team security
- **Evidence:** `checkRateLimit` is present on create, invite, resend, accept, assign and offers, but absent on `PATCH/DELETE /api/teams/[teamId]/members/[memberId]`, `DELETE /api/teams/[teamId]/invites/[memberId]`, `POST .../members/decline`, `POST/DELETE .../offers/[offerId]`, `DELETE .../work/[assignmentId]` and `POST /api/teams/offers/acknowledge|decline`.
- **Abuse:** An authenticated user can loop role changes, removals and offer cancels: activity-log spam and database load. Impact is limited because each write is scoped.
- **Fix:** Add the existing `checkRateLimit` helper to the remaining mutation routes.

#### SEC-L-09 — `supabase/schema.sql` drift: no team tables
- **Area:** Repo / Supabase
- **Evidence:** `supabase/schema.sql` has 37 `create table` statements and none for `teams`, `team_members`, `team_activity`, `task_offers`, `team_work_assignments`, `team_work_reports`. They exist only in migrations.
- **Impact:** Not directly exploitable, but anyone reviewing `schema.sql` misses team policies, and a fresh database built only from `schema.sql` cannot run team features.
- **Fix:** Regenerate `schema.sql` from the live project and document that migrations are applied after it (as `migrations.yml` already does).

#### SEC-L-10 — Unauthenticated error logger accepts arbitrary content
- **Area:** System-wide
- **Evidence:** `app/api/log-client-error/route.ts:8-20` has no auth by design and writes caller-supplied `message`, `stack`, `componentStack` and `url` into `error_logs`. Context is redacted (`lib/admin/privacy.ts`), message is truncated to 2,000 chars and stack to 8,000 (`lib/logError.ts:21-27`). On 27 Dec 2026, `POST /app/api/log-client-error` with `{}` returned **200** live.
- **Abuse:** Anyone can flood `error_logs` with junk and pollute the admin Errors view. The only control is the IP rate limit, which fails open.
- **Fix:** Cap body size and field lengths before calling `logError`, apply a low strict IP limit, and consider requiring a signed client token once the app has a session.

#### SEC-L-11 — Cron secrets accepted in URL query strings
- **Area:** System-wide
- **Evidence:** `app/api/check-task-timers/route.ts:31`, `app/api/calendar/sync/route.ts:14`, `app/api/backups/drive/route.ts:20` and `lib/admin/errorDigest.ts:16` read `?secret=`.
- **Abuse:** Query strings land in Vercel/proxy logs and browser history. A leaked secret lets anyone run the global sweeps.
- **Fix:** Accept only `Authorization: Bearer <CRON_SECRET>` (Vercel cron supports this) and remove the query-param path.

#### SEC-L-12 — Most authenticated routes lack rate limits; limiter fails open
- **Area:** System-wide / abuse
- **Evidence:** 55 of 140 route files call `checkRateLimit`. Writes and cost routes such as `billing/checkout`, `meetings`, `jobs`, `trips`, `drive-link`/`drive-provision`, `integrations/claude/keys`, `integrations/email/mailbox*` and `auth/google-drive/picker-token` do not. `lib/ratelimit.ts:34-57` deliberately fails open when Upstash is unset or errors.
- **Abuse:** A valid session can create unlimited Claude keys, mailboxes and Drive folders, and hit paid Google Maps/Drive routes.
- **Fix:** Add per-user limits to write and third-party-cost routes. Alert when Upstash is unconfigured in production. Keep the fail-open behaviour documented, but treat missing config as a monitoring alert.

#### SEC-L-13 — Email subjects do not strip CR/LF; contact email check is weak
- **Area:** System-wide / email
- **Evidence:** `lib/email/templates.ts:54,81,103,131` interpolate user/team-controlled text into `subject` without removing `\r\n` (HTML bodies are escaped correctly). `app/api/contact/route.ts:73-84` accepts any `bodyEmail` containing `@`.
- **Abuse:** Header-injection attempts or malformed `replyTo` values passed to Resend. Impact is limited because Resend owns the SMTP layer, but it should not receive unvalidated values.
- **Fix:** Strip `[\r\n]` from all subjects and validate emails with the existing regex.

#### SEC-L-14 — Web push subscription upsert keys on endpoint only
- **Area:** System-wide / push privacy
- **Evidence:** `app/api/subscribe/route.ts:23-33` upserts `{ user_id, endpoint, p256dh, auth }` with `onConflict: 'endpoint'`. `subscription.keys` is not validated (missing keys throw a 500). `DELETE` (lines 36-60) has no rate limit.
- **Abuse:** If another user's endpoint leaks, it can be reassigned to the attacker's account, and the attacker then receives that device's notifications. Missing keys cause unhandled errors.
- **Fix:** Check if the endpoint already belongs to another user and refuse to overwrite it. Validate `p256dh`/`auth` as non-empty strings. Rate-limit `DELETE`.

#### SEC-L-15 — `complete-onboarding` and `initialize` skip the account-status check
- **Area:** System-wide / auth
- **Evidence:** `app/api/account/complete-onboarding/route.ts:18-37` and `app/api/account/initialize/route.ts:59-73` validate the JWT with `auth.getUser` but do not check `account_status !== 'active'` like `lib/verifyUser.ts` does.
- **Abuse:** A suspended or terminated account with an unexpired token can still write settings and initialization rows. RLS still scopes them to their own data.
- **Fix:** Reuse `verifyUser` or repeat the `account_status` check in both routes.

#### SEC-L-16 — App has no CSP; `/app` sends `access-control-allow-origin: *` and `x-powered-by`
- **Area:** System-wide / headers
- **Evidence:** `next.config.mjs` sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS, but no `Content-Security-Policy`. Live `GET https://www.dokkit.space/app` on 27 Dec 2026 returned `access-control-allow-origin: *`, `x-powered-by: Next.js`, and no CSP. `next.config.mjs` does not set `poweredByHeader: false`.
- **Abuse:** With no CSP, any injected script runs with full access to the session and (in the Android WebView) the JS bridges. `Access-Control-Allow-Origin: *` is unnecessary on HTML.
- **Fix:** Add a strict CSP (`script-src 'self'` plus the minimum inline needs for the theme bootstrap) with `frame-ancestors 'none'`, set `poweredByHeader: false`, and remove the wildcard CORS header from HTML responses.

#### SEC-L-17 — Marketing site has no security headers and no CI
- **Area:** Repo / marketing site
- **Evidence:** Live `https://www.dokkit.space/contact` and `/privacy` return only `strict-transport-security` and `x-powered-by: Next.js`; no `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` or CSP. `dokkit-site/next.config.ts` has no `headers()`. The repo has no `.github/` workflows.
- **Abuse:** Clickjacking of pricing/contact pages and a wider XSS surface. No automated check stops a bad deploy.
- **Fix:** Mirror the app's headers in `dokkit-site/next.config.ts` plus a CSP, set `poweredByHeader: false`, and add a minimal CI workflow (lint, test, build).

#### SEC-L-18 — Marketing site rewrites `/app` to a preview URL if `DOKKIT_APP_ORIGIN` is unset
- **Area:** Repo / marketing site
- **Evidence:** `dokkit-site/next.config.ts:13`: `const appOrigin = (process.env.DOKKIT_APP_ORIGIN || 'https://task-manager-one-chi-75.vercel.app').replace(/\/$/, '')`.
- **Abuse:** A missing env var in a new deployment silently routes all `/app` traffic, including sign-in and API calls, to a non-production Vercel URL. Live `/app` works, so production has it set.
- **Fix:** Remove the fallback and fail the build if `DOKKIT_APP_ORIGIN` is unset (or default to `https://www.dokkit.space`).

#### SEC-L-19 — Dependency audit: 1 high and 9 moderate via Firebase / undici
- **Area:** Repo health
- **Evidence:** `npm audit --omit=dev` on 27 Dec 2026: 10 vulnerabilities (9 moderate, 1 high), all through `firebase@10.12.2` (`@firebase/firestore`, `functions`, `storage`, `undici <= 6.29.0`). `package-lock.json` is lockfileVersion 3 and present.
- **Abuse:** A crafted response in a Firebase path could hit the undici vulnerability. Exploitability is low for Dokkit's FCM-only use.
- **Fix:** Upgrade `firebase` to `>= 10.14.1` (or replace it with direct FCM HTTP calls), then re-run `npm audit`.

#### SEC-L-20 — Workflows pin third-party actions by tag, not commit SHA
- **Area:** Repo health / supply chain
- **Evidence:** `actions/checkout@v4`, `setup-node@v4`, `setup-java@v5`, `gradle/actions/setup-gradle@v4`, `softprops/action-gh-release@v2`, `supabase/setup-cli@v1`, `actions/cache@v4`, `actions/upload-artifact@v4`, `download-artifact@v4`. No `pull_request_target`. Permissions are minimal (`contents: read`, release job `contents: write` only on non-PR). Secrets are gated to non-PR steps.
- **Abuse:** A compromised action tag (mutable) can run in a job with repository secrets (backup, restore, release).
- **Fix:** Pin third-party actions to full commit SHAs and keep Dependabot/Renovate updating them.

#### SEC-L-21 — `feedback` insert policy allows anonymous rows with `user_id = null`
- **Area:** Supabase authority
- **Evidence:** `supabase/schema.sql:469-470`: policy with no `TO` clause, `with check (auth.uid() = user_id or user_id is null)`. Default Supabase grants give `anon` INSERT on public tables.
- **Abuse:** An anonymous caller inserts rows with `user_id = null` and floods the admin feedback queue. No data read is possible.
- **Fix:** Restrict the insert policy to `to authenticated` with `with check (auth.uid() = user_id)`. Anonymous contact goes through `/api/contact` (service role), which already handles it.

#### SEC-L-22 — `is_account_active(uuid)` RPC callable by anon returns account-active status
- **Area:** Supabase authority
- **Evidence:** `supabase/migrations/20261201110000_restrict_oauth_tokens_to_mcp.sql:56-74` defines `is_account_active(check_user_id uuid)` as `SECURITY DEFINER`, callable by `PUBLIC`/`anon`/`authenticated`, returning a boolean without checking `auth.uid()`. The same applies to `is_team_member/admin/owner(team_id)`.
- **Abuse:** With a guessed UUID (or team id), an anonymous caller can learn whether an account is active or whether a team exists. UUIDs are hard to guess, so this is an oracle only.
- **Fix:** Return false when `auth.uid() is null` for direct RPC use, or document the predicate as intentionally public. RLS policies run as the signed-in user, so they still work.

#### SEC-L-23 — `schema.sql` is far behind migrations; admin tables rely on RLS default-deny only
- **Area:** Supabase authority
- **Evidence:** `schema.sql` creates 37 tables; repo + migrations create 78. Admin tables (`20261226120200_admin_plans_entitlements_credits.sql:87-110`, `20261226120300_admin_feature_flags_announcements.sql`) have RLS on with no policies but are not explicitly revoked from `anon`/`authenticated`. Safe only while RLS default-deny holds and no permissive policy is added in the dashboard.
- **Abuse:** If anyone adds a policy in the dashboard, or a grant change happens, the table becomes readable. Drift also hides newer tables from `schema.sql` reviewers.
- **Fix:** Add `revoke all on ... from anon, authenticated` for every admin/service-only table, and regenerate `schema.sql` from live.

#### SEC-L-24 — RLS test coverage is teams-only
- **Area:** Supabase / repo health
- **Evidence:** `.github/workflows/web.yml` runs `scripts/test-teams-rls.mjs` and `scripts/test-team-accept-atomic.mjs` against real Postgres. `supabase/tests/teams_rls.sql` covers `teams` and `team_members`. There are no tests for `user_settings` billing protection, storage policies, OAuth deny rules, admin tables or any personal-data table.
- **Abuse:** A future policy change on personal tables could regress silently.
- **Fix:** Extend the Postgres CI test to assert: no table without RLS, no overly broad policy, OAuth deny policy on every client-accessible table, owner-only access to personal tables, and billing columns cannot be self-changed.

### Info

#### SEC-I-01 — Rate limiting fails open; support sees all customer emails by design
- `lib/ratelimit.ts:34-57` fails open when Upstash is missing or down. `/api/admin/overview` already reports this posture. `app/api/admin/users/route.ts` returns full emails to any admin role including `support` (audited and documented). Confirm the owner accepts `support` seeing every customer email; otherwise mask emails for `support`.

#### SEC-I-02 — New-user email is pushed to admin devices
- `app/api/account/initialize/route.ts:16-46` pushes `${email} joined Dokkit` to admin push subscriptions. Intentional, but it puts a new user's email on admin lock screens. Consider using a count or masked email.

#### SEC-I-03 — Third-party data flows are off live but sensitive when enabled
- `app/api/enrich-capture/route.ts:102-131` sends capture text, active list id and title to Gemini when `CAPTURE_BOOST_ENABLED=true`. `app/api/stt/route.ts` sends recorded audio to Deepgram/OpenAI when configured. Live probes on 27 Dec 2026 showed STT unconfigured (`{"configured":false,"provider":null}`) and enrich disabled (`{"proposal":null,"suggestions":null}`). Keep both opt-in and name them in the privacy notice when enabled. Logging is clean: no capture text, prompt, model output or provider body is logged.

#### SEC-I-04 — Logging and redaction are clean; confirm the privacy notice lists processors
- `lib/logError.ts` and `lib/admin/privacy.ts` redact token/secret/password/authorization/cookie/key fields and truncate strings. No capture text or prompt is logged in STT or enrich paths. The marketing privacy page mentions processors generically; confirm it names Google (Calendar/Drive/Maps), Resend, Firebase/FCM, Stripe, Upstash and any AI/STT provider before enabling them.

#### SEC-I-05 — Teams RLS test asserts the admin-promotion gap
- `supabase/tests/teams_rls.sql` expects an admin to be able to promote a member through the Data API. After fixing `SEC-M-07`, change this test to assert the opposite and add negative seat-limit/active-insert tests.

#### SEC-I-06 — Live unauthenticated probe results are good
- On 27 Dec 2026, `GET /app/api/check-task-timers`, `/app/api/billing/webhook` (POST without signature → 400), and other protected routes returned 401/403. `/app/api/mcp` returned 401 with `WWW-Authenticate` and resource metadata. `/app/api/firebase-config` is public by design and exposed only the public Firebase web config. `/app/api/log-client-error` POST `{}` returned 200 (see `SEC-L-10`). `/app/dev/*` preview pages returned 404 in production (`notFound()` guard in each page).

#### SEC-I-07 — Branch protection and who can merge cannot be verified from the repo
- Owner must confirm on GitHub that `main` has branch protection (required review, required CI checks, no force push, no direct push) and who has write/admin access. The compliance doc `docs/compliance/access-control.md` says "Branch protection preferred" — make it required.

#### SEC-I-08 — Backup and restore are present and documented
- `.github/workflows/backup-database.yml` runs daily `pg_dump` to the private `database-backups` bucket (`scripts/backup-database.mjs`). `restore-check.yml` restores into a throwaway database. `docs/operations/BACKUP_AND_RESTORE.md` documents the runbook and 30-day retention. Confirm the bucket is private and has no client policies (checklist section H).

#### SEC-I-09 — `admins` and a signup allow-list have no repo definition
- `admins` exists in `schema.sql` but has no migration creating it (live-only). `allowed_signup_emails` exists with an admin-only read policy (`schema.sql:354,584-586`) but no app code references it. If signups are meant to be restricted, the enforcement is live-only (dashboard/hook); confirm.

---

## 4. What is solid (with evidence)

**Authentication and sessions**
- `lib/verifyUser.ts:14-36` validates every bearer token with `supabaseAdmin.auth.getUser`, rejects OAuth client tokens outside MCP, and rejects non-active accounts. It errors closed (503) if account status cannot be read.
- `lib/auth/redirectUrls.ts` builds magic-link, reset and OAuth redirects from fixed origins and server-constant paths; no open redirect found.
- `hooks/useTodayAuth.ts` uses `signInWithPassword`, `signUp`, `signInWithOtp`, `resetPasswordForEmail` and Google OAuth from the Supabase SDK with `emailRedirectTo` from `getAppRedirectUrl` only.
- Live session cookies are held by the Supabase browser client; no custom auth cookie was found in app code.

**API boundary**
- All admin routes call `requireAdmin` per HTTP method (32 route files checked). All non-admin/non-team routes call `verifyUser` or a dedicated authenticated verifier except the intended public/webhook/cron/signed-token endpoints.
- Stripe webhook verifies signatures (`app/api/billing/webhook/route.ts:100`) and deduplicates event ids (`alreadyProcessed`).
- Resend inbound webhook verifies the Svix signature with a 5-minute replay window and timing-safe compare (`lib/integrations/resendWebhook.ts`), checks recipient domain, sender allow-list and an hourly mailbox cap (`app/api/inbound/email/route.ts:44-70`).
- Notification action tokens are HMAC-signed, timing-safe verified and expire in 24h (`lib/notifications/actionToken.ts`).
- Google/Microsoft OAuth flows use random state, HttpOnly/Secure/SameSite=Lax cookies, timing-safe comparison, PKCE for Google Calendar, and AES-256-GCM token encryption (`lib/calendar/tokens.ts`, `lib/calendar/oauthState.ts`, `lib/googleDrive/oauth.ts`).
- Outbound HTTP targets are fixed Google/Resend/Gemini hosts; no user-supplied URL fetch (no SSRF). Uploads are size/type limited under `<userId>/` prefixes with sanitized names and 1h signed URLs.
- MCP tool allow-list excludes admin, billing, account and preference APIs; args are key-allow-listed and `confirmed:true` plus `expectedUpdatedAt`/`requestId` are required for most writes. It still needs scopes and rate limit (see Medium).

**Admin**
- Role permissions are server-side (`lib/admin/permissions.ts`). Role changes require `roles.write` (owner only), self-role change is blocked, the last owner cannot be demoted or deleted, self-suspend/delete is blocked, and delete requires typed email confirmation plus a strict rate limit (`app/api/admin/users/[userId]/route.ts:124-211`, `lib/admin/guards.ts:6-17`).
- All admin pages are `'use client'` and fetch through `/api/admin/*`; no `supabaseAdmin` import in `app/admin/**` or `components/admin/**`, so no admin data is server-rendered before auth.
- `admin_audit_events` is append-only (trigger rejects UPDATE/DELETE, `20261226120000_admin_console_audit.sql:21-39`) with RLS and no policies. Admin-only tables have RLS on with no client policies.
- Pricing edit is owner-only (`settings.write`), validated (prices 0–100000, 2dp, trial 0–365, yearly ≥ monthly) and audited (`app/api/admin/pricing/route.ts:112-150`). No client write policy on `site_pricing`.

**Supabase**
- All 78 tables created by `schema.sql` + migrations have RLS enabled. The only `using (true)` policy is `site_pricing` public read (intended, see `SEC-L-01` for the `updated_by` leak).
- All 17 `SECURITY DEFINER` functions set `search_path = public`; the ones not needed by RLS are revoked from `public/anon/authenticated` and granted only to `service_role` (`adjust_user_storage`, `assert_user_storage_available`, `complete_user_onboarding*`, `accept_team_invite`, storage triggers, `user_settings_protect_billing`).
- `user_settings` cannot be self-upgraded: `20261211130000_user_settings_protect_billing.sql` forces `account_tier='free'`, `billing_status='none'` and default storage limits on client writes, and preserves old values on update.
- `dokkit-media` and `inbound-email-attachments` are private with own-prefix policies (media) or service-role only (inbound attachments), plus a restrictive OAuth deny on `storage.objects` (`20261201110000:38-45`).
- Teams: ownership lives only in `teams.owner_id`; roles are `admin|member`; `accept_team_invite` is atomic (locks the team row, fails closed on null seat limit), `SECURITY DEFINER`, `search_path = public`, service-role only. `teams` insert requires `owner_id = auth.uid() and public.user_is_pro()`. No cross-team IDOR found in `app/api/teams/**`.

**Teams API**
- Invites are tokenless rows keyed to the invitee's account; accepting someone else's invite fails (`WRONG_ACCOUNT_INVITE`). Email HTML is escaped (`lib/email/templates.ts:4,89-142`). Work report photo paths are constrained to `${userId}/team-reports/${assignmentId}/`. Gating is server-side and `NEXT_PUBLIC_PLAN_GATES_OPEN` defaults closed (`lib/billing/planGates.ts:17`).

**Repo and mobile**
- No secrets committed: a scan of all refs for `sk_live|sk_test|service_role_key|BEGIN PRIVATE KEY|AKIA|re_|eyJhbGciOi` found only documentation placeholders and test fixtures. `.env*` is gitignored; `.env.local` holds only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. No `NEXT_PUBLIC_*` value is a secret.
- Workflows: no `pull_request_target`; permissions are minimal; secrets are only passed on push/schedule/dispatch steps; release signing is gated on `event_name != pull_request`.
- Android: `QuickCaptureActivity` is not exported; widget receivers are exported only for `APPWIDGET_UPDATE`; `FileProvider` is not exported; `PendingIntent`s use `FLAG_IMMUTABLE` and carry no tokens; share size limits (10 MB / 5 files) are enforced; mixed content is disallowed.

**Existing checks run in this audit**
- `npm run test:admin` — **49 tests passed** (4 files: admin permissions, requireAdmin, routes, backupStatus) after `npm ci`.
- `npm audit --omit=dev` — 10 vulnerabilities (1 high, 9 moderate), see `SEC-L-19`.
- Live header and status probes as described in `SEC-I-06`, `SEC-L-10`, `SEC-L-16`, `SEC-L-17`.

**Not run:** the Postgres RLS scripts (need a disposable Postgres; they run in CI in `.github/workflows/web.yml`), Playwright, typecheck/build (no code changed), and any authenticated or live-database test.

---

## 5. Live verification checklist (run against Docket `mmxazcmhckngolecgyxw`)

These items cannot be confirmed from the repo. Run them read-only in the Supabase SQL editor (or `psql` with a read-only role). The API/auth settings items are dashboard checks.

```sql
-- A. Tables without RLS (expect zero rows)
select n.nspname, c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- B. Every policy: look for unexpected true, public/anon, or permissive ORs
select schemaname, tablename, policyname, roles, cmd, permissive, qual, with_check
from pg_policies where schemaname = 'public' order by tablename, policyname;

-- C. Tables with RLS on and no policy (expected only for service-role tables)
select c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  and not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  )
order by 1;

-- D. Client-accessible tables missing the restrictive OAuth deny policy
--    (expect the 7 tables in SEC-M-13 until fixed)
select c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
  and not exists (
    select 1 from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
      and p.policyname = 'deny oauth clients direct data api access'
  );

-- E. Live-only tables (SEC-M-14): confirm RLS on and no client policies
select tablename, rowsecurity from pg_tables
where schemaname = 'public'
  and tablename in ('billing_customers','billing_events','billing_subscriptions',
                    'engine_evidence_events','admins','allowed_signup_emails');
select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('billing_customers','billing_events','billing_subscriptions',
                    'engine_evidence_events','admins');

-- F. SECURITY DEFINER functions, search_path, and PUBLIC/anon/authenticated execute
select p.oid::regprocedure, p.prosecdef, p.proconfig,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef order by 1;

-- G. Table grants to anon / PUBLIC (expect only intended public tables like site_pricing)
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon','PUBLIC','authenticated')
order by grantee, table_name, privilege_type;

-- H. Storage buckets and objects policies
--    Confirm travel-docs and database-backups exist, public = false,
--    database-backups has no client policies, travel-docs is own-prefix only.
select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id;
select policyname, roles, cmd, qual, with_check
from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname;

-- I. Realtime publication tables
select schemaname, tablename from pg_publication_tables
where pubname = 'supabase_realtime' order by 1, 2;

-- J. Migration ledger drift vs repo
select version, name from supabase_migrations.schema_migrations order by version;
-- Compare with: ls supabase/migrations | cut -d_ -f1

-- K. Admin rows and roles
select count(*) as admins, role from public.admins group by role;
select tablename, policyname, roles, cmd, qual
from pg_policies where tablename = 'admins';

-- L. site_pricing content (confirm no unexpected columns or values)
select * from public.site_pricing;

-- M. Column-level public read on site_pricing (optional tighter check)
select grantee, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'site_pricing'
order by grantee, column_name;
```

Dashboard / environment checks (owner):

1. **Auth → Providers / Settings:** email signups enabled or disabled as intended, email confirmation on, anonymous sign-ins off, redirect URL allow-list contains only `https://www.dokkit.space/app` and `/app/...` paths (no wildcard to other hosts), JWT expiry and refresh rotation, OTP/magic-link expiry, rate limits.
2. **Signup allow-list:** if `allowed_signup_emails` is meant to enforce access, confirm the live Auth hook/handler does it. The table is unused in app code.
3. **Exposed schemas (API settings):** only `public` (and `graphql_public` if used). No `storage`/`auth` schema exposed through the Data API.
4. **Vercel env:** `CRON_SECRET` and `CRON_CHECK_SECRET` are set; `NEXT_PUBLIC_PLAN_GATES_OPEN` is unset or `false`; `UPSTASH_REDIS_REST_URL/TOKEN` are set; `CAPTURE_BOOST_ENABLED` is false; `DOKKIT_STT_API_KEY` is unset or intentionally enabled; `DOKKIT_APP_ORIGIN` is set on the marketing Vercel project.
5. **GitHub:** `main` branch protection is on with required review and required checks; list who has write/admin access; confirm `KEYSTORE_*` release secrets exist and the rolling `android-latest` release APK is release-signed (`apksigner verify --print-certs`).
6. **Supabase keys:** service role key is used only on the server; rotate it if it was ever shared; confirm no anon key is used as an MCP credential.
7. **Stripe:** webhook endpoint points only to `https://www.dokkit.space/app/api/billing/webhook` with the live signing secret; no test keys in production.
8. **Backups:** `database-backups` bucket is private and has no client policies; confirm the last successful nightly dump and a restore-check run.

---

## 6. Prioritized remediation plan

| Order | IDs | Theme | Effort |
|---|---|---|---|
| 1 | SEC-H-01, SEC-H-02, SEC-M-01, SEC-M-02 | Lock down admin roles: permission on the legacy status route, owner-only sign-in links with notice, export limited to owner, remove hardcoded owner bypass and email match | Small |
| 2 | SEC-M-09, SEC-M-10, SEC-M-13 | Enforce approved scopes on MCP tokens, rate-limit MCP, add OAuth deny policy to the 7 tables | Small–medium |
| 3 | SEC-M-07, SEC-M-08 | Tighten `team_members` writes and make invite responses generic | Small–medium |
| 4 | SEC-M-03, SEC-M-14, SEC-M-15 | Delete all user storage prefixes on account delete; bring live-only tables and buckets into migrations with RLS | Medium |
| 5 | SEC-M-11, SEC-L-10, SEC-L-11, SEC-L-12 | Fail-closed cron auth via Bearer header only, harden the public error logger, add rate limits to write/cost routes | Small |
| 6 | SEC-M-05, SEC-M-06, SEC-M-04, SEC-L-05, SEC-M-12 | Android: drop `dover://session` token handling, remove `currentSession()` bridge / third-party cookies, encrypt storage + disable backup, block `intent:`, require release signing + update assetlinks | Medium |
| 7 | SEC-L-01, SEC-L-21, SEC-L-22, SEC-L-23 | Supabase cleanup: hide `site_pricing.updated_by`, feedback insert to authenticated, guard public predicates, explicit revokes on admin tables, regenerate `schema.sql` | Small |
| 8 | SEC-L-06, SEC-L-07, SEC-L-08, SEC-L-09 | Team hardening: invite expiry, removal cleanup, activity visibility, rate limits, schema snapshot | Small–medium |
| 9 | SEC-L-13, SEC-L-14, SEC-L-15, SEC-L-16, SEC-L-17, SEC-L-18 | Email header sanitising, push endpoint ownership, onboarding status check, CSP + headers on both sites, marketing CI and origin default | Small |
| 10 | SEC-L-19, SEC-L-20, SEC-L-24 | Upgrade Firebase, pin actions to SHAs, expand RLS tests | Small–medium |

Every item above is independent of the others and can ship as a separate PR. The live checklist in section 5 should run before and after items 2, 4 and 7.

---

*End of audit.*
