import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { detectCaptureMeetingFields } from '../meetingIntent';
import { commitCaptureProposals, type CaptureMeetingCreate } from '../commit';
import type { CaptureProposalItem } from '../proposal';

const TODAY = '2026-12-17';

describe('capture meeting detection — clear phrases only', () => {
  it('turns the owner phrase into a Call meeting with person, about and tomorrow', () => {
    const result = interpretCapture({
      text: 'remind me to call Sam tomorrow about the fence',
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      meetingKind: 'call',
      meetingPerson: 'Sam',
      meetingAbout: 'the fence',
      summary: 'Call Sam',
      dueDate: '2026-12-18',
      intendedTime: null,
    });
  });

  it.each([
    ['call Sam about the fence', 'call', 'Sam', 'the fence'],
    ['meet with Sam tomorrow about the quote', 'meeting', 'Sam', 'the quote'],
    ['catch up with Sam next Monday', 'meeting', 'Sam', null],
    ['appointment with the dentist tomorrow at 2pm', 'appointment', 'dentist', null],
    ['site visit at 245 Henderson Road tomorrow', 'inspection', null, null],
    ['inspection tomorrow morning', 'inspection', null, null],
    ['viewing tomorrow at 10am', 'inspection', null, null],
    ['booking for Friday', 'booking', null, null],
    ['event on Saturday', 'event', null, null],
    ['remind me to ring Sam tomorrow', 'call', 'Sam', null],
    ['remind me to see Sam tomorrow', 'meeting', 'Sam', null],
  ])('detects %s', (text, kind, person, about) => {
    const fields = detectCaptureMeetingFields(text, { todayIso: TODAY });
    expect(fields).not.toBeNull();
    expect(fields?.meetingKind).toBe(kind);
    if (person) expect(fields?.meetingPerson?.toLowerCase()).toContain(person.toLowerCase());
    expect(fields?.meetingAbout ?? null).toBe(about);
  });

  it('turns the owner check-in title into a booking with the 2pm time and tidy title', () => {
    const result = interpretCapture({
      text: 'Check in to hotel at 2pm tomorrow for the fiji trip',
      source: 'text',
      todayIso: '2026-12-18',
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      meetingKind: 'booking',
      summary: 'Check in to hotel for the fiji trip',
      dueDate: '2026-12-19',
      intendedTime: '14:00',
    });
  });

  it('keeps a list sentence out of meeting detection', () => {
    const result = interpretCapture({
      text: 'add milk to the shopping list',
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.proposals.every((proposal) => !proposal.meetingKind)).toBe(true);
    expect(detectCaptureMeetingFields('add milk to the shopping list', { todayIso: TODAY })).toBeNull();
  });

  it('keeps ambiguous lines and task-like call phrasing out of meetings', () => {
    for (const text of ['Maybe call Sam', 'Call the plumber tomorrow at 9am', 'call Sam?', 'Call back the supplier']) {
      const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
      expect(result.proposals.every((proposal) => !proposal.meetingKind), text).toBe(true);
    }
  });
});

describe('meeting proposal commit', () => {
  it('writes a meeting through createMeeting, not the task writer', async () => {
    const createMeeting = async (meeting: CaptureMeetingCreate) => {
      expect(meeting).toMatchObject({
        text: 'Call Sam',
        kind: 'call',
        person: 'Sam',
        about: 'the fence',
        date: '2026-12-18',
        time: null,
      });
      return 'meeting-1';
    };
    const write = async () => {
      throw new Error('task writer must not run for a meeting');
    };
    const proposal: CaptureProposalItem = {
      proposalId: 'p-meeting',
      operation: 'create',
      summary: 'Call Sam',
      selected: true,
      status: 'pending',
      surfaceDate: '2026-12-18',
      intendedTime: null,
      meetingKind: 'call',
      meetingPerson: 'Sam',
      meetingAbout: 'the fence',
    };
    const result = await commitCaptureProposals({
      rawText: 'remind me to call Sam tomorrow about the fence',
      proposals: [proposal],
      write,
      createMeeting,
      createId: () => 'id-1',
    });
    expect(result.completed).toBe(true);
    expect(result.results[0]).toMatchObject({ status: 'created', meetingId: 'meeting-1', taskId: null });
  });
});
