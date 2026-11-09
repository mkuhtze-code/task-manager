// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodayFigureMarks, type TodayFigureMarksProps } from '@/components/today/TodayFigureMarks';

afterEach(() => cleanup());

function makeProps(overrides: Partial<TodayFigureMarksProps> = {}): TodayFigureMarksProps {
  const task = {
    id: 'mark-1',
    text: 'Prepare report',
    status: 'pending',
    time_role: 'act',
  } as TodayFigureMarksProps['rows'][number]['task'];
  return {
    rows: [{
      task, index: 0, remainingForThis: 25, liveLogged: 0, overCap: false,
      sequentialFit: 'in', dueLabel: null, fitLabel: null, fitReason: null,
      anyActive: false, subs: [], learnedHint: null, learnedPlanMins: null,
      jobLabel: null, expanded: false, isLocated: false, locatedIdx: -1,
    }],
    onToggleExpand: vi.fn(),
    sortMode: 'capacity_first',
    orderedIds: ['mark-1'],
    rowElsRef: { current: {} },
    dragRowStyle: () => ({}),
    handleDragHandlePointerDown: vi.fn(),
    handleDragHandlePointerMove: vi.fn(),
    handleDragHandlePointerUp: vi.fn(),
    ...overrides,
  };
}

describe('TodayFigureMarks', () => {
  it('renders figure-native marks, not list rows, TaskCard, or TravelLeg chrome', () => {
    const { container } = render(<TodayFigureMarks {...makeProps()} />);
    expect(screen.getByTestId('today-figure-task-mark')).toBeTruthy();
    expect(container.querySelector('.experience-work-stream__item')).toBeNull();
    expect(container.querySelector('.task-card')).toBeNull();
    expect(container.querySelector('[data-testid="travel-leg"]')).toBeNull();
    expect(container.querySelector('.today-task-list, .today-work-field')).toBeNull();
  });

  it('keeps mark selection and manual reorder affordance wired', () => {
    const props = makeProps({ sortMode: 'manual' });
    render(<TodayFigureMarks {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prepare report' }));
    expect(props.onToggleExpand).toHaveBeenCalledWith('mark-1');
    const reorder = screen.getByRole('button', { name: 'Reorder Prepare report' });
    fireEvent.pointerDown(reorder);
    expect(props.handleDragHandlePointerDown).toHaveBeenCalled();
  });
});
