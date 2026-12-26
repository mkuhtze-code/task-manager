import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { pinFonts } from './fonts';
import { buildWaitingOn, type WaitingRecord } from '../../../lib/intelligence/waitingOn';
import { deriveEventTravel, type EventTravelInputEvent } from '../../../lib/mobility/eventTravel';

/**
 * Stateful in-memory backend for cross-surface intelligence tests.
 *
 * The visual suite's default stub answers reads from a fixed table and echoes
 * writes. Cross-surface tests need the next read on another surface to see
 * what the previous write saved, so this stub keeps real per-table rows,
 * persists inserts, updates and deletes, and answers the app's own API routes
 * (meetings, waits, event travel, teams) against the same rows.
 *
 * It is a test service layer, not a replacement for product logic: the data
 * shapes mirror the real route contracts, and waiting/event-travel reads use
 * the app's own pure builders so the tests exercise the real projections.
 */

type Row = Record<string, any>;

export const ICC_USER_ID = '00000000-0000-4000-8000-000000000001';
export const ICC_TEAMMATE_ID = '44444444-4444-4444-8444-444444444444';

export type StatefulBackend = {
  db: Record<string, Row[]>;
  rows: (table: string) => Row[];
  userId: string;
  apiCalls: Array<{ method: string; path: string; body: unknown }>;
};

export type StatefulBackendOptions = {
  userId?: string;
  db?: Record<string, Row[]>;
  /** Labels and coords used by the stubbed event-travel route. */
  base?: {
    work: { label: string; lat: number; lng: number };
    home: { label: string; lat: number; lng: number };
  };
  /** Deterministic drive minutes for the stub route. */
  driveMins?: { outbound: number; return: number };
  /** Extra API responses by path suffix. */
  api?: Array<{ match: RegExp; body: unknown }>;
};

const TASK_DEFAULTS: Row = {
  status: 'pending',
  source: 'came_up',
  estimate_mins: 0,
  logged_mins: 0,
  started_at: null,
  due_today: false,
  order_index: 0,
  created_at: '2026-03-01T20:00:00.000Z',
  actual_mins: null,
  completed_at: null,
  near_notified: null,
  over_notified: null,
  last_overdue_ping_at: null,
  requires_visit: null,
  drive_mins_to_next: 0,
  route_polyline: null,
  original_input: null,
  time_role: null,
  trigger_condition: null,
  depends_on_task_id: null,
  team_offer_id: null,
  team_offer_acknowledged_at: null,
  location_text: null,
  lat: null,
  lng: null,
  job_id: null,
  info: '',
  intended_time: null,
  surface_date: null,
  due_date: null,
};

const MEETING_DEFAULTS: Row = {
  status: 'scheduled',
  kind: 'meeting',
  duration_mins: 30,
  start_time: null,
  planned_date: null,
  source: 'manual',
  job_id: null,
  trip_id: null,
  location_text: null,
  lat: null,
  lng: null,
  notes: null,
  details: {},
  created_at: '2026-03-01T20:00:00.000Z',
  updated_at: '2026-03-01T20:00:00.000Z',
};

const DEFAULTS: Record<string, Row> = {
  tasks: TASK_DEFAULTS,
  meetings: MEETING_DEFAULTS,
  trips: { intent: 'work', time_zone: 'Pacific/Auckland', created_at: '2026-03-01T20:00:00.000Z' },
  trip_days: { day_start: '07:30', day_end: '17:00' },
  activities: { status: 'pending', activity_type: 'stop', time_type: 'fixed', order_index: 0 },
  calendar_events: { all_day: false, status: 'confirmed', provider: 'microsoft' },
  user_settings: {
    work_start: '08:00',
    work_end: '16:00',
    work_days: [1, 2, 3, 4, 5],
    timezone: 'Pacific/Auckland',
    sort_mode: 'capacity_first',
    // Keep the REST entitlement row in step with the premium billing summary
    // stub below, so Pro surfaces stay open under the billing gate.
    account_tier: 'premium',
    billing_status: 'active',
  },
};

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function splitTopLevel(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let current = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '"') quote = !quote;
    if (!quote) {
      if (ch === '(') depth += 1;
      if (ch === ')') depth -= 1;
      if (ch === ',' && depth === 0) {
        out.push(current);
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.length) out.push(current);
  return out;
}

