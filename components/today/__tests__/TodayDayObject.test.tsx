// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { Task } from '@/lib/taskTypes';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import { TodayDayObject } from '@/components/today/TodayDayObject';

afterEach(() => cleanup());

function makeTask(overrides: Partial<Task> = {}): Task {
  return { id:'task-1', text:'Email follow-up', status:'pending', source:'planned',
    estimate_mins:30, logged_mins:0, started_at:null, due_today:false, order_index:0,
    created_at:'2026-11-04T00:00:00.000Z', due_date:null, surface_date:null, intended_time:'10:00',
    location_text:'Office', lat:null, lng:null, requires_visit:null, drive_mins_to_next:0, route_polyline:null,
    info:'', job_id:'job-1', original_input:null, time_role:'act',
    ...overrides } as Task;
}

function renderToday(options: {
  commitments?: DayObjectCommitment[];
  status?: Task['status'];
  onCapture?: () => void;
  tasks?: Task[];
  liveDayPlan?: LiveDayPlan;
} = {}) {
  const tasks = options.tasks ?? [makeTask({ status: options.status ?? 'pending' })];
  const rows = tasks.map((task, index) => ({ task, index, remainingForThis: task.estimate_mins, liveLogged:0,
    overCap:false, sequentialFit:'in' as const, dueLabel:null, fitLabel:null, fitReason:null, anyActive:false,
    subs:[], learnedHint:null, learnedPlanMins:null, jobLabel:'Project', expanded:false, isLocated:false, locatedIdx:-1 }));
  const onComplete=vi.fn(), onStart=vi.fn(), onStop=vi.fn(), onCarry=vi.fn(), onDismissMetadata=vi.fn(), onOpenDetails=vi.fn();
  const rowProps = { rows, orderedIds:tasks.map((task) => task.id), sortMode:'capacity_first', rowElsRef:{current:{}},
    dragRowStyle:()=>({}), handleDragHandlePointerDown:vi.fn(), handleDragHandlePointerMove:vi.fn(),
    handleDragHandlePointerUp:vi.fn(), onToggleExpand:vi.fn(), onOpenDetails, onComplete,
    onStart, onStop, onToggleSubtaskDone:vi.fn(), onSaveInfo:vi.fn(), driveFromBaseMins:0,
    geoAware:false, originLabel:'Home', returnLabel:null, locatedInOrder:[] } as unknown as ComponentProps<typeof TodayDayObject>['rowProps'];
  const rendered = render(<TodayDayObject taskLoadError={null} isDesktop={false} rowProps={rowProps} commitments={options.commitments}
    liveDayPlan={options.liveDayPlan} onCapture={options.onCapture} onCarry={onCarry} onDismissMetadata={onDismissMetadata} />);
  return { ...rendered, onComplete, onStart, onStop, onCarry, onDismissMetadata, onOpenDetails };
}

const expand = (label = 'Morning') => {
  const period = document.querySelector<HTMLElement>(`.today-period-board__period[data-period="${label.toLowerCase()}"]`);
  if (!period) throw new Error(`Missing ${label} period`);
};
const periodSection = (label: string) =>
  document.querySelector<HTMLElement>(`.today-period-board__period[data-period="${label.toLowerCase()}"]`);

