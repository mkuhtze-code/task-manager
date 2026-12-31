/**
 * Help tutorials — the in-app copy of the six walkthroughs on dokkit.space.
 *
 * The same six slugs, titles, promises, steps and tips as
 * `dokkit-site/components/site/tutorials.ts`, with one in-app action per step
 * so the person can open the real screen from the tutorial.
 *
 * A step never blocks capture or changes how the app works. `detect` names the
 * real action that can safely mark the step done; every step can also be ticked
 * by hand and skipped.
 */

import type { Trade } from '@/lib/onboardingTypes';

export type HelpActivityKind = 'today' | 'capture' | 'meeting' | 'job' | 'calendar';

export type TutorialStatusLine = {
  line: string;
  meaning: string;
};

export type TutorialStep = {
  id: string;
  title: string;
  body: string;
  /** The real app screen this step opens. */
  tryIt: {
    href: string;
    /** Short line shown in the in-app cue on the target screen. */
    hint: string;
  };
  /** Real action that marks this step done, when it can be detected safely. */
  detect?: HelpActivityKind;
};

export type Tutorial = {
  slug: string;
  number: string;
  title: string;
  promise: string;
  when: string;
  minutes: number;
  intro: string;
  steps: TutorialStep[];
  statusLines?: TutorialStatusLine[];
  tip: string;
};

