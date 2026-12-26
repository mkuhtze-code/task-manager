import { describe, expect, it } from 'vitest';
import { readOpenTaskId, setTaskPaneInUrl } from '@/lib/today/taskPaneUrl';

describe('desktop task pane URL contract', () => {
  it('reads the open task from ?task=<id>&open=1', () => {
    expect(readOpenTaskId('?task=abc&open=1')).toBe('abc');
    expect(readOpenTaskId('?open=1&task=abc&foo=bar')).toBe('abc');
  });

  it('ignores a plain ?task=<id> scroll link', () => {
    expect(readOpenTaskId('?task=abc')).toBeNull();
    expect(readOpenTaskId('?task=abc&open=0')).toBeNull();
  });

  it('writes and clears the pane parameters while keeping other query values', () => {
    const opened = setTaskPaneInUrl('https://dokkit.space/app?capture=0#top', 'abc');
    expect(opened).toBe('/app?capture=0&task=abc&open=1#top');

    const cleared = setTaskPaneInUrl(`https://dokkit.space${opened}`, null);
    expect(cleared).toBe('/app?capture=0#top');
  });

  it('does not remove a plain task link when clearing the pane', () => {
    expect(setTaskPaneInUrl('https://dokkit.space/app?task=abc', null)).toBe('/app?task=abc');
  });
});
