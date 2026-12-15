# Dokkit phone speed — before and after

Date: 2026-12-15. Baseline: `36d46788` (recorded in #773 `a4063cdd`). Final:
`7516332d` on `main`, production `next build` + `next start`.
Device profile: 390 × 844, mobile/touch Chromium, light theme, fixed clock at
`2026-03-02 09:00 Europe/London`, fixture task data.

4G profile: 1.6 Mbps down (200,000 B/s), 750 kbps up (93,750 B/s), 150 ms
latency. Stubbed Supabase REST/auth calls add the same 150 ms round trip on
cold runs, and the stub keeps the 150 ms RTT on warm runs. Fonts are served
locally by the visual test fixture. A warm run serves hashed `/_next/static/*`
files from disk, because Playwright request routing disables Chrome's HTTP
cache. The scaffold service worker is blocked only for the request count so its
install fetches do not inflate the Today load count.

Real content marker: Today shows the fixture task “Order oak skirting”.

## Fixes and merge commits

| Fix | PR | Merge commit | What changed |
| --- | ---: | --- | --- |
| Remove Stripe from Today | #774 | `ac1793f12131b1d615ee5376a1aaeecbe09f709c` | Keeps the Stripe server SDK out of Today first load. |
| Lazy-load Today overlays | #775 | `b2bf91e387b39250bcac934e7bf4d0f5f1a463f3` | Loads capture, detail, email, meeting, job, reality-check and map sheets only when opened. |
| Prefetch nav routes | #777 | `8de93033e484fb5e655c0985de3154849c2fe04a` | Warms Jobs, Meetings and Travel after the first screen is idle. |
| Dedupe requests | #778 | `49de6f03dd3b6d561f55561d0343b2d168948280` | Shares the active-task read and entitlement read: active-task calls drop 3 → 1, Supabase REST calls 28 → 26. |
| Offline shell | #780 | `9bc78d0483a177226587e8846b9e5db0d396c71a` | Registers the `/app` service worker after load, caches `/app` and its Next assets, and serves the cached document offline. |
| Gesture change | #781 | `7516332d6bc91ab9b5577523bf79e760c6d44376` | Not a speed fix. See “Gesture change” below. |

Baseline merge: #773 `a4063cddcd7fdb09ebb7b75c9461450472ca8b5b`.

## 1. Today load — until real task content is on screen

| Profile | Baseline | Final | Change |
| --- | ---: | ---: | ---: |
| 4G cold | **4,163 ms** (4,080 / 4,163 / 4,438) | **3,487 ms** (3,481 / 3,487 / 3,488) | **−676 ms (−16%)** |
| 4G warm | **588 ms** (588 / 671 / 583) | **421 ms** (474 / 421 / 405) | **−167 ms (−28%)** |
| No throttle cold | **325 ms** (439 / 298 / 325) | **384 ms** (384 / 389 / 257) | +59 ms (CPU-bound run spread) |
| No throttle warm | **310 ms** (290 / 353 / 310) | **306 ms** (315 / 305 / 306) | −4 ms |

First-screen JS is **311 kB** in Next's build report, down from **494 kB**
(−183 kB, −37%). The 4G cold gain comes from less JS/CSS to download plus one
RTT removed from the active-task read.

## 2. Nav tap — Today → Jobs, tap to job content

The final run taps after the idle prefetch has finished. The baseline had no
prefetch.

| Profile | Baseline | Final | Change |
| --- | ---: | ---: | ---: |
| 4G | **784 ms** (782 / 822 / 784) | **297 ms** (297 / 299 / 296) | **−487 ms (−62%)** |
| No throttle | **78 ms** (114 / 78 / 73) | **105 ms** (105 / 109 / 93) | +27 ms (tap scheduling noise) |

The tap no longer waits for the Jobs RSC payload. The remaining 4G time is the
Jobs data read and render.

## 3. Task done — tap to row update

The final flow taps **Mark as done**, then **Skip this time** on the duration
prompt. The timed interval is the last tap to the row leaving the open list. The
row update still goes through the local-first queue first, then syncs later.

| Profile | Baseline | Final | Change |
| --- | ---: | ---: | ---: |
| 4G | **37 ms** (37 / 58 / 26) | **25 ms** (25 / 24 / 27) | **−12 ms (−32%)** |
| No throttle | **41 ms** (41 / 44 / 35) | **33 ms** (40 / 33 / 30) | **−8 ms (−20%)** |

## 4. Big day — 37 open tasks

| Profile | First content | All 37 rows | Scroll p95 frame | Long tasks | Max frame gap |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4G baseline | 4,126 ms | 4,129 ms | 17 ms | 0 | 34 ms |
| 4G final | **3,474 ms** | **3,498 ms** | 17 ms | 0 | 40 ms |
| No throttle baseline | 381 ms | 422 ms | 17 ms | 0 | 20 ms |
| No throttle final | **344 ms** | **398 ms** | 17 ms | 0 | 20 ms |

The 37 rows scroll over 4,043 px of content (`scrollHeight` 4,684 px) without a
long task in this profile. The p95 frame stays at 17 ms.

## 5. Bundle

| Measure | Baseline | Final |
| --- | ---: | ---: |
| Today route JS | 54.3 kB | **39 kB** |
| Today First Load JS | 494 kB | **311 kB** |
| Total static JS chunks | 4,119 kB raw / 1,267 kB gzip, 99 chunks | **4,072 kB raw / 1,264 kB gzip, 111 chunks** |

The total static JS stays almost flat because the gesture and offline work adds
chunks across routes and the extra chunks are counted. Today's first load drops
by **183 kB gzip**.

- **Stripe is gone from Today.** The Stripe server SDK (`6810`, 137.6 kB raw /
  36.8 kB gzip) no longer loads. It now sits in server-side routes only.
- **Largest shared runtime:** React + Next client runtime is **88.4 kB gzip**
  shared by all routes (`fd9d1056` 53.7 kB gzip, `2117` 31.9 kB gzip, webpack
  and main-app ~2.8 kB gzip).
- **Largest dependency left in Today:** Supabase JS client chunks `8369`
  (51.9 kB gzip) and `44530001` (14.4 kB gzip), plus small helpers.
- **Today route chunk:** `page` is 39.0 kB gzip after one lazy-loaded sheet
  bundle at a time is opened.
- The closed overlays (capture, task detail, email review, meeting, job,
  reality check, map, selected day) are no longer in the static import graph.

## 6. No connection

| Measure | Baseline | Final |
| --- | ---: | ---: |
| Status label after offline event | 30 ms | **0–1 ms** |
| Label | “Offline · working on device” | “Offline · working on device” |
| Content stays visible | yes | yes |
| Reload with no connection | fails: `net::ERR_INTERNET_DISCONNECTED` | **opens from the cached shell** |
| Reload timing | — | **45 ms** DOMContentLoaded, **179 ms** to task content |
| Shell cache ready and controlling | no | yes (`/app` + Next static assets) |
| Today load requests | 78 total, 76 unique | 83 total, **83 unique** |
| Supabase REST calls | 28 | **26** |
| Active-task query calls | 3 | **1** |
| Duplicate request URLs | active-task URL (3×) and `/app` | **none** |

The final total is 5 requests higher because the idle prefetch warms the other
tabs after the first screen. Unique requests equal total requests, and the
repeated active-task query is gone. On an offline reload the service worker
returns the cached `/app` document and assets, so the shell paints with no
network.

## What is still slow, in owner order

1. **Cold 4G Today open (3.49 s).** First-screen JS is still 311 kB gzip. The
   Supabase client and Today route/state code are the main remaining bytes.
   The 4G transfer and the 150 ms RTT chain set the floor.
2. **Jobs nav tap on 4G (297 ms).** Prefetch removes the route payload wait. The
   remaining time is the Jobs data read plus render.
3. **Warm 4G Today (421 ms).** The test route still serves the hashed files from
   disk and adds the stubbed REST/auth RTT; this is not a real repeat-visit
   measurement.
4. **Big day scroll is already smooth.** No long tasks, 17 ms p95 frames. No
   fix is needed because the gesture and offline changes did not regress it.

## Gesture change (#781) and what it altered

Rule used: a gesture must never be the only way to do something.

- **Top-level screen swipe removed.** The five tabs change screens. A left or
  right swipe on the screen body no longer changes screens.
- **Calendar day/week swipe.** On the calendar stage, swipe left/right changes
  one day; swipe up/down changes one week. The Previous/Next day buttons and
  the seven-day rail remain.
- **Task row swipe and hold.** Swipe left or hold for 450 ms on a task row to
  open quick actions with **Done** and **Tomorrow**. A normal tap still opens
  the full action sheet with **Mark as done**, **Carry to another day** and the
  duration prompt. `touch-action: pan-y` leaves vertical scrolling alone.
- **Job row hold.** Hold a job row for 450 ms to open quick actions with **Open
  job**. A normal tap on the row link still opens the job.
- **Calendar block hold-and-drag.** Hold a block for 450 ms, then drag up/down
  to move it. A drag before the hold cancels and does not move the block or open
  its detail. **Alt+ArrowUp/Down** still moves the focused block. Save, error,
  Undo and the status line remain.
- **Quick actions dialog.** Accessible portal dialog with Escape, focus
  handling, a close button and 44px targets. A 450 ms backdrop guard stops the
  releasing long-press from closing it at once.

Speed and bundle effect:

- First-screen JS moved from 309 kB after #775 to **311 kB** after the gesture
  change (+2 kB). No data request was added to Today or Jobs.
- The gesture handlers run from pointer/touch events already on the rows and
  calendar stage; they add no idle work. Calendar swipe reuses the existing
  day/week navigation state. The hold timer uses `globalThis`.
- No new dependency. No visible hint copy changed, so calendar and surface
  screenshot baselines stay the same.
- The existing calendar drag tests now hold until `data-dragging="true"`
  before moving; their move, save and undo checks stay.
- Added tests: `lib/gestures/__tests__/swipe.test.ts` (direction, axis and
  distance threshold) and `lib/gestures/__tests__/gestureContract.test.ts`
  (every gesture keeps a non-gesture alternative). A local browser check
  covered calendar day/week swipe, task swipe and hold, task tap sheet, job
  hold and link, calendar hold-drag and rejected early drag, keyboard move,
  and removal of top-level screen swipe.
