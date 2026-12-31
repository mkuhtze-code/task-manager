import { test, expect, type Page } from '@playwright/test';
import { preparePage, TEST_USER_ID, AUTH_STORAGE_KEY } from './support/session';
import { stubBackend, gotoSurface, settle } from './support/app';

const DAY = '2026-03-02';
function eventRow(id: string, title: string, start: string, end: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    user_id: TEST_USER_ID,
    connection_id: 'c2000000-0000-4000-8000-000000000001',
    provider: 'microsoft',
    calendar_id: null,
    provider_event_id: id,
    title,
    start_at: `${DAY}T${start}:00.000Z`,
    end_at: `${DAY}T${end}:00.000Z`,
    all_day: false,
    location: null,
    description: null,
    status: 'confirmed',
    source_url: null,
    last_modified: null,
    created_at: '2026-02-24T09:00:00.000Z',
    updated_at: '2026-02-24T09:00:00.000Z',
    ...extra,
  };
}
const CALENDAR_EVENTS = [
  eventRow('e2000000-0000-4000-8000-000000000001', 'Supplier call', '10:00', '11:00', { location: 'Bristol depot' }),
  eventRow('e2000000-0000-4000-8000-000000000002', 'Bramble design review', '10:30', '11:30', { status: 'tentative', location: 'Bramble Close, Bath' }),
  eventRow('e2000000-0000-4000-8000-000000000003', 'Dentist', '18:30', '19:15'),
  eventRow('e2000000-0000-4000-8000-000000000004', 'Old site meeting', '09:00', '10:00', { status: 'cancelled' }),
  eventRow('e2000000-0000-4000-8000-000000000005', 'Site induction', '00:00', '00:00', {
    all_day: true,
    start_at: `${DAY}T00:00:00.000Z`,
    end_at: '2026-03-03T00:00:00.000Z',
  }),
];
const MEETINGS = [
  {
    id: 'm2000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    text: 'Supplier call',
    duration_mins: 60,
    start_time: `${DAY}T10:00:00.000Z`,
    source: 'outlook',
    status: 'planned',
    job_id: null,
    location_text: null,
    updated_at: '2026-02-24T09:00:00.000Z',
  },
  {
    id: 'm2000000-0000-4000-8000-000000000002',
    user_id: TEST_USER_ID,
    text: 'Quote review — Ashworth',
    duration_mins: 45,
    start_time: `${DAY}T13:00:00.000Z`,
    source: 'planned',
    status: 'planned',
    job_id: null,
    location_text: 'Ashworth Road, Bath',
    updated_at: '2026-02-24T09:00:00.000Z',
  },
];
const CAL_TASKS = [
  {
    id: 't2000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    text: 'Order replacement tiles for the Ashworth job',
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    order_index: 0,
    due_today: false,
    created_at: '2026-02-24T09:00:00.000Z',
    surface_date: DAY,
    due_date: null,
    intended_time: '08:30',
    time_role: 'fixed',
    job_id: null,
    location_text: 'Tile yard, Bristol',
    requires_visit: false,
    drive_mins_to_next: 0,
  },
];
const CAL_JOBS = [
  {
    id: 'j2000000-0000-4000-8000-000000000001',
    user_id: TEST_USER_ID,
    name: 'Ashworth bathroom',
    client: 'Ashworth',
    location_text: 'Bath',
    scheduled_date: DAY,
    created_at: '2026-02-24T09:00:00.000Z',
  },
];

const INCOMING = [
  {
    id: 'b1000000-0000-4000-8000-000000000001',
    source: 'gmail',
    raw_text:
      'Hi — the tiles for the Ashworth job will land Thursday morning. Can you have someone on site to take delivery? Also the plumber asked whether the leak at Elm is still on your list.',
    status: 'needs_review',
    created_at: '2026-03-02T06:42:00.000Z',
    expires_at: '2026-03-09T06:42:00.000Z',
    approved_at: null,
    email: {
      id: 'em-1',
      from_address: 'site.manager@ashworth-builders.example',
      subject: 'Thursday tile delivery and the Elm leak',
      body_text: 'Tile delivery Thursday morning.',
      received_at: '2026-03-02T06:40:00.000Z',
      status: 'processed',
      error: null,
      attachments: [
        {
          id: 'att-1',
          filename: 'tile-delivery-note-with-a-very-long-attachment-name-that-must-wrap.pdf',
          content_type: 'application/pdf',
          size_bytes: 248000,
          extraction_status: 'extracted',
          extracted_text: 'Delivery window 08:00 to 10:00. Site access through the side gate.',
          url: 'https://example.com/tile-note.pdf',
        },
      ],
    },
    proposals: [
      { proposalId: 'n1', summary: 'Be on site Thursday for the tile delivery', status: 'pending', selected: true, operation: 'create_task', jobName: 'Ashworth bathroom', surfaceDate: DAY, intendedTime: '08:00', timeRole: 'fixed', locationText: 'Ashworth Road, Bath', estimateMins: 30, confidence: 0.92 },
      { proposalId: 'n2', summary: 'Confirm the leak at 14 Elm is still booked in', status: 'pending', selected: true, operation: 'create_task', surfaceDate: DAY, dueDate: '2026-03-05' },
      { proposalId: 'n3', summary: 'Clarify which supplier quoted the tile delivery charge', status: 'pending', selected: true, blocked: true, blockReason: 'Two suppliers match this quote.' },
    ],
  },
  {
    id: 'b1000000-0000-4000-8000-000000000002',
    source: 'google-calendar',
    raw_text: 'Ashworth quote review moved from 14:00 to 15:30.',
    status: 'approved',
    created_at: '2026-03-02T07:51:00.000Z',
    expires_at: '2026-03-09T07:51:00.000Z',
    approved_at: '2026-03-02T08:00:00.000Z',
    email: null,
    proposals: [
      { proposalId: 'n4', summary: 'Move the Ashworth quote review to 15:30', status: 'pending', selected: true, operation: 'reschedule', intendedTime: '15:30' },
    ],
  },
];
const INFORMATIONAL = [
  {
    id: 'em-info-1',
    from_address: 'newsletter@supplier.example',
    subject: 'Spring price list',
    body_text: 'Our updated spring price list is attached for reference. No action needed.',
    received_at: '2026-03-01T12:00:00.000Z',
    status: 'information',
    error: null,
    attachments: [
      { id: 'att-i1', filename: 'spring-price-list.pdf', content_type: 'application/pdf', size_bytes: 12000, extraction_status: 'unsupported', extracted_text: undefined, url: null },
    ],
  },
];

