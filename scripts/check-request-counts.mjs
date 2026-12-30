import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const failures = [];
const report = [];

function fromCount(text) {
  return (text.match(/\.from\(/g) || []).length;
}

function selectCount(text) {
  return (text.match(/\.select\(/g) || []).length;
}

function sliceBetween(text, start, end) {
  const from = text.indexOf(start);
  if (from < 0) return null;
  const to = text.indexOf(end, from + start.length);
  return to < 0 ? text.slice(from) : text.slice(from, to);
}

function check(name, actual, limit, detail) {
  report.push(`${name}: ${actual} (limit ${limit}) ${detail}`);
  if (actual > limit) failures.push(`${name}: ${actual} exceeds ${limit}`);
}

// Today: loadEverything must keep the critical first-screen wave small, then
// load history, aliases, rules and future planning behind the visible day.
const today = read('components/today/TodayPage.tsx');
const loadEverything = sliceBetween(today, 'async function loadEverything()', '\n  function toggleWorkDay');
if (!loadEverything) failures.push('Today: loadEverything was not found');
else {
  check('Today loadEverything select reads', selectCount(loadEverything), 13, '(old: 15)');
  if (loadEverything.includes('futureMeetingsPromise') || loadEverything.includes('futureEventsPromise')) {
    failures.push('Today: split future meetings/events reads came back');
  }
  const criticalWave = sliceBetween(loadEverything, '] = await Promise.all([', ']);');
  for (const key of ['settingsPromise', 'meetingsPromise', 'eventsPromise', 'jobsPromise']) {
    if (!criticalWave || !criticalWave.includes(key)) failures.push(`Today: ${key} is missing from the critical wave`);
  }
  const visibleDayAt = loadEverything.indexOf('setTodayDataReady(true)');
  const backgroundAt = loadEverything.indexOf('void (async () => {');
  if (visibleDayAt < 0 || backgroundAt < 0) {
    failures.push('Today: critical day and background work are not separated');
  } else {
    const background = loadEverything.slice(backgroundAt);
    for (const key of ['historyPromise', 'aliasesPromise', 'doneJobsPromise', 'futureTripDaysPromise', 'futureTripsPromise']) {
      if (!background.includes(key)) failures.push(`Today: ${key} is missing from the post-paint background work`);
    }
    if (background.indexOf('historyPromise') < 0) failures.push('Today: history read left the background work');
  }
}

// Meetings: the four list reads must stay in one wave.
// Phase B moved the shared page/prefetch loader into lib/speed/screenData.ts.
const screenData = read('lib/speed/screenData.ts');
const meetingsLoad = sliceBetween(screenData, 'async function readMeetingsScreen', 'export function loadMeetingsScreen');
if (!meetingsLoad) failures.push('Meetings: load wave was not found');
else check('Meetings load reads', fromCount(meetingsLoad), 4, '(old: 4 sequential waves)');

// Travel: trip, its days, and settings must start in one wave.
const travel = read('app/travel/[tripId]/page.tsx');
const travelLoad = sliceBetween(travel, 'const [tripResult, daysResult, settingsResult] = await Promise.all([', 'const { data: tripRow');
if (!travelLoad) failures.push('Travel: loadTrip initial wave was not found');
else check('Travel initial reads', fromCount(travelLoad), 3, '(old: 3 sequential waves)');

// Teams: boards for every team must start together, not one team at a time.
const teams = read('lib/teams/dashboard.ts');
if (!teams.includes('const results = await Promise.all(') || !teams.includes('const memberResults = await Promise.all(')) {
  failures.push('Teams: team boards are not read in parallel waves');
}
if (/for \(const team of (managed|teams)\)\s*\{[^}]*await Promise\.all/.test(teams)) {
  failures.push('Teams: sequential team loop came back');
}

// Waits: evidence tables must share one wave and identities must use the batch helper.
const waits = read('lib/intelligence/waitingOnServer.ts');
const waitsEvidence = sliceBetween(waits, 'const [\n    evidenceTasksResult,', ']);');
if (!waitsEvidence || !waitsEvidence.includes('readIdentities([...targetIds, userId])')) {
  failures.push('Waits: evidence reads are not in one wave');
}
if (waits.includes('getUserById')) failures.push('Waits: per-user getUserById lookup came back');
if (!waits.includes('batchUserIdentities(supabaseAdmin, userIds)')) {
  failures.push('Waits: batched identity lookup is missing');
}

for (const line of report) console.log(line);
if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}
console.log('Request-count checks: pass');
