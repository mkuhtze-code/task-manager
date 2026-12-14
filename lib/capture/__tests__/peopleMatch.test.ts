import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { buildCaptureSpeechContext } from '../speechContext';
import {
  mergePeople,
  peopleFromJobs,
  peopleFromMeetingRows,
  peopleFromTeamMembers,
  peopleLexicon,
} from '../people';
import { resolveCaptureProposals } from '../resolve';

const TODAY = '2026-12-14';

describe('people matching', () => {
  it('takes client names from the jobs that hold them', () => {
    const people = peopleFromJobs([
      { id: 'j1', name: 'Henderson 2451', client: 'Morgan' },
      { id: 'j2', name: 'Riverside Apartments', client: 'Morgan' },
      { id: 'j3', name: 'Mellons Bay', client: null },
    ]);

    expect(people).toHaveLength(1);
    expect(people[0].name).toBe('Morgan');
    expect(people[0].aliases).toEqual(['Henderson 2451', 'Riverside Apartments']);
  });

  it('takes meeting participants and team members', () => {
    expect(peopleFromMeetingRows([{ id: 'p1', name: 'Priya' }, { id: 'p2', name: ' priya ' }]))
      .toEqual([{ id: 'person:priya', name: 'Priya' }]);
    expect(peopleFromTeamMembers([
      { userId: 'u1', displayName: 'Sam' },
      { userId: 'u2', displayName: null },
    ])).toEqual([{ id: 'member:u1', name: 'Sam' }]);
  });

  it('merges the same person from different sources once', () => {
    const merged = mergePeople(
      peopleFromJobs([{ id: 'j1', name: 'Henderson 2451', client: 'Morgan' }]),
      peopleFromMeetingRows([{ id: 'p1', name: 'morgan' }]),
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe('Morgan');
  });

  it('gives the speech context real people and no invented ones', () => {
    const context = buildCaptureSpeechContext({
      jobs: [],
      people: [{ id: 'person:morgan', name: 'Morgan', aliases: ['Morg'] }],
    });
    expect(context.people).toEqual([
      { id: 'person:morgan', label: 'Morgan', kind: 'person', aliases: ['Morgan', 'Morg'] },
    ]);

    expect(buildCaptureSpeechContext({ jobs: [] }).people).toEqual([]);
  });

  it('spells a spoken name the way the workspace spells it', () => {
    const result = interpretCapture({
      text: 'Call jordon lee about the quote',
      source: 'text',
      todayIso: TODAY,
      lexicon: ['Jordan Lee'],
    });
    expect(result.proposals[0]?.summary).toMatch(/Jordan Lee/);
  });

  it('keeps every person name in the shared spelling list', () => {
    expect(peopleLexicon([{ id: 'p1', name: 'Morgan', aliases: ['Morg'] }]))
      .toEqual(['Morgan', 'Morg']);
  });

  it('links the job when the client is named', () => {
    const text = 'Email Morgan the revised quote';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const [resolved] = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-henderson', name: 'Henderson 2451', client: 'Morgan' }],
        places: [],
      },
    });
    expect(resolved?.jobId).toBe('job-henderson');
  });
});
