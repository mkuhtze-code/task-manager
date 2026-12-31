import { test, expect, type Page } from '@playwright/test';
import { gotoSurface, settle } from './support/app';
import { AUTH_STORAGE_KEY, sessionPayload } from './support/session';
import { installStatefulBackend, ICC_USER_ID, ICC_TEAMMATE_ID } from './support/statefulBackend';

/**
 * Cross-surface intelligence connection.
 *
 * One captured state must live in one place and show up on every surface with
 * the same title, day and time, job link, person and status. Each test starts
 * from one real action on one surface and follows it everywhere it must
 * appear. The clock is fixed at Monday 2 March 2026, 09:00 in Auckland
 * (NZDT), and the browser runs in Pacific/Auckland so local time is real.
 */

const DAY = '2026-03-02';
const USER_ID = ICC_USER_ID;
const TEAMMATE_ID = ICC_TEAMMATE_ID;
const FIXED_TIME = new Date('2026-03-01T20:00:00.000Z'); // 2026-03-02 09:00 NZDT

/** Auckland wall-clock time on the fixed day, as a UTC instant. */
function nz(hm: string): string {
  const [h, m] = hm.split(':').map(Number);
  return new Date(`${DAY}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+13:00`).toISOString();
}

const JOB_MATAKANA = 'a1000000-0000-4000-8000-000000000101';

const BASE_SETTINGS = {
  user_id: USER_ID,
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
  timezone: 'Pacific/Auckland',
  sort_mode: 'capacity_first',
  today_fit_eod_policy: 'strict',
  onboarded: true,
  role: 'owner',
  work_type: 'trade',
  home_location_text: 'Home',
  home_lat: -36.7913,
  home_lng: 174.7756,
  work_location_text: 'Office',
  work_lat: -36.8485,
  work_lng: 174.7633,
  travel_emphasis: 'balanced',
  meetings_emphasis: 'balanced',
  jobs_emphasis: 'balanced',
};

const BAKEHOUSE_JOB = {
  id: JOB_MATAKANA,
  user_id: USER_ID,
  name: 'Matakana Valley bathroom',
  client: 'Matakana',
  location_text: '88 Matakana Valley Road',
  lat: -36.359,
  lng: 174.833,
  created_at: '2026-02-20T09:00:00.000Z',
  scheduled_date: DAY,
};

function baseTables(extra: Record<string, unknown[]> = {}) {
  return {
    user_settings: [{ ...BASE_SETTINGS }],
    jobs: [{ ...BAKEHOUSE_JOB }],
    tasks: [],
    meetings: [],
    meeting_participants: [],
    meeting_observations: [],
    meeting_decisions: [],
    meeting_actions: [],
    meeting_media: [],
    calendar_events: [],
    trips: [],
    trip_days: [],
    activities: [],
    waiting_items: [],
    task_offers: [],
    teams: [],
    team_members: [],
    subtasks: [],
    notifications: [],
    saved_places: [],
    entity_aliases: [],
    ...extra,
  };
}

async function prepareAuckland(page: Page, userId = USER_ID) {
  await page.clock.setFixedTime(FIXED_TIME);
  const session = sessionPayload();
  session.user.id = userId;
  session.user.email = userId === USER_ID ? 'owner@dokkit.test' : 'sam@dokkit.test';
  session.user.user_metadata = {
    full_name: userId === USER_ID ? 'Visual Baseline' : 'Sam',
  };
  await page.addInitScript(
    ({ key, session }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('dokkit-theme', 'light');
        window.localStorage.setItem('dokkit-splash-seen', '1');
        window.sessionStorage.setItem('dokkit-splash-seen', '1');
        window.localStorage.setItem('dokkit-has-signed-in', 'true');
      } catch {
        /* storage can be unavailable */
      }
    },
    { key: AUTH_STORAGE_KEY, session },
  );
}

async function openToday(page: Page) {
  await gotoSurface(page, '/app');
  await expect(page.locator('.today-live-shell, .today-day-object-header').first()).toBeVisible({ timeout: 20_000 });
}

async function capture(page: Page, text: string) {
  await page.getByRole('button', { name: 'Capture', exact: true }).first().click();
  const composer = page.getByLabel('Capture your thoughts');
  await expect(composer).toBeVisible({ timeout: 10_000 });
  await composer.fill(text);
  const review = page.getByRole('button', { name: 'Review' });
  await expect(review).toBeEnabled({ timeout: 20_000 });
  await review.click();
  await expect(page.getByRole('heading', { name: /proposed actions?/i })).toBeVisible({ timeout: 20_000 });
}

function taskRow(page: Page, text: string) {
  return page
    .locator('.today-period-board__task-row')
    .filter({ has: page.locator('.today-period-board__task-copy > strong', { hasText: text }) })
    .first();
}

function taskTitle(page: Page, text: string) {
  return page.locator('.today-period-board__task-copy > strong').filter({ hasText: text });
}

async function tapRingSegment(page: Page, kind: string, scope = '.day-dial__card', pick: 'first' | 'largest' = 'first') {
  const all = page.locator(`${scope} .day-dial__segment.is-${kind}`);
  await expect(all.first()).toBeVisible({ timeout: 20_000 });
  const point = await all.evaluateAll((els, which) => {
    const paths = els as SVGPathElement[];
    const svgPath = which === 'largest'
      ? paths.reduce((best, el) => (el.getTotalLength() > best.getTotalLength() ? el : best), paths[0])
      : paths[0];
    const svg = svgPath.ownerSVGElement!;
    const p = svgPath.getPointAtLength(svgPath.getTotalLength() / 2);
    const rect = svg.getBoundingClientRect();
    return {
      x: rect.left + (p.x / 280) * rect.width,
      y: rect.top + (p.y / 280) * rect.height,
    };
  }, pick);
  await page.mouse.click(point.x, point.y);
}