function href(path: string, params: Record<string, string> = {}): string {
  const search = new URLSearchParams(params);
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

function coach(slug: string, stepId: string): string {
  return `${slug}.${stepId}`;
}

export const tutorials: Tutorial[] = [
  {
    slug: 'capture-anything',
    number: '01',
    title: 'Capture anything in seconds',
    promise: 'A task, a shopping list or a voice note, captured from the yard or the truck.',
    when: 'You are on the tools, in the truck or walking a site, and something must not be forgotten.',
    minutes: 2,
    intro:
      'It is 7:40. You are loading the ute and three things land at once: a client call to make, materials to pick up and an invoice to send. Capture takes all three in one go.',
    steps: [
      {
        id: 'open',
        title: 'Open Capture',
        body:
          'In Dokkit, tap Capture. On Today it is the pill at the bottom of the screen. On Jobs, Meetings and Travel the same control sits above the nav and changes its name to suit the screen.',
        tryIt: {
          href: href('/', { capture: '1', coach: coach('capture-anything', 'open') }),
          hint: 'Capture is open. Close it, or go on to the next step.',
        },
        detect: 'today',
      },
      {
        id: 'type',
        title: 'Say it or type it as you would say it',
        body:
          'Type into Capture, or tap the microphone to dictate. Speech goes in as you speak. If your browser cannot dictate, type instead. For example: “Call Henderson about the roof quote tomorrow at 9. Shopping list: screws, flashing, sealant. Remind me to invoice the Taylor job Friday.”',
        tryIt: {
          href: href('/', {
            capture: '1',
            draft:
              'Call Henderson about the roof quote tomorrow at 9. Shopping list: screws, flashing, sealant. Remind me to invoice the Taylor job Friday.',
            coach: coach('capture-anything', 'type'),
          }),
          hint: 'An example day dump is ready in Capture. Change it to fit your own day.',
        },
      },
      {
        id: 'review',
        title: 'Check the review cards',
        body:
          'Dokkit reads the dump and shows what it thinks you meant: a task, a list with items, a reminder with a day. Each card has a tick. Open a card to change the wording, add a time estimate or a note. On a list card you can edit the items. Nothing is saved yet. Optional suggestions only apply if you accept them. Any learned time comes from your past work.',
        tryIt: {
          href: href('/', {
            capture: '1',
            draft:
              'Call Henderson about the roof quote tomorrow at 9. Shopping list: screws, flashing, sealant. Remind me to invoice the Taylor job Friday.',
            coach: coach('capture-anything', 'review'),
          }),
          hint: 'The example is ready. Check the review cards, then add it.',
        },
      },
      {
        id: 'add',
        title: 'Add it to Today',
        body:
          'Tap Add selected to Today. The task lands on Today, the list stays together as one list, and the reminder waits for its day. Close the sheet and get back to the ute.',
        tryIt: {
          href: href('/', {
            capture: '1',
            draft:
              'Call Henderson about the roof quote tomorrow at 9. Shopping list: screws, flashing, sealant. Remind me to invoice the Taylor job Friday.',
            coach: coach('capture-anything', 'add'),
          }),
          hint: 'Add the example to Today. This step ticks itself when the capture is saved.',
        },
        detect: 'capture',
      },
    ],
    tip:
      'A list is just plain words. “Shopping list: milk, bread” or “put screws on the materials list” both work. Ask “what’s on the shopping list?” to read it back.',
  },
  {
    slug: 'shape-your-day',
    number: '02',
    title: 'Shape your day',
    promise: 'See what fits, what comes next, and what moves when the day changes.',
    when: 'You start the morning with a full day, or the weather turns and the plan has to change.',
    minutes: 2,
    intro:
      'The morning looks full. Then rain sets in and the roof job cannot start. Today is built so the plan can change without you rebuilding it from scratch.',
    steps: [
      {
        id: 'start',
        title: 'Start on Today',
        body:
          'Open Dokkit to Today. Morning, Midday, Afternoon and Evening show the work in each part of the day. The ring at the top says how much workday is left, and the capacity bar shows how much is committed. An empty day stays open. Work stays in Work Dokkit couldn’t place only when a real constraint, a dependency or missing information blocks it. Due later reminders wait until their due date.',
        tryIt: {
          href: href('/', { coach: coach('shape-your-day', 'start') }),
          hint: 'Today is open. Look at the ring, the capacity bar and the periods.',
        },
        detect: 'today',
      },
      {
        id: 'next',
        title: 'Look for NEXT',
        body:
          'One task is marked NEXT. It is Dokkit’s answer to “what should I do now?”, based on time, place, jobs and what is due. If it does not suit, open the task actions and tap Not this one. Dokkit offers the next one.',
        tryIt: {
          href: href('/', { coach: coach('shape-your-day', 'next') }),
          hint: 'Find the task marked NEXT, or use Not this one on a task.',
        },
      },
      {
        id: 'work',
        title: 'Work in the real day',
        body:
          'Tap Start on a task to time it, and Stop when you finish or when the phone rings. Meetings, jobs and travel show on the same day, so you can see what actually fits around them.',
        tryIt: {
          href: href('/', { coach: coach('shape-your-day', 'work') }),
          hint: 'Start a task, then stop it when you are done.',
        },
      },
      {
        id: 'rain',
        title: 'When rain stops the job',
        body:
          'Open the task actions and tap Carry to another day to move work that can wait. The reason stays clear and the flexible work moves. A 9am site meeting or a fixed commitment stays where it is. If you need to ring the client, tap Capture and add the callback.',
        tryIt: {
          href: href('/', { coach: coach('shape-your-day', 'rain') }),
          hint: 'Open a task’s actions and carry work that can wait.',
        },
      },
      {
        id: 'close',
        title: 'Check in at the end',
        body:
          'Tap Close the day to compare planned and actual. Dokkit learns your usual durations and what tends to carry, so tomorrow starts closer to real life.',
        tryIt: {
          href: href('/', { coach: coach('shape-your-day', 'close') }),
          hint: 'Find Close the day when the work is done.',
        },
      },
    ],
    tip:
      'You do not need to estimate times. Untimed work still gets a soft cost, and the guesses improve as Dokkit sees similar work finish. The day dial previews a gap without moving work. Tap a gap, a booked block or a number to see what makes it up. Selected day lists only work assigned to that date.'
  },
  {
    slug: 'client-call-site-meeting',
    number: '03',
    title: 'Run a client call or site meeting',
    promise: 'Keep the notes and send every follow-up somewhere it gets done.',
    when: 'Before a client call or site visit, or straight after one while it is still fresh.',
    minutes: 2,
    intro:
      'A client rings about a leak, or you walk a site with the builder. The notes are easy to take. The follow-ups are what slip. Meetings keeps both together.',
    steps: [
      {
        id: 'add',
        title: 'Add the call or meeting',
        body:
          'Open Meetings and tap Add meeting. On a phone, the Record button opens the same sheet. Choose the Type: Meeting, Call, Appointment, Inspection, Event, Booking or Commitment. Type a Description like “Call Sarah about the leak at 14 Elm tomorrow 10am” and check the date, time and duration Dokkit picked. Add where, the job and attendees if you know them, then tap Add call or Add meeting.',
        tryIt: {
          href: href('/meetings', {
            new: '1',
            draft: 'Call Sarah about the leak at 14 Elm tomorrow 10am',
            coach: coach('client-call-site-meeting', 'add'),
          }),
          hint: 'The meeting sheet is open with an example. Save it to tick this step.',
        },
        detect: 'meeting',
      },
      {
        id: 'open',
        title: 'Open it when it starts',
        body:
          'Tap the meeting to open it. The Agenda holds what you want to cover. The phone number and place are there to call or get directions.',
        tryIt: {
          href: href('/meetings', { coach: coach('client-call-site-meeting', 'open') }),
          hint: 'Open a meeting from the list.',
        },
      },
      {
        id: 'log',
        title: 'Log it as you go',
        body:
          'In Call notes or Notes & media, choose who is speaking: Customer, Us or Note. Type one line, or attach a voice note or photo, then tap Save. On a call, short notes beat a perfect transcript.',
        tryIt: {
          href: href('/meetings', { coach: coach('client-call-site-meeting', 'log') }),
          hint: 'Open a meeting and add a call note.',
        },
      },
      {
        id: 'followups',
        title: 'Turn what was said into follow-ups',
        body:
          'Open Follow-ups (or Decisions & actions). Each thing you owe or need becomes an action. Add it, and send it to Today with a time estimate so it does not vanish into a notebook.',
        tryIt: {
          href: href('/meetings', { coach: coach('client-call-site-meeting', 'followups') }),
          hint: 'Open Follow-ups and add one action.',
        },
      },
      {
        id: 'hang',
        title: 'Leave nothing hanging',
        body:
          'The Meetings stand shows your open actions, so you can see what is still owed. When you finish an action in Today, it closes here too.',
        tryIt: {
          href: href('/meetings', { coach: coach('client-call-site-meeting', 'hang') }),
          hint: 'Check the open actions on Meetings.',
        },
      },
    ],
    tip:
      'Write only what you must do or remember. Dokkit links the notes, people, job and place in one record. A meeting time is optional. Voice sources are found on this device only and the choice can be remembered here. In an export, transcripts use the connected provider. PDF photos are re-encoded; an Evidence Package keeps your originals. Actions not yet in your task list count as open loops.'
  },
  {
    slug: 'call-to-job',
    number: '04',
    title: 'Turn a call into a job with tasks and a quote',
    promise: 'One call becomes a job, the work it needs, and a quote you can track to yes or no.',
    when: 'Someone rings about work you have not quoted yet, and you want the job ready before the next visit.',
    minutes: 2,
    intro:
      'A client rings about a kitchen. You write a few details on the back of a docket, and by Friday nobody remembers who was meant to price it. Here is the same call, kept properly.',
    steps: [
      {
        id: 'capture',
        title: 'Capture the call first',
        body:
          'With the customer on the phone, tap Capture and get the details down: “Kitchen renovation — 12 Rata Street, measure and quote Thursday, client Sarah.” Missing a detail is fine. The point is that it is out of your head.',
        tryIt: {
          href: href('/', {
            capture: '1',
            draft: 'Kitchen renovation — 12 Rata Street, measure and quote Thursday, client Sarah',
            coach: coach('call-to-job', 'capture'),
          }),
          hint: 'Capture is open with the call details. Add it to Today to tick this step.',
        },
        detect: 'capture',
      },
      {
        id: 'job',
        title: 'Make the job',
        body:
          'Open Jobs and tap New job. Add the Job name, the Client, the Site / location, and a scheduled date if you have one, then tap Save. Short names like “Henderson kitchen” are easiest to find later.',
        tryIt: {
          href: href('/jobs', {
            new: '1',
            name: 'Henderson kitchen',
            client: 'Sarah',
            location: '12 Rata Street',
            coach: coach('call-to-job', 'job'),
          }),
          hint: 'New job is open with an example. Save it to tick this step.',
        },
        detect: 'job',
      },
      {
        id: 'tasks',
        title: 'Put the tasks in the job',
        body:
          'Tap the job to open it and tap Add task to add the first steps: measure, price materials, book the sparky. When you capture a task, link it to the job from the task’s Job field. The job now gathers all its work in one view.',
        tryIt: {
          href: href('/jobs', { coach: coach('call-to-job', 'tasks') }),
          hint: 'Open a job and add its first task.',
        },
      },
      {
        id: 'quote',
        title: 'Keep the quote visible',
        body:
          'Dokkit does not write the quote document. It keeps the quote step and the wait on it visible. Add the quote task to the job, then record who you are waiting on: open Waiting on from Today (tap All waits) and add “Quote for Henderson”, or capture “Waiting on quote from Sarah for Henderson kitchen”. When the client answers, tap Quote accepted or Quote declined.',
        tryIt: {
          href: href('/', { coach: coach('call-to-job', 'quote') }),
          hint: 'Open Waiting on from Today and add the quote you wait for.',
        },
      },
      {
        id: 'follow',
        title: 'Follow through',
        body:
          'If the quote is accepted, capture the next tasks or add them to the job. If it is declined, close the wait and move on. The job keeps its history: client, site, tasks and the answer.',
        tryIt: {
          href: href('/jobs', { coach: coach('call-to-job', 'follow') }),
          hint: 'Open the job and add the next step.',
        },
      },
    ],
    tip:
      'Write the chase as a task with a day, such as “Chase Sarah about the quote Friday”. Then it shows on Today when it is due. A Job can link a Drive folder at any depth. Dokkit does not move or delete Drive files. Creating a Job from a folder keeps both records as the source.',
  },
  {
    slug: 'keep-calendar-honest',
    number: '05',
    title: 'Keep the calendar honest',
    promise: 'Meetings, commitments, calendar feeds and reminders all count in the same day.',
    when: 'Your week mixes fixed appointments with movable work, and you need one truthful picture.',
    minutes: 2,
    intro:
      'Your week is not just your own work. It is client appointments, supplier calls and the jobs you can move. Calendar shows all of it in one place, with the hours worked out.',
    steps: [
      {
        id: 'open',
        title: 'Open Calendar',
        body:
          'Calendar shows Day, Week and Month. Grey and steel blocks are meetings and commitments; removable work sits in Today. Switch views with Day, Week or Month.',
        tryIt: {
          href: href('/calendar', { coach: coach('keep-calendar-honest', 'open') }),
          hint: 'Calendar is open. Switch between Day, Week and Month.',
        },
        detect: 'calendar',
      },
      {
        id: 'connect',
        title: 'Connect the calendar you already use',
        body:
          'Go to Connections and connect Google Calendar, Outlook Calendar or a calendar feed. Connected events stay read-only in Dokkit, show on the calendar and count toward what fits. Every layer is drawn by default. The fit read always counts all four. A hidden layer leaves the drawing, not the count. Solo shows one layer but still counts every layer.',
        tryIt: {
          href: href('/connections', { coach: coach('keep-calendar-honest', 'connect') }),
          hint: 'Open Connections to add the calendar you already use.',
        },
      },
      {
        id: 'clash',
        title: 'Catch clashes before they happen',
        body:
          'Calendar tells you when commitments overlap, for example “One clash”. Open the day, drag a Dokkit meeting up or down to move it, or hold Alt and use the arrow keys. Outlook blocks and provider events stay read-only, so move those in your own calendar. Blocks outside the workday are listed for the whole day but do not count in capacity.',
        tryIt: {
          href: href('/calendar', { coach: coach('keep-calendar-honest', 'clash') }),
          hint: 'Open a day and check for clashes.',
        },
      },
      {
        id: 'add',
        title: 'Add a meeting from the calendar',
        body:
          'Open a free time, or tap Capture, to add a Dokkit meeting. Set the name, kind, start, minutes, place, people and job. It shows on Today as a fixed commitment.',
        tryIt: {
          href: href('/calendar', { coach: coach('keep-calendar-honest', 'add') }),
          hint: 'Open a free time or tap Capture to add a meeting.',
        },
      },
      {
        id: 'reminders',
        title: 'Set reminders once',
        body:
          'In Preferences, open Notifications. Tap Enable notifications and allow them on your phone. Set the task reminder time, choose how early a meeting reminder arrives (5m, 15m, 30m or 1h), and pick which alerts you want.',
        tryIt: {
          href: href('/preferences', { coach: coach('keep-calendar-honest', 'reminders') }),
          hint: 'Open Notifications in Preferences.',
        },
      },
    ],
    tip:
      'Overlapping blocks merge and each commitment is counted once. Hidden layers still count in the fit read. Outlook rows that mirror a synced event stay out, so the hours do not double up.',
  },
  {
    slug: 'offline-sync',
    number: '06',
    title: 'Work offline and let it sync when signal comes back',
    promise: 'Keep working in a basement or the back of beyond. Changes wait on the phone and sync when bars return.',
    when: 'You lose signal at a site, in a basement or on a country road, and the day still has to work.',
    minutes: 2,
    intro:
      'You are under a house or out past the last tower. You still need to tick off a job and add a callback. Dokkit keeps working on the device, then catches up when the signal does.',
    steps: [
      {
        id: 'online',
        title: 'Open Dokkit while you have signal',
        body:
          'Load Dokkit at home or on site with signal. The app keeps a copy of your open work on the device, so it can open without a connection.',
        tryIt: {
          href: href('/', { coach: coach('offline-sync', 'online') }),
          hint: 'Today is open. Dokkit can now keep a copy of your work on this device.',
        },
        detect: 'today',
      },
      {
        id: 'work',
        title: 'Keep working',
        body:
          'With no bars, add tasks, tick work off, carry a task, or edit a job or meeting. Dokkit saves the change on the phone and shows a quiet status line above the app.',
        tryIt: {
          href: href('/', { coach: coach('offline-sync', 'work') }),
          hint: 'Try adding or ticking off a task.',
        },
      },
      {
        id: 'keep',
        title: 'Leave the tab open',
        body:
          'Keep the Dokkit tab or installed app open until signal returns. Unsynced changes live on this device and in this browser. If a detail matters, add a note in the task so you remember it later.',
        tryIt: {
          href: href('/', { coach: coach('offline-sync', 'keep') }),
          hint: 'Leave Dokkit open while you work.',
        },
      },
      {
        id: 'sync',
        title: 'Let it sync',
        body:
          'When signal returns, Dokkit syncs by itself. The line reads “Syncing 2 changes…” and then disappears when everything is through.',
        tryIt: {
          href: href('/', { coach: coach('offline-sync', 'sync') }),
          hint: 'Watch the status line when signal returns.',
        },
      },
      {
        id: 'retry',
        title: 'If a change will not sync',
        body:
          'If the line says “Couldn’t sync 1 change”, open the status line and tap Retry sync. If it still fails, check your connection and sign-in, then try again.',
        tryIt: {
          href: href('/', { coach: coach('offline-sync', 'retry') }),
          hint: 'Open the offline status line if a change needs another try.',
        },
      },
    ],
    statusLines: [
      { line: 'Offline · working on device', meaning: 'No signal. You can keep working.' },
      { line: 'Offline · 2 changes on device', meaning: 'Two changes are saved on the phone and waiting.' },
      { line: 'Syncing 2 changes…', meaning: 'Signal is back and Dokkit is sending them.' },
      { line: 'Couldn’t sync 1 change', meaning: 'One change needs another try. Tap Retry sync.' },
    ],
    tip:
      'A half-written day dump is kept as a draft too, so it is not lost if the screen sleeps before you finish.',
  },
];

export const tutorialSlugs = tutorials.map((tutorial) => tutorial.slug);

/**
 * Help order for each trade choice from the welcome setup. Every trade gets the
 * same six tutorials; only the order changes so the first one fits their day.
 */
export const TRADE_TUTORIAL_ORDER: Record<Trade, string[]> = {
  roofing: ['capture-anything', 'shape-your-day', 'offline-sync', 'call-to-job', 'client-call-site-meeting', 'keep-calendar-honest'],
  building: ['call-to-job', 'capture-anything', 'shape-your-day', 'client-call-site-meeting', 'keep-calendar-honest', 'offline-sync'],
  plumbing: ['capture-anything', 'client-call-site-meeting', 'offline-sync', 'call-to-job', 'shape-your-day', 'keep-calendar-honest'],
  electrical: ['keep-calendar-honest', 'call-to-job', 'capture-anything', 'client-call-site-meeting', 'shape-your-day', 'offline-sync'],
  landscaping: ['shape-your-day', 'capture-anything', 'offline-sync', 'call-to-job', 'keep-calendar-honest', 'client-call-site-meeting'],
  painting: ['shape-your-day', 'capture-anything', 'offline-sync', 'call-to-job', 'client-call-site-meeting', 'keep-calendar-honest'],
  other: ['capture-anything', 'shape-your-day', 'call-to-job', 'client-call-site-meeting', 'keep-calendar-honest', 'offline-sync'],
};

/** Tutorials in the order that suits the trade. Unknown trades keep the default order. */
export function orderedTutorialsForTrade(trade?: string | null): Tutorial[] {
  if (!trade || !(trade in TRADE_TUTORIAL_ORDER)) return tutorials;
  const order = TRADE_TUTORIAL_ORDER[trade as Trade];
  const bySlug = new Map(tutorials.map((tutorial) => [tutorial.slug, tutorial]));
  const ordered: Tutorial[] = [];
  for (const slug of order) {
    const tutorial = bySlug.get(slug);
    if (tutorial) ordered.push(tutorial);
  }
  for (const tutorial of tutorials) {
    if (!ordered.includes(tutorial)) ordered.push(tutorial);
  }
  return ordered;
}

export function getTutorial(slug: string): Tutorial | undefined {
  return tutorials.find((tutorial) => tutorial.slug === slug);
}

export function getTutorialStep(slug: string, stepId: string): TutorialStep | undefined {
  return getTutorial(slug)?.steps.find((step) => step.id === stepId);
}

export function getTutorialNeighbours(slug: string) {
  const index = tutorials.findIndex((tutorial) => tutorial.slug === slug);
  if (index === -1) return { previous: undefined, next: undefined };
  return {
    previous: index > 0 ? tutorials[index - 1] : undefined,
    next: index < tutorials.length - 1 ? tutorials[index + 1] : undefined,
  };
}

export const TOTAL_TUTORIAL_STEPS = tutorials.reduce((sum, tutorial) => sum + tutorial.steps.length, 0);
