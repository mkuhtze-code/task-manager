import { describe, expect, it } from 'vitest';
import { tutorials } from '../tutorials';
import {
  IDLE_WALKTHROUGH,
  actionWalkthrough,
  advanceWalkthrough,
  allTutorialsHaveWalkthroughs,
  backWalkthrough,
  beginWalkthrough,
  computePopoverPosition,
  currentWalkthroughStep,
  dropWalkthroughStep,
  finishBeatWalkthrough,
  getWalkthroughStep,
  isWalkthroughComplete,
  queueWalkthroughOffer,
  readWalkthroughOffer,
  readWalkthroughParams,
  resumeWalkthrough,
  settleWalkthroughOffer,
  skipWalkthrough,
  syncWalkthroughPath,
  walkthroughSteps,
  withWalkthroughParams,
} from '../walkthrough';

describe('guided walkthrough definitions', () => {
  it('covers every tutorial step in the same order', () => {
    expect(allTutorialsHaveWalkthroughs()).toBe(true);
    for (const tutorial of tutorials) {
      const steps = walkthroughSteps(tutorial.slug);
      expect(steps.map((step) => step.stepId)).toEqual(tutorial.steps.map((step) => step.id));
      expect(steps.every((step) => step.instruction.trim().length > 10)).toBe(true);
    }
  });

  it('names real controls and safe actions for the key steps', () => {
    expect(getWalkthroughStep('capture-anything', 'open')?.targets).toContain('[data-walkthrough="capture"]');
    expect(getWalkthroughStep('capture-anything', 'open')?.instruction).toMatch(/Capture bar/i);
    expect(getWalkthroughStep('capture-anything', 'type')?.actions).toEqual(['text']);
    expect(getWalkthroughStep('capture-anything', 'add')?.actions).toEqual(['capture']);
    expect(getWalkthroughStep('shape-your-day', 'start')?.targets).toContain('[data-walkthrough="day-dial"]');
    expect(getWalkthroughStep('shape-your-day', 'start')?.actions).toEqual(['dial-open']);
    expect(getWalkthroughStep('keep-calendar-honest', 'clash')?.actions).toEqual(['calendar-day']);
  });

  it('opens the right screen and reveals the control for every step', () => {
    // Each step names a real screen to open and never relies on the person
    // hunting for an off-screen or hidden control.
    const screens: Record<string, string> = {
      'capture-anything.open': '/',
      'capture-anything.type': '/?capture=1',
      'shape-your-day.start': '/',
      'client-call-site-meeting.add': '/meetings?new=1',
      'client-call-site-meeting.log': '/meetings',
      'call-to-job.job': '/jobs?new=1',
      'call-to-job.quote': '/waiting',
      'keep-calendar-honest.open': '/calendar',
      'keep-calendar-honest.connect': '/connections',
      'keep-calendar-honest.reminders': '/preferences',
    };
    for (const [key, prefix] of Object.entries(screens)) {
      const [slug, stepId] = key.split('.');
      const step = getWalkthroughStep(slug, stepId);
      expect(step?.href.startsWith(prefix), key).toBe(true);
      expect(step?.targets.length, key).toBeGreaterThan(0);
    }
    expect(getWalkthroughStep('client-call-site-meeting', 'log')?.openEntity).toBe('meeting');
    expect(getWalkthroughStep('client-call-site-meeting', 'log')?.reveal).toContain('[data-walkthrough="meeting-log-open"]');
    expect(getWalkthroughStep('keep-calendar-honest', 'add')?.reveal).toContain('.calendar-views__button');
    expect(getWalkthroughStep('call-to-job', 'tasks')?.openEntity).toBe('job');
  });

  it('drops a step whose target is missing without marking it done', () => {
    const start = beginWalkthrough('capture-anything', { startStepId: 'open' });
    const dropped = dropWalkthroughStep(start);
    expect(currentWalkthroughStep(dropped)?.stepId).toBe('type');
    expect(dropped.completed).toEqual([]);
    const last = beginWalkthrough('capture-anything', { startStepId: 'add' });
    const closed = dropWalkthroughStep(last);
    expect(closed.status).toBe('skipped');
    expect(closed.completed).toEqual([]);
  });

  it('builds walkthrough links and reads them back', () => {
    const href = withWalkthroughParams('/?capture=1&draft=hello', 'capture-anything', 'add');
    expect(href).toContain('walkthrough=capture-anything');
    expect(href).toContain('wstep=add');
    expect(href).toContain('capture=1');
    expect(readWalkthroughParams('?walkthrough=capture-anything&wstep=add')).toEqual({
      slug: 'capture-anything',
      stepId: 'add',
    });
    expect(readWalkthroughParams('?walkthrough=missing')).toBeNull();
  });

  it('offers the tour once and never again after it is dismissed', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
    expect(readWalkthroughOffer(store)).toBeNull();
    queueWalkthroughOffer(store);
    expect(readWalkthroughOffer(store)).toBe('pending');
    settleWalkthroughOffer('dismissed', store);
    expect(readWalkthroughOffer(store)).toBe('dismissed');
    // A later welcome must not queue the offer again.
    queueWalkthroughOffer(store);
    expect(readWalkthroughOffer(store)).toBe('dismissed');
  });
});