const MAILBOX = {
  address: 'ashworth.jobs@inbox.dokkit.space',
  local_part: 'ashworth.jobs',
  allow_from: ['site.manager@ashworth-builders.example', 'accounts@ashworth-builders.example'],
  created_at: '2026-02-01T09:00:00.000Z',
};
const DRIVE_CONNECTIONS = [
  { id: 'conn-1', connected_email: 'visual@dokkit.test', connection_status: 'active' },
];
const DRIVE_ROOTS = [
  { id: 'root-1', name: 'Ashworth builders shared drive with a long name', folder_id: 'folder-1234567890', drive_id: 'drive-1', location_kind: 'shared_drive', route_key: 'ashworth-main', is_default: true, is_active: true },
  { id: 'root-2', name: 'My Drive', folder_id: 'folder-2', drive_id: null, location_kind: 'my_drive', route_key: null, is_default: false, is_active: true },
];
const DRIVE_TEMPLATES = [
  {
    id: 'tpl-1',
    name: 'Standard job',
    template_key: 'standard-job',
    version: 2,
    is_default: true,
    folder_layout: [
      { key: 'documents', name: 'Documents', children: [{ key: 'plans', name: 'Plans & drawings' }] },
    ],
  },
];
const DRIVE_RULES = [
  { id: 'rule-1', name: 'General jobs', priority: 100, match_criteria: {}, root_id: 'root-1', template_id: 'tpl-1', is_enabled: true },
  { id: 'rule-2', name: 'Bath renovations', priority: 20, match_criteria: { locationIncludes: 'Bath' }, root_id: 'root-2', template_id: null, is_enabled: false },
];
const CLAUDE_KEYS = [
  { id: 'key-1', name: 'Claude Desktop', scopes: ['read', 'write'], created_at: '2026-02-01T09:00:00.000Z', last_used_at: '2026-03-01T08:00:00.000Z', expires_at: '2026-06-01T09:00:00.000Z', revoked_at: null },
  { id: 'key-2', name: 'Old automation with an extremely long client name for testing wrapping', scopes: ['read'], created_at: '2026-01-01T09:00:00.000Z', last_used_at: null, expires_at: null, revoked_at: '2026-02-10T09:00:00.000Z' },
];
const PROPOSAL = {
  id: 'p1',
  raw_text: 'Please add a site visit for the Ashworth bathroom next Tuesday at 09:00 and move the quote review to 15:30.',
  proposals: [
    {
      proposalId: 'p1-item-1',
      operation: 'create_task',
      summary: 'Visit the Ashworth bathroom at 09:00 on Tuesday',
      sourceText: 'Please add a site visit for the Ashworth bathroom next Tuesday at 09:00 and move the quote review to 15:30.',
      jobName: 'Ashworth bathroom',
      surfaceDate: '2026-03-03',
      intendedTime: '09:00',
      timeRole: 'fixed',
      locationText: '14 Ashworth Road, Bath',
      estimateMins: 45,
      confidence: 0.91,
      blocked: false,
      blockReason: null,
    },
    {
      proposalId: 'p1-item-2',
      operation: 'reschedule',
      summary: 'Move the Ashworth quote review to 15:30',
      dueDate: '2026-03-02',
      intendedTime: '15:30',
      timeRole: 'fixed',
      confidence: 0.84,
      blocked: false,
      blockReason: null,
    },
  ],
  status: 'needs_review',
  created_at: '2026-03-02T08:00:00.000Z',
  expires_at: '2026-03-09T08:00:00.000Z',
  approved_at: null,
  committed_at: null,
  source: 'claude',
};
const FEEDBACK = [
  {
    id: 'fb-1',
    user_id: TEST_USER_ID,
    message: 'The calendar moved my meeting to the wrong day after I edited the time on my phone. Can you check the last sync?',
    page_context: '/app/calendar',
    created_at: '2026-03-01T10:00:00.000Z',
    user_last_read_at: null,
  },
  {
    id: 'fb-2',
    user_id: TEST_USER_ID,
    message: 'Short question about billing.',
    page_context: '/app/account/billing',
    created_at: '2026-02-28T10:00:00.000Z',
    user_last_read_at: '2026-03-01T09:00:00.000Z',
  },
];
const FEEDBACK_REPLIES = [
  { id: 'fb-reply-1', feedback_id: 'fb-1', author_type: 'admin', author_id: null, message: 'Thanks — we found the sync bug and fixed it. Please refresh Calendar.', created_at: '2026-03-01T11:00:00.000Z' },
  { id: 'fb-reply-2', feedback_id: 'fb-1', author_type: 'user', author_id: TEST_USER_ID, message: 'That worked, thank you.', created_at: '2026-03-01T12:00:00.000Z' },
];

let mailboxMode: 'empty' | 'connected' | 'error' = 'empty';
let driveMode: 'empty' | 'connected' | 'error' = 'empty';
let failTable = '';
let contactMode: 'ok' | 'error' = 'ok';
let claudeMode: 'empty' | 'keys' | 'error' = 'empty';
let incomingMode: 'data' | 'empty' | 'error' = 'data';
let proposalMode: 'review' | 'blocked' | 'approved' | 'committed' | 'expired' | 'missing' = 'review';

function resetFixtureModes() {
  mailboxMode = 'empty';
  driveMode = 'empty';
  claudeMode = 'empty';
  incomingMode = 'data';
  proposalMode = 'review';
  failTable = '';
  contactMode = 'ok';
}

