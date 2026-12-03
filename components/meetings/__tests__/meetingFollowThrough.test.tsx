// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import MeetingFollowThrough from '@/components/meetings/MeetingFollowThrough';

afterEach(() => cleanup());

describe('MeetingFollowThrough', () => {
  it('shows the meeting record landmarks and their live counts', () => {
    render(
      <MeetingFollowThrough
        attendeeCount={3}
        observationCount={5}
        decisionCount={2}
        actionCount={4}
      />
    );

    const nav = screen.getByRole('navigation', { name: 'Meeting workspace sections' });
    expect(nav.textContent).toContain('THE RECORD');
    expect(nav.textContent).toContain('3');
    expect(nav.textContent).toContain('5');
    expect(nav.textContent).toContain('2');
    expect(nav.textContent).toContain('4');
    expect(screen.getByRole('link', { name: /3 People/ }).getAttribute('href')).toBe('#meeting-attendees');
    expect(screen.getByRole('link', { name: /5 Evidence/ }).getAttribute('href')).toBe('#meeting-observations');
    expect(screen.getByRole('link', { name: /2 Decisions/ }).getAttribute('href')).toBe('#meeting-decisions');
    expect(screen.getByRole('link', { name: /4 Actions/ }).getAttribute('href')).toBe('#meeting-actions');
  });

  it('keeps empty sections navigable rather than hiding their entry points', () => {
    render(
      <MeetingFollowThrough
        attendeeCount={0}
        observationCount={0}
        decisionCount={0}
        actionCount={0}
      />
    );

    expect(screen.getAllByRole('link')).toHaveLength(4);
    expect(screen.getAllByText('0')).toHaveLength(4);
  });
});