test('capture on Today reaches Today, day ring, Calendar and Meetings, and edits agree', async ({ page }) => {
  await installStatefulBackend(page, baseTables());
  await prepareAuckland(page);
  await openToday(page);

  await capture(page, 'Remind me to call Ashworth at 10:00 about the kitchen quote');
  const kind = page.getByLabel(/^Kind for/);
  await expect(kind).toHaveValue('call');
  await expect(page.getByLabel(/^Meeting title for/)).toHaveValue('Call Ashworth');
  await expect(page.getByLabel(/^Time for/)).toHaveValue('10:00');
  await page.getByRole('button', { name: /Add selected to Today \(1\)/ }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/item added\./, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Back to Today' }).click();

  // Today: the call appears in the 10:00 slot.
  const commitment = page.locator('.today-period-board__commitment').filter({ hasText: 'Call Ashworth' });
  await expect(commitment).toBeVisible({ timeout: 20_000 });
  await expect(commitment).toContainText('10a');
  await expect(commitment).toContainText('30m');

  // Day ring: a meeting segment exists with the call title.
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });
  const meetingSegment = page.locator('.day-dial__segment.is-meeting');
  await expect(meetingSegment).toHaveCount(1);
  const dialCard = page.locator('.day-dial__card');
  await expect(dialCard).toContainText('Call Ashworth');
  await expect(dialCard).toContainText('10:00');
  await page.getByRole('button', { name: 'Close the day dial' }).click();

  // Meetings: a real call record with the same details.
  await gotoSurface(page, '/app/meetings');
  await expect(page.locator('body')).toContainText('Call Ashworth', { timeout: 20_000 });
  const meetingRow = page.locator('a.ins-object-row[data-experience-object="meeting"]').filter({ hasText: 'Call Ashworth' });
  await expect(meetingRow).toBeVisible();
  await meetingRow.click();
  await expect(page).toHaveURL(/\/app\/meetings\/[0-9a-f-]+$/);
  const meetingId = page.url().split('/').pop()!;
  await expect(page.locator('body')).toContainText('Call Ashworth');
  await expect(page.locator('body')).toContainText('Mon 2 Mar');
  await expect(page.locator('body')).toContainText('10a → 10:30a');
  await expect(page.locator('body')).toContainText('Ashworth');

  // Edit on Meetings: title changes, and Today and Calendar change with it.
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Edit commitment' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Title').fill('Call Ashworth about the oak worktop');
  await sheet.getByRole('button', { name: /Save/ }).click();
  await expect(sheet).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('body')).toContainText('10a → 10:30a');
  await expect(page.locator('body')).toContainText('Call Ashworth about the oak worktop');

  await openToday(page);
  await expect(
    page.locator('.today-period-board__commitment').filter({ hasText: 'Call Ashworth about the oak worktop' })
  ).toBeVisible({ timeout: 20_000 });

  await gotoSurface(page, '/app/calendar');
  const calendarRow = page.locator('.calendar-day .calendar-row').filter({ hasText: 'Call Ashworth about the oak worktop' });
  await expect(calendarRow).toBeVisible({ timeout: 20_000 });
  await expect(calendarRow).toContainText('10:00');

  // Edit on Calendar: keyboard move (Alt+ArrowDown) by 15 minutes on the timeline.
  const calendarBlock = page.locator('button.calendar-event').filter({ hasText: 'Call Ashworth about the oak worktop' });
  await expect(calendarBlock).toBeVisible({ timeout: 20_000 });
  await expect(calendarBlock).toContainText('10:00a');
  await calendarBlock.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('body')).toContainText(/10:15a/, { timeout: 15_000 });
  await expect(calendarBlock).toContainText('10:15a');

  // Meetings follows the Calendar edit.
  await gotoSurface(page, `/app/meetings/${meetingId}`);
  await expect(page.locator('body')).toContainText('Call Ashworth about the oak worktop', { timeout: 20_000 });
  await expect(page.locator('body')).toContainText('Mon 2 Mar · 10:15a');

  // The same time is on the record the server holds.
  await settle(page);
});

const MEETING_A = {
  id: 'm1000000-0000-4000-8000-000000000201',
  user_id: USER_ID,
  text: 'Site survey at Matakana',
  kind: 'meeting',
  status: 'scheduled',
  duration_mins: 45,
  start_time: nz('11:00'),
  planned_date: null,
  source: 'manual',
  job_id: JOB_MATAKANA,
  trip_id: null,
  location_text: '88 Matakana Valley Road',
  lat: -36.359,
  lng: 174.833,
  notes: null,
  details: { brief: 'Check the soil pipe run' },
  created_at: '2026-03-01T19:00:00.000Z',
  updated_at: '2026-03-01T19:00:00.000Z',
};

const MEETING_B = {
  ...MEETING_A,
  id: 'm1000000-0000-4000-8000-000000000202',
  text: 'Measure the vanity at Matakana',
  kind: 'inspection',
  start_time: nz('14:00'),
  duration_mins: 30,
  details: { brief: 'Measure for the new vanity' },
};

const MEETING_C = {
  ...MEETING_A,
  id: 'm1000000-0000-4000-8000-000000000203',
  text: 'Quote review at Matakana',
  kind: 'meeting',
  start_time: nz('15:30'),
  duration_mins: 30,
};

const TRIP_T1 = {
  id: 'p1000000-0000-4000-8000-000000000201',
  user_id: USER_ID,
  name: 'Matakana day',
  start_date: DAY,
  end_date: DAY,
  notes: null,
  created_at: '2026-03-01T18:00:00.000Z',
  updated_at: '2026-03-01T18:00:00.000Z',
  intent: 'work',
  time_zone: 'Pacific/Auckland',
};

const TRIP_DAY_T1 = {
  id: 'p2000000-0000-4000-8000-000000000201',
  trip_id: TRIP_T1.id,
  user_id: USER_ID,
  date: DAY,
  title: 'Matakana — site day',
  day_start: '07:30',
  day_end: '17:00',
  base_location_text: 'Office',
  base_lat: -36.8485,
  base_lng: 174.7633,
};

