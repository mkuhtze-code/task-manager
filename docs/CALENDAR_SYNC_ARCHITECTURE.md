# Calendar sync architecture

**Status:** current as of PR 9 (2026-12-12)
**Scope:** web app at `/app`, Microsoft calendar read-only sync, web push state.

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

## 6. Still unverified

- Live Microsoft OAuth, token refresh against the real token endpoint, and real Graph responses.
- Live Firebase registration and delivery.
- The owner's device and assistive-technology checks.
