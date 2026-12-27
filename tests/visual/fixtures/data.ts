/**
 * Seed rows for the visual fixtures.
 *
 * Empty surfaces are safe but prove very little: the programme is about density
 * and hierarchy, so screenshots need real content to be worth comparing. This is
 * one plausible Monday for a small building firm — a trade-shaped day, four jobs,
 * three meetings and a two-day trip — with no real customer data in it.
 *
 * Dates are pinned to the suite's frozen clock (2026-03-02, Europe/London).
 */
const USER_ID = '00000000-0000-4000-8000-000000000001';
const TODAY = '2026-03-02';
const CREATED = '2026-02-24T09:00:00.000Z';

export const JOB_ASHWORTH = 'a1000000-0000-4000-8000-000000000001';
export const JOB_BRAMBLE = 'a1000000-0000-4000-8000-000000000002';
export const JOB_HOLLOWAY = 'a1000000-0000-4000-8000-000000000003';
export const JOB_TURNER = 'a1000000-0000-4000-8000-000000000004';

type TaskSeed = {
  id: string;
  text: string;
  status: 'pending' | 'active' | 'done';
  source: 'planned' | 'came_up' | 'starter';
  estimate_mins: number;
  logged_mins: number;
  started_at: string | null;
  order_index: number;
  intended_time: string | null;
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
  job_id?: string | null;
  done_at?: string;
  info?: string;
};

const TASK_SEEDS: TaskSeed[] = [
  {
    id: 't1000000-0000-4000-8000-000000000001',
    text: 'Quote follow-up for Ashworth kitchen',
    status: 'done',
    source: 'planned',
    estimate_mins: 25,
    logged_mins: 20,
    started_at: '2026-03-02T07:40:00.000Z',
    order_index: 0,
    intended_time: '08:00',
    job_id: JOB_ASHWORTH,
    done_at: '2026-03-02T08:05:00.000Z',
    info: 'Sent revised figure with the oak worktop allowance included.',
  },
  {
    id: 't1000000-0000-4000-8000-000000000002',
    text: 'Site visit — Bramble Close bathroom',
    status: 'active',
    source: 'planned',
    estimate_mins: 90,
    logged_mins: 35,
    started_at: '2026-03-02T08:30:00.000Z',
    order_index: 1,
    intended_time: '09:00',
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    job_id: JOB_BRAMBLE,
    info: 'Check the soil pipe run before the first fix goes in.',
  },
  {
    id: 't1000000-0000-4000-8000-000000000003',
    text: 'Order oak skirting — 12 metres',
    status: 'pending',
    source: 'planned',
    estimate_mins: 15,
    logged_mins: 0,
    started_at: null,
    order_index: 2,
    intended_time: '10:15',
    job_id: JOB_ASHWORTH,
  },
  {
    id: 't1000000-0000-4000-8000-000000000004',
    text: 'Call plumber about the leak at 14 Elm',
    status: 'pending',
    source: 'came_up',
    estimate_mins: 10,
    logged_mins: 0,
    started_at: null,
    order_index: 3,
    intended_time: '11:00',
    job_id: JOB_HOLLOWAY,
  },
  {
    id: 't1000000-0000-4000-8000-000000000005',
    text: 'Collect tiles from the yard',
    status: 'pending',
    source: 'planned',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    order_index: 4,
    intended_time: '13:30',
    location_text: 'Tileyard, Bristol',
    lat: 51.4545,
    lng: -2.5879,
  },
  {
    id: 't1000000-0000-4000-8000-000000000006',
    text: 'Write up handover notes for Turner',
    status: 'done',
    source: 'planned',
    estimate_mins: 20,
    logged_mins: 25,
    started_at: '2026-03-02T06:55:00.000Z',
    order_index: 5,
    intended_time: '07:30',
    job_id: JOB_TURNER,
    done_at: '2026-03-02T07:20:00.000Z',
  },
  {
    id: 't1000000-0000-4000-8000-000000000007',
    text: 'Chase invoice 2041',
    status: 'pending',
    source: 'planned',
    estimate_mins: 10,
    logged_mins: 0,
    started_at: null,
    order_index: 6,
    intended_time: '15:00',
    job_id: JOB_HOLLOWAY,
  },
  {
    id: 't1000000-0000-4000-8000-000000000008',
    text: 'Load the van for tomorrow',
    status: 'pending',
    source: 'planned',
    estimate_mins: 20,
    logged_mins: 0,
    started_at: null,
    order_index: 7,
    intended_time: '16:30',
  },
  {
    id: 't1000000-0000-4000-8000-000000000009',
    text: 'Price up the Holloway extension glazing',
    status: 'pending',
    source: 'planned',
    estimate_mins: 45,
    logged_mins: 0,
    started_at: null,
    order_index: 8,
    intended_time: null,
    job_id: JOB_HOLLOWAY,
    info: 'Three quotes needed before Friday.',
  },
];

