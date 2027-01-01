// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayDial } from '@/components/today/DayDial';
import type { DayDialData } from '@/lib/today/dayDial';

afterEach(() => cleanup());

const at = (hour: number, minute: number) => new Date(2026, 11, 17, hour, minute, 0, 0).getTime();
const NOW = at(13, 42);

function makeData(overrides: Partial<DayDialData> = {}): DayDialData {
  return {
    nowMs: NOW,
    workStart: '09:00',
    workEnd: '17:00',
    isWorkDay: true,
    committedMins: 33,
    workdayLeftMins: 198,
    taskMins: 20,
    fixedMins: 10,
    travelMins: 3,
    tasks: [
      { id: 'task-1', title: 'Order oak skirting', minutes: 12 },
      { id: 'task-2', title: 'Send quote', minutes: 8, inferred: true },
    ],
    fixedItems: [
      { id: 'meeting-1', recordId: 'meeting-1', title: 'Site visit', timeLabel: '15:00–15:45', editable: true },
      { id: 'event-1', title: 'Supplier delivery', timeLabel: '16:00–16:30' },
    ],
    fixedCommitments: [
      { id: 'meeting-1', title: 'Site visit', startMs: at(15, 0), endMs: at(15, 45) },
    ],
    roomCandidates: [
      { id: 'candidate-1', title: 'Call plumber', minutes: 20 },
      { id: 'candidate-2', title: 'Price extension', minutes: 45 },
      { id: 'candidate-3', title: 'Collect tiles', minutes: 260 },
      { id: 'candidate-4', title: 'No estimate', minutes: 0 },
    ],
    fixedNote: 'Overlapping fixed time counts once.',
    travelLabel: 'Bristol site week',
    hasRoute: true,
    ...overrides,
  };
}

type DialProps = Partial<React.ComponentProps<typeof DayDial>>;

function renderDial(overrides: Partial<DayDialData> = {}, props: DialProps = {}) {
  const callbacks = {
    onClose: vi.fn(),
    onNavigate: vi.fn(),
    onOpenTask: vi.fn(),
    onAddWork: vi.fn(),
    onOpenMap: vi.fn(),
    onEditCommitment: vi.fn(),
    onOpenSegment: vi.fn(),
    onPullTaskIntoGap: vi.fn(async () => true),
    onSelectGap: vi.fn(),
  };
  const data = makeData(overrides);
  const view = render(
    <DayDial
      open
      data={data}
      weekdayLabel="Thursday"
      dateOnlyLabel="Dec 17"
      {...callbacks}
      {...props}
    />,
  );
  return { ...view, callbacks, data };
}

function setupSvgRect(_container?: HTMLElement): SVGSVGElement {
  // The sheet uses a portal, so it lives on document.body outside the render container.
  const svg = document.querySelector('.day-dial__svg') as SVGSVGElement;
  svg.getBoundingClientRect = () =>
    ({
      x: 100,
      y: 100,
      left: 100,
      top: 100,
      width: 280,
      height: 280,
      right: 380,
      bottom: 380,
      toJSON: () => ({}),
    }) as DOMRect;
  return svg;
}

function ringPoint(elapsedMins: number, workdayLeftMins = 198) {
  const fraction = elapsedMins / workdayLeftMins;
  const angle = fraction * Math.PI * 2 - Math.PI / 2;
  return {
    clientX: 100 + 140 + 112 * Math.cos(angle),
    clientY: 100 + 140 + 112 * Math.sin(angle),
  };
}

const pointer = {
  pointerId: 1,
  pointerType: 'mouse',
  button: 0,
};

function dragRingTo(elapsedMins: number) {
  setupSvgRect();
  const ring = screen.getByTestId('day-dial-ring');
  const svg = ring.closest('svg')!;
  const start = ringPoint(0);
  const end = ringPoint(elapsedMins);
  fireEvent.pointerDown(ring, { ...pointer, ...start });
  fireEvent.pointerMove(svg, { ...pointer, ...end });
  fireEvent.pointerUp(svg, { ...pointer, ...end });
}