describe('Today period board composition', () => {
  it('renders the four period cards without timeline-primary chrome', () => {
    const {container}=renderToday();
    expect(screen.getByRole('region',{name:'Today'})).toBeTruthy();
    for (const label of ['Morning','Midday','Afternoon','Evening']) expect(periodSection(label)).toBeTruthy();
    expect(container.querySelectorAll('.today-period-board__period')).toHaveLength(4);
    expect(container.querySelector('.today-day-object__timeline')).toBeNull();
    expect(container.querySelector('.today-day-object__mass')).toBeNull();
  });

  it('keeps all four periods visible in the same day ledger without a focus-mode switch', () => {
    renderToday();
    expand('Morning');
    const taskRow = screen.getByRole('button',{name:/Email follow-up/});
    expect(periodSection('Morning')?.contains(taskRow)).toBe(true);
    for (const label of ['Morning','Midday','Afternoon','Evening']) expect(periodSection(label)).toBeTruthy();
    expect(document.querySelector('.today-period-board__focus-view')).toBeNull();
    expect(document.querySelector('.today-period-board__period-nav')).toBeNull();
    expand('Afternoon');
    expect(periodSection('Afternoon')).toBeTruthy();
    expect(periodSection('Morning')?.contains(taskRow)).toBe(true);
  });

  it('keeps task actions connected without requiring a view reset', () => {
    const actions=renderToday(); expand();
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Mark as done'}));
    expect(actions.onComplete).toHaveBeenCalledWith('task-1');
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Start timer'}));
    expect(actions.onStart).toHaveBeenCalledWith('task-1');
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Carry to another day'}));
    expect(actions.onCarry).toHaveBeenCalledWith('task-1');
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Edit task details'}));
    expect(actions.onOpenDetails).toHaveBeenCalledWith('task-1');
    for (const field of ['time','location','job'] as const) {
      fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
      const label = field === 'location' ? 'Clear place' : `Clear ${field}`;
      fireEvent.click(screen.getByRole('button',{name:label}));
      expect(actions.onDismissMetadata).toHaveBeenCalledWith('task-1',field);
    }
  });

  it('shows Stop for an active item', () => {
    const actions=renderToday({status:'active'}); expand();
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Stop timer'}));
    expect(actions.onStop).toHaveBeenCalledWith('task-1');
  });

  it('closes the action sheet on Escape and restores focus to the task row', async () => {
    renderToday(); expand();
    const taskRow=screen.getByRole('button',{name:/Email follow-up/});
    taskRow.focus();
    fireEvent.click(taskRow);
    expect(screen.getByRole('dialog',{name:'Actions for Email follow-up'})).toBeTruthy();
    fireEvent.keyDown(document,{key:'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(taskRow);
  });

  it('closes the action sheet when its backdrop is pressed', async () => {
    renderToday(); expand();
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(document.querySelector('.today-period-board__sheet-backdrop')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps Capture visible and connected', () => {
    const onCapture=vi.fn(); renderToday({onCapture});
    const capture=screen.getByTestId('today-capture-primary'); expect(capture.textContent).toContain('Capture');
    fireEvent.click(capture); expect(onCapture).toHaveBeenCalledTimes(1);
  });

  it('keeps all-day commitments attached to the board', () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    renderToday({commitments:[{id:'all-day-1',title:'Annual leave',start_at:`${date}T00:00:00`,end_at:`${date}T23:59:00`,all_day:true,href:'/meetings/all-day-1',kind:'meeting'}]});
    expect(screen.getByRole('link',{name:'Annual leave'})).toBeTruthy();
    expect(document.querySelector('.today-period-board__summary')).toBeNull();
  });

  it('maps fixed commitments into the period as clear rows', () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    renderToday({commitments:[{id:'meeting-1',title:'Project review',start_at:`${date}T10:30:00`,end_at:`${date}T11:15:00`,all_day:false,href:'/meetings/meeting-1',kind:'meeting'}]});
    expand('Morning');
    expect(screen.getByRole('link',{name:/Project review/})).toBeTruthy();
  });

  it('shows one open-day message and quiet open periods when the day is empty', () => {
    renderToday({ tasks: [] });
    const board = screen.getByRole('region', { name: 'Today' });
    expect(board.getAttribute('data-day-state')).toBe('empty');
    expect(screen.getAllByText('Open capacity')).toHaveLength(1);
    expect(screen.getByText('The whole day is clear for what comes up.')).toBeTruthy();
    expect(screen.queryByText(/Keep this period open for what comes up/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'See how Dokkit works' })).toBeNull();
    const periods = Array.from(document.querySelectorAll<HTMLElement>('.today-period-board__period'));
    expect(periods).toHaveLength(4);
    for (const period of periods) {
      expect(period.getAttribute('data-empty')).toBe('true');
      expect(period.querySelector('.today-period-board__period-count')).toBeNull();
      expect(period.querySelector('.today-period-board__empty-period')).toBeNull();
      expect(period.querySelector('.today-period-board__period-range')?.textContent?.trim()).toBeTruthy();
      expect(period.textContent).toContain('Open');
    }
  });

  it('keeps the one task period detailed while the open periods stay quiet', () => {
    renderToday();
    const morning = periodSection('Morning')!;
    expect(morning.getAttribute('data-empty')).toBe('false');
    expect(morning.textContent).toContain('Email follow-up');
    expect(morning.querySelector('.today-period-board__period-count')?.textContent).toContain('1 item');
    expect(screen.queryByText('Open capacity')).toBeNull();
    for (const label of ['Midday', 'Afternoon', 'Evening']) {
      const period = periodSection(label)!;
      expect(period.getAttribute('data-empty')).toBe('true');
      expect(period.querySelector('.today-period-board__period-count')).toBeNull();
      expect(period.querySelector('.today-period-board__empty-period')).toBeNull();
      expect(period.textContent).not.toContain('Keep this period open');
      expect(period.textContent).not.toContain('See how Dokkit works');
    }
  });

  it('flags both duplicate rows and names the other task in the action sheet', () => {
    const daveCall = makeTask({
      id:'dave-call',
      text:'call Dave about the Beach Haven Road job please',
      intended_time:'09:00',
      location_text:'Beach Haven Road',
    });
    const daveCheck = makeTask({
      id:'dave-check',
      text:'Check in with Dave for 127 Beach Haven Road',
      intended_time:'09:30',
      location_text:'127 Beach Haven Road',
    });
    const liveDayPlan = {
      fitsIds:['dave-call','dave-check'],
      byId:{
        'dave-call':{ duplicateOfIds:['dave-check'], projectedStartMs:new Date(2026,10,5,9,0).getTime(), estimatedRemainingMins:11, durationKnown:true, inWindow:true },
        'dave-check':{ duplicateOfIds:['dave-call'], projectedStartMs:new Date(2026,10,5,9,30).getTime(), estimatedRemainingMins:11, durationKnown:true, inWindow:true },
      },
      sequence:{ carryIds:[] },
    } as unknown as LiveDayPlan;

    renderToday({ tasks:[daveCall, daveCheck], liveDayPlan });

    expect(screen.getAllByText(/Possible duplicate/)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button',{name:/call Dave about the Beach Haven Road job please/}));
    expect(screen.getByText(/Possible duplicate of/).textContent).toContain('Check in with Dave for 127 Beach Haven Road');
    fireEvent.keyDown(document,{key:'Escape'});
    fireEvent.click(screen.getByRole('button',{name:/Check in with Dave for 127 Beach Haven Road/}));
    expect(screen.getByText(/Possible duplicate of/).textContent).toContain('call Dave about the Beach Haven Road job please');
  });
});