/** Column defaults shared by every seeded task. */
const TASK_DEFAULTS = {
  user_id: USER_ID,
  due_today: true,
  surface_date: TODAY,
  created_at: CREATED,
  due_date: null,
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
  location_text: null,
  lat: null,
  lng: null,
  job_id: null,
  info: '',
  team_offer_id: null,
  team_offer_acknowledged_at: null,
};

const tasks = TASK_SEEDS.map((seed) => ({
  ...TASK_DEFAULTS,
  ...seed,
  completed_at: seed.done_at ?? null,
  actual_mins: seed.status === 'done' ? seed.logged_mins : null,
}));

/**
 * Four weeks of finished work before the frozen today.
 *
 * The Patterns surface reads completed history, so a fixture with only today's
 * two finished tasks photographs the empty state every time. These rows carry a
 * past `surface_date` and `due_today: false`, so Today and Jobs ignore them.
 */
const HISTORY_ANCHOR = Date.parse(`${TODAY}T12:00:00.000Z`);
const DAY_MS = 24 * 60 * 60 * 1000;

type HistorySeed = {
  cluster: string;
  text: string;
  estimate: number;
  suggested: number;
  actual: number;
  daysAgo: number;
  /** Task written one or more days before it closed. */
  carriedDays: number;
};

const HISTORY_SEEDS: HistorySeed[] = [
  { cluster: 'chase invoice', text: 'Chase invoice 2038', estimate: 10, suggested: 10, actual: 12, daysAgo: 24, carriedDays: 0 },
  { cluster: 'chase invoice', text: 'Chase invoice 2039', estimate: 10, suggested: 10, actual: 14, daysAgo: 17, carriedDays: 0 },
  { cluster: 'chase invoice', text: 'Chase invoice 2040', estimate: 10, suggested: 12, actual: 11, daysAgo: 11, carriedDays: 0 },
  { cluster: 'chase invoice', text: 'Chase invoice 2041', estimate: 10, suggested: 10, actual: 13, daysAgo: 5, carriedDays: 0 },
  { cluster: 'price up glazing', text: 'Price up glazing for Ashworth', estimate: 45, suggested: 40, actual: 46, daysAgo: 23, carriedDays: 0 },
  { cluster: 'price up glazing', text: 'Price up glazing for Holloway', estimate: 45, suggested: 45, actual: 52, daysAgo: 16, carriedDays: 0 },
  { cluster: 'price up glazing', text: 'Price up glazing for Bramble', estimate: 45, suggested: 45, actual: 44, daysAgo: 10, carriedDays: 0 },
  { cluster: 'price up glazing', text: 'Price up glazing for Turner', estimate: 45, suggested: 45, actual: 50, daysAgo: 4, carriedDays: 0 },
  { cluster: 'site visit', text: 'Site visit at Bramble', estimate: 90, suggested: 90, actual: 88, daysAgo: 22, carriedDays: 1 },
  { cluster: 'site visit', text: 'Site visit at Ashworth', estimate: 90, suggested: 90, actual: 95, daysAgo: 15, carriedDays: 2 },
  { cluster: 'site visit', text: 'Site visit at Holloway', estimate: 90, suggested: 90, actual: 84, daysAgo: 9, carriedDays: 1 },
  { cluster: 'site visit', text: 'Site visit at Turner', estimate: 90, suggested: 90, actual: 92, daysAgo: 3, carriedDays: 2 },
  { cluster: 'order materials', text: 'Order materials for Ashworth', estimate: 20, suggested: 20, actual: 18, daysAgo: 25, carriedDays: 0 },
  { cluster: 'order materials', text: 'Order materials for Bramble', estimate: 20, suggested: 20, actual: 22, daysAgo: 18, carriedDays: 0 },
  { cluster: 'order materials', text: 'Order materials for Turner', estimate: 20, suggested: 20, actual: 20, daysAgo: 12, carriedDays: 0 },
  { cluster: 'order materials', text: 'Order materials for Holloway', estimate: 20, suggested: 20, actual: 19, daysAgo: 6, carriedDays: 0 },
  // Matakana visits run long: a half-day place pattern.
  { cluster: 'site visit', text: 'Site visit at Matakana', estimate: 120, suggested: 120, actual: 240, daysAgo: 20, carriedDays: 0 },
  { cluster: 'site visit', text: 'Site visit at Matakana', estimate: 120, suggested: 120, actual: 250, daysAgo: 12, carriedDays: 0 },
  { cluster: 'site visit', text: 'Site visit at Matakana', estimate: 120, suggested: 120, actual: 235, daysAgo: 5, carriedDays: 0 },
  // Quote drafting lands on Sundays over four weeks.
  { cluster: 'draft quote', text: 'Draft quote for Ashworth', estimate: 30, suggested: 30, actual: 30, daysAgo: 22, carriedDays: 0 },
  { cluster: 'draft quote', text: 'Draft quote for Holloway', estimate: 30, suggested: 30, actual: 30, daysAgo: 15, carriedDays: 0 },
  { cluster: 'draft quote', text: 'Draft quote for Bramble', estimate: 30, suggested: 30, actual: 30, daysAgo: 8, carriedDays: 0 },
  { cluster: 'draft quote', text: 'Draft quote for Turner', estimate: 30, suggested: 30, actual: 30, daysAgo: 1, carriedDays: 0 },
];

