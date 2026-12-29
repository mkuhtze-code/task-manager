import type { Page } from '@playwright/test';
import { pinFonts } from './fonts';
import { INCOMING_BATCHES, REST_FIXTURES } from '../fixtures/data';

export { REST_FIXTURES };

/**
 * Backend fixtures.
 *
 * Every surface reads from three places: Supabase REST, Supabase auth, and this
 * app's own `/api/*` routes. None of them may be real here — no database, no
 * account, no network — so all three are answered locally. That also makes runs
 * reproducible on any day, which screenshots depend on.
 */
/** Shape of a quiet day: no transitions, no disruptions, nothing in flight. */
const QUIET_ASSESSMENT = {
  day: '2026-03-02',
  timeZone: 'Europe/London',
  transitions: [],
  disruptions: [],
  sequence: [],
  dateOnlyJobs: [],
  evidence: {
    routeEvidence: 'not_assessed',
    firstWindow: 'unknown',
    missingTravelEvidenceRemainsUnknown: true,
    note: '',
  },
};

/**
 * `/api/*` responses. Matched by path suffix so basePath and query strings do
 * not matter. Shapes mirror what the route handlers return on success.
 */
export const API_FIXTURES: Array<{ match: RegExp; body: unknown }> = [
  { match: /\/api\/account\/initialize$/, body: { ok: true } },
  { match: /\/api\/transitions\/day$/, body: { assessment: QUIET_ASSESSMENT } },
  { match: /\/api\/billing\/invoices$/, body: { invoices: [] } },
  {
    // IncomingWorkspace reads `proposals` as ProposalBatch[]; an empty list would
    // photograph the "nothing awaiting review" state on every width.
    match: /\/api\/incoming\/proposals$/,
    body: { proposals: INCOMING_BATCHES, informationalEmails: [] },
  },
  {
    // BillingSummary (lib/billing/summaryTypes.ts). `isPro` is what gates Jobs,
    // Meetings and Travel; without it those surfaces redirect to the Billing page
    // and the matrix would quietly photograph the same screen eight times.
    match: /\/api\/billing\/summary$/,
    body: {
      email: 'visual@dokkit.test',
      tier: 'premium',
      planName: 'Dokkit Plan',
      planSummary: 'Jobs, Meetings, Travel and Calendar.',
      isPro: true,
      billingStatus: 'active',
      subscriptionStatus: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: '2027-03-02T00:00:00.000Z',
      priceId: 'price_visual',
      priceDisplay: '£6.00',
      interval: 'month',
      currency: 'gbp',
    },
  },
  { match: /\/api\/incoming\/proposals$/, body: { count: 0, proposals: [] } },

];


