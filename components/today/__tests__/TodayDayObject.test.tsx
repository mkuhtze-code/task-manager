// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { Task } from '@/lib/taskTypes';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import { TodayDayObject } from '@/components/today/TodayDayObject';

afterEach(() => cleanup());

function renderToday(options: { commitments?: DayObjectCommitment[]; status?: Task['status']; onCapture?: () => void } = {}) {
  const task = { id:'task-1', text:'Email follow-up', status:options.status ?? 'pending', source:'planned',
    estimate_mins:30, logged_mins:0, started_at:null, due_today:false, order_index:0,
    created_at:'2026-11-04T00:00:00.000Z', due_date:null, surface_date:null, intended_time:'10:00',
    location_text:'Office', lat:null, lng:null, requires_visit:null, drive_mins_to_next:0, route_polyline:null,
    info:'', job_id:'job-1', original_input:null, time_role:'act' } as Task;
  const row = { task, index:0, remainingForThis:30, liveLogged:0, overCap:false, sequentialFit:'in' as const,
    dueLabel:null, fitLabel:null, fitReason:null, anyActive:false, subs:[], learnedHint:null,
    learnedPlanMins:null, jobLabel:'Project', expanded:false, isLocated:false, locatedIdx:-1 };
  const onComplete=vi.fn(), onStart=vi.fn(), onStop=vi.fn(), onCarry=vi.fn(), onDismissMetadata=vi.fn();
  const rowProps = { rows:[row], orderedIds:[task.id], sortMode:'capacity_first', rowElsRef:{current:{}},
    dragRowStyle:()=>({}), handleDragHandlePointerDown:vi.fn(), handleDragHandlePointerMove:vi.fn(),
    handleDragHandlePointerUp:vi.fn(), onToggleExpand:vi.fn(), onOpenDetails:vi.fn(), onComplete,
    onStart, onStop, onToggleSubtaskDone:vi.fn(), onSaveInfo:vi.fn(), driveFromBaseMins:0,
    geoAware:false, originLabel:'Home', returnLabel:null, locatedInOrder:[] } as unknown as ComponentProps<typeof TodayDayObject>['rowProps'];
  const rendered = render(<TodayDayObject taskLoadError={null} isDesktop={false} rowProps={rowProps} commitments={options.commitments}
    onCapture={options.onCapture} onCarry={onCarry} onDismissMetadata={onDismissMetadata} />);
  return { ...rendered, onComplete, onStart, onStop, onCarry, onDismissMetadata };
}

describe('Today period board composition', () => {
  it('renders the four period cards without timeline-primary chrome', () => {
    const {container}=renderToday();
    expect(screen.getByRole('region',{name:'Today'})).toBeTruthy();
    for(const label of ['Morning','Midday','Afternoon','Evening']) expect(screen.getByRole('button',{name:new RegExp(label)})).toBeTruthy();
    expect(container.querySelector('.today-day-object__timeline')).toBeNull();
    expect(container.querySelector('.today-day-object__mass')).toBeNull();
  });
  it('expands a period within the card system without a second period navigator', () => {
    renderToday(); fireEvent.click(screen.getByRole('button',{name:/Morning/}));
    expect(screen.getByRole('heading',{name:'Morning'})).toBeTruthy();
    expect(screen.getByRole('button',{name:/Email follow-up/})).toBeTruthy();
    expect(screen.getByRole('button',{name:/All periods/})).toBeTruthy();
    expect(document.querySelector('.today-period-board__period-nav')).toBeNull();
    expect(document.querySelector('.today-period-board__secondary-cards')).toBeTruthy();
  });
  it('opens the item action sheet and preserves existing action callbacks', () => {
    const actions=renderToday(); fireEvent.click(screen.getByRole('button',{name:/Morning/}));
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    expect(screen.getByRole('dialog',{name:'Actions for Email follow-up'})).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Mark as done'})); expect(actions.onComplete).toHaveBeenCalledWith('task-1');
    fireEvent.click(screen.getByRole('button',{name:/All periods/})); fireEvent.click(screen.getByRole('button',{name:/Morning/})); fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Start'})); expect(actions.onStart).toHaveBeenCalledWith('task-1');
    fireEvent.click(screen.getByRole('button',{name:/All periods/})); fireEvent.click(screen.getByRole('button',{name:/Morning/})); fireEvent.click(screen.getByRole('button',{name:/Email follow-up/}));
    fireEvent.click(screen.getByRole('button',{name:'Carry'})); expect(actions.onCarry).toHaveBeenCalledWith('task-1');
  });
  it('shows Stop for an active item', () => {
    const actions=renderToday({status:'active'}); fireEvent.click(screen.getByRole('button',{name:/Morning/}));
    fireEvent.click(screen.getByRole('button',{name:/Email follow-up/})); fireEvent.click(screen.getByRole('button',{name:'Stop timer'}));
    expect(actions.onStop).toHaveBeenCalledWith('task-1');
  });
  it('keeps Capture visible and connected', () => {
    const onCapture=vi.fn(); renderToday({onCapture});
    const capture=screen.getByTestId('today-capture-primary'); expect(capture.textContent).toContain('Capture');
    fireEvent.click(capture); expect(onCapture).toHaveBeenCalledTimes(1);
  });
  it('maps fixed commitments into the period as clear rows', () => {
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
    renderToday({commitments:[{id:'meeting-1',title:'Project review',start_at:`${date}T10:30:00`,end_at:`${date}T11:15:00`,all_day:false,href:'/meetings/meeting-1',kind:'meeting'}]});
    fireEvent.click(screen.getByRole('button',{name:/Morning/})); expect(screen.getByRole('link',{name:/Project review/})).toBeTruthy();
  });
});
