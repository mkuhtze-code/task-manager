import type { Page } from '@playwright/test';
import { pinFonts } from './fonts';
import { REST_FIXTURES } from '../fixtures/data';
import { SUBSCRIPTION_ROW, SUBSCRIPTION_SELECT } from './app';

/**
 * Gate 2 slice backend.
 *
 * The visual suite answers reads from a fixed table and echoes writes. The
 * seven-step slice needs the next read to see what the previous write saved,
 * and it needs one controlled write failure. So this stub keeps an in-memory
 * table per Supabase table, persists inserts, and rejects a duplicate primary
 * key the way Postgres does.
 */

type Row = Record<string, unknown>;

const TASK_DEFAULTS: Row = {
  status: 'pending',
  logged_mins: 0,
  due_today: true,
  actual_mins: null,
  completed_at: null,
  created_at: '2026-03-02T09:00:00.000Z',
};

const DEFAULTS: Record<string, Row> = {
  tasks: TASK_DEFAULTS,
};

/** `/api/*` answers from the visual fixtures; gate 2 reads the same shell. */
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

const API_BODIES: Array<{ match: RegExp; body: unknown }> = [
  { match: /\/api\/account\/initialize$/, body: { ok: true } },
  { match: /\/api\/transitions\/day$/, body: { assessment: QUIET_ASSESSMENT } },
  { match: /\/api\/billing\/invoices$/, body: { invoices: [] } },
  { match: /\/api\/incoming\/proposals$/, body: { proposals: [], count: 0, informationalEmails: [] } },
  {
    match: /\/api\/billing\/summary$/,
    body: {
      email: 'gate2@dokkit.test',
      tier: 'premium',
      planName: 'Dokkit Plan',
      planSummary: 'Jobs, Meetings, Travel and Calendar.',
      isPro: true,
      billingStatus: 'active',
      subscriptionStatus: 'active',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: '2027-03-02T00:00:00.000Z',
      priceId: 'price_gate2',
      priceDisplay: '£6.00',
      interval: 'month',
      currency: 'gbp',
    },
  },
];

export type Gate2Backend = {
  /** Current rows for a table, after every accepted write. */
  rows: (table: string) => Row[];
  /** Rows accepted by an insert, in order. Rejected writes are not listed. */
  inserts: (table: string) => Row[];
  /** Fail the next insert into `table` with a business error, not a network error. */
  failNextInsert: (table: string, message?: string) => void;
};

function cloneFixtures(): Record<string, Row[]> {
  const copy: Record<string, Row[]> = {};
  for (const [table, rows] of Object.entries(REST_FIXTURES)) {
    copy[table] = (rows as Row[]).map((row) => ({ ...row }));
  }
  return copy;
}

function eqParam(url: URL, column: string): string | null {
  const value = url.searchParams.get(column);
  if (!value?.startsWith('eq.')) return null;
  return value.slice(3);
}

function unquote(value: string): string {
  return value.replace(/^"|"$/g, '');
}

/** PostgREST filters used by the pages. A stub that ignores them returns the
 *  wrong row for `.eq('id', …).single()`, which made Job detail load the first
 *  job instead of the requested one. */
function matchesQuery(url: URL, row: Row): boolean {
  for (const [column, raw] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset'].includes(column)) continue;
    if (raw.startsWith('eq.')) {
      if (String(row[column]) !== raw.slice(3)) return false;
    } else if (raw.startsWith('neq.')) {
      if (String(row[column]) === raw.slice(4)) return false;
    } else if (raw.startsWith('in.(')) {
      const values = raw.slice(4, -1).split(',').map(unquote);
      if (!values.includes(String(row[column]))) return false;
    } else if (raw.startsWith('is.')) {
      const expected = raw.slice(3);
      if (expected === 'null' ? row[column] != null : String(row[column]) !== expected) return false;
    } else if (raw === 'not.is.null') {
      if (row[column] == null) return false;
    } else if (raw.startsWith('gte.')) {
      if (String(row[column] ?? '') < raw.slice(4)) return false;
    } else if (raw.startsWith('lte.')) {
      if (String(row[column] ?? '') > raw.slice(4)) return false;
    }
  }
  return true;
}