async function installFixtures(page: Page) {
  resetFixtureModes();
  await stubBackend(page, {
    calendar_events: CALENDAR_EVENTS,
    meetings: MEETINGS,
    tasks: CAL_TASKS,
    jobs: CAL_JOBS,
    user_settings: [{ user_id: TEST_USER_ID, work_start: '08:00', work_end: '16:00', work_days: [1, 2, 3, 4, 5] }],
    feedback: FEEDBACK,
    feedback_replies: FEEDBACK_REPLIES,
    drive_roots: driveMode === 'connected' ? DRIVE_ROOTS : [],
    drive_folder_templates: driveMode === 'connected' ? DRIVE_TEMPLATES : [],
    drive_routing_rules: driveMode === 'connected' ? DRIVE_RULES : [],
  });

  await page.route('**/rest/v1/**', async (route) => {
    const table = new URL(route.request().url()).pathname.split('/rest/v1/')[1]?.split('/')[0] ?? '';
    if (table === failTable) {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'failed' }) });
    }
    return route.fallback();
  });

  await page.route('**/api/calendar/connections**', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          connections: [],
          google: { configured: false, redirectUri: 'https://www.dokkit.space/app/api/auth/google-calendar/callback' },
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 0 }) });
  });

  await page.route('**/api/meetings/**', async (route) => {
    const req = route.request();
    if (req.method() === 'PATCH') {
      const id = new URL(req.url()).pathname.split('/').pop();
      const body = req.postDataJSON?.() as { startTime?: string } | undefined;
      const base = MEETINGS.find((m) => m.id === id) ?? MEETINGS[1];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ meeting: { ...base, start_time: body?.startTime ?? base.start_time, updated_at: '2026-03-02T09:05:00.000Z' }, verified: true, alreadyApplied: false }),
      });
    }
    return route.fallback();
  });

  await page.route('**/api/incoming/proposals**', async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('summary') === '1') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ count: 4 }) });
    }
    if (incomingMode === 'error') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load incoming work.' }) });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(incomingMode === 'empty' ? { proposals: [], informationalEmails: [] } : { proposals: INCOMING, informationalEmails: INFORMATIONAL }),
    });
  });

  await page.route('**/api/integrations/email/mailbox**', async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'GET') {
      if (mailboxMode === 'error') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load the inbound address.' }) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mailbox: mailboxMode === 'connected' ? MAILBOX : null }) });
    }
    if (req.url().endsWith('/rotate')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: 'rotated@inbox.dokkit.space' }) });
    }
    const body = req.postDataJSON?.() as { localPart?: string } | undefined;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ address: `${body?.localPart || 'ashworth.jobs'}@inbox.dokkit.space`, allowFrom: null }) });
  });

  await page.route('**/api/auth/google-drive/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/status')) {
      if (driveMode === 'error') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load Google Drive status.' }) });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          redirectUri: 'https://www.dokkit.space/app/api/auth/google-drive/callback',
          redirectUriPinned: false,
          connections: driveMode === 'connected' ? DRIVE_CONNECTIONS : [],
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  await page.route('**/api/integrations/claude/keys**', async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'GET') {
      if (claudeMode === 'error') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not load Claude access.' }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ keys: claudeMode === 'keys' ? CLAUDE_KEYS : [] }) });
    }
    if (method === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'dk_claude_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', key: CLAUDE_KEYS[0] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await page.route('**/api/integrations/claude/proposals/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/approve')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ approved: true }) });
    }
    if (proposalMode === 'missing') {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This proposal is not available in your workspace.' }) });
    }
    let proposal: Record<string, unknown> = { ...PROPOSAL };
    if (proposalMode === 'blocked') {
      proposal = { ...proposal, proposals: (PROPOSAL.proposals as Array<Record<string, unknown>>).map((item) => ({ ...item, blocked: true, blockReason: 'Needs clarification before this can be added.' })) };
    } else if (proposalMode === 'approved' || proposalMode === 'committed' || proposalMode === 'expired') {
      proposal = { ...proposal, status: proposalMode, approved_at: '2026-03-02T09:00:00.000Z', committed_at: proposalMode === 'committed' ? '2026-03-02T09:05:00.000Z' : null };
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ proposal }) });
  });

  await page.route('**/api/contact**', async (route) => {
    if (contactMode === 'error') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Could not send the message. Try again.' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await page.route('**/api/teams**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/api/teams')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ teams: [{ teamId: 'team-1', teamName: 'Ashworth crew', role: 'owner' }] }) });
    }
    if (path.endsWith('/api/teams/team-1')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          team: {
            id: 'team-1',
            name: 'Ashworth crew',
            ownerId: TEST_USER_ID,
            viewerRole: 'owner',
            isOwner: true,
            canInvite: true,
            canManageMembers: true,
            canDeleteTeam: true,
            activeSeats: 1,
            seatLimit: 3,
            members: [
              { userId: TEST_USER_ID, role: 'owner', isOwner: true, isViewer: true, joinedAt: null, email: 'visual@dokkit.test', displayName: 'Visual Baseline' },
              { userId: 'member-1', role: 'member', isOwner: false, isViewer: false, joinedAt: null, email: 'jamie@example.com', displayName: 'Jamie' },
            ],
            pendingInvites: [],
            activity: [],
          },
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
}


async function audit(page: Page) {
  await page.waitForTimeout(250);
  return page.evaluate(() => {
    const roots = new Set<HTMLElement>();
    document.querySelectorAll<HTMLElement>('#main-content, [role="dialog"], .incoming-attention').forEach((el) => roots.add(el));
    if (!roots.size) roots.add(document.body);
    const seenEls = new Set<Element>();
    const all: Element[] = [];
    roots.forEach((root) => root.querySelectorAll('*').forEach((el) => { if (!seenEls.has(el)) { seenEls.add(el); all.push(el); } }));
    const visible = (el: Element) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
    };
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName.toLowerCase(),
        cls: typeof el.className === 'string' ? el.className : '',
        name: (el.getAttribute('aria-label') || el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 60) || el.getAttribute('placeholder') || el.getAttribute('type') || ''),
        w: Math.round(r.width * 10) / 10,
        h: Math.round(r.height * 10) / 10,
        x: Math.round(r.left * 10) / 10,
        y: Math.round(r.top * 10) / 10,
      };
    };
    const targets = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="menuitem"]')))))
      .filter((el) => !el.closest('.app-sidebar, .app-header, .instrument-dock, [data-instrument-dock]'))
      .filter(visible);
    const withPseudo = (el: Element) => {
      const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
      const label = isCheck ? el.closest('label') : null;
      const rect = (label ?? el).getBoundingClientRect();
      const pseudo = window.getComputedStyle(el, '::after');
      const pw = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.width) || 0, parseFloat(pseudo.minWidth) || 0) : 0;
      const ph = pseudo.content && pseudo.content !== 'none' ? Math.max(parseFloat(pseudo.height) || 0, parseFloat(pseudo.minHeight) || 0) : 0;
      return { w: Math.max(rect.width, pw), h: Math.max(rect.height, ph), pseudoW: pw, pseudoH: ph };
    };
    const short = targets
      .filter((el) => !(window.innerWidth > 767 && el.matches('.calendar-month__date, .calendar-month__chip, .calendar-month__more')))
      .map((el) => {
        const desc = describe(el);
        const hit = withPseudo(el);
        return { ...desc, hitW: Math.round(hit.w), hitH: Math.round(hit.h) };
      })
      .filter((item) => item.hitW < 43.5 || item.hitH < 43.5);

    const edgeTargets = targets
      .filter((el) => !el.closest('.calendar-week__scroll'))
      .map((el) => describe(el))
      .filter((item) => item.tag !== 'select' && (item.x < 0 || item.x + item.w > window.innerWidth + 0.5));

    const clipped = all
      .filter((el) => ['H1', 'H2', 'H3', 'P', 'SPAN', 'DD', 'DT', 'STRONG', 'A', 'BUTTON', 'LABEL', 'SMALL', 'CODE', 'LI', 'TIME'].includes(el.tagName))
      .filter(visible)
      .filter((el) => {
        if (el.closest('.calendar-week__scroll')) return false;
        if (el.closest('.incoming-page__attachment-text')) return false;
        // Month chips truncate their title with ellipsis on purpose; the chip keeps the full title in its aria-label.
        if (el.matches('.calendar-month__chip-title') && el.closest('.calendar-month__chip')?.getAttribute('aria-label')) return false;
        // Calendar event meta stays one line inside compact landscape blocks; the block carries the full text and opens the detail.
        if (el.matches('.calendar-event__meta')) return false;
        const rect = el.getBoundingClientRect();
        // A 1px sr-only label is hidden by design, not text clipped in view.
        if (rect.width <= 1 || rect.height <= 1) return false;
        const style = window.getComputedStyle(el);
        const hiddenX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
        return hiddenX && el.scrollWidth > el.clientWidth + 1 && el.textContent?.trim();
      })
      .map((el) => {
        const d = describe(el);
        return { ...d, clientW: el.clientWidth, scrollW: el.scrollWidth, textOverflow: getComputedStyle(el).textOverflow, whiteSpace: getComputedStyle(el).whiteSpace };
      });

    const fields = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea')))))
      .filter(visible)
      .map((el) => {
        const style = window.getComputedStyle(el);
        const control = el as HTMLInputElement;
        const label = control.labels?.[0]?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 70) || el.getAttribute('aria-label') || '';
        const isCheck = el.matches('input[type="checkbox"], input[type="radio"]');
        return {
          ...describe(el),
          label,
          border: isCheck || (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) >= 1),
          bg: style.backgroundColor,
        };
      });

    const unstyledButtons = targets
      .filter((el) => el.tagName === 'BUTTON')
      .filter((el) => {
        const s = window.getComputedStyle(el);
        if (el.classList.contains('contact-thread__summary')) return false;
        if (el.matches('.calendar-views__button, .calendar-week__day, .calendar-month__date, .calendar-month__chip, .calendar-month__more, .calendar-row, .calendar-marker, .today-period-board__task-row, .btn-text, .ins-nav-dismiss')) return false;
        if (el.closest('.calendar-day-rail')) return false;
        const hasBorder = (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) >= 1) || (s.borderRightStyle !== 'none' && parseFloat(s.borderRightWidth) >= 1) || (s.borderBottomStyle !== 'none' && parseFloat(s.borderBottomWidth) >= 1) || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) >= 1);
        return !hasBorder && s.backgroundColor === 'rgba(0, 0, 0, 0)';
      })
      .map(describe);

    const pressed = Array.from(new Set(all.flatMap((el) => Array.from(el.querySelectorAll<HTMLElement>('[aria-pressed], [aria-current], [data-on], [aria-expanded]')))))
      .filter(visible)
      .map((el) => {
        const s = window.getComputedStyle(el);
        return {
          ...describe(el),
          pressed: el.getAttribute('aria-pressed'),
          current: el.getAttribute('aria-current'),
          on: el.getAttribute('data-on'),
          expanded: el.getAttribute('aria-expanded'),
          border: s.borderTopStyle,
          bg: s.backgroundColor,
          color: s.color,
          shadow: s.boxShadow,
        };
      });

    const disabled = targets.filter((el) => (el as HTMLButtonElement).disabled).map((el) => {
      const s = window.getComputedStyle(el);
      return { ...describe(el), opacity: s.opacity, cursor: s.cursor, bg: s.backgroundColor, color: s.color };
    });

    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).filter(visible).map((el) => {
      const r = el.getBoundingClientRect();
      return { name: el.getAttribute('aria-label'), left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), iw: window.innerWidth, ih: window.innerHeight };
    });

    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      targetCount: targets.length,
      short,
      edgeTargets,
      clipped,
      fields,
      unlabeled: fields.filter((f) => !f.label),
      borderless: fields.filter((f) => !f.border),
      unstyledButtons,
      pressed,
      disabled,
      dialogs,
    };
  });
}