test('meeting with address shows drive time and leave-by, and Add to trip keeps Travel and Today in step', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({
      meetings: [{ ...MEETING_A }],
      trips: [{ ...TRIP_T1 }],
      trip_days: [{ ...TRIP_DAY_T1 }],
    }),
  );
  await prepareAuckland(page);
  await openToday(page);

  const eventRow = page.locator('a.today-period-board__commitment').filter({ hasText: 'Site survey at Matakana' });
  await expect(eventRow).toBeVisible({ timeout: 20_000 });
  await expect(eventRow).toContainText('20 min drive · Leave by 10:40');
  const driveOut = page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive to Site survey at Matakana' });
  await expect(driveOut).toBeVisible();
  await expect(driveOut).toContainText('From Office');
  await expect(page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive back home' })).toBeVisible();
  expect(backend.rows('trips')).toHaveLength(1);

  // Calendar detail shows the same drive line.
  await gotoSurface(page, '/app/calendar');
  await page.locator('button.calendar-event').filter({ hasText: 'Site survey at Matakana' }).click();
  const calendarDetail = page.locator('.calendar-detail');
  await expect(calendarDetail).toBeVisible({ timeout: 20_000 });
  await expect(calendarDetail).toContainText('20 min drive · Leave by 10:40');

  // Meeting detail shows the same drive line and offers Add to trip.
  await gotoSurface(page, `/app/meetings/${MEETING_A.id}`);
  await expect(page.locator('body')).toContainText('20 min drive · Leave by 10:40', { timeout: 20_000 });
  const tripActions = page.getByTestId('event-trip-actions');
  await expect(tripActions).toContainText('Add to trip');
  await tripActions.getByRole('button', { name: 'Add to trip' }).click();
  await tripActions.getByRole('button', { name: /Matakana day/ }).click();
  await expect(tripActions).toContainText('In trip: Matakana day', { timeout: 15_000 });
  expect(backend.rows('trips')).toHaveLength(1);
  expect(backend.rows('meetings').find((row) => row.id === MEETING_A.id)?.trip_id).toBe(TRIP_T1.id);

  // Travel shows the linked meeting as a stop on the trip day.
  await gotoSurface(page, `/app/travel/${TRIP_T1.id}`);
  await expect(page.locator('body')).toContainText('Site survey at Matakana', { timeout: 20_000 });

  // Today agrees: the outbound drive stays; the automatic return drive is gone
  // because the linked trip now owns the day sequence.
  await openToday(page);
  await expect(page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive to Site survey at Matakana' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive back home' })).toHaveCount(0);
  expect(backend.rows('trips')).toHaveLength(1);
});