describe('DayDial ring control', () => {
  it('uses a focusable slider with 5 and 15 minute keys, Home, End and Enter', () => {
    renderDial();
    const slider = screen.getByRole('slider', { name: 'Preview time in the workday' });

    expect(slider.getAttribute('aria-valuemin')).toBe('0');
    expect(slider.getAttribute('aria-valuemax')).toBe('198');
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    expect(slider.getAttribute('aria-valuetext')).toBe('Now, 3h 18m of workday left');
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();

    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();

    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider.getAttribute('aria-valuenow')).toBe('5');
    expect(slider.getAttribute('aria-valuetext')).toBe('13:47, 3h 13m of workday left');
    expect(screen.getByText('Preview at')).toBeTruthy();
    expect(screen.getAllByText('13:47').length).toBeGreaterThan(0);

    fireEvent.keyDown(slider, { key: 'PageUp' });
    expect(slider.getAttribute('aria-valuenow')).toBe('20');
    expect(slider.getAttribute('aria-valuetext')).toBe('14:02, 2h 58m of workday left');

    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    expect(slider.getAttribute('aria-valuenow')).toBe('15');

    fireEvent.keyDown(slider, { key: 'Home' });
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();

    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuenow')).toBe('198');
    expect(slider.getAttribute('aria-valuetext')).toBe('17:00, end of workday');
    expect(screen.getByText('End of workday. No workday time is left to plan.')).toBeTruthy();

    fireEvent.keyDown(slider, { key: 'Home' });
    fireEvent.keyDown(slider, { key: 'Enter' });
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByText('Preview at')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to now' })).toBeTruthy();
  });

  it('previews the real time and fixed commitment when the ring is dragged', () => {
    renderDial();
    dragRingTo(45);

    const panel = screen.getByRole('region', { name: 'Time preview' });
    expect(within(panel).getByText('14:27 · 2h 33m left')).toBeTruthy();
    expect(within(panel).getByText('Next fixed: Site visit, 15:00–15:45.')).toBeTruthy();
    expect(within(panel).getByText('If the rest of the day starts at 14:27: 33m committed, 2h room.')).toBeTruthy();
    expect(within(panel).getByText('Preview only')).toBeTruthy();
    expect(screen.queryByText('Preview only. No work is moved.')).toBeNull();
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('14:27, 2h 33m of workday left');
  });

  it('does not claim the preview moved work, and Back to now returns to the live readout', () => {
    renderDial({}, { readLabel: 'You have room for another task.' });
    dragRingTo(48);

    expect(screen.getByText('You have room for another task.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Committed:/ }).textContent).toContain('33m');
    fireEvent.click(screen.getByRole('button', { name: 'Back to now' }));
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();
    expect(screen.getByText('Left in the day')).toBeTruthy();
  });

  it('drags the handle in 5 minute steps around the ring', () => {
    const { container } = renderDial();
    const svg = setupSvgRect(container);
    const ring = screen.getByTestId('day-dial-ring');
    const start = ringPoint(18);
    const end = ringPoint(75);

    fireEvent.pointerDown(ring, { ...pointer, ...start });
    fireEvent.pointerMove(svg, { ...pointer, ...end });
    fireEvent.pointerUp(svg, { ...pointer, ...end });

    expect(screen.getByTestId('day-dial').dataset.scrubbing).toBeUndefined();
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('75');
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('14:57, 2h 3m of workday left');
    expect(screen.getAllByText('14:57').length).toBeGreaterThan(0);
  });

  it('lets a vertical touch drag scroll the sheet instead of scrubbing the ring', () => {
    renderDial();
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const svg = ring.closest('svg')!;
    const touch = { pointerId: 2, pointerType: 'touch', button: 0 };
    const start = ringPoint(0);

    fireEvent.pointerDown(ring, { ...touch, ...start });
    fireEvent.pointerMove(svg, { ...touch, clientX: start.clientX + 4, clientY: start.clientY + 40 });
    fireEvent.pointerUp(svg, { ...touch, clientX: start.clientX + 4, clientY: start.clientY + 40 });

    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();
    expect(screen.getByTestId('day-dial').dataset.scrubbing).toBeUndefined();
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('0');
  });

  it('still scrubs the ring on a clear horizontal touch drag', () => {
    renderDial();
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const svg = ring.closest('svg')!;
    const touch = { pointerId: 3, pointerType: 'touch', button: 0 };
    const start = ringPoint(0);

    fireEvent.pointerDown(ring, { ...touch, ...start });
    fireEvent.pointerMove(svg, { ...touch, clientX: start.clientX + 100, clientY: start.clientY });
    fireEvent.pointerMove(svg, { ...touch, clientX: start.clientX + 100, clientY: start.clientY - 10 });
    fireEvent.pointerUp(svg, { ...touch, clientX: start.clientX + 100, clientY: start.clientY - 10 });

    expect(screen.getByRole('region', { name: 'Time preview' })).toBeTruthy();
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).not.toBe('0');
  });

  it('opens a preview at the current time when the live handle is tapped', () => {
    renderDial();
    const handle = screen.getByRole('slider');
    const svg = screen.getByTestId('day-dial-ring').closest('svg')!;

    fireEvent.pointerDown(handle, { ...pointer, clientX: 240, clientY: 128 });
    fireEvent.pointerUp(svg, { ...pointer, clientX: 240, clientY: 128 });

    expect(screen.getByText('Preview at')).toBeTruthy();
    expect(screen.getByText('13:42')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Time preview' })).toBeTruthy();
  });

  it('clears a preview when a stat box is tapped, and from Workday left jumps to real preview points', async () => {
    renderDial();
    dragRingTo(48);
    expect(screen.getByText('Preview at')).toBeTruthy();

    const workday = screen.getByRole('button', { name: /^Workday left:/ });
    fireEvent.click(workday);
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('0');

    const workdayPanel = screen.getByRole('region', { name: 'Workday left details' });
    expect(within(workdayPanel).getByText('Work hours: 09:00–17:00. Now: 13:42.')).toBeTruthy();
    fireEvent.click(within(workdayPanel).getByRole('button', { name: 'Preview in 1 hour' }));
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('14:42, 2h 18m of workday left');
    expect(screen.queryByRole('region', { name: 'Workday left details' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Workday left:/ }));
    const panelAgain = screen.getByRole('region', { name: 'Workday left details' });
    fireEvent.click(within(panelAgain).getByRole('button', { name: /Preview next fixed commitment: Site visit at 15:00/ }));
    const slider = screen.getByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toBe('15:00, 2h of workday left');
    expect(screen.getByText('Running: Site visit until 15:45.')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(slider));
  });
});

describe('DayDial real segments, gaps and next item', () => {
  it('renders real plan segments and a now marker without overlaps', () => {
    renderDial({
      tasks: [
        { id: 'task-1', title: 'Order oak skirting', minutes: 12, startMs: at(14, 0), endMs: at(14, 12) },
      ],
    });
    expect(screen.getByTestId('day-dial-now')).toBeTruthy();
    expect(screen.getByTestId('day-dial-segment-work')).toBeTruthy();
    expect(screen.getByTestId('day-dial-segment-meeting')).toBeTruthy();
    expect(screen.getAllByTestId('day-dial-segment-free').length).toBeGreaterThan(0);
    expect(screen.getByText('Work')).toBeTruthy();
    expect(screen.getByText('Booked 57m of 3h 18m')).toBeTruthy();
  });

  it('taps a free gap, lists tasks that fit at real durations, and pulls one in with one tap', async () => {
    const { callbacks } = renderDial();
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const point = ringPoint(10);
    fireEvent.pointerDown(ring, { ...pointer, ...point });
    fireEvent.pointerUp(ring.closest('svg')!, { ...pointer, ...point });

    const panel = screen.getByRole('region', { name: 'Free gap details' });
    expect(within(panel).getByText('13:42–15:00 · 1h 18m')).toBeTruthy();
    expect(within(panel).getByText('Order oak skirting')).toBeTruthy();
    expect(within(panel).getByText('Send quote')).toBeTruthy();
    expect(within(panel).getByText('Call plumber')).toBeTruthy();
    expect(within(panel).getByText('Price extension')).toBeTruthy();
    expect(within(panel).queryByText('Collect tiles')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Time preview' })).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Put Order oak skirting in this gap' }));
    await waitFor(() => expect(callbacks.onPullTaskIntoGap).toHaveBeenCalledWith('task-1', NOW));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('says in plain words when nothing fits a gap', () => {
    renderDial({
      tasks: [],
      roomCandidates: [{ id: 'big', title: 'Collect tiles', minutes: 260 }],
      fixedCommitments: [],
    });
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const point = ringPoint(10);
    fireEvent.pointerDown(ring, { ...pointer, ...point });
    fireEvent.pointerUp(ring.closest('svg')!, { ...pointer, ...point });
    const panel = screen.getByRole('region', { name: 'Free gap details' });
    expect(within(panel).getByText('Nothing fits. The shortest open task is Collect tiles (4h 20m).')).toBeTruthy();
  });

  it('taps a booked segment to open its item and uses the same path for Next', () => {
    const { callbacks } = renderDial();
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const point = ringPoint(88);
    fireEvent.pointerDown(ring, { ...pointer, ...point });
    fireEvent.pointerUp(ring.closest('svg')!, { ...pointer, ...point });
    expect(callbacks.onOpenSegment).toHaveBeenCalledTimes(1);
    expect(callbacks.onOpenSegment.mock.calls[0][0]).toMatchObject({ kind: 'meeting', commitmentId: 'meeting-1' });

    const next = screen.getByTestId('day-dial-next');
    expect(next.textContent).toContain('Site visit');
    fireEvent.click(next);
    expect(callbacks.onOpenSegment).toHaveBeenCalledTimes(2);
    expect(callbacks.onOpenSegment.mock.calls[1][0]).toMatchObject({ kind: 'meeting', commitmentId: 'meeting-1' });
  });

  it('taps booked work and passes the task through the segment callback', () => {
    const { callbacks } = renderDial({
      tasks: [
        { id: 'task-1', title: 'Order oak skirting', minutes: 12, startMs: at(14, 0), endMs: at(14, 12) },
      ],
      fixedCommitments: [],
    });
    setupSvgRect();
    const ring = screen.getByTestId('day-dial-ring');
    const point = ringPoint(20);
    fireEvent.pointerDown(ring, { ...pointer, ...point });
    fireEvent.pointerUp(ring.closest('svg')!, { ...pointer, ...point });
    expect(callbacks.onOpenSegment.mock.calls[0][0]).toMatchObject({ kind: 'work', taskId: 'task-1' });
  });

  it('shows an off-plan line only when the plan is off plan', () => {
    const { rerender } = renderDial();
    expect(screen.queryByTestId('day-dial-offplan')).toBeNull();
    const data = makeData({
      tasks: [
        { id: 'task-1', title: 'Order oak skirting', minutes: 90, startMs: at(14, 30), endMs: at(16, 0) },
      ],
    });
    rerender(
      <DayDial
        open
        data={data}
        weekdayLabel="Thursday"
        dateOnlyLabel="Dec 17"
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTestId('day-dial-offplan').textContent).toBe('Order oak skirting runs past Site visit.');
  });

  it('renders inline for landscape and sends gap and booked taps to the shared selection', () => {
    const { callbacks } = renderDial({}, { variant: 'inline' });
    expect(screen.getByTestId('day-dial-inline')).toBeTruthy();
    const ring = screen.getByTestId('day-dial-ring');
    const gapPoint = ringPoint(10);
    fireEvent.pointerDown(ring, { ...pointer, ...gapPoint });
    fireEvent.pointerUp(ring.closest('svg')!, { ...pointer, ...gapPoint });
    expect(callbacks.onSelectGap).toHaveBeenCalledTimes(1);
    expect(callbacks.onSelectGap.mock.calls[0][0]).toMatchObject({ kind: 'free' });
    expect(screen.queryByRole('region', { name: 'Free gap details' })).toBeNull();

    setupSvgRect();
    const ringAgain = screen.getByTestId('day-dial-ring');
    const bookedPoint = ringPoint(88);
    fireEvent.pointerDown(ringAgain, { ...pointer, clientX: bookedPoint.clientX, clientY: bookedPoint.clientY });
    fireEvent.pointerUp(ringAgain.closest('svg')!, { ...pointer, clientX: bookedPoint.clientX, clientY: bookedPoint.clientY });
    expect(callbacks.onOpenSegment.mock.calls[0][0]).toMatchObject({ kind: 'meeting', commitmentId: 'meeting-1' });
  });
});

describe('DayDial stat panels and actions', () => {
  it('explains Committed with real tasks, fixed time and travel, and opens existing actions', () => {
    const { callbacks } = renderDial();
    const committed = screen.getByRole('button', { name: /^Committed:/ });
    fireEvent.click(committed);

    expect(committed.getAttribute('aria-pressed')).toBe('true');
    const panel = screen.getByRole('region', { name: 'Committed details' });
    expect(within(panel).getByText('This work counts against the rest of your workday.')).toBeTruthy();
    expect(within(panel).getByText('Tasks')).toBeTruthy();
    expect(within(panel).getByText('Meetings and fixed time')).toBeTruthy();
    expect(within(panel).getByText('Travel')).toBeTruthy();
    expect(within(panel).getByText('Overlapping fixed time counts once.')).toBeTruthy();
    expect(within(panel).getByText('Bristol site week')).toBeTruthy();
    expect(within(panel).getByText('Est. 8m')).toBeTruthy();
    expect(within(panel).getByText('15:00–15:45')).toBeTruthy();

    fireEvent.click(within(panel).getByRole('button', { name: 'Open task: Order oak skirting, 12m' }));
    expect(callbacks.onNavigate).toHaveBeenCalledTimes(1);
    expect(callbacks.onOpenTask).toHaveBeenCalledWith('task-1');

    fireEvent.click(within(panel).getByRole('button', { name: /Edit commitment: Site visit/ }));
    expect(callbacks.onEditCommitment).toHaveBeenCalledWith('meeting-1');

    fireEvent.click(within(panel).getByRole('button', { name: 'Open map for travel' }));
    expect(callbacks.onOpenMap).toHaveBeenCalledTimes(1);

    // The calendar row is read-only.
    expect(within(panel).queryByRole('button', { name: /Supplier delivery/ })).toBeNull();
    expect(within(panel).getByText('Supplier delivery')).toBeTruthy();
  });

  it('toggles panels, closes with the panel button and restores focus to the stat', async () => {
    renderDial();
    const committed = screen.getByRole('button', { name: /^Committed:/ });
    fireEvent.click(committed);
    expect(screen.getByRole('region', { name: 'Committed details' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(screen.queryByRole('region', { name: 'Committed details' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(committed));

    fireEvent.click(committed);
    fireEvent.click(committed);
    expect(screen.queryByRole('region', { name: 'Committed details' })).toBeNull();
    expect(committed.getAttribute('aria-pressed')).toBe('false');
  });

  it('explains Room, lists only real fitting tasks and opens Add work through Capture', () => {
    const { callbacks } = renderDial();
    const room = screen.getByRole('button', { name: /^Room:/ });
    fireEvent.click(room);

    const panel = screen.getByRole('region', { name: 'Room details' });
    expect(within(panel).getByText('This time is not yet allocated.')).toBeTruthy();
    expect(within(panel).getByText('Opens Capture')).toBeTruthy();
    expect(within(panel).getByText('Could fit in this room')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: /Open task: Call plumber, 20m/ })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: /Open task: Price extension, 45m/ })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /Collect tiles/ })).toBeNull();
    expect(within(panel).queryByText('No estimate')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Add work' }));
    expect(callbacks.onNavigate).toHaveBeenCalledTimes(1);
    expect(callbacks.onAddWork).toHaveBeenCalledTimes(1);

    fireEvent.click(within(panel).getByRole('button', { name: /Open task: Price extension/ }));
    expect(callbacks.onOpenTask).toHaveBeenCalledWith('candidate-2');
  });

  it('says when no real task outside Committed fits in the room', () => {
    renderDial({ roomCandidates: [{ id: 'big', title: 'Whole kitchen fit', minutes: 400 }] });
    fireEvent.click(screen.getByRole('button', { name: /^Room:/ }));
    const panel = screen.getByRole('region', { name: 'Room details' });
    expect(within(panel).getByText('No open task outside Committed fits in this room.')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Add work' })).toBeTruthy();
  });
});

describe('DayDial full, over, clear, outside and ended states', () => {
  it('shows full plainly and hides Add work', () => {
    const { callbacks } = renderDial({ committedMins: 33, workdayLeftMins: 33 });
    expect(screen.getByText('Day full')).toBeTruthy();
    expect(screen.getByText('0m room')).toBeTruthy();
    expect(screen.getByText('100% committed')).toBeTruthy();
    expect(screen.getByText('Committed work fills the rest of the workday. There is no room left.')).toBeTruthy();
    const room = screen.getByRole('button', { name: /^Room: 0m/ });
    fireEvent.click(room);
    const panel = screen.getByRole('region', { name: 'Room details' });
    expect(within(panel).getByText(/No room left\./)).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Add work' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Review Today' }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows over plainly with the Over by box, honest preview and no Add work', () => {
    const { callbacks } = renderDial({
      committedMins: 66,
      workdayLeftMins: 33,
      taskMins: 53,
      fixedMins: 10,
      travelMins: 3,
      fixedCommitments: [],
    });
    expect(screen.getByText('Over the workday')).toBeTruthy();
    expect(screen.getAllByText('33m').length).toBeGreaterThan(0);
    expect(screen.getByText('33m more than is left')).toBeTruthy();
    expect(screen.getByText('More work is committed than the workday can hold. Move a task or shorten one.')).toBeTruthy();

    const over = screen.getByRole('button', { name: /^Over by:/ });
    expect(over.textContent).toContain('Over by');
    expect(over.textContent).toContain('33m');
    fireEvent.click(over);
    const panel = screen.getByRole('region', { name: 'Over by details' });
    expect(within(panel).getByText(/Committed work is 33m more than the time left/)).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Add work' })).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Review Today' }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('slider'));
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'End' });
    expect(screen.getByText('End of workday. No workday time is left to plan.')).toBeTruthy();
  });

  it('shows clear with the full workday time as room and keeps Add work', () => {
    renderDial({
      committedMins: 0,
      taskMins: 0,
      fixedMins: 0,
      travelMins: 0,
      tasks: [],
      fixedItems: [],
      fixedCommitments: [],
      fixedNote: null,
      travelLabel: null,
    });
    expect(screen.getByText('Day clear')).toBeTruthy();
    expect(screen.getAllByText('3h 18m').length).toBeGreaterThan(0);
    expect(screen.getByText('Nothing committed yet')).toBeTruthy();
    expect(screen.getByText('No work is committed for the rest of the workday.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Committed:/ }));
    const committedPanel = screen.getByRole('region', { name: 'Committed details' });
    expect(within(committedPanel).getByText('Nothing is counted in Committed yet.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Room:/ }));
    const roomPanel = screen.getByRole('region', { name: 'Room details' });
    expect(within(roomPanel).getByRole('button', { name: 'Add work' })).toBeTruthy();
    expect(within(roomPanel).getByRole('button', { name: /Open task: Call plumber/ })).toBeTruthy();
  });

  it('shows a day off as outside, disables preview and still explains Committed', () => {
    renderDial({ isWorkDay: false, workdayLeftMins: 0 });
    expect(screen.getByText('Outside work hours')).toBeTruthy();
    expect(screen.getByText('Day off')).toBeTruthy();
    expect(screen.getByText('No workday today')).toBeTruthy();
    expect(screen.getByText('Today is not a work day. No workday time is left.')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByTestId('day-dial-ring').style.pointerEvents).toBe('none');
    expect(screen.getByText('No workday today to preview')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Workday left: Outside/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Room: —/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Room:/ }));
    expect(screen.getByText('Today is not a work day. There is no workday time to allocate.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add work' })).toBeNull();
  });

  it('shows the end of a workday as ended, not over, and disables preview', () => {
    renderDial({ workdayLeftMins: 0, workEnd: '17:00' });
    expect(screen.getByText('Workday ended')).toBeTruthy();
    expect(screen.getByText('Ended', { selector: '.day-dial__headline' })).toBeTruthy();
    expect(screen.getByText('Work hours ended at 17:00')).toBeTruthy();
    expect(screen.getByText('The workday has ended. 33m of work is still open.')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByText('No workday time left to preview')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Workday left: Ended/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Room: —/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Over by:/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Committed:/ }));
    expect(screen.getByRole('region', { name: 'Committed details' })).toBeTruthy();
  });
});