async function expectAuditRules(page: Page, label: string) {
  const report = await audit(page);
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.short, `${label} short targets`).toEqual([]);
  expect(report.edgeTargets, `${label} offscreen targets`).toEqual([]);
  expect(report.clipped, `${label} clipped text`).toEqual([]);
  expect(report.unlabeled, `${label} fields without labels`).toEqual([]);
  expect(report.borderless, `${label} fields without borders`).toEqual([]);
  expect(report.unstyledButtons, `${label} unstyled buttons`).toEqual([]);
  expect(
    report.dialogs.filter((d) => d.left < 0 || d.top < 0 || d.right > d.iw || d.bottom > d.ih),
    `${label} dialogs outside screen`
  ).toEqual([]);
  return report;
}

async function focusAudit(page: Page, label: string) {
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
    if (!document.body.hasAttribute('tabindex')) document.body.setAttribute('tabindex', '-1');
    document.body.focus();
  });
  const seen = new Set<string>();
  const failures: unknown[] = [];
  for (let i = 0; i < 26; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || !el.closest('#main-content, [role="dialog"]')) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const style = window.getComputedStyle(el);
      return {
        key: `${el.tagName}:${typeof el.className === 'string' ? el.className : ''}:${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30)}`,
        name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName,
        cls: typeof el.className === 'string' ? el.className : '',
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      };
    });
    if (!info) continue;
    if (seen.has(info.key)) break;
    seen.add(info.key);
    if (!info.focusVisible || (info.outlineStyle === 'none' && info.boxShadow === 'none')) failures.push(info);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(seen.size, `${label} keyboard focus reach`).toBeGreaterThan(0);
  expect(failures, `${label} focus indicator`).toEqual([]);
}

