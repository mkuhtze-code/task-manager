# Calendar sync architecture

**Status:** current as of the calendar connections V1 (2026-12-24), narrowed to read-only Google Calendar access
**Scope:** web app at `/app`, read-only Google Calendar, read-only `.ics` feeds, existing Microsoft read-only sync.

## 1. One provider boundary

`lib/calendar/provider.ts` defines `CalendarProviderAdapter`:

- `refresh(refreshToken)` — returns a new access token, refresh token and lifetime.
- `listCalendars(accessToken)` — returns `DiscoveredCalendar[]`, the provider-independent shape.
- `listEvents({ accessToken, connection, calendar, timeZone, window })` — returns `ExternalCalendarEvent[]`.

`lib/calendar/microsoft/provider.ts` is the only module that knows Microsoft Graph fields. The
normalizers (`lib/calendar/microsoft/calendars.ts`, `lib/calendar/microsoft/normalize.ts`) translate
Graph payloads into the shared types.

A second provider is a new adapter, not a new sync path.

## 2. One sync core

`lib/calendar/syncCore.ts` runs every provider. The order is:

1. refuse a mismatched adapter and connection provider;
2. skip a background sync inside the rate limit (`lib/calendar/syncPolicy.ts`);
3. load the user's time zone and compute the fetch window;
4. use a stored access token while it is in date, else refresh it once and save it;
5. discover calendars and persist their selection (`lib/calendar/selection.ts`);
6. fetch events for selected calendars only;
7. replace the window in one write, which also cancels cached rows the provider no longer returns;
8. record `sync_status = ok` with the fetch time.

The core talks to a narrow `CalendarSyncStore`. `lib/calendar/sync.ts` supplies the Supabase
implementation and the Microsoft adapter.

## 3. Recovery rule

A failed sync never deletes cached events. The core records `sync_status = error` and the message on
the connection, then returns:

```ts
{ status: 'failed', error: string, keptCachedEvents: true }
```

The next successful sync replaces the window, clears the error and updates `last_sync_at`. Today and
the Calendar lens keep reading the last good commitments in the meantime.

`lib/calendar/recovery.ts` turns the connection facts into one displayed state: `never_synced`,
`synced`, `stale` (older than six hours) or `failed`. Preferences shows that state and offers retry
for every state except `synced`.

A calendar selection is saved before the sync runs. If the follow-up sync fails, the selection stays
saved and the page says so; it is not rolled back.

## 4. Notifications

Web push and Firebase stay behind configuration and mocks:

- `lib/fcm/config.ts` returns `null` when any public Firebase value is missing.
- `registerWebPushSubscription` returns `firebase-not-configured` before it touches the Firebase SDK.
- Preferences reports that reason as `Push is not configured (Firebase web config / VAPID key missing
  on the server build).`
- No test contacts Firebase, FCM or a push service.

## 5. Evidence

- `lib/calendar/__tests__/syncCore.test.ts` — the whole Microsoft path against a stubbed Graph
  (`fetch` returns fixed calendars and events), plus token refresh, rate limit, selection driving
  counted time, a forced sync failure that keeps cached events, recovery, a second provider through
  the same core, and the recovery states.
- `tests/visual/calendar-sync.spec.ts` — mocked connection, calendars and events through Supabase
  and `/api/calendar/*`; a selection changes the Calendar lens load; a failed selection sync keeps
  the saved choice and the retry repairs it; a successful sync adds a block that the lens counts;
  the notification control states that push is not configured and makes no external request.

## 5a. Google Calendar and .ics feeds (V1)

- **Providers.** `lib/calendar/providers.ts` maps `google`, `microsoft` and `ics` to one adapter contract. The core still runs every provider.
- **Google.** OAuth is separate from sign-in. It uses `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CALENDAR_TOKEN_ENCRYPTION_KEY`, and the callback `/app/api/auth/google-calendar/callback`. Dokkit requests only `openid`, `email`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly` and `https://www.googleapis.com/auth/calendar.events.readonly`. Sync reads one day back to 30 days ahead. Shared invitations are deduplicated by Google's shared event ID plus occurrence start. Free (`transparent`) events are not imported. Tokens stay encrypted and server only. A connection made with the old `calendar.events` write scope reports `needs_reconnect` until the owner reconnects and grants the read-only scopes. Dokkit meetings are created, edited and deleted in Dokkit only; nothing is sent to Google Calendar.
- **.ics feeds.** The owner pastes an HTTPS feed address. Dokkit checks the address and every resolved IP against private ranges, follows at most three safe redirects, caps the response at 5 MB, and reads a single calendar. The address is encrypted and never returned to the browser. Common daily, weekly and monthly repeats are expanded. An unsupported repeat is skipped as a whole series.
- **Read-only Google Calendar.** Dokkit never creates, updates or deletes Google Calendar events. There is no preview, push, update or review flow. Google-side edits and cancellations stay in Google; Dokkit only mirrors the events it reads. Dokkit meetings stay in Dokkit and never change Google events.
- **Disconnect.** Removes the local connection and imported copies. Dokkit meetings stay. Google events stay. Google access is revoked when possible.
- **Sync triggers.** The app asks for a rate-limited sync on open. Connections has Sync now. The protected batch route covers every provider. There are no Google webhooks in V1.
- **Access.** The browser can read its own provider calendars and events. It cannot read or write connection tokens or feed addresses. Those are server only.

## 6. Still unverified

- Live Microsoft OAuth, token refresh against the real token endpoint, and real Graph responses.
- Live Google OAuth, consent screen verification, token refresh and read-only event sync against the real Google Calendar API.
- Live `.ics` feeds from Apple, iCloud and other providers.
- Live Firebase registration and delivery.
- The owner's device and assistive-technology checks.