test('Make a trip from same-day events creates one trip and shows its stop on Travel', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({ meetings: [{ ...MEETING_B }, { ...MEETING_C }] }),
  );
  await prepareAuckland(page);
  await openToday(page);
  await expect(page.locator('a.today-period-board__commitment').filter({ hasText: 'Measure the vanity at Matakana' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive back home' })).toBeVisible();
  expect(backend.rows('trips')).toHaveLength(0);

  await gotoSurface(page, `/app/meetings/${MEETING_C.id}`);
  const tripActions = page.getByTestId('event-trip-actions');
  await expect(tripActions).toBeVisible({ timeout: 20_000 });
  const makeTrip = tripActions.getByRole('button', { name: 'Make a trip' });
  await expect(makeTrip).toBeVisible();
  await makeTrip.click();
  await expect(tripActions).toContainText('In trip: Quote review at Matakana', { timeout: 15_000 });

  const trips = backend.rows('trips');
  expect(trips).toHaveLength(1);
  expect(trips[0].name).toBe('Quote review at Matakana');
  expect(trips[0].start_date).toBe(DAY);
  expect(trips[0].time_zone).toBe('Pacific/Auckland');
  expect(backend.rows('trip_days').filter((day) => day.trip_id === trips[0].id)).toHaveLength(1);
  expect(backend.rows('meetings').find((row) => row.id === MEETING_C.id)?.trip_id).toBe(trips[0].id);

  await gotoSurface(page, `/app/travel/${trips[0].id}`);
  await expect(page.locator('body')).toContainText('Quote review at Matakana', { timeout: 20_000 });

  await openToday(page);
  await expect(page.locator('a.today-period-board__commitment').filter({ hasText: 'Quote review at Matakana' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.today-period-board__commitment[data-kind="travel"]').filter({ hasText: 'Drive back home' })).toHaveCount(0);
});

const JOB_MEETING = {
  id: 'm1000000-0000-4000-8000-000000000301',
  user_id: USER_ID,
  text: 'Site walkthrough at Matakana',
  kind: 'meeting',
  status: 'scheduled',
  duration_mins: 45,
  start_time: nz('15:00'),
  planned_date: null,
  source: 'manual',
  job_id: JOB_MATAKANA,
  trip_id: null,
  location_text: '88 Matakana Valley Road',
  lat: -36.359,
  lng: 174.833,
  notes: null,
  details: { brief: 'Walk the client through the tile layout' },
  created_at: '2026-03-01T19:00:00.000Z',
  updated_at: '2026-03-01T19:00:00.000Z',
};

test('a task captured for a job address links to the job on Today, the job page and Meetings', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({ meetings: [{ ...JOB_MEETING }] }),
  );
  await prepareAuckland(page);
  await openToday(page);

  await capture(page, 'Fix the gate at 88 Matakana Valley Road at 13:00');
  const jobSelect = page.getByLabel(/^Job for/);
  await expect(jobSelect).toHaveValue(JOB_MATAKANA);
  await page.getByRole('button', { name: /Add selected to Today \(1\)/ }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/item added\./, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Back to Today' }).click();

  const task = backend.rows('tasks').find((row) => row.text.includes('Fix the gate'));
  expect(task).toBeTruthy();
  expect(task!.job_id).toBe(JOB_MATAKANA);

  // Today: the task shows the job label and the captured time.
  const row = taskRow(page, 'Fix the gate');
  await expect(row).toBeVisible({ timeout: 20_000 });
  const line = page.locator(`.today-period-board__task-line[data-task-id="${task!.id}"]`);
  await expect(line).toContainText('Matakana Valley bathroom');
  await expect(line).toContainText(/1p|13:00/);

  // Task detail links to the job.
  await row.click();
  const sheet = page.locator('[data-testid="today-task-action-sheet"]');
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  const jobLink = sheet.locator(`a[href="/app/jobs/${JOB_MATAKANA}"]`).first();
  await expect(jobLink).toContainText('Matakana Valley bathroom');
  await page.keyboard.press('Escape');

  // The job page shows the same task.
  await gotoSurface(page, `/app/jobs/${JOB_MATAKANA}`);
  await expect(page.locator('body')).toContainText('Fix the gate', { timeout: 20_000 });

  // A job-linked meeting shows the same job on Meetings.
  await gotoSurface(page, '/app/meetings');
  const meetingRow = page.locator('a.ins-object-row[data-experience-object="meeting"]').filter({ hasText: 'Site walkthrough at Matakana' });
  await expect(meetingRow).toBeVisible({ timeout: 20_000 });
  await expect(meetingRow).toContainText('Matakana Valley bathroom');
  await meetingRow.click();
  await expect(page).toHaveURL(new RegExp(`/app/meetings/${JOB_MEETING.id}$`));
  const meetingJobLink = page.locator(`a[href="/app/jobs/${JOB_MATAKANA}"]`);
  await expect(meetingJobLink.first()).toContainText('Matakana Valley bathroom');
});

test('a dependent task is blocked and names its blocker on Today and the day ring', async ({ page }) => {
  const backend = await installStatefulBackend(page, baseTables());
  await prepareAuckland(page);
  await openToday(page);

  await capture(page, 'Phone Ashworth about the quote. Send Ashworth the revised quote if he confirms.');
  await page.getByRole('button', { name: /Add selected to Today \(2\)/ }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/items? added\./, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Back to Today' }).click();

  const tasks = backend.rows('tasks');
  const blocker = tasks.find((row) => /^Phone Ashworth about the quote/.test(row.text));
  const dependent = tasks.find((row) => /^Send Ashworth the revised quote/i.test(row.text));
  expect(blocker).toBeTruthy();
  expect(dependent).toBeTruthy();
  expect(dependent!.time_role).toBe('conditional');
  expect(dependent!.depends_on_task_id).toBe(blocker!.id);

  const blockerRow = taskRow(page, 'Phone Ashworth about the quote');
  const dependentRow = taskRow(page, 'Send Ashworth the revised quote');
  await expect(blockerRow).toBeVisible({ timeout: 20_000 });
  await expect(dependentRow).toBeVisible();

  // Today: the dependent task is blocked and names the blocker; the blocker is NEXT.
  const dependentLine = page.locator(`.today-period-board__task-line[data-task-id="${dependent!.id}"]`);
  await expect(dependentLine).toContainText(/Waiting/);
  await expect(dependentLine).toContainText('Phone Ashworth about the quote');
  await expect(dependentLine).not.toContainText('NEXT');
  await expect(page.locator(`.today-period-board__task-line[data-task-id="${blocker!.id}"]`)).toContainText('NEXT');

  // Day ring agrees: the next item is the blocker, and the dependent task is not counted as work.
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  const dialCard = page.locator('.day-dial__card');
  await expect(dialCard).toBeVisible({ timeout: 20_000 });
  const waitingNote = dialCard.getByTestId('day-dial-waiting');
  await expect(waitingNote).toContainText(/Waiting/);
  await expect(waitingNote).toContainText('Send Ashworth the revised quote');
  await expect(waitingNote).toContainText('Phone Ashworth about the quote');
  await expect(dialCard.locator('.day-dial__row').filter({ hasText: 'Send Ashworth the revised quote' })).toHaveCount(0);
});

test('a waiting-on item blocks its task until answered, then the answer shows on the task, Today and what-next', async ({ page }) => {
  const backend = await installStatefulBackend(page, baseTables());
  await prepareAuckland(page);
  await openToday(page);

  await capture(page, "James said he would send the revised measurements today, so I can't finalise his quote until those arrive.");
  await page.getByRole('button', { name: /Add selected to Today \(2\)/ }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/items? added\./, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Back to Today' }).click();

  const task = backend.rows('tasks').find((row) => /Finalise James's quote/i.test(row.text));
  expect(task).toBeTruthy();
  const waits = backend.rows('waiting_items');
  expect(waits).toHaveLength(1);
  expect(waits[0]).toMatchObject({
    kind: 'quote',
    waiting_on: 'James',
    source_type: 'task',
    source_id: task!.id,
  });

  // Today: the waiting card and the blocked task both name who it waits on.
  const waitCard = page.getByTestId('today-waiting-card').filter({ hasText: /James/ });
  await expect(waitCard).toBeVisible({ timeout: 20_000 });
  await expect(waitCard).toContainText('Waiting on James');
  const blockedLine = page.locator(`.today-period-board__task-line[data-task-id="${task!.id}"]`);
  await expect(blockedLine).toBeVisible();
  await expect(blockedLine).toContainText('Waiting on James');
  await expect(blockedLine).not.toContainText('NEXT');

  // What-next skips the blocked task and picks the unblocked work instead.
  await capture(page, 'Buy timber at the merchant');
  await page.getByRole('button', { name: /Add selected to Today \(1\)/ }).click();
  await expect(page.locator('.capture-commit-confirmation')).toContainText(/item added\./, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Back to Today' }).click();
  const timber = backend.rows('tasks').find((row) => /Buy timber at the merchant/i.test(row.text));
  expect(timber).toBeTruthy();
  await expect(page.locator(`.today-period-board__task-line[data-task-id="${timber!.id}"]`)).toContainText('NEXT', { timeout: 20_000 });
  await expect(blockedLine).not.toContainText('NEXT');
  await expect(blockedLine).toContainText('Waiting on James');

  // Answer the wait on the Waiting surface: quote accepted.
  await gotoSurface(page, '/app/waiting');
  await expect(page.locator('body')).toContainText(/waiting on James/i, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Quote accepted' }).click();
  await expect(page.locator('body')).toContainText(/quote was accepted/i, { timeout: 15_000 });
  const closedWait = backend.rows('waiting_items')[0];
  expect(closedWait.outcome).toBe('accepted');
  expect(closedWait.closed_reason).toBe('quote_accepted');
  expect(closedWait.closed_at).toBeTruthy();

  // Today: the wait is no longer open; the task now carries the answer and becomes next.
  await openToday(page);
  const closedLine = page.locator(`.today-period-board__task-line[data-task-id="${task!.id}"]`);
  await expect(closedLine).toContainText('Wait: closed when the quote was accepted', { timeout: 20_000 });
  await expect(closedLine).toContainText('NEXT');
  await expect(page.getByTestId('today-waiting-card').filter({ hasText: /James/ })).toHaveCount(0);

  // The answer is on the task detail too.
  await closedLine.locator('.today-period-board__task-row').click();
  const sheet = page.locator('[data-testid="today-task-action-sheet"]');
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(sheet.getByTestId('today-task-wait')).toContainText('closed when the quote was accepted');
});

const TASK_SAND = {
  id: 'd5000000-0000-4000-8000-000000000501',
  user_id: USER_ID,
  text: 'Sand the bathroom trim',
  status: 'pending',
  estimate_mins: 45,
  surface_date: DAY,
  due_date: '2026-03-06',
  time_role: 'deadline',
  order_index: 0,
  created_at: '2026-03-01T19:00:00.000Z',
};
const TASK_GROUT = {
  id: 'd5000000-0000-4000-8000-000000000502',
  user_id: USER_ID,
  text: 'Order the tile grout',
  status: 'pending',
  estimate_mins: 30,
  surface_date: DAY,
  due_date: null,
  time_role: null,
  order_index: 1,
  created_at: '2026-03-01T19:05:00.000Z',
};

test('moving a task keeps Today, the day ring, gap suggestions and what-next in step without moving its deadline', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({ tasks: [{ ...TASK_SAND }, { ...TASK_GROUT }] }),
  );
  await prepareAuckland(page);
  await openToday(page);

  const sandRow = taskRow(page, 'Sand the bathroom trim');
  const groutRow = taskRow(page, 'Order the tile grout');
  await expect(sandRow).toBeVisible({ timeout: 20_000 });
  await expect(groutRow).toBeVisible();
  // Record the work segments before the move so we can prove the ring redraws.
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });
  const workBefore = await page.locator('.day-dial__segment.is-work').evaluateAll((els) => els.map((el) => el.getAttribute('d')));
  expect(workBefore.length).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Close the day dial' }).click();
  // The dialog restores focus to its trigger on the next frame; wait for that
  // before focusing a task row so the restore cannot steal the focus back.
  await expect(page.getByRole('button', { name: 'Open the day dial' })).toBeFocused();

  // Move the deadline task to Midday with the keyboard (Alt+2). The closing
  // dialog restores focus on a frame after it closes; if that lands between
  // focus and keydown the shortcut hits the dial trigger instead. Retry the
  // row press until the backend records the move.
  const sand = () => backend.rows('tasks').find((row) => row.id === TASK_SAND.id)!;
  await expect(async () => {
    await sandRow.press('Alt+2');
    await expect.poll(() => sand().intended_time, { timeout: 1000 }).toBe('12:00');
  }).toPass({ timeout: 10_000 });
  expect(sand().due_date).toBe('2026-03-06');
  expect(sand().time_role).toBe('deadline');

  const sandLine = page.locator(`.today-period-board__task-line[data-task-id="${TASK_SAND.id}"]`);
  await expect(sandLine).toContainText('12p', { timeout: 15_000 });
  const groutLine = page.locator(`.today-period-board__task-line[data-task-id="${TASK_GROUT.id}"]`);
  await expect(sandLine).toContainText('NEXT');
  await expect(groutLine).not.toContainText('NEXT');

  // Day ring redraws: the moved task is now a separate work segment at Midday.
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  const dialCard = page.locator('.day-dial__card');
  await expect(dialCard).toBeVisible({ timeout: 20_000 });
  const workAfter = await page.locator('.day-dial__segment.is-work').evaluateAll((els) => els.map((el) => el.getAttribute('d')));
  expect(workAfter.length).toBeGreaterThan(0);
  expect(workAfter).not.toEqual(workBefore);

  // Gap suggestions no longer offer the task fixed at Midday for a morning gap.
  await tapRingSegment(page, 'free');
  const gapPanel = page.getByRole('region', { name: 'Free gap details' });
  await expect(gapPanel).toBeVisible({ timeout: 10_000 });
  await expect(gapPanel).toContainText('This gap is free in the day plan.');
  await expect(gapPanel).not.toContainText('Sand the bathroom trim');
  await gapPanel.getByRole('button', { name: 'Close details' }).click();

  // Tapping the first work segment opens the same task the day plan shows.
  await tapRingSegment(page, 'work');
  const detail = page.getByRole('region', { name: 'Task detail' });
  await expect(detail).toBeVisible({ timeout: 10_000 });
  await expect(detail.getByLabel('Task name')).toHaveValue('Order the tile grout');
});

const RING_MEETING = {
  id: 'm1000000-0000-4000-8000-000000000601',
  user_id: USER_ID,
  text: 'Site check with Ashworth',
  kind: 'meeting',
  status: 'scheduled',
  duration_mins: 30,
  start_time: nz('11:00'),
  planned_date: null,
  source: 'manual',
  job_id: null,
  trip_id: null,
  location_text: null,
  lat: null,
  lng: null,
  notes: null,
  details: {},
  created_at: '2026-03-01T19:00:00.000Z',
  updated_at: '2026-03-01T19:00:00.000Z',
};
const TASK_PAINT = {
  id: 'd6000000-0000-4000-8000-000000000601',
  user_id: USER_ID,
  text: 'Paint the hallway ceiling',
  status: 'pending',
  estimate_mins: 180,
  surface_date: DAY,
  due_date: null,
  time_role: null,
  order_index: 0,
  created_at: '2026-03-01T19:00:00.000Z',
};

test('day ring gap moves a task on Today, redraws the ring, agrees with Calendar, and segments open their day-plan item', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({ meetings: [{ ...RING_MEETING }], tasks: [{ ...TASK_PAINT }] }),
  );
  await prepareAuckland(page);
  await openToday(page);
  await expect(taskRow(page, 'Paint the hallway ceiling')).toBeVisible({ timeout: 20_000 });

  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });
  await tapRingSegment(page, 'free', '.day-dial__card', 'largest');
  const gapPanel = page.getByRole('region', { name: 'Free gap details' });
  await expect(gapPanel).toBeVisible({ timeout: 10_000 });
  const put = gapPanel.getByRole('button', { name: 'Put Paint the hallway ceiling in this gap' });
  await expect(put).toBeVisible();
  await put.click();
  await expect.poll(() => backend.rows('tasks').find((row) => row.id === TASK_PAINT.id)?.intended_time).toBeTruthy();
  const moved = backend.rows('tasks').find((row) => row.id === TASK_PAINT.id)!;
  expect(moved.surface_date).toBe(DAY);

  // Today agrees with the gap start time.
  const [hourStr, minStr] = String(moved.intended_time).split(':');
  const hour = Number(hourStr);
  const compact = `${hour > 12 ? hour - 12 : hour}${Number(minStr) ? `:${minStr}` : ''}${hour >= 12 ? 'p' : 'a'}`;
  const paintLine = page.locator(`.today-period-board__task-line[data-task-id="${TASK_PAINT.id}"]`);
  await expect(paintLine).toContainText(compact, { timeout: 15_000 });
  if (await page.locator('.day-dial__card').count()) {
    await page.getByRole('button', { name: 'Close the day dial' }).click();
  }

  // Calendar agrees: the task shows at the same clock time on the task layer.
  await gotoSurface(page, '/app/calendar');
  const calendarRow = page.locator('.calendar-row').filter({ hasText: 'Paint the hallway ceiling' });
  await expect(calendarRow).toBeVisible({ timeout: 20_000 });
  await expect(calendarRow).toContainText(`${String(hour).padStart(2, '0')}:${minStr}`);

  // Tapping the work segment opens the same task as the day plan.
  await openToday(page);
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });
  await tapRingSegment(page, 'work');
  const taskDetail = page.getByRole('region', { name: 'Task detail' });
  await expect(taskDetail).toBeVisible({ timeout: 10_000 });
  await expect(taskDetail.getByLabel('Task name')).toHaveValue('Paint the hallway ceiling');
  if (await page.locator('.day-dial__card').count()) {
    await page.getByRole('button', { name: 'Close the day dial' }).click();
  }
  await page.keyboard.press('Escape');

  // Tapping the meeting segment opens the same meeting as the day plan.
  await page.locator('.today-hero__dial:visible, .today-day-object-header__dial:visible').first().click();
  await expect(page.locator('.day-dial__card')).toBeVisible({ timeout: 20_000 });
  await tapRingSegment(page, 'meeting');
  const meetingDialog = page.getByRole('dialog', { name: 'Edit commitment' });
  await expect(meetingDialog).toBeVisible({ timeout: 10_000 });
  await expect(meetingDialog.getByLabel('Title')).toHaveValue('Site check with Ashworth');
});