const historyTasks = HISTORY_SEEDS.map((seed, index) => {
  const completedMs = HISTORY_ANCHOR - seed.daysAgo * DAY_MS;
  const createdMs = completedMs - seed.carriedDays * DAY_MS - 3 * 60 * 60 * 1000;
  const pad = String(index + 1).padStart(2, '0');
  return {
    ...TASK_DEFAULTS,
    id: `h1000000-0000-4000-8000-0000000000${pad}`,
    text: seed.text,
    status: 'done' as const,
    source: 'planned' as const,
    estimate_mins: seed.estimate,
    logged_mins: seed.actual,
    started_at: new Date(createdMs + 60 * 60 * 1000).toISOString(),
    order_index: 0,
    intended_time: null,
    due_today: false,
    surface_date: new Date(createdMs).toISOString().slice(0, 10),
    created_at: new Date(createdMs).toISOString(),
    completed_at: new Date(completedMs).toISOString(),
    actual_mins: seed.actual,
  };
});

/** The estimates the engine made on that history, and how each one landed. */
const predictionLog = HISTORY_SEEDS.map((seed, index) => {
  const completedMs = HISTORY_ANCHOR - seed.daysAgo * DAY_MS;
  const createdMs = completedMs - seed.carriedDays * DAY_MS - 3 * 60 * 60 * 1000;
  const pad = String(index + 1).padStart(2, '0');
  return {
    id: `l1000000-0000-4000-8000-0000000000${pad}`,
    user_id: USER_ID,
    task_id: `h1000000-0000-4000-8000-0000000000${pad}`,
    task_text: seed.text,
    cluster_label: seed.cluster,
    cluster_count: 4,
    estimated_mins: seed.estimate,
    suggested_mins: seed.suggested,
    confidence: 'medium',
    actual_mins: seed.actual,
    logged_at: new Date(createdMs).toISOString(),
    completed_at: new Date(completedMs).toISOString(),
    model_version: 'v3',
    outcome_kind: seed.carriedDays > 0 ? 'carry' : 'done',
  };
});

const jobs = [
  {
    id: JOB_ASHWORTH,
    user_id: USER_ID,
    name: 'Ashworth kitchen refit',
    client: 'Ashworth',
    location_text: 'Ashworth Road, Bath',
    lat: 51.3851,
    lng: -2.3645,
    created_at: '2026-02-10T09:00:00.000Z',
    scheduled_date: TODAY,
  },
  {
    id: JOB_BRAMBLE,
    user_id: USER_ID,
    name: 'Bramble Close bathroom',
    client: 'Bramble',
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    created_at: '2026-02-12T09:00:00.000Z',
    scheduled_date: TODAY,
  },
  {
    id: JOB_HOLLOWAY,
    user_id: USER_ID,
    name: 'Holloway extension',
    client: 'Holloway',
    location_text: '14 Elm Lane, Keynsham',
    lat: 51.4135,
    lng: -2.4973,
    created_at: '2026-02-16T09:00:00.000Z',
    scheduled_date: '2026-03-04',
  },
  {
    id: JOB_TURNER,
    user_id: USER_ID,
    name: 'Turner snag list',
    client: 'Turner',
    location_text: 'Turner House, Bradford-on-Avon',
    lat: 51.3453,
    lng: -2.2508,
    created_at: '2026-02-02T09:00:00.000Z',
    scheduled_date: null,
  },
];

