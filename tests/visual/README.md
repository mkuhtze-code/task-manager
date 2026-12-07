# Visual and interaction suite

Screenshots and behaviour tests for Dokkit's CSS and layout work. This is the
safety net that lets structural CSS changes (token cleanup, dark mode, cascade
rework, typography) land without visual regressions going unnoticed.

## Running

```bash
npm run build          # the suite screenshots a production build
npm run test:visual    # verify against committed baselines
npm run test:visual:update  # rewrite baselines (then look at the diff before committing)
```

The suite starts `next start` itself on port 3100 (`VISUAL_PORT` to change).
To point at an already-running server instead, set `VISUAL_BASE_URL`.

## Matrix

| Dimension | Values |
| --- | --- |
| Surfaces | Today, Jobs, Meetings, Travel, Incoming, Analytics, Preferences, Welcome |
| Viewports | 360 (phone), 900 (stacked inspector), 1440 (bounded desktop panes) |
| Themes | light, dark |

48 screenshots, plus 8 interaction tests in a single desktop project. Baselines
live in `tests/visual/__screenshots__/` and are committed; a run that changes
them is a layout change someone must review.

Every surface test also asserts the document does not overflow horizontally,
which names the breakpoint that broke instead of only showing a diff.

## Interaction coverage

Behaviour is tested separately from pixels, because a screenshot can look right
while the surface does not work:

- section navigation keeps the chrome mounted
- theme switching repaints the document and persists the choice
- the capture sheet opens and closes on Escape
- an open sheet stacks above the navigation chrome
- the shell never overflows across 1440/1100/900/768/480/360
- the desktop workspace stays bounded to the viewport at ≥1440
- an inner pane scrolls without moving the document
- the product navigation stays pinned while the page scrolls

Known gaps, deliberate rather than overlooked:

- **Drag and drop** has no `draggable` surface today, so nothing is asserted.
- **Plan-gated affordances** ("Jobs (plan)") do not render because the fixtures
  pin the account to a paid tier. Covering them needs a free-tier fixture variant.
- **Modal stacking** is asserted as z-order above the nav, not as a full
  multi-sheet stack, because no flow opens two sheets at once.
- The inner-scroll test skips on surfaces with no inner scroll container once
  fixture data is empty.

## Fixtures

Nothing talks to a real backend. `support/app.ts` answers three things locally:

- `**/rest/v1/**` — Supabase REST, from `REST_FIXTURES`. Writes echo the request
  body, honouring the `vnd.pgrst.object` Accept header that `.single()` uses;
  without that, settings saves fail and the UI reverts the user's change.
- `**/auth/v1/**` — a valid session, plus `support/session.ts` seeds the
  `sb-<ref>-auth-token` localStorage entry before any app script runs.
- `/api/**` — the app's own routes, from `API_FIXTURES`. Unknown routes answer
  `200 {}` so a new call cannot strand a surface in its loading state.

Two fixture values matter more than they look:

- `user_settings.account_tier` / `billing_status` drive `useEntitlements`; a free
  tier redirects Jobs, Meetings and Travel to the Billing page, which would make
  three surfaces silently photograph the same screen.
- `billing/summary` must match `BillingSummary` (`isPro`, `tier`), not an invented
  shape.

Rows live in `fixtures/data.ts`, keyed by table name: one plausible Monday for a
small building firm — nine tasks, four jobs, three meetings and a two-day Bristol
trip — with no real customer data in it. Density is the point: empty surfaces hide
cramped headers, wrapping labels and hierarchy problems, which is exactly what this
suite exists to catch. Tables not listed answer an empty list, so a surface added
later still renders instead of erroring.

Changing the seed rows changes every baseline that shows them; regenerate and
review the diff rather than editing rows to make a failing run pass.

The clock is frozen (`page.clock.setFixedTime`) so dates and "Today" do not move
between runs.

## Fonts are pinned, including the platform fallbacks

`fixtures/fonts/` holds the exact woff2 files the app requests from Google Fonts,
and `support/fonts.ts` serves them locally for the `<link>` in `app/layout.tsx`, so
type metrics never depend on a CDN. Two things need more than that:

- **The mono role.** `--font-mono` in `app/tokens.css` is `ui-monospace`, which is
  the operating system's monospace font — deliberately, so Dokkit reads natively on
  each platform. The trade-off is that it is a *different font on every machine*, and a
  mono label re-wraps by a character or two between a Mac, a runner and this
  container. The stylesheet appends a suite-only `:root:root` override that pins the
  mono role to the JetBrains Mono bytes already vendored here, so baselines are
  comparable. Production is untouched.
- **Pictographs.** Arrows (`→`, `←`) sit outside every subset's `unicode-range` in
  the Google stylesheet, so they would fall through to whichever system font happens
  to carry them. A second face, `Dokkit Pinned Symbols`, routes `U+2190-21FF` and
  friends to the pinned Inter bytes, and the pinned sans/mono stacks name it.

If a new glyph renders differently between machines, the fix is to pin the font that
carries it, not to raise the diff threshold.

The chrome also has to finish loading before a capture: `SystemDock` fetches the
pending-proposal count and only then shows its Incoming action, which changes how
many tabs the dock holds and how far their labels truncate. `settleChrome` waits for
that state (`data-has-incoming`) before the screenshot, so a slow runner cannot
photograph the dock on either side of one request.

## Baselines are generated on Linux (CI), never on macOS

Screenshot baselines are produced by Chromium on Linux, which is also what CI runs.
macOS renders text through a different rasteriser (Core Text vs FreeType) with
different hinting and subpixel positioning, so the same page produces text that is
off by a pixel or two in every glyph. Regenerating on a Mac silently rewrites all 48
baselines to a macOS rendering, and then every CI run diffs against the wrong thing.

If a baseline genuinely needs updating, regenerate it in CI (or in the Linux dev
container) with `npm run test:visual:update`, then review the diff before committing.
Setting `maxDiffPixelRatio` high enough to hide platform differences would defeat the
point of the suite — fix the environment, not the threshold.

## CI

`.github/workflows/web.yml` job `visual`: `npm ci`, Chromium, `next build`,
`npx playwright test`, with the report uploaded on failure. Baselines are
compared, never regenerated.

## Sandbox note (cloud VM only)

This VM has no fonts and no system Chromium libraries, and root is unavailable.
Without them every glyph renders at zero height, which looks like an app bug and
is not one. Two workarounds:

```bash
# shared libraries: resolve the closure from the Ubuntu index and extract locally
LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu

# fonts: point fontconfig at the extracted fonts-inter / fonts-dejavu packages
FONTCONFIG_FILE=/tmp/fonts.conf FONTCONFIG_PATH=/tmp
```

CI needs neither: `playwright install --with-deps` and the runner image provide both.