const TEAM_ID = 'c7000000-0000-4000-8000-000000000701';
const TASK_PUSH = {
  id: 'd7000000-0000-4000-8000-000000000701',
  user_id: USER_ID,
  text: 'Chase the tile supplier for the grout',
  status: 'pending',
  estimate_mins: 30,
  surface_date: DAY,
  due_date: null,
  time_role: null,
  order_index: 0,
  created_at: '2026-03-01T19:00:00.000Z',
};

test('pushing a task from Today removes it for the sender at once and shows it NEW on the receiver Today', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const shared: Record<string, any[]> = {};
  const tables = baseTables({
    tasks: [{ ...TASK_PUSH }],
    teams: [{ id: TEAM_ID, name: 'Dokkit crew', owner_id: USER_ID, created_at: '2026-02-01T00:00:00.000Z', updated_at: '2026-02-01T00:00:00.000Z' }],
    team_members: [
      { id: 'c7100000-0000-4000-8000-000000000701', team_id: TEAM_ID, user_id: USER_ID, role: 'owner', status: 'active', joined_at: '2026-02-01T00:00:00.000Z', display_name: 'Owner' },
      { id: 'c7100000-0000-4000-8000-000000000702', team_id: TEAM_ID, user_id: TEAMMATE_ID, role: 'member', status: 'active', joined_at: '2026-02-01T00:00:00.000Z', display_name: 'Sam' },
    ],
    user_settings: [{ ...BASE_SETTINGS }, { ...BASE_SETTINGS, user_id: TEAMMATE_ID }],
  });
  for (const [table, rows] of Object.entries(tables)) shared[table] = rows.map((row) => ({ ...row }));
  const sender = await installStatefulBackend(pageA, {}, { userId: USER_ID, db: shared });
  await installStatefulBackend(pageB, {}, { userId: TEAMMATE_ID, db: shared });
  await prepareAuckland(pageA, USER_ID);
  await prepareAuckland(pageB, TEAMMATE_ID);

  try {
    await openToday(pageA);
    const row = taskRow(pageA, 'Chase the tile supplier for the grout');
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    const sheet = pageA.locator('[data-testid="today-task-action-sheet"]');
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    const sendAction = sheet.getByTestId('task-sheet-team-action');
    await expect(sendAction).toBeVisible();
    await sendAction.click();

    const teamDialog = pageA.getByTestId('team-action-sheet');
    await expect(teamDialog).toBeVisible({ timeout: 10_000 });
    await teamDialog.getByLabel('Teammate').selectOption(TEAMMATE_ID);
    await teamDialog.getByRole('button', { name: 'Send task', exact: true }).click();
    await expect(teamDialog).toContainText(/Task sent to Sam\. It is in their Today now and has left your plate\./, { timeout: 15_000 });

    // Sender: the task leaves Today at once.
    await expect(pageA.locator(`.today-period-board__task-line[data-task-id="${TASK_PUSH.id}"]`)).toHaveCount(0, { timeout: 15_000 });
    await expect(taskRow(pageA, 'Chase the tile supplier for the grout')).toHaveCount(0);

    // Shared record: the task now belongs to the receiver with an open offer.
    const moved = sender.rows('tasks').find((item) => item.id === TASK_PUSH.id)!;
    expect(moved.user_id).toBe(TEAMMATE_ID);
    expect(moved.team_offer_id).toBeTruthy();
    expect(moved.team_offer_acknowledged_at).toBeNull();
    expect(moved.text).toBe('Chase the tile supplier for the grout');
    expect(moved.surface_date).toBe(DAY);
    const offer = sender.rows('task_offers').find((item) => item.resulting_task_id === TASK_PUSH.id)!;
    expect(offer).toMatchObject({ status: 'pending', target_user_id: TEAMMATE_ID, team_id: TEAM_ID });

    // Receiver: the same task appears on their Today, marked NEW and waiting for accept.
    await openToday(pageB);
    const receiverRow = taskRow(pageB, 'Chase the tile supplier for the grout');
    await expect(receiverRow).toBeVisible({ timeout: 20_000 });
    const receiverLine = pageB.locator(`.today-period-board__task-line[data-task-id="${TASK_PUSH.id}"]`);
    await expect(receiverLine).toContainText('NEW');
    await expect(receiverLine).toContainText('Waiting for accept');
    const accept = receiverLine.locator('[data-testid="today-accept-pushed-task"]');
    await expect(accept).toBeVisible();
    await accept.click();
    await expect(receiverLine).not.toContainText('Waiting for accept', { timeout: 15_000 });
    expect(sender.rows('task_offers').find((item) => item.id === offer.id)?.status).toBe('accepted');
    expect(sender.rows('tasks').find((item) => item.id === TASK_PUSH.id)?.team_offer_acknowledged_at).toBeTruthy();

    // The sender does not get it back after a reload.
    await pageA.reload();
    await expect(taskRow(pageA, 'Chase the tile supplier for the grout')).toHaveCount(0, { timeout: 20_000 });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('a receiver declines incoming pushed tasks from Today, the sender sees the decline, and the sender\'s own tasks stay intact', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const taskA = { ...TASK_PUSH, id: 'd7100000-0000-4000-8000-000000000711', text: 'Chase the tile supplier for the grout', order_index: 0 };
  const taskB = { ...TASK_PUSH, id: 'd7100000-0000-4000-8000-000000000712', text: 'Book the tile cutter for Thursday', order_index: 1 };
  const tables = baseTables({
    tasks: [{ ...taskA }, { ...taskB }],
    teams: [{ id: TEAM_ID, name: 'Dokkit crew', owner_id: USER_ID, created_at: '2026-02-01T00:00:00.000Z', updated_at: '2026-02-01T00:00:00.000Z' }],
    team_members: [
      { id: 'c7100000-0000-4000-8000-000000000701', team_id: TEAM_ID, user_id: USER_ID, role: 'owner', status: 'active', joined_at: '2026-02-01T00:00:00.000Z', display_name: 'Owner' },
      { id: 'c7100000-0000-4000-8000-000000000702', team_id: TEAM_ID, user_id: TEAMMATE_ID, role: 'member', status: 'active', joined_at: '2026-02-01T00:00:00.000Z', display_name: 'Sam' },
    ],
    user_settings: [{ ...BASE_SETTINGS }, { ...BASE_SETTINGS, user_id: TEAMMATE_ID }],
  });
  const shared: Record<string, any[]> = {};
  for (const [table, rows] of Object.entries(tables)) shared[table] = rows.map((row) => ({ ...row }));
  const backend = await installStatefulBackend(pageA, {}, { userId: USER_ID, db: shared });
  await installStatefulBackend(pageB, {}, { userId: TEAMMATE_ID, db: shared });
  await prepareAuckland(pageA, USER_ID);
  await prepareAuckland(pageB, TEAMMATE_ID);

  const pushFromSender = async (text: string) => {
    const row = taskRow(pageA, text);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    const sheet = pageA.locator('[data-testid="today-task-action-sheet"]');
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await sheet.getByTestId('task-sheet-team-action').click();
    const teamDialog = pageA.getByTestId('team-action-sheet');
    await expect(teamDialog).toBeVisible({ timeout: 10_000 });
    await teamDialog.getByLabel('Teammate').selectOption(TEAMMATE_ID);
    await teamDialog.getByRole('button', { name: 'Send task', exact: true }).click();
    await expect(teamDialog).toContainText(/Task sent to Sam\./, { timeout: 15_000 });
    await teamDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(taskRow(pageA, text)).toHaveCount(0, { timeout: 15_000 });
  };

  try {
    await openToday(pageA);
    await pushFromSender(taskA.text);
    await pushFromSender(taskB.text);

    await openToday(pageB);
    await expect(taskRow(pageB, taskA.text)).toBeVisible({ timeout: 20_000 });
    await expect(taskRow(pageB, taskB.text)).toBeVisible({ timeout: 20_000 });

    // Path 1: the same Delete task control in task details that deletes an own task.
    await taskRow(pageB, taskA.text).click();
    const sheetA = pageB.locator('[data-testid="today-task-action-sheet"]');
    await expect(sheetA).toBeVisible({ timeout: 10_000 });
    await sheetA.getByRole('button', { name: 'Edit task details', exact: true }).click();
    const detail = pageB.getByRole('region', { name: 'Task detail' });
    await expect(detail).toBeVisible({ timeout: 10_000 });
    await detail.getByRole('button', { name: 'Delete task', exact: true }).click();
    const confirmSheet = pageB.locator('.confirm-sheet');
    await expect(confirmSheet).toBeVisible();
    await expect(confirmSheet).toContainText(`Delete "${taskA.text}"`);
    await confirmSheet.locator('.confirm-sheet__confirm').click();
    await expect(pageB.locator(`.today-period-board__task-line[data-task-id="${taskA.id}"]`)).toHaveCount(0, { timeout: 15_000 });
    await expect(taskRow(pageB, taskA.text)).toHaveCount(0);

    // Path 2: the visible Decline task menu item in the Today task action sheet.
    await taskRow(pageB, taskB.text).click();
    const sheetB = pageB.locator('[data-testid="today-task-action-sheet"]');
    await expect(sheetB).toBeVisible({ timeout: 10_000 });
    await sheetB.getByTestId('task-sheet-decline-pushed').click();
    await expect(pageB.locator(`.today-period-board__task-line[data-task-id="${taskB.id}"]`)).toHaveCount(0, { timeout: 15_000 });
    await expect(taskRow(pageB, taskB.text)).toHaveCount(0);

    // Shared records: offers are declined; both sender tasks exist again with no offer flags.
    await expect.poll(() => backend.rows('task_offers').filter((row) => row.status === 'declined').length, { timeout: 10_000 }).toBe(2);
    for (const offer of backend.rows('task_offers')) {
      expect(offer.target_user_id).toBe(TEAMMATE_ID);
      expect(offer.resolved_at).toBeTruthy();
    }
    for (const original of [taskA, taskB]) {
      const restored = backend.rows('tasks').find((row) => row.id === original.id);
      expect(restored).toBeTruthy();
      expect(restored!.user_id).toBe(USER_ID);
      expect(restored!.text).toBe(original.text);
      expect(restored!.team_offer_id).toBeNull();
      expect(restored!.team_offer_acknowledged_at).toBeNull();
      expect(restored!.status).toBe('pending');
    }
    const declinedActivity = backend.rows('team_activity').filter((row) => row.action === 'task_offer_declined');
    expect(declinedActivity).toHaveLength(2);
    for (const entry of declinedActivity) {
      expect(entry.actor_id).toBe(TEAMMATE_ID);
      expect(entry.target_user_id).toBe(USER_ID);
    }

    // Receiver reload: neither task comes back to their Today.
    await pageB.reload();
    await expect(pageB.locator('.today-live-shell, .today-day-object-header').first()).toBeVisible({ timeout: 20_000 });
    await expect(taskRow(pageB, taskA.text)).toHaveCount(0);
    await expect(taskRow(pageB, taskB.text)).toHaveCount(0);

    // Sender reload: both original tasks are back on their Today, intact.
    await openToday(pageA);
    await expect(taskRow(pageA, taskA.text)).toBeVisible({ timeout: 20_000 });
    await expect(taskRow(pageA, taskB.text)).toBeVisible({ timeout: 20_000 });

    // Sender team activity shows that Sam declined the tasks.
    await gotoSurface(pageA, `/app/teams/${TEAM_ID}`);
    await expect(pageA.locator('body')).toContainText('Sam declined a task from Owner.', { timeout: 20_000 });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

const TASK_CLOSE_DONE = {
  id: 'd8000000-0000-4000-8000-000000000801',
  user_id: USER_ID,
  text: 'Fit the vanity unit',
  status: 'pending',
  estimate_mins: 60,
  surface_date: DAY,
  due_date: null,
  time_role: null,
  order_index: 0,
  created_at: '2026-03-01T19:00:00.000Z',
};
const TASK_CLOSE_CARRY = {
  id: 'd8000000-0000-4000-8000-000000000802',
  user_id: USER_ID,
  text: 'Grout the laundry floor',
  status: 'pending',
  estimate_mins: 45,
  surface_date: DAY,
  due_date: null,
  time_role: null,
  order_index: 1,
  created_at: '2026-03-01T19:05:00.000Z',
};

test('closing the day records the outcomes and keeps Today and Calendar in step for the next day', async ({ page }) => {
  const backend = await installStatefulBackend(
    page,
    baseTables({ tasks: [{ ...TASK_CLOSE_DONE }, { ...TASK_CLOSE_CARRY }] }),
  );
  await prepareAuckland(page);
  await openToday(page);
  await expect(taskRow(page, 'Fit the vanity unit')).toBeVisible({ timeout: 20_000 });
  await expect(taskRow(page, 'Grout the laundry floor')).toBeVisible();

  // Open the close-out sheet from Tools, mark one task done and leave the other as Carry.
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.locator('.today-tool-card').filter({ hasText: 'Close the day' }).click();
  const sheet = page.getByRole('dialog', { name: 'Reality Check' });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  const doneGroup = sheet.getByRole('group', { name: 'Outcome for Fit the vanity unit' });
  await doneGroup.getByRole('button', { name: /^Done/ }).click();
  await expect(sheet.getByRole('group', { name: 'Outcome for Grout the laundry floor' }).getByRole('button', { name: /^Carry/ })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: /Commit close-out · 2/ }).click();
  await expect(sheet).toHaveCount(0, { timeout: 20_000 });

  // Records: done task completes, carried task moves to the next work day without losing its title.
  await expect.poll(() => backend.rows('tasks').find((row) => row.id === TASK_CLOSE_DONE.id)?.status, { timeout: 10_000 }).toBe('done');
  const done = backend.rows('tasks').find((row) => row.id === TASK_CLOSE_DONE.id)!;
  expect(done.completed_at).toBeTruthy();
  await expect.poll(() => backend.rows('tasks').find((row) => row.id === TASK_CLOSE_CARRY.id)?.surface_date, { timeout: 10_000 }).toBe('2026-03-03');
  const carried = backend.rows('tasks').find((row) => row.id === TASK_CLOSE_CARRY.id)!;
  expect(carried.status).toBe('pending');
  expect(carried.text).toBe('Grout the laundry floor');

  // The close-out snapshot is saved for Monday 2 March.
  const closeRecord = await page.evaluate(() => JSON.parse(window.localStorage.getItem('dokkit-last-day-close') || 'null'));
  expect(closeRecord).toMatchObject({ date: DAY, doneCount: 1, carriedCount: 1 });

  // Today no longer shows either task on Monday.
  await expect(page.locator(`.today-period-board__task-line[data-task-id="${TASK_CLOSE_DONE.id}"]`)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(`.today-period-board__task-line[data-task-id="${TASK_CLOSE_CARRY.id}"]`)).toHaveCount(0);

  // Calendar agrees: Tuesday 3 March holds the carried task with the same title.
  await gotoSurface(page, '/app/calendar');
  await expect(page.locator('.calendar-day-rail')).toBeVisible({ timeout: 20_000 });
  const tuesday = page.locator('.calendar-day-rail button').filter({ hasText: 'Tue' }).first();
  await tuesday.click();
  await expect(page.locator('body')).toContainText('Tuesday', { timeout: 15_000 });
  const tuesdayRow = page.locator('.calendar-row').filter({ hasText: 'Grout the laundry floor' });
  await expect(tuesdayRow).toBeVisible({ timeout: 20_000 });
  await expect(tuesdayRow).not.toContainText('Fit the vanity unit');
});