const meetings = [
  {
    id: 'm1000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    text: 'Survey with the Bramble builder',
    duration_mins: 45,
    start_time: '09:30',
    source: 'planned',
    created_at: CREATED,
    job_id: JOB_BRAMBLE,
    location_text: 'Bramble Close, Bath',
    lat: 51.3811,
    lng: -2.359,
    notes: 'Agreed to move the soil pipe run under the floor.',
    summary: null,
    updated_at: CREATED,
  },
  {
    id: 'm1000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    text: 'Quote review — Ashworth',
    duration_mins: 30,
    start_time: '14:00',
    source: 'planned',
    created_at: CREATED,
    job_id: JOB_ASHWORTH,
    location_text: 'Ashworth Road, Bath',
    lat: 51.3851,
    lng: -2.3645,
    notes: null,
    summary: null,
    updated_at: CREATED,
  },
  {
    id: 'm1000000-0000-4000-8000-000000000003',
    user_id: USER_ID,
    text: 'Handover walkthrough — Turner',
    duration_mins: 60,
    start_time: '07:15',
    source: 'planned',
    created_at: CREATED,
    job_id: JOB_TURNER,
    location_text: 'Turner House, Bradford-on-Avon',
    lat: 51.3453,
    lng: -2.2508,
    notes: 'Snag list signed off except the loft hatch.',
    summary: 'Client happy with the finish; loft hatch reordered.',
    updated_at: CREATED,
  },
];

const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';
const DAY_ONE = 'p2000000-0000-4000-8000-000000000001';
const DAY_TWO = 'p2000000-0000-4000-8000-000000000002';

const trips = [
  {
    id: TRIP_ID,
    user_id: USER_ID,
    name: 'Bristol site week',
    start_date: TODAY,
    end_date: '2026-03-04',
    notes: 'Two days on site, one day finishing the snag list.',
    created_at: CREATED,
  },
];

const trip_days = [
  { id: DAY_ONE, trip_id: TRIP_ID, user_id: USER_ID, date: TODAY, title: 'Bristol — first fix' },
  { id: DAY_TWO, trip_id: TRIP_ID, user_id: USER_ID, date: '2026-03-03', title: 'Bristol — second fix' },
];

const activities = [
  {
    id: 'c1000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    trip_day_id: DAY_ONE,
    text: 'Drop samples at the Bristol depot',
    activity_type: 'stop',
    fixed_time: '10:30',
    time_type: 'fixed',
    location_text: 'Bristol depot',
    status: 'pending',
    stop_kind: 'errand',
    presence: 'onsite',
    estimate_mins: 45,
    job_id: JOB_ASHWORTH,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    trip_day_id: DAY_ONE,
    text: 'Meet the site manager',
    activity_type: 'stop',
    fixed_time: '13:00',
    time_type: 'fixed',
    location_text: 'Bramble Close, Bath',
    status: 'pending',
    stop_kind: 'meeting',
    presence: 'onsite',
    estimate_mins: 60,
    job_id: JOB_BRAMBLE,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000003',
    user_id: USER_ID,
    trip_day_id: DAY_TWO,
    text: 'Collect the reordered loft hatch',
    activity_type: 'stop',
    fixed_time: '09:00',
    time_type: 'fixed',
    location_text: 'Tileyard, Bristol',
    status: 'pending',
    stop_kind: 'collection',
    presence: 'onsite',
    estimate_mins: 30,
    job_id: JOB_TURNER,
  },
];

/**
 * ProposalBatch[] as `components/IncomingWorkspace.tsx` consumes it: a batch is one
 * connected source (an email, a calendar change) holding the proposals it produced.
 * The card renders `proposalId` and `summary`, so those must match the batch.
 */