describe('walkthrough step engine', () => {
  it('starts at the first incomplete step and resumes where it left off', () => {
    const state = beginWalkthrough('capture-anything', { completed: ['open'] });
    expect(state.status).toBe('running');
    expect(currentWalkthroughStep(state)?.stepId).toBe('type');

    // Try it on a specific step starts there.
    const targeted = beginWalkthrough('capture-anything', { startStepId: 'add' });
    expect(currentWalkthroughStep(targeted)?.stepId).toBe('add');
  });

  it('advances on a matching real action with a Nice beat, then moves on', () => {
    const start = beginWalkthrough('capture-anything', { startStepId: 'open' });
    // A different action does nothing.
    expect(actionWalkthrough(start, 'meeting')).toBe(start);

    const beat = actionWalkthrough(start, 'capture-open');
    expect(beat.beat).toBe(true);
    expect(beat.completed).toContain('open');
    // Still on the same step until the beat ends.
    expect(currentWalkthroughStep(beat)?.stepId).toBe('open');

    const next = finishBeatWalkthrough(beat);
    expect(next.beat).toBe(false);
    expect(currentWalkthroughStep(next)?.stepId).toBe('type');
  });

  it('Next advances by hand, Back returns, and Skip closes', () => {
    const start = beginWalkthrough('capture-anything', { startStepId: 'open' });
    const second = advanceWalkthrough(start);
    expect(currentWalkthroughStep(second)?.stepId).toBe('type');
    expect(second.completed).toContain('open');

    const back = backWalkthrough(second);
    expect(currentWalkthroughStep(back)?.stepId).toBe('open');

    const skipped = skipWalkthrough(second);
    expect(skipped.status).toBe('skipped');
    expect(skipWalkthrough(IDLE_WALKTHROUGH).status).toBe('idle');
  });

  it('pauses when the person leaves the screen and resumes when they return', () => {
    const start = beginWalkthrough('keep-calendar-honest', { startStepId: 'open' });
    const paused = syncWalkthroughPath(start, '/jobs');
    expect(paused.status).toBe('paused');
    expect(currentWalkthroughStep(paused)?.stepId).toBe('open');

    const resumed = syncWalkthroughPath(paused, '/calendar');
    expect(resumed.status).toBe('running');
    expect(currentWalkthroughStep(resumed)?.stepId).toBe('open');

    expect(resumeWalkthrough(paused).status).toBe('running');
  });

  it('marks the tutorial done after the last step finishes', () => {
    const steps = walkthroughSteps('capture-anything');
    let state = beginWalkthrough('capture-anything', { startStepId: steps[steps.length - 1].stepId });
    const beat = actionWalkthrough(state, 'capture');
    expect(beat.beat).toBe(true);
    state = finishBeatWalkthrough(beat);
    expect(state.status).toBe('done');
    expect(isWalkthroughComplete('capture-anything', state.completed)).toBe(true);
    expect(advanceWalkthrough(state)).toBe(state);
  });

  it('finishes on Next from the last step too', () => {
    const steps = walkthroughSteps('shape-your-day');
    const last = beginWalkthrough('shape-your-day', {
      startStepId: steps[steps.length - 1].stepId,
    });
    const done = advanceWalkthrough(last);
    expect(done.status).toBe('done');
    expect(isWalkthroughComplete('shape-your-day', done.completed)).toBe(true);
  });
});

describe('popover placement', () => {
  const viewport = { width: 360, height: 800 };
  const popover = { width: 300, height: 120 };

  it('places the popover below the target when there is room', () => {
    const target = { left: 20, top: 80, right: 340, bottom: 160, width: 320, height: 80 };
    const pos = computePopoverPosition({ target, viewport, popover });
    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBeGreaterThanOrEqual(target.bottom);
  });

  it('moves above the target near the bottom of a phone', () => {
    const target = { left: 20, top: 700, right: 340, bottom: 760, width: 320, height: 60 };
    const pos = computePopoverPosition({ target, viewport, popover });
    expect(pos.placement).toBe('top');
    expect(pos.top + popover.height).toBeLessThanOrEqual(target.top);
  });

  it('clamps inside the safe area and never covers the target when it can', () => {
    const target = { left: 0, top: 10, right: 360, bottom: 120, width: 360, height: 110 };
    const pos = computePopoverPosition({
      target,
      viewport,
      popover,
      safeArea: { top: 44, right: 0, bottom: 34, left: 0 },
    });
    expect(pos.top).toBeGreaterThanOrEqual(44 + 8);
    expect(pos.top + popover.height).toBeLessThanOrEqual(800 - 34 - 8);
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.left + popover.width).toBeLessThanOrEqual(360 - 8);
    expect(pos.top >= target.bottom || pos.top + popover.height <= target.top).toBe(true);
  });

  it('centres the popover when there is no target', () => {
    const pos = computePopoverPosition({ target: null, viewport, popover });
    expect(pos.placement).toBe('center');
    expect(pos.left).toBe(30);
    expect(pos.top).toBe(340);
  });

  it('uses the side of the target on a wide screen instead of covering it', () => {
    const desktop = { width: 1440, height: 900 };
    const target = { left: 500, top: 100, right: 700, bottom: 800, width: 200, height: 700 };
    const pos = computePopoverPosition({ target, viewport: desktop, popover });
    expect(['right', 'left']).toContain(pos.placement);
    const box = { left: pos.left, top: pos.top, right: pos.left + popover.width, bottom: pos.top + popover.height };
    expect(box.right <= target.left || box.left >= target.right).toBe(true);
  });

  it('docks as a compact bar when a large target leaves no free side', () => {
    const target = { left: 0, top: 100, right: 360, bottom: 700, width: 360, height: 600 };
    const pos = computePopoverPosition({ target, viewport, popover });
    expect(pos.placement).toBe('dock-bottom');
    // The dock bar sits at the bottom edge; the host scrolls the target to the
    // top half so both stay visible.
    expect(pos.top + popover.height).toBeLessThanOrEqual(800 - 8);
    expect(pos.top).toBe(800 - 8 - popover.height);
  });
});