export const TEAMS_API_FIXTURES: Array<{ match: RegExp; body: unknown }> = [
{
  // Teams home needs a real board; without it the view throws an error.
  match: /\/api\/teams\/dashboard$/,
  body: {
    mode: 'dashboard',
    teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }],
    boards: [
      {
        teamId: 'team-1',
        teamName: 'Ashworth crew',
        viewerRole: 'owner',
        canManage: true,
        members: [
          {
            userId: '00000000-0000-4000-8000-000000000001',
            role: 'owner',
            isOwner: true,
            isViewer: true,
            joinedAt: null,
            email: 'visual@dokkit.test',
            displayName: 'Visual Baseline',
          },
          {
            userId: '22222222-2222-4222-8222-222222222222',
            role: 'member',
            isOwner: false,
            isViewer: false,
            joinedAt: null,
            email: 'sam@example.com',
            displayName: 'Sam',
          },
        ],
        work: [
          {
            id: 'assignment-1',
            kind: 'job',
            title: 'Riverside roof',
            status: 'open',
            statusLabel: 'Open',
            createdAt: '2026-12-15T09:00:00.000Z',
            createdById: '22222222-2222-4222-8222-222222222222',
            createdByName: 'Visual Baseline',
            targetUserId: '22222222-2222-4222-8222-222222222222',
            targetName: 'Sam',
            progress: { total: 2, done: 1 },
            scheduledDate: '2026-12-20',
            startsAt: null,
            resultId: null,
          },
        ],
        offers: [],
        reports: [
          {
            id: 'report-1',
            teamId: 'team-1',
            assignmentId: 'assignment-1',
            assignmentTitle: 'Riverside roof',
            assignmentKind: 'job',
            targetUserId: '22222222-2222-4222-8222-222222222222',
            reporterId: '22222222-2222-4222-8222-222222222222',
            reporterName: 'Sam',
            status: 'on_track',
            statusLabel: 'On track',
            note: 'Scaffold is up.',
            photoUrl: null,
            createdAt: '2026-12-15T10:00:00.000Z',
          },
        ],
      },
    ],
    myWork: null,
  },
},
{
  match: /\/api\/teams\/team-1$/,
  body: {
    team: {
      id: 'team-1',
      name: 'Ashworth crew',
      ownerId: '00000000-0000-4000-8000-000000000001',
      viewerRole: 'owner',
      isOwner: true,
      canInvite: true,
      canManageMembers: true,
      canDeleteTeam: true,
      activeSeats: 2,
      seatLimit: 5,
      members: [
        {
          userId: '00000000-0000-4000-8000-000000000001',
          role: 'admin',
          isOwner: true,
          isViewer: true,
          joinedAt: null,
          email: 'visual@dokkit.test',
          displayName: 'Visual Baseline',
        },
        {
          userId: 'member-1',
          role: 'member',
          isOwner: false,
          isViewer: false,
          joinedAt: null,
          email: 'jamie@example.com',
          displayName: 'Jamie',
        },
      ],
      pendingInvites: [
        {
          userId: 'invitee-1',
          role: 'member',
          email: 'sam@example.com',
          displayName: 'Sam',
        },
      ],
      activity: [],
    },
  },
},
{ match: /\/api\/teams\/invites$/, body: { invites: [] } },
{ match: /\/api\/teams$/, body: { teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }] } },
];

export type RestFixtureOverrides = Record<string, unknown[]>;

/**
 * Entitlements are read with a narrow column select (hooks/useEntitlements), so
 * the stub can answer that query differently from the wide one Today uses.
 * Without the paid row here, Jobs/Meetings/Travel redirect to the Billing page;
 * with a *partial* row on the wide query, Today throws and renders nothing.
 */
export const SUBSCRIPTION_SELECT = /account_tier|billing_status/;
export const SUBSCRIPTION_ROW = {
  user_id: '00000000-0000-4000-8000-000000000001',
  account_tier: 'premium',
  billing_status: 'active',
};
export const FREE_SUBSCRIPTION_ROW = {
  user_id: '00000000-0000-4000-8000-000000000001',
  account_tier: 'free',
  billing_status: 'none',
};

export type StubBackendOptions = {
  subscriptionRow?: typeof SUBSCRIPTION_ROW;
  apiFixtures?: Array<{ match: RegExp; body: unknown }>;
};

