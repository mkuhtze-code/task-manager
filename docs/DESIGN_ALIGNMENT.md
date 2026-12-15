# Dokkit design alignment — app and website

Status: **proposal for review**. No app or site code changes in this PR.
Date: 15 December 2026.

## What this compares

- **App**: `mkuhtze-code/task-manager`, commit `2a61a684` (branch base). The Next.js app the owner uses on Android: Today, Jobs, Meetings, Travel, calendar, tasks, Settings/More, `app/components.css`, `app/today.css`, `app/tokens.css`, and the components in `components/`.
- **Website**: `mkuhtze-code/dokkit-site`, commit `c536564` (matches the live homepage at https://www.dokkit.space on this date). Mainly `components/site/DayStage.tsx`, `components/site/VerticalClose.tsx`, `components/site/DayFacts.tsx`, `components/site/DayBar.tsx`, `components/site/SiteMasthead.tsx`, `app/day.css`, `app/globals.css`.

The owner's words:

> "Anyway of aligning the website more to the actual app? Same css, layout features etc? They don't really speak the same language at the minute. Plus the main header sequence is virtually the same and the vertical one right below it. And the actual dokkit app looks nothing like this timeline. Can we marry the 2 together more?"

The standard: engineered deep like a 737 cockpit, easy to use like an RC car.

Side by side, real screenshots:

Phone: Today (app, light, 360 px) next to the live homepage (390 px).

![App Today phone next to the website homepage phone](design-alignment/today-vs-home-phone.png)

Desktop: Today (app, light, 1440 px) next to the live homepage (1440 px).

![App Today desktop next to the website homepage desktop](design-alignment/today-vs-home-desktop.png)

Sources: app `tests/visual/__screenshots__/surfaces.spec.ts/today-light-360.png` and `today-light-1440.png`; site `docs/homepage-quality-pass/after-phone.png` and `after-desktop.png` (head `c536564`).

---

## 1. What each product is today

### App

- **Default light, with a dark option.** `app/tokens.css`: paper `#f1efe6`, surface `#fffefa`, ink `#1a2933`, ink-muted `#5b646b`, line `rgba(26, 41, 51, 0.15)`. Dark theme is a separate token block.
- **One blue accent already**: `--steel: #2451d4` on light, `#8da8ff` on dark.
- **Today on mobile has a dark hero card** (`.today-hero`): `#101a24` to `#1b2c3a`, glow `#9db4ff`, title "Today" at about 40–50 px, an 88 px ring (`TodayCapacityGauge`, 92 px in the hero) with "TIME / 7h left", a 6 px runway with quarter notches, then **Committed / Workday left**.
- **Under the hero**: Close the day, the trip card, Next commitment, then the period rail — Morning, Midday, Afternoon, Evening — with a spine, node, load bar, count pill, 16 px cards, and task rows.
- **Chrome**: fixed bottom dock (Today, Jobs, Meetings, Travel, gear, mail), round 58 px Capture button.
- **Desktop Today has no dark hero card.** The ring and "2h 31m committed · 7h workday left" sit on paper, with the desktop sidebar. So the app has two Today identities already.
- **Extra family accents** exist in `app/surfaces.css`: `#a56b35`, `#c2a8ef`, `#76c7bb`, `#e4ad72`, `#7660a8` for Jobs, Meetings, Travel and others. They compete with the single blue accent.
- Fonts (via Google Fonts in `app/layout.tsx`): Inter, JetBrains Mono, Space Mono. The same three families the site uses.

### Website

- **Night only.** `app/globals.css`: paper `#05070f`, raised `#0b1120`, ink `#f1efe6`, ink-soft 74%, ink-faint 60%, line 13%, accent `#8da8ff` with fill `#2451d4`.
- **Homepage is one fixed sample day** (`components/site/DayContext.tsx`, `day-plan.ts`): 09:00–18:00, 11 items, 4 fixed holds, the rest flexible, one item carried.
- **Hero (`DayStage`)**: 720 svh scroll track, sticky stage, canvas `DayField` (dust, rays, light sweep), own `.day-bar` header, three scroll chapters (01 Capture, 02 Holds, 03 Carry), a horizontal `.day-rail` from 09:00 to 18:00, fixed holds in bone, flexible work in blue, dashed "45m free" gaps, a now marker, a "↧ To tomorrow 45m" carry row, a readout ("09:30", "8h 30m left in the day", "8h 45m placed of 9h · 45m to tomorrow", pips Capture / Holds / Carry), and a right-side annotation ("11 pieces / one picture, not a list").
- **Directly below the hero, `DayFacts` mounts `VerticalClose`**. `VerticalClose` calls the same `layoutDay(items)` with the same 11 items and draws the **same day again**, turned vertical: 09:00 / 12:00 / 15:00 / 18:00 down a rail, the same blocks, the same fixed/flexible/carry/now language, plus three principles.
- **Then three more sections**: `home-pieces` (What it holds, 4 items), `home-loop` (Three moves: Capture once / See what fits / Carry the rest), and `day-close` (close + FAQ + footer).
- **Header systems**: homepage renders `.day-bar` inside `DayStage`; other pages render `SiteMasthead`, and `SiteMasthead` returns `null` on `/`. Inner pages also have a full cover with a second clock and a 24-hour strip. `DayTransitions` adds another 24-hour rail as a page transition.
- **Clocks on the homepage alone**: the bar clock, the rail "now" label, and the readout clock. The clock is shown in three places.

### The visual gap in one sentence

The site is a dark navy stage with pale-blue lines and tiny mono labels. The app is a warm paper workbench with a dark navy hero card on mobile only, a white ring, a period list, and a bottom dock. The colours are close (`#2451d4` and `#8da8ff` are already shared), but the **surfaces, type sizes, weights, radii, icons, and the day itself do not match**.

---

## 2. One shared design language

### How the tokens live in both repos, without tooling

- One canonical file: `design/dokkit-tokens.css` in `task-manager`. It contains only raw custom properties with a `--dk-` prefix and one version line (`/* dokkit-tokens v1 */`). No selectors, no components.
- The site holds an **exact copy** at `app/dokkit-tokens.css` and imports it first in `app/layout.tsx`.
- Each repo keeps a thin **alias layer** in its existing file: `app/tokens.css` (app) and `app/globals.css` (site) map the names they already use (`--paper`, `--ink`, `--steel`, `--space-4`, `--radius-lg`) to `var(--dk-…)`. Existing components keep working unchanged.
- **Sync check**: `diff design/dokkit-tokens.css ../dokkit-site/app/dokkit-tokens.css` in review, plus the version line. That is the whole mechanism: no npm package, no Style Dictionary, no build step, no new dependency. If a token file is edited in one repo, the PR copies it to the other in the same PR pair (or a follow-up PR that only copies the file).
- Only raw tokens cross repos. Components and class names stay per repo; the site never imports app code.

### Colour

Every colour the product needs is one of five groups: paper surfaces, night surfaces, ink, one blue accent, and one semantic amber. Green and the old multi-family accents are not shared tokens.

| Token | Value | Use |
| --- | --- | --- |
| `--dk-paper` | `#f1efe6` | App light page |
| `--dk-surface` | `#fffefa` | App light card |
| `--dk-surface-strong` | `#ffffff` | App light raised |
| `--dk-ink` | `#1a2933` | Text on paper |
| `--dk-ink-2` | `#5b646b` | Secondary text on paper |
| `--dk-line` | `rgba(26, 41, 51, 0.15)` | Hairline on paper |
| `--dk-line-strong` | `rgba(26, 41, 51, 0.24)` | Strong hairline on paper |
| `--dk-night` | `#05070f` | Site page; app Today hero and task sheet |
| `--dk-night-raised` | `#0b1120` | Raised card on night |
| `--dk-on-night` | `#f1efe6` | Primary text on night |
| `--dk-on-night-2` | `rgba(241, 239, 230, 0.74)` | Secondary text on night |
| `--dk-on-night-3` | `rgba(241, 239, 230, 0.60)` | Non-essential labels, ticks |
| `--dk-night-line` | `rgba(241, 239, 230, 0.13)` | Hairline on night |
| `--dk-night-line-strong` | `rgba(241, 239, 230, 0.30)` | Strong hairline on night |
| `--dk-accent` | `#2451d4` | Fill and CTA on paper |
| `--dk-accent-hover` | `#1b3fae` | CTA hover on paper |
| `--dk-accent-on-night` | `#8da8ff` | Arc, marker, links, flexible work on night |
| `--dk-accent-on-night-2` | `#b6c7ff` | Accent hover on night |
| `--dk-accent-wash` | `rgba(141, 168, 255, 0.13)` on night; `color-mix(in srgb, #2451d4 10%, var(--dk-surface))` on paper | Flexible work block, chips |
| `--dk-over` | `#a65b16` on paper; `#efb36f` on night | Over capacity only |
| `--dk-over-wash` | `color-mix(in srgb, var(--dk-over) 14%, transparent)` | Over-capacity wash |
| `--dk-danger` | `#b42318` on paper; `#ff8f85` on night | Errors only (app) |

Rules:

1. **One accent.** Blue is the only hue used for selection, focus, links, flexible work, and primary actions. The app's family accents (`#a56b35`, `#c2a8ef`, `#76c7bb`, `#e4ad72`, `#7660a8`) are retired to neutral ink or accent over time. Amber is reserved for "over capacity" and warnings. Green is not added.
2. **Carried work is neutral, not red.** This matches the site's carry chip today and the product rule "no productivity guilt".
3. **The night surface is a stage, not a theme.** It is the site everywhere, and in the app only for the Today hero and the task sheet. The app keeps paper as its default working surface and dark as an option. The site does not need a light theme.
4. App dark theme keeps its own overrides (`--dk-paper: #151b20`, `--dk-surface: #202a31`, `--dk-ink: #edf1f3`, `--dk-accent: #8da8ff`, and so on) under `:root[data-theme="dark"]`, with the same names.

### Type

| Token | Value | Use |
| --- | --- | --- |
| `--dk-font-sans` | Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif | Everything except clocks, durations, tiny numbered labels |
| `--dk-font-mono` | JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace | Clocks, durations, counts, tabular figures |
| `--dk-font-label` | Space Mono, ui-monospace, monospace | Uppercase kickers and numbered chapter labels only |
| `--dk-text-kicker` | 0.625rem / 10 px, letter-spacing 0.16em, uppercase | Eyebrow/kicker |
| `--dk-text-meta` | 0.75rem / 12 px | Meta under a title (app minimum for content) |
| `--dk-text-sm` | 0.8125rem / 13 px | Secondary lines, buttons |
| `--dk-text-body` | 0.9375rem / 15 px | Body copy on paper |
| `--dk-text-md` | 1rem / 16 px | Emphasised body |
| `--dk-text-lg` | 1.25rem / 20 px | Card titles |
| `--dk-text-title` | `clamp(1.5rem, 5vw, 2.25rem)` | App page titles |
| `--dk-text-display-sm` | `clamp(2rem, 5vw, 2.75rem)` | Site section headings |
| `--dk-text-display-lg` | `clamp(2.4rem, 5.2vw, 4rem)` | Site hero only |

- Weights: `--dk-weight-body: 400`, `--dk-weight-medium: 560`, `--dk-weight-strong: 650`, `--dk-weight-display: 760`. Today's h1 keeps the display weight. The site hero and section headings move from 600 to 650. Scattered weights (780, 790, 820, 550, 750) become the nearest of the four as each surface is touched.
- Line height: 1.2 for UI, 1.45 for body copy on paper, 1.0 for display headings. Letter spacing: −0.03em for display and titles, 0 for body, +0.16em for kickers.
- Clocks, durations, counts, and ring values always use tabular figures (`font-variant-numeric: tabular-nums`), on both products.
- **App floor**: no content text below 12 px. 10 px is for uppercase kickers only. The site's 9–10 px rail labels and 0.5–0.6 rem block titles do not cross into the app.

### Spacing

`--dk-space-1` to `--dk-space-12`: `4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96` px.
The app uses 1–6 today; the site uses the full range for section rhythm. Hairlines and dividers are 1 px. The app's content gutter stays 16 px on phones; the site keeps its `clamp` gutters.

### Radii

| Token | Value | Use |
| --- | --- | --- |
| `--dk-radius-sm` | 8 px | Inputs, dense controls, day-rail blocks, small chips |
| `--dk-radius-md` | 12 px | Inset blocks, small cards |
| `--dk-radius-lg` | 16 px | Cards, period cards, site panels |
| `--dk-radius-xl` | 24 px | Today hero, sheets, large site panels |
| `--dk-radius-pill` | 999 px | Primary site CTA, tags, count pills, capture button |

The app's `--radius-lg` is 18 px today; it becomes 16 px when that surface is touched. The site's 6 px small radius becomes 8 px. The Today hero stays 24 px.

### Shadows

- `--dk-shadow-card`: on paper `0 1px 2px rgba(26, 41, 51, 0.055), 0 8px 18px rgba(26, 41, 51, 0.035)`; on night `0 18px 60px rgba(0, 0, 0, 0.45)`.
- `--dk-shadow-float`: on paper `0 24px 46px -30px rgba(8, 16, 24, 0.75)`; on night `0 12px 40px rgba(0, 0, 0, 0.45)`.
- Flat list rows and period rows have no shadow. Shadows belong to the hero, sheets, floating capture, and site cards only.

### Day-rail tokens (paper and night)

The day rail must work on both surfaces, so its block colours are tokens with two sets:

| Token | Paper | Night |
| --- | --- | --- |
| `--dk-rail-fixed-bg` | `var(--dk-surface)` | `rgba(241, 239, 230, 0.14)` |
| `--dk-rail-fixed-line` | `var(--dk-line-strong)` | `rgba(241, 239, 230, 0.50)` |
| `--dk-rail-flex-bg` | `var(--dk-accent-wash)` | `linear-gradient(180deg, rgba(78, 112, 232, 0.34), rgba(36, 81, 212, 0.22))` |
| `--dk-rail-flex-line` | `color-mix(in srgb, var(--dk-accent) 42%, transparent)` | `rgba(141, 168, 255, 0.42)` |
| `--dk-rail-now` | `var(--dk-ink)` | `var(--dk-on-night)` |
| `--dk-rail-gap-line` | `var(--dk-line)` | `rgba(241, 239, 230, 0.16)` |

### Motion and timing

- Durations: `--dk-dur-press: 80ms`, `--dk-dur-ui: 160ms`, `--dk-dur-settle: 260ms`, `--dk-dur-enter: 420ms`, `--dk-dur-story: 720ms`.
- Easing: `--dk-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`, `--dk-ease-inout: cubic-bezier(0.4, 0, 0.2, 1)`, `--dk-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1)`.
- App: interactions settle in 260 ms or less. Press feedback is 80 ms. No interaction waits for an animation. No infinite motion in the app.
- Site: the scroll chapters are the only place for long motion (up to 720–900 ms line reveals and chapter changes). The canvas field stays site-only.
- `prefers-reduced-motion: reduce` turns off all transforms, transitions, and the canvas loop in both products. This is already mostly true on the site and must stay true after refactors.

---

## 3. The duplication on the site: one hero, then the page

### What the duplication is

`DayStage.tsx` draws the sample day on a **horizontal rail** across the hero. `DayFacts.tsx` then mounts `VerticalClose` as its first child, and `VerticalClose.tsx` draws the **same `layoutDay(items)`** day on a **vertical rail**, immediately below. Both show fixed holds, flexible work, the carried item, and a moving now marker. Both are sticky, scroll-driven views of the same 11 blocks.

Around that, the page says the same thing three more ways:

- Hero chapters: 01 Capture, 02 Holds, 03 Carry.
- `VerticalClose` principles: Fixed time holds / Nothing quietly disappears / The day is the source of truth.
- `home-loop` steps: Capture once / See what fits / Carry the rest.
- `home-pieces` cards: Honest capacity / Selective carry / Reality Check / Jobs.

And the header is two systems: `.day-bar` on the homepage, `SiteMasthead` (with a cover clock and 24-hour strip) on every other page, plus a `DayTransitions` 24-hour rail on page change. The homepage alone prints the clock three times: bar, rail, readout.

So a visitor scrolls through: a day rail → the same day rail turned vertical → three principles → four pieces → the same three steps again → a close.

### The proposed hero and page

**Keep `DayStage` as the one hero.** It already carries the idea, the day rail, the carry, and the readout. Do not bring back any earlier intro or film. Changes are subtractive and small:

1. **Remove `VerticalClose` from `DayFacts`.** Its three principles are good copy; keep them as three single-line notes under "What it holds" (or as the one-line captions of the three hero chapters), not as a second rail. Delete `VerticalClose.tsx` once nothing imports it.
2. **One three-step list.** Keep the hero's Capture / Holds / Carry. Remove `home-loop`'s separate three-move section, or reduce it to one line with the `/how-it-works` link. `home-pieces` stays as the single overview grid.
3. **One clock in the hero.** Keep the readout clock bottom-left ("09:30 · 8h 30m left in the day"). Remove the duplicate printed clock from the top bar and the floating label above the rail; the now marker and dot stay. On other pages, the bar stops being a second clock.
4. **One header.** `DayBar` becomes the single site bar component for every page: same markup, same height, same mark size, same buttons. Inner pages use the slim bar only (no full cover with a second clock and 24-hour strip). `SiteMasthead` stops rendering a cover; `DayTransitions` keeps working or is flattened to a simple fade later — not required in the first pass.
5. **One vocabulary.** The page uses the app's words once: Capture, Holds, Carry, Committed, Workday left, Carried / To tomorrow, Today, Morning, Midday, Afternoon, Evening. "Pieces" and "one picture, not a list" go.

**Resulting page order (one scroll, one day):**

1. Hero: the sample day, three chapters, one rail, one readout, one clock.
2. What it holds: four pieces in a quiet grid, with the three principles as one line each.
3. Close: "Start with the day you have", Try Dokkit, FAQ, footer.

The page gets shorter, the first scroll keeps the strongest idea, and nothing repeats the same rail twice.

---

## 4. Marrying the timeline

### The mismatch in plain terms

- The site's signature is a **clock-positioned day**: 09:00 to 18:00 on an axis, fixed holds and flexible work in place, gaps as free space, what does not fit carried off the end.
- The app's Today never draws that axis. It shows capacity (ring, runway, Committed / Workday left) and then work grouped into Morning / Midday / Afternoon / Evening. That is useful, but it does not show where the fixed holds sit inside the hours, or how much room is really left between them.
- The app's ring and the site's ring are different objects: the app has a real 88 px capacity ring in the hero; the site's hero has "11 pieces" in a corner and a made-up "72% capacity" ring only in the `/features` period demo.
- The app's night hero and the site's night page use different navy values (`#101a24` vs `#05070f`) and different accent roles (white arc vs pale-blue line).
- Carried work lives only in the app's carry action and the site's "↧ To tomorrow" chip; there is no shared visual for it.

### What moves from the site into the app

| Piece from the site | Why it helps the daily app | Where it goes in the app | Limits |
| --- | --- | --- | --- |
| **The day band (rail): hour ticks, now marker, fixed holds as neutral pins with a ring node, flexible work in accent wash, dashed "45m free" gaps** | Answers "what is fixed, what is free, how much room is between them" at a glance, without reading the period list. It is the site's clearest idea. | A new read-only component inside Today, directly under the hero card on mobile and under the Today header on desktop. Uses the user's work window (`work_start`–`work_end`, default 08:00–16:00), not the site's hard-coded 09:00–18:00. Tap a block to open the existing task action sheet. | No drag, no editing on the rail in v1; no new data or maths; it renders from data Today already loads. If there is no day data, it does not render — the app never shows a sample day. Narrow blocks drop to a tick/dot; no tiny text. |
| **"Room left" ring language** | One ring, one meaning, on both products: the arc is the finite capacity ratio, the centre says "7h left", the kicker says TIME / OVER / CLEAR / HOURS. | App: keep `TodayCapacityGauge` geometry and position. Only align colour: available arc to `--dk-accent-on-night`, track to 22% on-night, over state to `--dk-over` (currently `#ffb27a` and `#ffc79b`). Desktop paper version uses `--dk-accent` and `--dk-ink`. | Ring stays a real capacity face only when the ratio is finite; never invent a percentage for "clear" or "outside hours". |
| **Carried-work styling** | "Carried, not deleted" becomes visible without guilt: neutral wash, bone/ink outline, a carry arrow, duration still attached. | App: one quiet row above the period rail — "To tomorrow" + total + one neutral chip per carried task. Tap opens the existing task sheet. Carried rows keep a neutral marker in the list. No red, no amber unless over capacity. | No change to carry rules, ordering, or day maths. |
| **Fixed vs flexible tokens** | A consistent grammar across site rail, app rail, site snapshots: fixed = neutral outline + node; flexible = accent wash + accent border. | Shared `--dk-rail-*` tokens and a small set of shared class rules (`.dk-rail`, `.dk-block.is-fixed`, `.dk-block.is-flex`) implemented per repo. | Site's 4 px block radius becomes 8 px to match app controls. |
| **Readout words** | The same two numbers, the same labels, everywhere. | Site hero annotation and readout use "Committed" and "Workday left" (plus "to tomorrow" when present) instead of "11 pieces / one picture, not a list". App keeps its existing strings. | Copy-only; the fixed sample day still says "Sample day". |

### What moves from the app into the site

| Piece from the app | Why it keeps the site honest | Where it goes on the site | Limits |
| --- | --- | --- | --- |
| **The Today hero grammar**: kicker (WORKDAY), big "Today", ring on the right, one capacity read line ("You have room for another task."), runway with notches, Committed / Workday left | Visitors see the real product, not an abstract dashboard. The site's timeline gets the frame it lives in inside the app. | The site hero frames the day rail inside a Today-style panel: identity row, ring, runway, two metrics, then the horizontal rail below. The ring shows a value derived from the fixed sample day layout (e.g. spare time), not a random 72%. | No live account data, no fake percentage. Marked "Sample day · fixed schedule". |
| **The real ring** (`TodayCapacityGauge` size, stroke, centre label) | Replaces the invented 72% ring in `PeriodBoardDemo` and the "11 pieces" annotation. One ring exists in the product family. | `PeriodBoardDemo` on `/features` uses the ring markup/geometry from the app; the site hero can show the same ring small. | Static SVG; no new animation. |
| **Period rail structure** (Morning / Midday / Afternoon / Evening with spine, nodes, load bar, count pill, "6a–12p · Steady") | The app's real Today below the hero. Today the site only shows a 4-card picker with invented "Busy / Open / Light" data. | `/features` "Today as periods" demo is rebuilt to mirror the app's period rail (still a static sample, still clickable only if it stays light). | This is a later piece; do not block the hero fix on it. |
| **Buttons and focus** | Shared shape language for CTA, chips, and keyboard focus rings. | Site `.btn`, `.btn-steel`, `.btn-ghost` map to shared radius/height/focus tokens. App primary buttons keep their 40 px height and 8 px control radius; standalone primary CTAs and the capture button use pill/circle. | The site does not copy the app dock, task rows, or gesture model. |

### Each product keeps its own job

- **App**: fast, thumb-first, daily use. It opens on Today's first paint with no new blocking fetch. The rail is DOM/CSS, not canvas. Targets stay 44–58 px. Capture stays fixed and reachable. There is no scroll story, no onboarding pitch, no marketing copy inside Today.
- **Site**: explains the idea in one scroll. The hero shows one day once, then what it holds, then the close. No sign-in wall, no live data, no app chrome. The website is the poster; the app is the cockpit.

### The mobile overlap work in another chat

Today's mobile layout overlaps are already being fixed in another chat. This plan does not touch them:

- Do not edit existing Today mobile layout selectors for the rail. Add the rail as its own component and CSS file (`components/today/TodayDayRail.tsx`, `components/today/TodayDayRail.css`), mounted once in `TodayPage` under the hero.
- Wait for that fix to land (or stack on its branch) before starting the app rail piece and the shared-radius piece. Run phone screenshots at 360 and 390 after rebase.
- The site-side pieces (sections 2, 3, 4 site-only) have no dependency on that work and can start now.

---

## 5. What the app must NOT take from the site

1. **The canvas `DayField`**: navy sky, 80 dust motes, floor rays, light sweep, pointer parallax, 30/60 fps loop. It costs battery and frame time and carries no meaning for a task list.
2. **Scroll-jacking and sticky stages**: 720 svh hero, 300 svh vertical close, scroll-driven chapter swaps, page-cover transitions. The app must open instantly and never make the user scroll to reach Today.
3. **Tiny, faint type**: 9–10 px mono labels, 0.5–0.6 rem block titles, 44% opacity ink. In sunlight or with gloves this fails. App floor: 12 px content text, 4.5:1 contrast for essential text, 44 px minimum targets (48 px rows, 58 px capture).
4. **Dark-only**: the app keeps light as default and dark as an option. Night is only the hero card, the rail's night variant, and the task sheet.
5. **Decoration without meaning**: dust, horizon glow, 24-hour strip ticks, "11 pieces / one picture, not a list", chapter pips in the app, "Sample day" badge, duplicated printed clocks, countdown seconds in chrome. Today already has a real timer; do not add another clock.
6. **Glass blur over scrolling content**: `backdrop-filter` on a fixed bar over the task list costs frames on Android. The site itself already drops blur on phones in `day.css`. The app keeps flat opaque bars.
7. **Hover-only affordances and springy marketing motion**: hover lift (`translateY(-2px)`), spring bounce on buttons, 600–900 ms reveals clicked every day. App feedback is ≤ 260 ms, press 80 ms, and nothing blocks a tap.
8. **Fake or sample data in the app**: the site's fixed 09:00–18:00 day, its 45-minute carry, and its 72% ring are marketing. The app rail and ring show real state only; if there is nothing to show, show nothing.
9. **The site's fixed working hours**: 09:00–18:00 is hard-coded in `day-plan.ts`. The app already has user work hours (default 08:00–16:00) and "outside work hours" states. The app rail follows settings; it never assumes 9 to 6.
10. **Navigation changes for symmetry**: do not move Settings/More, do not add a fifth dock tab, do not restyle Jobs/Meetings/Travel headers into marketing hero panels, and do not change the period names or carry wording. The app's maths, data, and screen behaviour stay as they are.

---

## 6. Build order

Rules for every piece: one repo, ships alone, no behaviour or data change, before/after screenshots in the same repo under `docs/design-alignment/before/` and `after/` (phone 360/390 and desktop 1440; light and dark where the app has both). Wait for the mobile overlap fix before piece 7.

| # | Repo | Piece | Depends on | Before / after screenshots |
| --- | --- | --- | --- | --- |
| 1 | task-manager | **Shared token file, no visual change.** Add `design/dokkit-tokens.css` v1 and map `app/tokens.css` names to `--dk-*` aliases. | none | Today light/dark 360 + 1440, Preferences 360: pixel-identical before and after. |
| 2 | dokkit-site | **Copy the token file, no visual change.** Add `app/dokkit-tokens.css` (exact copy), map `globals.css` and `day.css` values to `--dk-*` aliases, add the `diff` check to review notes. | 1 (file exists) | Homepage 390 + 1440, `/features` 1440: pixel-identical. |
| 3 | dokkit-site | **One hero.** Remove `VerticalClose` from `DayFacts` and delete it; fold its three principles into What it holds; fold/remove `home-loop`; remove the duplicate bar and rail clocks; use one vocabulary. No old intro. | 2 | Full-page homepage 390 + 1440, hero and first scroll after the hero. |
| 4 | dokkit-site | **One bar for every page.** `DayBar` as the single bar markup/styles; inner pages use the slim bar; no cover clock or 24-hour strip. | 3 | `/` and `/how-it-works`, 390 + 1440, top of page and after scroll. |
| 5 | dokkit-site | **Hero speaks app.** Today-style frame (ring, runway, Committed / Workday left), shared rail tokens, correct sample-day values; replace "11 pieces"; use the shared ring in `PeriodBoardDemo`. | 2, 3 | Homepage 390 + 1440, `/features` 1440 before/after. |
| 6 | task-manager | **Today hero on the shared night surface.** Hero colours `#101a24/#1b2c3a` to `--dk-night/--dk-night-raised`, glow to `--dk-accent-on-night`, over state to `--dk-over`; ring arc colour; task sheet matches. | 1 | Today phone 360 + 390, light and dark; task sheet open; desktop 1440 unchanged check. |
| 7 | task-manager | **Today day rail.** New read-only `TodayDayRail` component under the hero (mobile) and Today header (desktop): hour ticks, now marker, fixed holds, flexible work, "free" gaps, tap opens the existing task sheet; work window from settings; no render when no data. | mobile overlap fix, 1, 6 | Today 360 + 390 + 1440, light/dark, full day, empty day, outside-hours. |
| 8 | task-manager | **Carried row and markers.** Neutral "To tomorrow" row above the period rail with chips + total; neutral carried marker in rows; tap opens the existing task sheet. | 1, 7 (row sits with the rail) | Today 360 + 1440 with a carried task, light/dark. |
| 9 | task-manager | **Settings/More and sheet shape pass.** Radius 16 on cards, 24 on sheets, shared control radius/type/weights; no layout or behaviour change. | 1 | Preferences and one sheet, 360 + 1440, light/dark. |
| 10a | task-manager | **Single accent on Jobs.** Retire `#a56b35` family accent to neutral/accent; keep amber only for over/warning. | 1 | Jobs + job detail, 360 + 1440, light/dark. |
| 10b | task-manager | **Single accent on Meetings.** Retire `#c2a8ef` / `#7660a8`. | 1 | Meetings + meeting detail, 360 + 1440, light/dark. |
| 10c | task-manager | **Single accent on Travel.** Retire `#76c7bb` / `#e4ad72`. | 1 | Travel + trip detail, 360 + 1440, light/dark. |
| 11 | site + app | **Acceptance view.** Capture Today 360 and the site hero 390 side by side again and add it to this doc as the after image. No code change if 1–10 hold. | 1–10 | `docs/design-alignment/today-vs-home-phone.png` replaced with the after pair. |

Pieces 10a–10c are deliberately separate: each surface can be shipped, reviewed, and reverted alone.

---

## 7. Summary

**Build order, one line each**

1. task-manager: add `design/dokkit-tokens.css` and alias existing tokens; no visual change.
2. dokkit-site: copy the token file and alias site tokens; no visual change.
3. dokkit-site: one hero — remove the second vertical day rail and the repeated three-step sections, one clock, one vocabulary.
4. dokkit-site: one header bar for every page; drop the second cover clock and 24-hour strip.
5. dokkit-site: put the Today frame (ring, runway, Committed / Workday left) in the hero and use the real ring in demos.
6. task-manager: move the Today hero and task sheet to the shared night surface and ring colours.
7. task-manager: add the read-only Today day rail with fixed/flexible blocks, gaps, now marker, and tap to open the existing task sheet.
8. task-manager: add the neutral carried "To tomorrow" row and carried markers.
9. task-manager: apply shared radii, type, and weights to Settings/More and sheets.
10. task-manager: retire the extra family accents on Jobs, then Meetings, then Travel (three PRs).
11. site + app: capture the after pair side by side and update this doc.

**First piece recommended**: piece 1, the shared token file in `task-manager`. It changes nothing on screen, gives both repos one vocabulary, and every later piece depends on it.

**Biggest mismatch found**: the day itself. The site sells a dark, clock-positioned 09:00–18:00 day rail as its main idea, and shows that same day twice (horizontal hero, then vertical close). The app's Today shows a light paper screen with a night hero card, a capacity ring, and period groups, and never draws a time axis at all. Under that sits the palette split: the site is night-only `#05070f` with pale blue `#8da8ff`; the app defaults to warm paper `#f1efe6` with `#2451d4`.

**PR**: https://github.com/mkuhtze-code/task-manager/pull/784