async function expectDisabledStyle(page: Page, selector: string) {
  const target = page.locator(selector).first();
  const read = () =>
    target.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { background: style.backgroundColor, color: style.color, opacity: style.opacity, cursor: style.cursor };
    });
  const before = await read();
  await target.evaluate((el) => { (el as HTMLInputElement).disabled = true; });
  const after = await read();
  await target.evaluate((el) => { (el as HTMLInputElement).disabled = false; });
  expect(after.cursor).toBe('not-allowed');
  expect(
    after.background !== before.background ||
      after.color !== before.color ||
      parseFloat(after.opacity) < parseFloat(before.opacity)
  ).toBe(true);
}

async function dangerColor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--danger)';
    document.body.appendChild(probe);
    const color = window.getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}

async function openQuickActions(page: Page) {
  await gotoSurface(page, '/app/calendar');
  await page.locator('h1', { hasText: 'Calendar' }).waitFor();
  // Managed teams load after idle; wait so the team action is offered.
  await page.waitForTimeout(1800);
  const meetingBlock = page.locator('button.calendar-event', { hasText: 'Quote review' }).first();
  await meetingBlock.scrollIntoViewIfNeeded();
  const box = await meetingBlock.boundingBox();
  if (!box) throw new Error('No meeting block for quick actions');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await page.locator('[data-testid="quick-actions-menu"]').waitFor({ timeout: 5000 });
}

async function auditFixedControls(page: Page, label: string) {
  const report = await page.evaluate(() => {
    const visible = (el: Element) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && parseFloat(style.opacity || '1') > 0 && rect.width > 0 && rect.height > 0;
    };
    const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-instrument-dock], .mobile-gear-slot, .surface-capture-fab'));
    const controls: Array<{ label: string; cls: string; w: number; h: number; left: number; top: number; right: number; bottom: number }> = [];
    for (const root of roots) {
      if (!visible(root)) continue;
      const items = root.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]')
        ? [root]
        : Array.from(root.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="button"], [role="tab"]'));
      for (const el of items) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        controls.push({
          label: el.getAttribute('aria-label') || el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 40) || el.tagName,
          cls: typeof el.className === 'string' ? el.className : '',
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
          left: Math.round(r.left * 10) / 10,
          top: Math.round(r.top * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          bottom: Math.round(r.bottom * 10) / 10,
        });
      }
    }
    const clippedLabels = Array.from(document.querySelectorAll<HTMLElement>('[data-instrument-dock] .ins-system-dock__label'))
      .filter(visible)
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent?.trim() ?? '');
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      controls,
      clippedLabels,
    };
  });
  expect(report.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(report.innerWidth + 1);
  expect(report.controls.length, `${label} fixed controls found`).toBeGreaterThan(0);
  const short = report.controls.filter((item) => item.w < 43.5 || item.h < 43.5);
  expect(short, `${label} short fixed controls`).toEqual([]);
  const offscreen = report.controls.filter((item) =>
    item.left < -0.5 || item.right > report.innerWidth + 0.5 || item.top < -0.5 || item.bottom > report.innerHeight + 0.5
  );
  expect(offscreen, `${label} offscreen fixed controls`).toEqual([]);
  expect(report.clippedLabels, `${label} clipped dock labels`).toEqual([]);
}

test('connections: saved state, leave prompt, Back and Done agree with the screen', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await installFixtures(page);
  mailboxMode = 'connected';
  driveMode = 'connected';
  await preparePage(page, 'light');
  const patches: Array<Record<string, unknown>> = [];
  let blockPendingSaves = false;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes('/api/integrations/email/mailbox')) {
      patches.push(request.postDataJSON() as Record<string, unknown>);
    }
  });
  await page.route('**/api/integrations/email/mailbox**', async (route) => {
    if (blockPendingSaves && route.request().method() === 'PATCH') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Save held for the leave check.' }) });
    }
    return route.fallback();
  });
  await gotoSurface(page, '/app/connections');
  await expect(page.locator('h1', { hasText: 'Connections' })).toBeVisible({ timeout: 20_000 });

  const alias = page.locator('#connections-mailbox-alias');
  const aliasStatus = page.locator('.incoming-page__sender-rules:has(#connections-mailbox-alias) .autosave-status');
  await expect(alias).toHaveValue('ashworth.jobs');
  await alias.fill('ashworth.jobs2');
  await expect(aliasStatus).toHaveText('Saved', { timeout: 5000 });
  await expect.poll(() => patches.some((body) => body.localPart === 'ashworth.jobs2')).toBe(true);
  await expect(alias).toHaveValue('ashworth.jobs2');
  await expectAuditRules(page, 'Connections saved state');

  async function clickWithDialog(action: () => Promise<void>, accept: boolean) {
    await action();
    const sheet = page.locator('.confirm-sheet');
    await sheet.waitFor({ timeout: 5000 });
    const message = (await sheet.locator('.confirm-sheet__message').textContent()) ?? '';
    if (accept) await sheet.locator('.confirm-sheet__confirm').click();
    else await sheet.locator('.confirm-sheet__cancel').click();
    return message;
  }

  // An unsaved change asks before Back leaves. Hold the background save so the
  // prompt stays deterministic while Cancel is checked. Cancel stays on screen.
  blockPendingSaves = true;
  await alias.fill('ashworth.jobs3');
  await expect(aliasStatus).toContainText('Save held', { timeout: 5000 });
  const cancelMessage = await clickWithDialog(
    () => page.getByRole('button', { name: 'Back', exact: true }).click(),
    false
  );
  expect(cancelMessage).toContain('Save before leaving');
  await expect(page).toHaveURL(/\/app\/connections$/);
  await expect(alias).toHaveValue('ashworth.jobs3');
  await expectAuditRules(page, 'Connections leave prompt cancel');

  // Accepting the prompt saves first, then leaves through Back.
  blockPendingSaves = false;
  const backMessage = await clickWithDialog(
    () => page.getByRole('button', { name: 'Back', exact: true }).click(),
    true
  );
  expect(backMessage).toContain('Save before leaving');
  await page.waitForURL((url) => url.pathname === '/app', { timeout: 10_000 });
  await expect.poll(() => patches.some((body) => body.localPart === 'ashworth.jobs3')).toBe(true);

  // Done exits to Today after the saved state is confirmed.
  await gotoSurface(page, '/app/connections');
  await expect(page.locator('h1', { hasText: 'Connections' })).toBeVisible({ timeout: 20_000 });
  await alias.fill('ashworth.jobs4');
  await expect(aliasStatus).toHaveText('Saved', { timeout: 5000 });
  await expect.poll(() => patches.some((body) => body.localPart === 'ashworth.jobs4')).toBe(true);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/app', { timeout: 10_000 });
});

