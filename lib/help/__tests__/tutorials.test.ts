import { describe, expect, it } from 'vitest';
import {
  TOTAL_TUTORIAL_STEPS,
  getTutorial,
  getTutorialNeighbours,
  getTutorialStep,
  tutorialSlugs,
  tutorials,
  type HelpActivityKind,
} from '../tutorials';
import { HELP_FAQ } from '../faq';

const SITE_SLUGS = [
  'capture-anything',
  'shape-your-day',
  'client-call-site-meeting',
  'call-to-job',
  'keep-calendar-honest',
  'offline-sync',
];

const VALID_KINDS: HelpActivityKind[] = ['today', 'capture', 'meeting', 'job', 'calendar'];

describe('Help tutorial content', () => {
  it('keeps the same six tutorials and wording as the marketing site', () => {
    expect(tutorialSlugs).toEqual(SITE_SLUGS);
    expect(tutorials.map((tutorial) => tutorial.title)).toEqual([
      'Capture anything in seconds',
      'Shape your day',
      'Run a client call or site meeting',
      'Turn a call into a job with tasks and a quote',
      'Keep the calendar honest',
      'Work offline and let it sync when signal comes back',
    ]);
    expect(tutorials.map((tutorial) => tutorial.number)).toEqual(['01', '02', '03', '04', '05', '06']);
    expect(tutorials.every((tutorial) => tutorial.promise.length > 10 && tutorial.when.length > 10)).toBe(true);
    expect(tutorials.every((tutorial) => tutorial.intro.length > 20 && tutorial.tip.length > 10)).toBe(true);
  });

  it('has one action per step, an id, a Try it target and a coach cue', () => {
    const total = tutorials.reduce((sum, tutorial) => sum + tutorial.steps.length, 0);
    expect(total).toBe(29);
    expect(total).toBe(TOTAL_TUTORIAL_STEPS);

    for (const tutorial of tutorials) {
      expect(tutorial.steps.length).toBeGreaterThanOrEqual(4);
      const ids = new Set(tutorial.steps.map((step) => step.id));
      expect(ids.size).toBe(tutorial.steps.length);

      for (const step of tutorial.steps) {
        expect(step.title.trim().length).toBeGreaterThan(3);
        expect(step.body.trim().length).toBeGreaterThan(20);
        expect(step.tryIt.href.startsWith('/')).toBe(true);
        expect(step.tryIt.hint.trim().length).toBeGreaterThan(8);

        const url = new URL(step.tryIt.href, 'https://app.dokkit.test');
        expect(url.searchParams.get('coach')).toBe(`${tutorial.slug}.${step.id}`);
        if (step.detect) expect(VALID_KINDS).toContain(step.detect);
      }
    }
  });

  it('opens the real screens and keeps sample prefills where the flow allows it', () => {
    const capture = getTutorial('capture-anything')!;
    const typeStep = capture.steps.find((step) => step.id === 'type')!;
    expect(typeStep.tryIt.href).toContain('capture=1');
    expect(new URL(typeStep.tryIt.href, 'https://app.dokkit.test').searchParams.get('draft')).toContain(
      'Call Henderson about the roof quote',
    );

    const meeting = getTutorial('client-call-site-meeting')!;
    const addMeeting = meeting.steps.find((step) => step.id === 'add')!;
    expect(addMeeting.tryIt.href).toContain('/meetings?');
    expect(addMeeting.tryIt.href).toContain('new=1');
    expect(addMeeting.detect).toBe('meeting');

    const job = getTutorial('call-to-job')!;
    const makeJob = job.steps.find((step) => step.id === 'job')!;
    expect(makeJob.tryIt.href).toContain('/jobs?');
    expect(new URL(makeJob.tryIt.href, 'https://app.dokkit.test').searchParams.get('name')).toBe(
      'Henderson kitchen',
    );
    expect(makeJob.detect).toBe('job');

    const calendar = getTutorial('keep-calendar-honest')!;
    expect(calendar.steps[0].tryIt.href.startsWith('/calendar?')).toBe(true);
    expect(calendar.steps[0].detect).toBe('calendar');

    const offline = getTutorial('offline-sync')!;
    expect(offline.statusLines).toHaveLength(4);
  });

  it('finds tutorials, steps and neighbours safely', () => {
    expect(getTutorial('missing')).toBeUndefined();
    expect(getTutorialStep('capture-anything', 'add')?.detect).toBe('capture');
    expect(getTutorialNeighbours('capture-anything')).toMatchObject({
      previous: undefined,
      next: { slug: 'shape-your-day' },
    });
    expect(getTutorialNeighbours('offline-sync').next).toBeUndefined();
  });
});

describe('Help FAQ content', () => {
  it('covers Android, offline, data ownership, notifications and getting help', () => {
    const text = HELP_FAQ.map((item) => `${item.question} ${item.answer}`).join('\n');
    expect(text).toMatch(/Android app/i);
    expect(text).toMatch(/offline/i);
    expect(text).toMatch(/Export my data/i);
    expect(text).toMatch(/Delete my account permanently/i);
    expect(text).toMatch(/notifications/i);
    expect(text).toMatch(/support@dokkit\.space/i);
  });

  it('offers the how-it-works pointer from Help once', () => {
    const howItWorks = HELP_FAQ.find((item) => item.id === 'how-it-works');
    expect(howItWorks?.link).toEqual({ href: '/help', label: 'See how Dokkit works' });
    expect(HELP_FAQ.filter((item) => item.link)).toHaveLength(1);
  });

  it('keeps hard prices out of the app FAQ', () => {
    const text = HELP_FAQ.map((item) => `${item.question} ${item.answer}`).join('\n');
    expect(text).not.toMatch(/\$\s?\d/);
    expect(text).not.toMatch(/\bNZD\s?\d/);
    expect(text).not.toMatch(/\bper month\b/i);
  });
});