function unquote(value: string): string {
  return value.replace(/^"|"$/g, '');
}

function cellValue(value: unknown): string {
  if (value == null) return 'null';
  if (typeof value === 'boolean') return String(value);
  return String(value);
}

function compare(cell: unknown, value: string): number {
  if (typeof cell === 'number') {
    const num = Number(value);
    return Number.isFinite(num) ? cell - num : 0;
  }
  return cellValue(cell).localeCompare(value);
}

function matchesCondition(row: Row, expr: string): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('and(') && trimmed.endsWith(')')) {
    return splitTopLevel(trimmed.slice(4, -1)).every((part) => matchesCondition(row, part));
  }
  if (trimmed.startsWith('or(') && trimmed.endsWith(')')) {
    return splitTopLevel(trimmed.slice(3, -1)).some((part) => matchesCondition(row, part));
  }
  if (trimmed.startsWith('not.and(') || trimmed.startsWith('not.or(')) {
    return !matchesCondition(row, trimmed.slice(4));
  }
  const firstDot = trimmed.indexOf('.');
  if (firstDot < 0) return true;
  const column = trimmed.slice(0, firstDot);
  const rest = trimmed.slice(firstDot + 1);
  const secondDot = rest.indexOf('.');
  const op = secondDot < 0 ? rest : rest.slice(0, secondDot);
  const value = secondDot < 0 ? '' : rest.slice(secondDot + 1);
  const cell = row[column];
  if (op === 'eq') return cellValue(cell) === unquote(value);
  if (op === 'neq') return cellValue(cell) !== unquote(value);
  if (op === 'gt') return compare(cell, value) > 0;
  if (op === 'gte') return compare(cell, value) >= 0;
  if (op === 'lt') return compare(cell, value) < 0;
  if (op === 'lte') return compare(cell, value) <= 0;
  if (op === 'is') {
    if (value === 'null') return cell == null;
    return String(cell) === value;
  }
  if (op === 'not') {
    return !matchesCondition(row, `${column}.${rest.slice(4)}`);
  }
  if (op === 'in' && value.startsWith('(') && value.endsWith(')')) {
    const values = splitTopLevel(value.slice(1, -1)).map((item) => unquote(item.trim()));
    return values.includes(cellValue(cell));
  }
  if (op === 'ilike' || op === 'like') {
    const pattern = unquote(value).replace(/%/g, '').toLowerCase();
    return cellValue(cell).toLowerCase().includes(pattern);
  }
  return true;
}

function parseFilterParam(raw: string): string {
  const value = raw.startsWith('(') && raw.endsWith(')') ? raw.slice(1, -1) : raw;
  return `or(${value})`;
}

function matchesQuery(url: URL, row: Row): boolean {
  for (const [column, raw] of url.searchParams) {
    if (RESERVED.has(column)) continue;
    if (column === 'or' || column === 'and') {
      const group = parseFilterParam(raw);
      const body = group.slice(group.indexOf('(') + 1, -1);
      const parts = splitTopLevel(body);
      const ok = column === 'or'
        ? parts.some((part) => matchesCondition(row, part))
        : parts.every((part) => matchesCondition(row, part));
      if (!ok) return false;
      continue;
    }
    if (raw.startsWith('not.')) {
      if (matchesCondition(row, `${column}.${raw.slice(4)}`)) return false;
      continue;
    }
    if (!matchesCondition(row, `${column}.${raw}`)) return false;
  }
  return true;
}

function sortRows(url: URL, rows: Row[]): Row[] {
  const order = url.searchParams.get('order');
  if (!order) return rows;
  const clauses = order.split(',').map((clause) => {
    const [column, ...rest] = clause.split('.');
    return { column, desc: rest.includes('desc') };
  });
  return [...rows].sort((a, b) => {
    for (const clause of clauses) {
      const av = a[clause.column];
      const bv = b[clause.column];
      if (av == null && bv == null) continue;
      if (av == null) return clause.desc ? 1 : -1;
      if (bv == null) return clause.desc ? -1 : 1;
      const diff = compare(av, String(bv));
      if (diff !== 0) return clause.desc ? -diff : diff;
    }
    return 0;
  });
}

function aucklandToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Auckland',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function recordFromRow(row: Row): WaitingRecord {
  const closedAt = typeof row.closed_at === 'string' ? row.closed_at : null;
  const resolvedAt = typeof row.resolved_at === 'string' ? row.resolved_at : null;
  return {
    id: String(row.id),
    title: typeof row.title === 'string' ? row.title : 'Wait',
    kind: ['quote', 'email', 'team_task', 'meeting_ask'].includes(row.kind) ? row.kind : 'other',
    waitingOn: typeof row.waiting_on === 'string' ? row.waiting_on : 'someone',
    sinceDate: typeof row.since_date === 'string' ? row.since_date.slice(0, 10) : null,
    followUpOn: typeof row.follow_up_on === 'string' ? row.follow_up_on.slice(0, 10) : null,
    followUpDefault: ['task', 'email', 'message'].includes(row.follow_up_default) ? row.follow_up_default : null,
    note: typeof row.note === 'string' ? row.note : null,
    sourceType: row.source_type ?? null,
    sourceId: row.source_id ?? null,
    followUpTaskId: row.follow_up_task_id ?? null,
    resolvedAt,
    createdAt: typeof row.created_at === 'string' ? row.created_at : '2026-03-01T20:00:00.000Z',
    closedAt,
    closedReason: row.closed_reason ?? null,
    closedEvidence: row.closed_evidence ?? null,
    outcome: row.outcome === 'accepted' || row.outcome === 'declined' ? row.outcome : null,
    outcomeAt: row.outcome_at ?? null,
    askWindowSeenAt: row.ask_window_seen_at ?? null,
    askWindowConfirmedAt: row.ask_window_confirmed_at ?? null,
  };
}