for (const theme of ['light', 'dark'] as const) {
  test(`phone sweep: dock, gear, capture and landscape controls fit (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    await installFixtures(page);
    mailboxMode = 'connected';
    driveMode = 'connected';
    await preparePage(page, theme);

    for (const viewport of [
      { name: '360x640', width: 360, height: 640, landscape: false },
      { name: '844x390', width: 844, height: 390, landscape: true },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const path of ['/app', '/app/jobs', '/app/meetings', '/app/travel', '/app/calendar', '/app/connections']) {
        await gotoSurface(page, path);
        await page.locator('[data-instrument-dock]').waitFor({ timeout: 20_000 });
        await expectAuditRules(page, `${theme} ${viewport.name} ${path} fixed sweep`);
        await auditFixedControls(page, `${theme} ${viewport.name} ${path}`);
        const dock = page.locator('[data-instrument-dock]');
        await expect(dock.getByRole('tab')).toHaveCount(4);
        await expect(dock.getByRole('tab', { name: /^Meetings/ })).toBeVisible();
        if (viewport.landscape) {
          expect(await page.locator('.surface-capture-fab:visible').count()).toBe(0);
          await expect(page.locator('.experience-mobile-frame')).toHaveClass(/is-phone-landscape/);
        } else {
          await expect(page.locator('[aria-label="Settings and tools"]:visible')).toHaveCount(1);
        }
      }
    }

    // Rule 7: task row quick actions (swipe or long hold) also exist as visible
    // controls in the task sheet reached by a normal tap.
    await page.setViewportSize({ width: 360, height: 640 });
    await gotoSurface(page, '/app');
    await page.locator('.today-period-board__task-row').first().waitFor({ timeout: 20_000 });
    await page.locator('.today-period-board__task-row').first().click();
    await expect(page.getByRole('button', { name: /Mark as done|Stop timer/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Carry to another day' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test.describe(`calendar, connections, incoming, contact and claude rules (${theme})`, () => {
    test('every control passes at 360x800, 360x640 and 1440x900', async ({ page }) => {
      test.setTimeout(240_000);
      await installFixtures(page);
      await preparePage(page, theme);

      for (const size of [
        { width: 360, height: 800, label: '360x800' },
        { width: 360, height: 640, label: '360x640' },
        { width: 1440, height: 900, label: '1440x900' },
      ]) {
        await page.setViewportSize(size);
        const prefix = `${theme} ${size.label}`;
        const phone = size.width === 360 && size.height === 800;

        // Calendar day, week, month and detail.
        await gotoSurface(page, '/app/calendar');
        await page.locator('h1', { hasText: 'Calendar' }).waitFor();
        await expectAuditRules(page, `${prefix} calendar day`);
        if (phone) await focusAudit(page, `${prefix} calendar day`);
        await page.getByRole('button', { name: 'Week', exact: true }).click();
        await expectAuditRules(page, `${prefix} calendar week`);
        await page.getByRole('button', { name: 'Month', exact: true }).click();
        await expectAuditRules(page, `${prefix} calendar month`);
        await page.getByRole('button', { name: 'Day', exact: true }).click();
        await page.locator('button.calendar-row', { hasText: 'Supplier call' }).first().click();
        await expectAuditRules(page, `${prefix} calendar detail`);
        await page.getByRole('button', { name: 'Close details' }).click();

        // Incoming.
        await gotoSurface(page, '/app/incoming');
        await page.locator('h1', { hasText: 'Incoming' }).waitFor();
        await expectAuditRules(page, `${prefix} incoming`);
        if (phone) await focusAudit(page, `${prefix} incoming`);

        // Connections empty and connected.
        mailboxMode = 'empty';
        driveMode = 'empty';
        await gotoSurface(page, '/app/connections');
        await page.locator('h1', { hasText: 'Connections' }).waitFor();
        await expectAuditRules(page, `${prefix} connections empty`);
        mailboxMode = 'connected';
        driveMode = 'connected';
        await gotoSurface(page, '/app/connections');
        await page.locator('h1', { hasText: 'Connections' }).waitFor();
        await expectAuditRules(page, `${prefix} connections connected`);
        if (phone) await focusAudit(page, `${prefix} connections connected`);

        // Contact and open thread.
        await gotoSurface(page, '/app/contact');
        await page.locator('h1', { hasText: 'Tell us what happened' }).waitFor();
        await expectAuditRules(page, `${prefix} contact`);
        if (phone) await focusAudit(page, `${prefix} contact`);
        await page.locator('.contact-thread__summary').first().click();
        await expectAuditRules(page, `${prefix} contact thread open`);

        // Claude settings.
        claudeMode = 'keys';
        await gotoSurface(page, '/app/integrations/claude');
        await page.locator('h1', { hasText: 'Claude works in Dokkit' }).waitFor();
        await expectAuditRules(page, `${prefix} claude settings`);
        if (phone) await focusAudit(page, `${prefix} claude settings`);

        // Claude review.
        proposalMode = 'review';
        await gotoSurface(page, '/app/integrations/claude/review/p1');
        await page.locator('h1', { hasText: 'Review work proposed' }).waitFor();
        await expectAuditRules(page, `${prefix} claude review`);
        if (phone) await focusAudit(page, `${prefix} claude review`);
        proposalMode = 'blocked';
        await gotoSurface(page, '/app/integrations/claude/review/p1');
        await expectAuditRules(page, `${prefix} claude review blocked`);
      }
    });

    test('phone states, popups, focus and confirmations pass', async ({ page }) => {
      test.setTimeout(240_000);
      await installFixtures(page);
      await preparePage(page, theme);
      await page.setViewportSize({ width: 360, height: 800 });
      const prefix = `${theme} phone states`;

      // Calendar layers hidden and solo.
      await gotoSurface(page, '/app/calendar');
      await page.locator('h1', { hasText: 'Calendar' }).waitFor();
      await page.locator('button.calendar-layer', { hasText: 'Tasks' }).click();
      await expectAuditRules(page, `${prefix} calendar layer hidden`);
      await page.locator('button.calendar-layers__action', { hasText: 'Solo one layer' }).click();
      await expectAuditRules(page, `${prefix} calendar layer solo`);
      await page.locator('button.calendar-layers__action', { hasText: 'Show all layers' }).click();

      // Calendar move notice.
      const meetingBlock = page.locator('button.calendar-event', { hasText: 'Quote review' }).first();
      await meetingBlock.focus();
      await page.keyboard.down('Alt');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.up('Alt');
      await page.locator('.calendar-move').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} calendar move notice`);
      const undo = page.locator('.calendar-move__button', { hasText: 'Undo' });
      if (await undo.count()) await undo.click();

      // Calendar quick actions and team action sheet.
      await openQuickActions(page);
      await expectAuditRules(page, `${prefix} quick actions`);
      await page.locator('[data-testid="quick-action-team"]').click();
      await page.locator('[data-testid="team-action-sheet"]').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} team actions`);
      await page.getByRole('button', { name: 'Close team actions' }).click();

      // Calendar capture sheet.
      await gotoSurface(page, '/app/calendar');
      await page.locator('h1', { hasText: 'Calendar' }).waitFor();
      await page.getByRole('button', { name: 'Capture' }).first().click();
      await page.locator('[role="dialog"]').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} capture sheet`);
      await page.keyboard.press('Escape');

      // Calendar partial states: a failed layer keeps the rest and names the gap.
      failTable = 'calendar_events';
      await gotoSurface(page, '/app/calendar');
      await page.locator('.calendar-clash').waitFor({ timeout: 5000 });
      await expect(page.locator('.calendar-clash')).toContainText('External did not load');
      await expectAuditRules(page, `${prefix} calendar partial external`);
      failTable = 'tasks';
      await gotoSurface(page, '/app/calendar');
      await page.locator('.calendar-clash').waitFor({ timeout: 5000 });
      await expect(page.locator('.calendar-clash')).toContainText('Tasks did not load');
      await expectAuditRules(page, `${prefix} calendar partial tasks`);
      failTable = '';

      // Incoming empty and error.
      incomingMode = 'empty';
      await gotoSurface(page, '/app/incoming');
      await expectAuditRules(page, `${prefix} incoming empty`);
      incomingMode = 'error';
      await gotoSurface(page, '/app/incoming');
      await page.locator('.incoming-page__error').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} incoming error`);
      incomingMode = 'data';

      // Connections error and disabled styles.
      mailboxMode = 'error';
      driveMode = 'error';
      await gotoSurface(page, '/app/connections');
      await page.locator('.incoming-page__error').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} connections error`);
      mailboxMode = 'connected';
      driveMode = 'connected';
      await gotoSurface(page, '/app/connections');
      await page.locator('h1', { hasText: 'Connections' }).waitFor();
      const danger = await dangerColor(page);
      const panels = page.locator('.connections-page .settings-panel');
      expect(await panels.count()).toBeGreaterThan(0);
      const panelStyle = await panels.first().evaluate((el) => ({
        border: getComputedStyle(el).borderTopStyle,
        bg: getComputedStyle(el).backgroundColor,
      }));
      expect(panelStyle.border).not.toBe('none');
      expect(panelStyle.bg).not.toBe('rgba(0, 0, 0, 0)');
      const rotate = page.getByRole('button', { name: 'Rotate address' });
      expect(await rotate.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      const remove = page.locator('.connections-page .drive-tree-node__row .btn-danger').first();
      expect(await remove.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      expect(await page.getByRole('button', { name: 'Disconnect' }).evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await remove.click();
      const confirmSheet = page.locator('.confirm-sheet');
      await expect(confirmSheet).toBeVisible();
      const confirmText = (await confirmSheet.locator('.confirm-sheet__message').textContent()) ?? '';
      await confirmSheet.locator('.confirm-sheet__cancel').click();
      expect(confirmText).toContain('Remove');
      expect(await page.locator('.connections-page .drive-tree-node__row input').count()).toBeGreaterThan(0);
      await expectDisabledStyle(page, '.connections-page .drive-tree-node__row button');

      // Contact error, sent, labels, toggle and anonymous state.
      await gotoSurface(page, '/app/contact');
      await page.locator('h1', { hasText: 'Tell us what happened' }).waitFor();
      await expect(page.locator('.contact-thread__summary').first()).toContainText('Open');
      await page.locator('.contact-thread__summary').first().click();
      await expect(page.locator('.contact-thread__summary').first()).toContainText('Hide');
      await expect(page.locator('.contact-reply-field textarea')).toBeVisible();
      expect(await page.locator('.contact-hero__read a').first().evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline');
      await page.locator('textarea').first().fill('The calendar moved my meeting to the wrong day.');
      contactMode = 'error';
      await page.getByRole('button', { name: 'Send message' }).click();
      await page.locator('.contact-error').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} contact error`);
      contactMode = 'ok';
      await page.getByRole('button', { name: 'Send message' }).click();
      await page.locator('.contact-sent').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} contact sent`);

      const anon = await page.context().newPage();
      await installFixtures(anon);
      await preparePage(anon, theme);
      await anon.addInitScript(({ key }) => {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
      }, { key: AUTH_STORAGE_KEY });
      await anon.setViewportSize({ width: 360, height: 800 });
      await gotoSurface(anon, '/app/contact');
      await anon.locator('h1', { hasText: 'Tell us what happened' }).waitFor();
      await expectAuditRules(anon, `${prefix} contact anonymous`);
      expect(await anon.locator('.contact-signin__link').evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline');
      await expectDisabledStyle(anon, '.contact-field input');
      await anon.locator('.contact-anon input').check();
      await expectAuditRules(anon, `${prefix} contact anonymous checked`);
      await anon.close();

      // Claude settings empty, error, token and revoke confirmation.
      claudeMode = 'empty';
      await gotoSurface(page, '/app/integrations/claude');
      await page.locator('h1', { hasText: 'Claude works in Dokkit' }).waitFor();
      await expectAuditRules(page, `${prefix} claude settings empty`);
      claudeMode = 'error';
      await gotoSurface(page, '/app/integrations/claude');
      await page.locator('.claude-settings-page__error').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} claude settings error`);
      claudeMode = 'keys';
      await gotoSurface(page, '/app/integrations/claude');
      await page.locator('h1', { hasText: 'Claude works in Dokkit' }).waitFor();
      const revoke = page.getByRole('button', { name: 'Revoke', exact: true }).first();
      expect(await revoke.evaluate((el) => getComputedStyle(el).color)).toBe(danger);
      await revoke.click();
      await expect(page.getByRole('button', { name: 'Confirm revoke' })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Revoke', exact: true }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Create Claude key' }).click();
      await page.locator('.claude-settings-page__token').waitFor({ timeout: 5000 });
      await expectAuditRules(page, `${prefix} claude settings token`);

      // Claude review approved, committed, expired, missing and blocked disabled style.
      proposalMode = 'review';
      await gotoSurface(page, '/app/integrations/claude/review/p1');
      await page.locator('h1', { hasText: 'Review work proposed' }).waitFor();
      await expectDisabledStyle(page, '.claude-review-page__approve');
      proposalMode = 'blocked';
      await gotoSurface(page, '/app/integrations/claude/review/p1');
      await page.locator('h1', { hasText: 'Review work proposed' }).waitFor();
      const blockedStyle = await page.locator('.claude-review-page__approve').evaluate((el) => {
        const style = getComputedStyle(el);
        return { cursor: style.cursor, opacity: parseFloat(style.opacity), disabled: (el as HTMLButtonElement).disabled };
      });
      expect(blockedStyle.disabled).toBe(true);
      expect(blockedStyle.cursor).toBe('not-allowed');
      expect(blockedStyle.opacity).toBeLessThan(1);
      for (const mode of ['approved', 'committed', 'expired', 'missing'] as const) {
        proposalMode = mode;
        await gotoSurface(page, '/app/integrations/claude/review/p1');
        if (mode !== 'missing') await page.locator('h1', { hasText: 'Review work proposed' }).waitFor();
        else await page.locator('h1', { hasText: 'Proposal unavailable' }).waitFor();
        await expectAuditRules(page, `${prefix} claude review ${mode}`);
      }
      proposalMode = 'review';

      // Legacy feedback redirect.
      await page.goto('/app/feedback');
      await page.waitForURL('**/app/contact', { timeout: 5000 });
      await expectAuditRules(page, `${prefix} feedback redirect`);
    });
  });

  test(`calendar, connections and incoming visual baselines (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    await installFixtures(page);
    await preparePage(page, theme);
    for (const viewport of [
      { name: '360', width: 360, height: 800 },
      { name: '1440', width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      await gotoSurface(page, '/app/calendar');
      await page.locator('h1', { hasText: 'Calendar' }).waitFor();
      await settle(page);
      await expect(page).toHaveScreenshot(`calendar-day-${theme}-${viewport.name}.png`);

      await page.locator('button.calendar-row', { hasText: 'Supplier call' }).first().click();
      await page.locator('[role="dialog"]').waitFor();
      await settle(page);
      await expect(page).toHaveScreenshot(`calendar-detail-${theme}-${viewport.name}.png`);
      await page.getByRole('button', { name: 'Close details' }).click();

      await gotoSurface(page, '/app/incoming');
      await page.locator('h1', { hasText: 'Incoming' }).waitFor();
      await expect(page.locator('body')).toContainText('Thursday tile delivery and the Elm leak');
      await settle(page);
      await expect(page).toHaveScreenshot(`incoming-${theme}-${viewport.name}.png`);

      mailboxMode = 'connected';
      driveMode = 'connected';
      await gotoSurface(page, '/app/connections');
      await page.locator('h1', { hasText: 'Connections' }).waitFor();
      await page.locator('.connections-page .settings-panel').first().scrollIntoViewIfNeeded();
      await settle(page);
      await expect(page).toHaveScreenshot(`connections-${theme}-${viewport.name}.png`);

      await gotoSurface(page, '/app/contact');
      await page.locator('h1', { hasText: 'Tell us what happened' }).waitFor();
      await page.locator('.contact-thread__summary').first().click();
      await page.locator('.contact-thread__body').first().waitFor();
      await page.locator('.contact-thread').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await expect(page).toHaveScreenshot(`contact-thread-${theme}-${viewport.name}.png`);

      claudeMode = 'keys';
      await gotoSurface(page, '/app/integrations/claude');
      await page.locator('h1', { hasText: 'Claude works in Dokkit' }).waitFor();
      await expect(page).toHaveScreenshot(`claude-settings-${theme}-${viewport.name}.png`);

      proposalMode = 'blocked';
      await gotoSurface(page, '/app/integrations/claude/review/p1');
      await page.locator('h1', { hasText: 'Review work proposed' }).waitFor();
      await expect(page).toHaveScreenshot(`claude-review-${theme}-${viewport.name}.png`);
      proposalMode = 'review';
    }
  });
}
