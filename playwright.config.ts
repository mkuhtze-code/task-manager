import { defineConfig } from '@playwright/test';

/**
 * Dokkit visual + interaction suite.
 *
 * Runs against a production build (`next start`) so screenshots match what ships.
 * The app is served under basePath `/app`, hence the `/app` prefix on every route.
 *
 * Matrix: 8 surfaces x 3 viewports x 2 themes.
 *   360  — phone, document flow
 *   900  — stacked inspector band
 *   1440 — bounded desktop panes
 */
const PORT = Number(process.env.VISUAL_PORT ?? 3100);
// Origin only. The app's basePath `/app` is part of every route instead of the
// baseURL, because `page.goto('/preferences')` would otherwise discard it and
// silently screenshot a 404 rendered inside the app shell.
const BASE_URL = `http://127.0.0.1:${PORT}`;

export const VIEWPORTS = [
  { name: '360', width: 360, height: 800 },
  { name: '900', width: 900, height: 1000 },
  { name: '1440', width: 1440, height: 900 },
] as const;

export const THEMES = ['light', 'dark'] as const;

export default defineConfig({
  testDir: './tests/visual',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'visual-report' }]]
    : [['list']],
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}-{projectName}{ext}',
  expect: {
    toHaveScreenshot: {
      // Sub-pixel AA noise is expected on a font-rendered surface; a real layout
      // regression moves far more than 1% of pixels.
      maxDiffPixelRatio: 0.01,
      threshold: 0.2,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  use: {
    baseURL: BASE_URL,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    ...THEMES.flatMap((theme) =>
      VIEWPORTS.map((viewport) => ({
        name: `${theme}-${viewport.name}`,
        metadata: { theme, viewport: viewport.name },
        testMatch: /surfaces\.spec\.ts/,
        use: { viewport: { width: viewport.width, height: viewport.height } },
      }))
    ),
    // Behaviour does not need the full matrix: one desktop viewport is enough to
    // prove sheets open, themes switch and the shell survives resizing.
    {
      name: 'interactions',
      testMatch: /interactions\.spec\.ts/,
      metadata: { theme: 'light', viewport: '1440' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Gate 2 slices are journeys, not a screenshot matrix: one desktop viewport
    // is enough while the slice is being made true.
    {
      name: 'gate2-slice',
      testMatch: /gate2-slice\.spec\.ts/,
      metadata: { theme: 'light', viewport: '1440' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // The frame contract sets its own phone and wide widths per test.
    {
      name: 'app-frame',
      testMatch: /app-frame\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Desktop batch 1: layout and overlay regressions outside the phone matrix.
    {
      name: 'desktop-batch-1',
      testMatch: /desktop-batch-1\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Desktop batch 2: wide layouts, panes, sheets and compact bars.
    {
      name: 'desktop-batch-2',
      testMatch: /desktop-batch-2\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Desktop batch 3: calendar fit, one-click tasks, shortcuts, CLS and virtualisation.
    {
      name: 'desktop-batch-3',
      testMatch: /desktop-batch-3\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Desktop experience pass: Today context pane, task pane deep links and
    // keyboard flow, list/detail panes and widths 1280–2560.
    {
      name: 'desktop-pass',
      testMatch: /desktop-pass\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // The Meetings layer sets its own phone and wide widths per test.
    {
      name: 'meetings-layer',
      testMatch: /meetings-layer\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // The Jobs layer sets its own phone and wide widths per test.
    {
      name: 'jobs-layer',
      testMatch: /jobs-layer\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // The Travel layer sets its own phone and wide widths per test.
    {
      name: 'travel-layer',
      testMatch: /travel-layer\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // The Calendar lens sets its own phone and wide widths per test, and runs
    // once per theme so every drawing is checked in both.
    {
      name: 'calendar-layer',
      testMatch: /calendar-layer\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'calendar-layer-dark',
      testMatch: /calendar-layer\.spec\.ts/,
      metadata: { theme: 'dark', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Phone-first refined calendar: Day, Week, Month portrait + landscape, detail and entry sheets.
    {
      name: 'calendar-refined',
      testMatch: /calendar-refined\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Calendar sync, selection and recovery prove states too, not pixels.
    {
      name: 'calendar-sync',
      testMatch: /calendar-sync\.spec\.ts/,
      metadata: { theme: 'light', viewport: '1440' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Intelligence connection: one captured state must look the same on every
    // surface. Runs on a fixed Auckland clock so local day and time agree.
    {
      name: 'intelligence-connection',
      testMatch: /intelligence-connection\.spec\.ts/,
      metadata: { theme: 'light', viewport: '1440' },
      use: { viewport: { width: 1440, height: 900 }, timezoneId: 'Pacific/Auckland' },
    },
    // Persistence proves states, not pixels: one desktop viewport is enough.
    {
      name: 'persistence',
      testMatch: /persistence\.spec\.ts/,
      metadata: { theme: 'light', viewport: '1440' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Phone landscape: two-pane Today, Calendar and Meetings at 844x390 and 915x412.
    {
      name: 'landscape',
      testMatch: /landscape\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 844, height: 390 } },
    },
    // The Today layer also sets its own phone and wide widths per test.
    {
      name: 'today-layer',
      testMatch: /today-layer\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Shared header geometry + morph: one frame on Today, Jobs, Meetings and
    // Travel, and real view transitions between them on phone and desktop.
    {
      name: 'shared-header',
      testMatch: /shared-header\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Phase B speed proof: warm/cold primary switches, cache-only paint and
    // failed-refresh retention on phone and desktop widths.
    {
      name: 'speed-switch',
      testMatch: /speed-switch\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 360, height: 800 } },
    },
    // Free-plan gate contract: screens open, tab routes direct, billing stays.
    {
      name: 'free-plan-gates',
      testMatch: /free-plan-gates\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Team task push delivery is checked on a 390px phone viewport.
    {
      name: 'team-task-push',
      testMatch: /team-task-push\.spec\.ts/,
      metadata: { theme: 'light', viewport: '390' },
      use: { viewport: { width: 390, height: 844 } },
    },
    // Travel design-review capture (opt-in via TRAVEL_REVIEW=before|after).
    {
      name: 'travel-review',
      testMatch: /travel-review\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Account and security rule checks set their own phone and desktop widths
    // and both themes, with paired light/dark visual baselines.
    {
      name: 'account-security',
      testMatch: /account-security\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Calendar, Connections, Incoming, Contact and Claude rule checks set their
    // own phone and desktop widths and both themes, with paired visual baselines.
    {
      name: 'calendar-connections-incoming',
      testMatch: /calendar-connections-incoming\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Today and its sheets set their own phone and desktop widths and both
    // themes, with paired visual baselines.
    {
      name: 'today-capture',
      testMatch: /today-capture\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Today and Meetings polish: full-height scroll under capture, NEXT card,
    // list rhythm and empty states at 360x640, 360x800 and 1440 in both themes.
    {
      name: 'today-meetings-polish',
      testMatch: /today-meetings-polish\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Jobs and its sheets set their own phone and desktop widths and both
    // themes, with paired light/dark visual baselines.
    {
      name: 'jobs-capture',
      testMatch: /jobs-capture\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Meetings and its sheets set their own phone and desktop widths and both
    // themes, with paired light/dark visual baselines.
    {
      name: 'meetings-capture',
      testMatch: /meetings-capture\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Travel and its sheets set their own phone and desktop widths and both
    // themes, with paired light/dark visual baselines.
    {
      name: 'travel-capture',
      testMatch: /travel-capture\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Analytics, Teams and public pages set their own phone and desktop widths
    // and both themes, with paired light/dark visual baselines.
    {
      name: 'analytics-teams-public',
      testMatch: /analytics-teams-public\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Admin console: desktop widths 1280, 1440 and 1920 in light and dark.
    {
      name: 'admin-console',
      testMatch: /admin-console\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Onboarding: full welcome-to-Today path on phone and desktop, light and dark.
    {
      name: 'onboarding',
      testMatch: /onboarding\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Part eight visual fit pass: shared layout checks across screens, widths and themes.
    {
      name: 'fit-pass',
      testMatch: /fit-pass\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 1440, height: 900 } },
    },
    // Help: tutorials, FAQ and contact at phone width, light and dark.
    {
      name: 'help',
      testMatch: /help\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 360, height: 800 } },
    },
    // Guided walkthrough overlay: phone and desktop runs (tests set their own size).
    {
      name: 'walkthrough',
      testMatch: /walkthrough\.spec\.ts/,
      metadata: { theme: 'light', viewport: 'responsive' },
      use: { viewport: { width: 360, height: 800 } },
    },
  ],
  webServer: process.env.VISUAL_BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${PORT}`,
        url: `${BASE_URL}/app`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: {
          NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://example.supabase.co',
          NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'public-anon-key-for-ci',
          SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'service-role-key-for-ci',
        },
      },
});