/** Answers Supabase REST, Supabase auth and Dokkit `/api/*` with fixtures. */
export async function stubBackend(
  page: Page,
  overrides: RestFixtureOverrides = {},
  options: StubBackendOptions = {}
) {
  // Fonts first: a live CDN would make every baseline machine-dependent.
  await pinFonts(page);

  const fixtures = { ...REST_FIXTURES, ...overrides };
  const subscriptionRow = options.subscriptionRow ?? SUBSCRIPTION_ROW;

  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const table = url.pathname.split('/rest/v1/')[1]?.split('/')[0] ?? '';

    // Writes echo back what was sent, the way Supabase returns inserted rows.
    // Without this, settings saves fail and the UI reverts the user's change —
    // which would make every theme/settings interaction untestable.
    const select = url.searchParams.get('select') ?? '';
    let rows =
      table === 'user_settings' && SUBSCRIPTION_SELECT.test(select)
        ? [subscriptionRow]
        : fixtures[table] ?? [];

    // Honour the column filters the app writes. Detail routes ask for one row
    // by id, and `.maybeSingle()` fails loudly when the stub answers with every
    // row in the table; a register read that keeps its rows is what tests want.
    for (const [column, raw] of url.searchParams) {
      if (column === 'select' || column === 'order' || column === 'limit' || column === 'offset') continue;
      const match = /^(eq|neq|in)\.(.*)$/.exec(raw);
      if (!match) continue;
      const [, op, value] = match;
      rows = rows.filter((row) => {
        const cell = String((row as Record<string, unknown>)[column] ?? '');
        if (op === 'eq') return cell === value;
        if (op === 'neq') return cell !== value;
        return value.replace(/^\(|\)$/g, '').split(',').map((item) => item.replace(/^"|"$/g, '')).includes(cell);
      });
    }
    if (method !== 'GET' && method !== 'HEAD') {
      const sent = request.postDataJSON?.();
      if (Array.isArray(sent)) rows = sent;
      else if (sent && typeof sent === 'object') rows = [sent];
    }

    // `.single()` / `.maybeSingle()` ask for a bare object via Accept, and fail
    // the whole write if they receive an array. Honour that or settings saves
    // silently revert — which is exactly what made the theme toggle untestable.
    const wantsObject = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const payload = wantsObject ? rows[0] ?? null : rows;

    await route.fulfill({
      status: method === 'GET' || method === 'HEAD' ? 200 : 201,
      contentType: 'application/json',
      headers: {
        'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
      },
      body: method === 'HEAD' ? '' : JSON.stringify(payload),
    });
  });

  // Auth refresh/user endpoints: keep the seeded session valid without a server.
  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(
        url.pathname.endsWith('/user')
          ? { id: '00000000-0000-4000-8000-000000000001', email: 'visual@dokkit.test', aud: 'authenticated' }
          : {
              access_token: 'visual-access-token',
              token_type: 'bearer',
              expires_in: 3600,
              refresh_token: 'visual-refresh-token',
            }
      ),
    });
  });

  // The app's own API. Unknown endpoints answer 200 + {} rather than a 500 so a
  // new call cannot silently strand a surface in its loading state.
  const apiFixtures = [...(options.apiFixtures ?? []), ...API_FIXTURES];
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const hit = apiFixtures.find((fixture) => fixture.match.test(path));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(hit?.body ?? {}),
    });
  });
}

/**
 * Waits until the page has stopped moving: web fonts resolved (they change text
 * metrics), two animation frames painted, and a short settle for post-mount reads.
 */
export async function settle(page: Page) {
  await page.waitForLoadState('load');
  await page
    .evaluate(async () => {
      const faces = [
        '400 16px Inter',
        '500 16px Inter',
        '600 16px Inter',
        '700 16px Inter',
        '800 16px Inter',
        '500 16px "JetBrains Mono"',
        '600 16px "JetBrains Mono"',
      ];
      await Promise.all(faces.map((face) => document.fonts.load(face).catch(() => [])));
      if (document.fonts?.ready) await document.fonts.ready;
    })
    .catch(() => undefined);
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  );
  await page.waitForTimeout(250);
}

/**
 * Waits until the app chrome has finished its own asynchronous work.
 *
 * The instrument dock loads the pending-proposal count and only then shows the
 * Incoming action, which changes how many tabs the dock holds and how far each
 * label is truncated. That is one request, so a screenshot taken either side of
 * it differs across the whole bottom bar; waiting for the dock to report its
 * final state makes the capture the same every time.
 */
export async function settleChrome(page: Page, expectIncoming: boolean) {
  await page.waitForFunction(
    (want) => {
      const dock = document.querySelector('[data-instrument-dock]') as HTMLElement | null;
      if (!dock) return true;
      return dock.dataset.hasIncoming === String(want);
    },
    expectIncoming,
    { timeout: 15_000 }
  );
}

/** Navigates to a surface under the app's `/app` basePath and settles. */
export async function gotoSurface(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'load' });
  await settle(page);
}
