# Dokkit phone speed — baseline

Date: 2026-12-15. Build: `36d46788` (main), production `next build` + `next start`.
Device profile: 390 × 844, mobile/touch Chromium, light theme, fixed clock at
`2026-03-02 09:00 Europe/London`, fixture task data.

4G profile: 1.6 Mbps down (200,000 B/s), 750 kbps up (93,750 B/s), 150 ms
latency. Stubbed API/auth calls add the same 150 ms round trip. Fonts are
served locally by the visual test fixture. Warm runs model the browser cache:
Playwright request routing disables Chrome's HTTP cache, so hashed
`/_next/static/*` files are served from disk instantly on the warm run.

Real content marker: Today shows the fixture task “Order oak skirting”.

## 1. Today load — until real task content is on screen

| Profile | Cold | Warm |
| --- | ---: | ---: |
| 4G | **4,163 ms** (4,080 / 4,163 / 4,438) | **588 ms** (588 / 671 / 583) |
| No throttle | **325 ms** (439 / 298 / 325) | **310 ms** (290 / 353 / 310) |

Cold 4G transfers **753 kB** before content (30 script files, 9 stylesheets,
HTML, fonts, API responses). First-screen JS is **494 kB** in Next's build
report (1,685 kB raw / 483 kB gzip across the route's JS files).

## 2. Nav tap — Today → Jobs, tap to job content

| Profile | Median |
| --- | ---: |
| 4G | **784 ms** (782 / 822 / 784) |
| No throttle | **78 ms** (114 / 78 / 73) |

## 3. Task done — tap “Mark as done” to row update

| Profile | Median |
| --- | ---: |
| 4G | **37 ms** (37 / 58 / 26) |
| No throttle | **41 ms** (41 / 44 / 35) |

The row update goes through the local-first queue first, then syncs later.

## 4. Big day — 37 open tasks

| Profile | First content | All 37 rows | Scroll p95 frame | Long tasks |
| --- | ---: | ---: | ---: | ---: |
| 4G | **4,126 ms** | **4,129 ms** | 17 ms | 0 (max frame gap 34 ms) |
| No throttle | **381 ms** | **422 ms** | 17 ms | 0 (max frame gap 20 ms) |

The list scrolls over 3.8k px of content without stutter in this profile.

## 5. Bundle

- First-screen JS (Today `/` route): **54.3 kB route / 494 kB First Load JS**
  (Next build report).
- Total static JS chunks: **4,119 kB raw / 1,267 kB gzip**, 99 chunks.
- Three biggest things in Today's first load:
  1. Dokkit's own Today screen + capture/day-model code: **~261 kB gzip**
     (largest chunk `7309` = 63.4 kB gzip).
  2. Supabase JS client (auth, postgrest, realtime): **~99 kB gzip** across
     five chunks (largest `8369` = 50.9 kB gzip).
  3. React + Next client runtime: **~86 kB gzip** (`fd9d1056` 52.5 kB gzip,
     `2117` 31.3 kB gzip).
- Also in Today's first load: the **Stripe server SDK** (`6810`, 137.6 kB raw
  / **36.8 kB gzip**) via `lib/teams/*Email.ts` importing `appBaseUrl` from
  `lib/billing/stripe.ts`. Today never uses Stripe.

## 6. No connection

- App already open, then connection drops: content stays visible and the
  status line **“Offline · working on device”** appears **30 ms** after the
  offline event.
- Reload with no connection: the app **does not open**; navigation fails with
  `net::ERR_INTERNET_DISCONNECTED`. The service worker is only registered from
  Preferences/notifications, not from Today, so there is no offline shell.
- Today load requests: 78 requests (76 unique), 28 Supabase REST calls. The
  active-task query runs **3 times** with the same URL on load.

## What is slow, in owner order

1. **Cold open on 4G (4.16 s):** first-screen JS/CSS download dominates; 494 kB
   first-screen JS includes 36.8 kB gzip of Stripe server SDK and many Today
   overlays that are not visible on first paint.
2. **Nav tap on 4G (784 ms):** Next route code/RSC fetch, then Jobs waits for
   entitlement + portfolio data before showing rows.
3. **Repeat/extra requests:** active-task query runs 3×; Today reads several
   tables before showing anything beyond tasks; warm 4G still takes 588 ms.
4. **Big day scroll is already smooth:** no main-thread long tasks, 17 ms p95
   frames. No fix needed unless bundle/lazy-load changes regress it.