export const INCOMING_BATCHES = [
  {
    id: 'b1000000-0000-4000-8000-000000000001',
    source: 'gmail',
    raw_text:
      'Hi — the tiles for the Ashworth job will land Thursday morning. Can you have someone on site to take delivery? Also the plumber asked whether the leak at Elm is still on your list.',
    status: 'pending',
    created_at: '2026-03-02T06:42:00.000Z',
    expires_at: '2026-03-09T06:42:00.000Z',
    approved_at: null,
    email: null,
    proposals: [
      {
        proposalId: 'n1000000-0000-4000-8000-000000000001',
        summary: 'Be on site Thursday for the tile delivery',
        status: 'pending',
        selected: true,
      },
      {
        proposalId: 'n1000000-0000-4000-8000-000000000002',
        summary: 'Confirm the leak at 14 Elm is still booked in',
        status: 'pending',
        selected: true,
      },
    ],
  },
  {
    id: 'b1000000-0000-4000-8000-000000000002',
    source: 'gmail',
    raw_text:
      'Quick one — the soil pipe run needs moving under the floor before first fix. Can you call Jamie back today?',
    status: 'pending',
    created_at: '2026-03-02T07:18:00.000Z',
    expires_at: '2026-03-09T07:18:00.000Z',
    approved_at: null,
    email: null,
    proposals: [
      {
        proposalId: 'n1000000-0000-4000-8000-000000000003',
        summary: 'Call Jamie about moving the soil pipe run',
        status: 'pending',
        selected: true,
      },
    ],
  },
  {
    id: 'b1000000-0000-4000-8000-000000000003',
    source: 'google-calendar',
    raw_text: 'Ashworth quote review moved from 14:00 to 15:30.',
    status: 'pending',
    created_at: '2026-03-02T07:51:00.000Z',
    expires_at: '2026-03-09T07:51:00.000Z',
    approved_at: null,
    email: null,
    proposals: [
      {
        proposalId: 'n1000000-0000-4000-8000-000000000004',
        summary: 'Move the Ashworth quote review to 15:30',
        status: 'pending',
        selected: true,
      },
    ],
  },
];

/**
 * History for the Patterns surface only.
 *
 * Today reads the same `tasks` table and would learn different estimates from
 * these rows, so they are an override for `/app/analytics` rather than part of
 * the shared fixtures. The ledger needs them: without closings the surface can
 * only photograph its empty state.
 */
/** Past meetings give the analytics page a real weekday and regular-slot shape. */
const analyticsMeetings = [
  ...meetings,
  {
    id: 'hm1000000-0000-4000-8000-000000000001',
    user_id: USER_ID,
    text: 'Client call — Holloway',
    duration_mins: 45,
    start_time: '2026-02-17T09:30:00.000Z',
    status: 'scheduled',
    created_at: '2026-02-14T09:00:00.000Z',
    job_id: JOB_HOLLOWAY,
    kind: 'call',
  },
  {
    id: 'hm1000000-0000-4000-8000-000000000002',
    user_id: USER_ID,
    text: 'Site meeting — Ashworth',
    duration_mins: 45,
    start_time: '2026-02-24T09:30:00.000Z',
    status: 'scheduled',
    created_at: '2026-02-20T09:00:00.000Z',
    job_id: JOB_ASHWORTH,
    kind: 'meeting',
  },
  {
    id: 'hm1000000-0000-4000-8000-000000000003',
    user_id: USER_ID,
    text: 'Supplier walkthrough',
    duration_mins: 60,
    start_time: '2026-02-19T11:00:00.000Z',
    status: 'completed',
    created_at: '2026-02-15T09:00:00.000Z',
    job_id: null,
    kind: 'meeting',
  },
  {
    id: 'hm1000000-0000-4000-8000-000000000004',
    user_id: USER_ID,
    text: 'Quote follow-up — Turner',
    duration_mins: 30,
    start_time: '2026-02-26T14:00:00.000Z',
    status: 'completed',
    created_at: '2026-02-22T09:00:00.000Z',
    job_id: JOB_TURNER,
    kind: 'call',
  },
];

export const ANALYTICS_FIXTURES: Record<string, unknown[]> = {
  tasks: [...tasks, ...historyTasks],
  prediction_log: predictionLog,
  meetings: analyticsMeetings,
};

/**
 * Rows keyed by Supabase table name. Tables not listed answer an empty list,
 * so a surface added later still renders instead of erroring.
 */
export const REST_FIXTURES: Record<string, unknown[]> = {
  tasks,
  subtasks: [],
  activities,
  jobs,
  meetings,
  trips,
  trip_days,
  travel_documents: [],
  incoming_proposals: [],
  user_settings: [],
  saved_places: [],
  notifications: [],
  collections: [],
  job_sites: [],
};