export async function installGate2Backend(page: Page): Promise<Gate2Backend> {
  await pinFonts(page);
  const db = cloneFixtures();
  const accepted: Record<string, Row[]> = {};
  const failures = new Map<string, string>();
  let generatedId = 0;

  const tableRows = (table: string): Row[] => {
    if (!db[table]) db[table] = [];
    return db[table];
  };

  const record = (table: string, rows: Row[]) => {
    if (!accepted[table]) accepted[table] = [];
    accepted[table].push(...rows);
  };

  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const table = url.pathname.split('/rest/v1/')[1]?.split('/')[0] ?? '';
    const rows = tableRows(table);
    const wantsObject = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const prefer = request.headers()['prefer'] ?? '';

    const respond = (status: number, body: unknown, contentRange?: string) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'content-range': contentRange ?? `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range',
        },
        body: JSON.stringify(body),
      });

    if (method === 'GET' || method === 'HEAD') {
      const selected =
        table === 'user_settings' && SUBSCRIPTION_SELECT.test(url.searchParams.get('select') ?? '')
          ? [SUBSCRIPTION_ROW]
          : rows.filter((row) => matchesQuery(url, row));
      const payload = wantsObject ? selected[0] ?? null : selected;
      await respond(200, method === 'HEAD' ? '' : payload, `0-${Math.max(selected.length - 1, 0)}/${selected.length}`);
      return;
    }

    if (method === 'POST') {
      const sent = request.postDataJSON?.();
      const incoming = Array.isArray(sent) ? sent : sent ? [sent] : [];
      const failure = failures.get(table);
      if (failure) {
        failures.delete(table);
        await respond(400, { code: 'XX000', message: failure, details: null, hint: null });
        return;
      }

      const written: Row[] = [];
      for (const value of incoming) {
        const row: Row = { ...(DEFAULTS[table] ?? {}), ...(value as Row) };
        if (!row.id) row.id = `gate2-${table}-${++generatedId}`;
        const existingIndex = rows.findIndex((item) => item.id === row.id);
        if (existingIndex >= 0) {
          // Postgres primary-key conflict. Today's capture path relies on this
          // code to confirm an idempotent retry instead of writing twice.
          await respond(409, {
            code: '23505',
            message: 'duplicate key value violates unique constraint',
            details: `Key (id)=(${String(row.id)}) already exists.`,
            hint: null,
          });
          return;
        }
        rows.push(row);
        written.push(row);
      }
      record(table, written);
      await respond(201, wantsObject ? written[0] ?? null : written);
      return;
    }

    if (method === 'PATCH') {
      const id = eqParam(url, 'id');
      const patch = (request.postDataJSON?.() ?? {}) as Row;
      const updated: Row[] = [];
      for (const row of rows) {
        if (id && row.id !== id) continue;
        Object.assign(row, patch);
        updated.push(row);
      }
      const withBody = prefer.includes('return=representation');
      await respond(200, withBody ? updated : [], `0-${Math.max(updated.length - 1, 0)}/${updated.length}`);
      return;
    }

    if (method === 'DELETE') {
      const id = eqParam(url, 'id');
      if (id) {
        const index = rows.findIndex((row) => row.id === id);
        if (index >= 0) rows.splice(index, 1);
      }
      await respond(204, []);
      return;
    }

    await respond(200, rows);
  });

  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(
        url.pathname.endsWith('/user')
          ? { id: '00000000-0000-4000-8000-000000000001', email: 'gate2@dokkit.test', aud: 'authenticated' }
          : {
              access_token: 'gate2-access-token',
              token_type: 'bearer',
              expires_in: 3600,
              refresh_token: 'gate2-refresh-token',
            },
      ),
    });
  });

  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const hit = API_BODIES.find((fixture) => fixture.match.test(path));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(hit?.body ?? {}),
    });
  });

  return {
    rows: (table) => (db[table] ?? []).map((row) => ({ ...row })),
    inserts: (table) => (accepted[table] ?? []).map((row) => ({ ...row })),
    failNextInsert: (table, message = 'The save was blocked for this test.') => {
      failures.set(table, message);
    },
  };
}
