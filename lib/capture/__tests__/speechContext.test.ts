import { describe, expect, it } from 'vitest';
import { buildCaptureSpeechContext } from '../speechContext';

describe('capture speech context', () => {
  it('uses real job aliases and drops duplicates', () => {
    const context = buildCaptureSpeechContext({
      jobs: [
        { id: 'j1', name: 'Henderson extension', aliases: ['Henderson', 'Hendo'] },
        { id: 'j2', name: 'Hendo' },
      ],
    });
    const job = context.jobs?.find((item) => item.id === 'j1');
    expect(job?.aliases).toEqual(['Henderson extension', 'Henderson', 'Hendo']);
  });

  it('adds places, open tasks and meetings from workspace data', () => {
    const context = buildCaptureSpeechContext({
      jobs: [],
      places: [{
        id: 'p1',
        user_id: 'u1',
        name: 'Riverside Apartments',
        keywords: ['Riverside', 'the apartments'],
        note: null,
        created_at: '',
        updated_at: '',
      }],
      tasks: [
        { id: 't1', text: 'Order brackets', status: 'pending' },
        { id: 't2', text: 'Old task', status: 'done' },
      ],
      meetings: [{ id: 'm1', text: 'Supplier review' }],
    });

    expect(context.places?.[0]?.label).toBe('Riverside Apartments');
    expect(context.places?.[0]?.aliases).toContain('the apartments');
    expect(context.tasks?.map((task) => task.id)).toEqual(['t1']);
    expect(context.meetings?.[0]?.label).toBe('Supplier review');
  });

  it('never invents people and only focuses a real job id', () => {
    const context = buildCaptureSpeechContext({
      jobs: [{ id: 'j1', name: 'Hobson Street' }],
      focusJobId: 'j1',
    });
    expect(context.people).toEqual([]);
    expect(context.focusEntityIds).toEqual(['j1']);
  });

  it('leaves focus undefined when no job is selected', () => {
    const context = buildCaptureSpeechContext({
      jobs: [{ id: 'j1', name: 'Hobson Street' }],
      focusJobId: null,
    });
    expect(context.focusEntityIds).toBeUndefined();
  });
});