export async function installStatefulBackend(
  page: Page,
  initial: Record<string, Row[]>,
  options: StatefulBackendOptions = {},
): Promise<StatefulBackend> {
  await pinFonts(page);
  const userId = options.userId ?? ICC_USER_ID;
  const db: Record<string, Row[]> = options.db ?? {};
  if (!options.db) {
    for (const [table, rows] of Object.entries(initial)) {
      const defaults = DEFAULTS[table];
      db[table] = rows.map((row) => (defaults ? { ...defaults, ...row } : { ...row }));
    }
  }
  const apiCalls: StatefulBackend['apiCalls'] = [];
  const base = options.base ?? {
    work: { label: 'Office', lat: -36.8485, lng: 174.7633 },
    home: { label: 'Home', lat: -36.7913, lng: 174.7756 },
  };
  const driveMins = options.driveMins ?? { outbound: 20, return: 18 };

  const tableRows = (table: string): Row[] => {
    if (!db[table]) db[table] = [];
    return db[table];
  };

  const respond = async (
    route: any,
    rows: Row[],
    status: number,
    body: unknown,
  ) => {
    await route.fulfill({
      status,
      contentType: 'application/json',
      headers: {
        'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
      },
      body: body === undefined ? '' : JSON.stringify(body),
    });
  };

  /* ------------------------- Supabase REST ------------------------- */
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const table = url.pathname.split('/rest/v1/')[1]?.split('/')[0] ?? '';
    const rows = tableRows(table);
    const wantsObject = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const prefer = request.headers()['prefer'] ?? '';

    if (method === 'GET' || method === 'HEAD') {
      let selected = rows.filter((row) => matchesQuery(url, row));
      // Tasks are owner-only under RLS; emulate it so a task pushed to a teammate
      // does not come back to the sender on the next fetch.
      if (table === 'tasks') selected = selected.filter((row) => row.user_id === userId);
      selected = sortRows(url, selected);
      const limit = Number(url.searchParams.get('limit') ?? '');
      if (Number.isFinite(limit) && limit > 0) selected = selected.slice(0, limit);
      const offset = Number(url.searchParams.get('offset') ?? '');
      if (Number.isFinite(offset) && offset > 0) selected = selected.slice(offset);
      const payload = wantsObject ? selected[0] ?? null : selected;
      await respond(route, selected, 200, method === 'HEAD' ? '' : payload);
      return;
    }

    if (method === 'POST') {
      const sent = request.postDataJSON?.();
      const incoming = Array.isArray(sent) ? sent : sent ? [sent] : [];
      const upsert = prefer.includes('resolution=merge-duplicates');
      const written: Row[] = [];
      for (const value of incoming) {
        const row: Row = { ...(DEFAULTS[table] ?? {}), ...(value as Row) };
        if (!row.id) row.id = randomUUID();
        if (row.user_id == null && table !== 'team_members') row.user_id = userId;
        const existingIndex = rows.findIndex((item) => item.id === row.id);
        if (existingIndex >= 0 && !upsert) {
          await respond(route, [], 409, {
            code: '23505',
            message: 'duplicate key value violates unique constraint',
            details: `Key (id)=(${String(row.id)}) already exists.`,
            hint: null,
          });
          return;
        }
        if (existingIndex >= 0) {
          rows[existingIndex] = { ...rows[existingIndex], ...row };
          written.push(rows[existingIndex]);
        } else {
          rows.push(row);
          written.push(row);
        }
      }
      await respond(route, written, 201, wantsObject ? written[0] ?? null : written);
      return;
    }

    if (method === 'PATCH') {
      const patch = (request.postDataJSON?.() ?? {}) as Row;
      const updated: Row[] = [];
      for (const row of rows) {
        if (!matchesQuery(url, row)) continue;
        if (table === 'tasks' && row.user_id !== userId) continue;
        Object.assign(row, patch);
        updated.push(row);
      }
      const withBody = prefer.includes('return=representation') || wantsObject;
      const payload = wantsObject ? updated[0] ?? null : withBody ? updated : [];
      await respond(route, updated, 200, payload);
      return;
    }

    if (method === 'DELETE') {
      const remaining: Row[] = [];
      const removed: Row[] = [];
      for (const row of rows) {
        if (matchesQuery(url, row)) removed.push(row);
        else remaining.push(row);
      }
      db[table] = remaining;
      await respond(route, [], 204, undefined);
      return;
    }

    await respond(route, rows, 200, rows);
  });

  /* ------------------------------ Auth ------------------------------ */
  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(
        url.pathname.endsWith('/user')
          ? { id: userId, email: `${userId.slice(0, 8)}@dokkit.test`, aud: 'authenticated' }
          : {
              access_token: 'stateful-access-token',
              token_type: 'bearer',
              expires_in: 3600,
              refresh_token: 'stateful-refresh-token',
            }
      ),
    });
  });

  /* --------------------------- App API ------------------------------ */
  const nowIso = () => new Date().toISOString();

  const meetingView = (row: Row) => ({ ...row });

  const findMeeting = (id: string) => tableRows('meetings').find((row) => row.id === id);

  const patchMeeting = (id: string, body: Row) => {
    const row = findMeeting(id);
    if (!row) return { status: 404, payload: { error: 'Commitment not found.' } };
    if (typeof body.expectedUpdatedAt !== 'string' || body.expectedUpdatedAt !== row.updated_at) {
      return {
        status: 409,
        payload: { error: 'This commitment changed since it was read. Refresh before revising.', current: row },
      };
    }
    const map: Array<[string, string]> = [
      ['text', 'text'],
      ['kind', 'kind'],
      ['status', 'status'],
      ['durationMins', 'duration_mins'],
      ['startTime', 'start_time'],
      ['plannedDate', 'planned_date'],
      ['jobId', 'job_id'],
      ['tripId', 'trip_id'],
      ['locationText', 'location_text'],
      ['lat', 'lat'],
      ['lng', 'lng'],
      ['notes', 'notes'],
      ['details', 'details'],
    ];
    for (const [from, to] of map) {
      if (body[from] !== undefined) {
        row[to] = from === 'locationText' && typeof body[from] === 'string' ? body[from].trim() || null : body[from];
      }
    }
    row.updated_at = nowIso();
    return { status: 200, payload: { meeting: meetingView(row), alreadyApplied: false, verified: true } };
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const apiPath = url.pathname.replace(/^\/app(?=\/api\/)/, '');
    let body: any = null;
    try {
      body = request.postDataJSON?.() ?? null;
    } catch {
      body = null;
    }
    apiCalls.push({ method, path: apiPath, body });

    const extra = options.api?.find((item) => item.match.test(apiPath));
    if (extra) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(extra.body) });
      return;
    }

    if (apiPath === '/api/meetings' && method === 'POST') {
      const row: Row = {
        ...MEETING_DEFAULTS,
        id: randomUUID(),
        user_id: userId,
        text: String(body?.text ?? '').trim(),
        kind: body?.kind ?? 'meeting',
        status: body?.status ?? 'scheduled',
        duration_mins:
          body?.durationMins === undefined && body?.plannedDate && body?.startTime == null
            ? 0
            : Number(body?.durationMins ?? 60) || 60,
        start_time: body?.startTime ?? null,
        planned_date: body?.plannedDate ?? null,
        job_id: body?.jobId ?? null,
        trip_id: body?.tripId ?? null,
        location_text: body?.locationText ?? null,
        lat: body?.lat ?? null,
        lng: body?.lng ?? null,
        notes: body?.notes ?? null,
        details: body?.details ?? {},
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      if (Array.isArray(body?.participants)) {
        for (const name of body.participants) {
          if (typeof name === 'string' && name.trim()) {
            tableRows('meeting_participants').push({
              id: randomUUID(),
              user_id: userId,
              meeting_id: row.id,
              name: name.trim(),
              created_at: nowIso(),
            });
          }
        }
      }
      tableRows('meetings').push(row);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...row, alreadyExisted: false }) });
      return;
    }

    const meetingMatch = /^\/api\/meetings\/([^/]+)$/.exec(apiPath);
    if (meetingMatch) {
      const id = meetingMatch[1];
      if (method === 'PATCH') {
        const result = patchMeeting(id, body ?? {});
        await route.fulfill({ status: result.status, contentType: 'application/json', body: JSON.stringify(result.payload) });
        return;
      }
      if (method === 'DELETE') {
        db.meetings = tableRows('meetings').filter((row) => row.id !== id);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
        return;
      }
    }

    const eventMatch = /^\/api\/calendar\/events\/([^/]+)$/.exec(apiPath);
    if (eventMatch && method === 'PATCH') {
      const row = tableRows('calendar_events').find((item) => item.id === eventMatch[1]);
      if (!row) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Event not found.' }) });
        return;
      }
      if (body?.tripId !== undefined) row.trip_id = body.tripId;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ verified: true, event: row }),
      });
      return;
    }

    if (apiPath === '/api/waits' && method === 'GET') {
      const today = aucklandToday();
      const records = tableRows('waiting_items')
        .filter((row) => row.user_id === userId)
        .map(recordFromRow);
      const waitingOn = buildWaitingOn({ today, timeZone: 'Pacific/Auckland', records });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ today, timeZone: 'Pacific/Auckland', waitingOn }),
      });
      return;
    }

    if (apiPath === '/api/waits' && method === 'POST') {
      const row: Row = {
        id: randomUUID(),
        user_id: userId,
        title: typeof body?.title === 'string' ? body.title.trim() : '',
        kind: body?.kind ?? 'other',
        waiting_on: typeof body?.waitingOn === 'string' ? body.waitingOn.trim() : '',
        since_date: body?.since ?? null,
        follow_up_on: body?.followUpOn ?? null,
        follow_up_default: body?.followUpDefault ?? null,
        note: body?.note ?? null,
        source_type: body?.sourceType ?? null,
        source_id: body?.sourceId ?? null,
        follow_up_task_id: null,
        resolved_at: null,
        closed_at: null,
        closed_reason: null,
        closed_evidence: null,
        outcome: null,
        outcome_at: null,
        ask_window_seen_at: null,
        ask_window_confirmed_at: null,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      if (!row.title) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Say what is waiting.' }) });
        return;
      }
      if (!row.waiting_on) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Say who it waits on.' }) });
        return;
      }
      tableRows('waiting_items').push(row);
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ record: row, warnings: [] }) });
      return;
    }

    const waitMatch = /^\/api\/waits\/([^/]+)$/.exec(apiPath);
    if (waitMatch && method === 'PATCH') {
      const row = tableRows('waiting_items').find((item) => item.id === waitMatch[1] && item.user_id === userId);
      if (!row) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Wait not found.' }) });
        return;
      }
      const now = nowIso();
      if (body?.resolved === true) {
        row.resolved_at = now;
        row.closed_at = now;
        row.closed_reason = 'owner_closed';
        row.closed_evidence = { reason: 'owner_closed', closed_at: now };
      } else if (body?.resolved === false) {
        row.resolved_at = null;
        row.closed_at = null;
        row.closed_reason = null;
        row.closed_evidence = null;
      }
      if (body?.outcome === 'accepted' || body?.outcome === 'declined') {
        row.outcome = body.outcome;
        row.outcome_at = now;
        row.closed_at = now;
        row.closed_reason = body.outcome === 'accepted' ? 'quote_accepted' : 'quote_declined';
        row.closed_evidence = { reason: row.closed_reason, closed_at: now, outcome: body.outcome };
      }
      if (body?.title !== undefined) row.title = body.title;
      if (body?.note !== undefined) row.note = body.note;
      row.updated_at = now;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ record: row }) });
      return;
    }

    const confirmMatch = /^\/api\/waits\/([^/]+)\/confirm-follow-up$/.exec(apiPath);
    if (confirmMatch && method === 'POST') {
      const wait = tableRows('waiting_items').find((item) => item.id === confirmMatch[1] && item.user_id === userId);
      if (!wait) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Wait not found.' }) });
        return;
      }
      const task: Row = {
        ...TASK_DEFAULTS,
        id: randomUUID(),
        user_id: userId,
        text: wait.note || `Follow up: ${wait.title}`,
        status: 'pending',
        source: 'came_up',
        surface_date: wait.follow_up_on ?? aucklandToday(),
        due_today: true,
        created_at: nowIso(),
      };
      tableRows('tasks').push(task);
      wait.follow_up_task_id = task.id;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ task }) });
      return;
    }

    if (apiPath === '/api/mobility/event-travel' && method === 'GET') {
      const requestedDate = url.searchParams.get('date');
      const meetingId = url.searchParams.get('meetingId');
      const today = aucklandToday();
      const zone = 'Pacific/Auckland';
      const dayOf = (value: string) =>
        new Intl.DateTimeFormat('en-CA', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(value));
      let day = requestedDate ?? today;
      if (meetingId) {
        const anchor = tableRows('meetings').find((row) => row.id === meetingId && row.user_id === userId);
        if (!anchor) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Event not found.' }) });
          return;
        }
        day = anchor.start_time ? dayOf(anchor.start_time) : anchor.planned_date ?? today;
      }
      const dayStart = new Date(`${day}T00:00:00+13:00`).getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const candidates: EventTravelInputEvent[] = [];
      for (const meeting of tableRows('meetings')) {
        if (meeting.user_id !== userId) continue;
        if (meeting.source === 'outlook') continue;
        if (meeting.status && !['scheduled', 'tentative'].includes(meeting.status)) continue;
        if (!meeting.start_time) continue;
        const startMs = Date.parse(meeting.start_time);
        if (!Number.isFinite(startMs)) continue;
        const duration = Number(meeting.duration_mins ?? 0);
        if (duration <= 0) continue;
        if (dayOf(meeting.start_time) !== day) continue;
        candidates.push({
          source: 'meeting',
          recordId: meeting.id,
          title: meeting.text ?? 'Event',
          startAt: new Date(startMs).toISOString(),
          endAt: new Date(startMs + duration * 60000).toISOString(),
          address: meeting.location_text ?? null,
          lat: meeting.lat ?? null,
          lng: meeting.lng ?? null,
          linkedToTrip: Boolean(meeting.trip_id),
        });
      }
      for (const event of tableRows('calendar_events')) {
        if (event.user_id !== userId || event.all_day || event.status === 'cancelled') continue;
        const startMs = Date.parse(event.start_at);
        const endMs = Date.parse(event.end_at);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
        if (startMs < dayStart || startMs >= dayEnd) continue;
        candidates.push({
          source: 'calendar',
          recordId: event.id,
          title: event.title ?? 'Calendar event',
          startAt: new Date(startMs).toISOString(),
          endAt: new Date(endMs).toISOString(),
          address: event.location ?? null,
          lat: event.lat ?? null,
          lng: event.lng ?? null,
          linkedToTrip: Boolean(event.trip_id),
        });
      }
      const routes: Record<string, { outboundMins: number | null; returnMins: number | null }> = {};
      for (const event of candidates) {
        const key = `${event.source}:${event.recordId}`;
        const hasCoords = typeof event.lat === 'number' && typeof event.lng === 'number';
        routes[key] = {
          outboundMins: hasCoords ? driveMins.outbound : null,
          returnMins: hasCoords ? driveMins.return : null,
        };
      }
      const events = deriveEventTravel({
        events: candidates,
        origin: base.work,
        returnTo: base.home,
        routes,
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          schemaVersion: 1,
          date: day,
          timeZone: zone,
          origin: { label: base.work.label },
          returnTo: { label: base.home.label },
          startPointMissing: false,
          events,
          provider: 'stub',
        }),
      });
      return;
    }

    if (apiPath === '/api/teams' && method === 'GET') {
      const teams = tableRows('teams')
        .filter((team) => team.owner_id === userId || tableRows('team_members').some((m) => m.team_id === team.id && m.user_id === userId && m.status === 'active'))
        .map((team) => ({
          teamId: team.id,
          teamName: team.name,
          role: team.owner_id === userId ? 'owner' : 'member',
        }));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ teams }) });
      return;
    }

    const teamMatch = /^\/api\/teams\/([^/]+)$/.exec(apiPath);
    if (teamMatch && method === 'GET') {
      const team = tableRows('teams').find((item) => item.id === teamMatch[1]);
      if (!team) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Team not found.' }) });
        return;
      }
      const members = tableRows('team_members')
        .filter((member) => member.team_id === team.id)
        .map((member) => ({
          userId: member.user_id,
          role: member.role,
          isOwner: member.user_id === team.owner_id,
          isViewer: member.user_id === userId,
          joinedAt: member.joined_at ?? null,
          email: `${String(member.user_id).slice(0, 6)}@example.com`,
          displayName: member.display_name ?? (member.user_id === ICC_USER_ID ? 'Owner' : 'Sam'),
        }));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          team: {
            id: team.id,
            name: team.name,
            ownerId: team.owner_id,
            viewerRole: team.owner_id === userId ? 'owner' : 'member',
            members,
            activity: tableRows('team_activity')
              .filter((row) => row.team_id === team.id)
              .slice()
              .reverse()
              .map((row) => ({
                id: row.id,
                action: row.action,
                role: row.role ?? null,
                actorId: row.actor_id,
                actorEmail: `${String(row.actor_id).slice(0, 6)}@example.com`,
                actorName: row.actor_id === team.owner_id ? 'Owner' : (row.actor_id === ICC_TEAMMATE_ID ? 'Sam' : 'Teammate'),
                targetId: row.target_user_id ?? null,
                targetEmail: null,
                targetName: row.target_user_id === team.owner_id ? 'Owner' : (row.target_user_id === ICC_TEAMMATE_ID ? 'Sam' : null),
                createdAt: row.created_at,
              })),
          },
        }),
      });
      return;
    }

    const offersMatch = /^\/api\/teams\/([^/]+)\/offers$/.exec(apiPath);
    if (offersMatch && method === 'POST') {
      const teamId = offersMatch[1];
      const targetUserId = body?.targetUserId;
      const taskId = typeof body?.taskId === 'string' ? body.taskId : null;
      const title = typeof body?.title === 'string' && body.title.trim() ? body.title.trim() : null;
      if (!title || !targetUserId) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'A title and teammate are required.' }) });
        return;
      }
      const offerId = randomUUID();
      let resultingTaskId = taskId;
      const source = taskId ? tableRows('tasks').find((task) => task.id === taskId) : null;
      if (source && source.user_id === userId) {
        source.user_id = targetUserId;
        source.team_offer_id = offerId;
        source.team_offer_acknowledged_at = null;
        source.status = 'pending';
        source.started_at = null;
      } else if (!source) {
        const created: Row = {
          ...TASK_DEFAULTS,
          id: randomUUID(),
          user_id: targetUserId,
          text: title,
          info: body?.notes ?? null,
          estimate_mins: body?.suggestedMins ?? 15,
          status: 'pending',
          source: 'came_up',
          surface_date: aucklandToday(),
          due_today: true,
          team_offer_id: offerId,
          team_offer_acknowledged_at: null,
          created_at: nowIso(),
        };
        tableRows('tasks').push(created);
        resultingTaskId = created.id;
      }
      const offer: Row = {
        id: offerId,
        team_id: teamId,
        created_by: userId,
        target_user_id: targetUserId,
        title,
        notes: body?.notes ?? null,
        suggested_mins: body?.suggestedMins ?? null,
        status: 'pending',
        resulting_task_id: resultingTaskId,
        source_task_id: taskId,
        created_at: nowIso(),
        resolved_at: null,
      };
      tableRows('task_offers').push(offer);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          offer: {
            id: offer.id,
            title: offer.title,
            notes: offer.notes,
            suggestedMins: offer.suggested_mins,
            status: 'pending',
            createdAt: offer.created_at,
            createdById: userId,
            createdByName: 'Owner',
            targetUserId,
            targetName: 'Sam',
            statusLabel: 'Waiting',
            taskId: resultingTaskId,
          },
        }),
      });
      return;
    }

    if (apiPath === '/api/teams/offers/decline' && method === 'POST') {
      const taskId = body?.taskId;
      const task = tableRows('tasks').find((row) => row.id === taskId && row.user_id === userId);
      if (!task) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Task not found.' }) });
        return;
      }
      const offer = tableRows('task_offers').find((row) => row.resulting_task_id === taskId && row.status === 'pending');
      if (!offer) {
        await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'This task offer is no longer open.' }) });
        return;
      }
      const now = nowIso();
      offer.status = 'declined';
      offer.resolved_at = now;
      if (offer.source_task_id && offer.source_task_id === task.id) {
        // The sender's original task moves back to the sender; it is not deleted.
        task.user_id = offer.created_by;
        task.team_offer_id = null;
        task.team_offer_acknowledged_at = null;
        task.status = 'pending';
        task.started_at = null;
      } else {
        db.tasks = tableRows('tasks').filter((row) => row.id !== task.id);
      }
      tableRows('team_activity').push({
        id: randomUUID(),
        team_id: offer.team_id,
        actor_id: userId,
        target_user_id: offer.created_by,
        action: 'task_offer_declined',
        role: null,
        created_at: now,
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          taskId,
          offer: {
            id: offer.id,
            title: offer.title,
            status: 'declined',
            statusLabel: 'Declined',
            taskId: null,
          },
        }),
      });
      return;
    }

    if (apiPath === '/api/teams/offers/acknowledge' && method === 'POST') {
      const taskId = body?.taskId;
      const offer = tableRows('task_offers').find((row) => row.resulting_task_id === taskId && row.status === 'pending');
      if (!offer) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This task has no open offer.' }) });
        return;
      }
      const now = nowIso();
      offer.status = 'accepted';
      offer.resolved_at = now;
      const task = tableRows('tasks').find((row) => row.id === taskId && row.user_id === userId);
      if (task) task.team_offer_acknowledged_at = now;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          taskId,
          acknowledgedAt: now,
          offer: {
            id: offer.id,
            title: offer.title,
            status: 'accepted',
            statusLabel: 'Accepted',
            taskId,
          },
        }),
      });
      return;
    }

    // Quiet defaults for the rest of the app shell.
    if (/\/api\/billing\/summary$/.test(apiPath)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          email: 'owner@dokkit.test',
          tier: 'premium',
          planName: 'Dokkit Plan',
          planSummary: 'Jobs, Meetings, Travel and Calendar.',
          isPro: true,
          billingStatus: 'active',
          subscriptionStatus: 'active',
          cancelAtPeriodEnd: false,
          currentPeriodEnd: '2027-03-02T00:00:00.000Z',
          priceId: 'price_icc',
          priceDisplay: '$12.00',
          interval: 'month',
          currency: 'nzd',
        }),
      });
      return;
    }
    if (/\/api\/incoming\/proposals$/.test(apiPath)) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ proposals: [], count: 0, informationalEmails: [] }) });
      return;
    }
    if (/\/api\/account\/initialize$/.test(apiPath)) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      return;
    }
    if (/\/api\/(?:transitions\/(?:preview|job-date-preview|preview-transfer)|travel\/transition-preview)$/.test(apiPath)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          impacts: [],
          sequence: [],
          baselineStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
          projectedStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
          dateOnlyChanges: [],
          authority: 'preview_only',
          persistedRecordsChanged: false,
        }),
      });
      return;
    }
    if (/\/api\/transitions\/day$/.test(apiPath)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          assessment: {
            day: aucklandToday(),
            timeZone: 'Pacific/Auckland',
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
          },
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });

  return {
    db,
    rows: (table) => (db[table] ?? []).map((row) => ({ ...row })),
    userId,
    apiCalls,
  };
}
