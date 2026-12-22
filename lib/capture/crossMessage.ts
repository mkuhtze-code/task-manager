/**
 * Conservative cross-message understanding.
 *
 * A later message can correct or add to a record saved by an earlier capture.
 * This pass reuses the loaded capture graph (tasks, Jobs, places, meetings,
 * activities, people) and never fetches or invents a record. Ambiguity stays a
 * note on the new act.
 */
import type { CaptureProposalItem } from './proposal';
import type { CaptureGraphContext } from './resolve';

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function key(value: string | null | undefined): string {
  return clean(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return key(value).split(' ').filter((token) => token.length >= 3);
}

function appendNote(proposal: CaptureProposalItem, note: string): CaptureProposalItem {
  const value = clean(note);
  if (!value) return proposal;
  const existing = clean(proposal.info ?? '');
  if (existing.includes(value)) return proposal;
  return { ...proposal, info: existing ? `${existing} ${value}` : value };
}

function phraseOccurs(text: string, phrase: string): boolean {
  const needle = key(phrase);
  return !!needle && ` ${key(text)} `.includes(` ${needle} `);
}

function openMeeting(meeting: NonNullable<CaptureGraphContext['meetings']>[number]): boolean {
  return !['cancelled', 'completed', 'no_show'].includes(String(meeting.status ?? 'scheduled'));
}

function openTask(task: CaptureGraphContext['tasks'][number]): boolean {
  return !['done', 'completed', 'closed'].includes(task.status);
}

function resolvePerson(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): { person: string | null; ambiguous: boolean; note: string | null } {
  const people = context.people ?? [];
  const nameHint = proposal.meetingPerson?.trim() || null;
  const personText = nameHint || '';
  const mentioned = people.filter((person) =>
    [person.name, ...(person.aliases ?? [])].some((label) => phraseOccurs(personText, label)),
  );
  if (mentioned.length === 1) {
    return { person: mentioned[0].name, ambiguous: false, note: null };
  }
  if (mentioned.length > 1) {
    return { person: nameHint, ambiguous: true, note: 'More than one contact matches this name. Choose the right contact.' };
  }
  // A Job client is already loaded on the Job. Use its saved spelling.
  const clientMatches = context.jobs.filter((job) => !!job.client && phraseOccurs(`${personText} ${proposal.sourceText ?? ''}`, job.client));
  const clients = [...new Map(clientMatches.map((job) => [key(job.client), clean(job.client ?? '')])).values()].filter(Boolean);
  if (clients.length === 1) return { person: clients[0], ambiguous: false, note: null };
  if (clients.length > 1) {
    return { person: nameHint, ambiguous: true, note: 'More than one Job client matches this name. Choose the right contact.' };
  }
  return { person: nameHint, ambiguous: false, note: null };
}

function chooseExistingMeeting(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
): NonNullable<CaptureGraphContext['meetings']>[number] | null {
  const meetings = (context.meetings ?? []).filter(openMeeting);
  if (!meetings.length) return null;
  const source = `${proposal.summary} ${proposal.sourceText ?? ''}`;
  const isCorrection = /\b(?:actually|sorry|correction|move\s+that|change\s+that|no,\s*wait|make\s+that)\b/i.test(proposal.sourceText ?? '');
  const travel = proposal.travelRequirement;
  if (travel) {
    const destination = travel.destination;
    const matches = meetings.filter((meeting) =>
      phraseOccurs(`${meeting.locationText ?? ''} ${meeting.text}`, destination) ||
      normalizePlace(meeting.locationText) === normalizePlace(destination),
    );
    return matches.length === 1 ? matches[0] : null;
  }
  if (!isCorrection) return null;
  const sourceTokens = new Set(tokens(source));
  const scored = meetings.map((meeting) => {
    const haystack = tokens(`${meeting.text} ${meeting.locationText ?? ''}`);
    const shared = haystack.filter((token) => sourceTokens.has(token)).length;
    const person = proposal.meetingPerson && phraseOccurs(meeting.text, proposal.meetingPerson);
    const location = proposal.locationText && phraseOccurs(meeting.locationText ?? meeting.text, proposal.locationText);
    return { meeting, score: shared + (person ? 3 : 0) + (location ? 2 : 0) };
  }).filter((item) => item.score >= 2).sort((a, b) => b.score - a.score);
  if (!scored.length || (scored.length > 1 && scored[0].score === scored[1].score)) return null;
  return scored[0].meeting;
}

function normalizePlace(value: string | null | undefined): string {
  return key(value).replace(/\b(?:the|in|at|to|from)\b/g, '').replace(/\s+/g, ' ').trim();
}

function dateOfInstant(value: string | null | undefined, timeZone?: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Pacific/Auckland',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(parsed);
  } catch {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }
}

function quoteTaskMatch(
  proposal: CaptureProposalItem,
  context: CaptureGraphContext,
  jobId: string | null,
): CaptureGraphContext['tasks'][number] | null {
  const summary = proposal.summary.trim();
  if (!/\b(?:finalise|finalize|finish|complete|send|issue)\b/i.test(summary) || !/\bquote\b/i.test(summary)) return null;
  const person = proposal.meetingPerson?.trim() || (proposal.legacyFields?.waitingFor as { person?: string } | undefined)?.person || null;
  const candidates = context.tasks.filter(openTask).filter((task) =>
    /\b(?:quote|estimate)\b/i.test(task.text) &&
    /\b(?:finalise|finalize|finish|complete|send|issue|prepare|do)\b/i.test(task.text) &&
    (!person || phraseOccurs(task.text, person)) &&
    (!jobId || !task.jobId || task.jobId === jobId),
  );
  return candidates.length === 1 ? candidates[0] : null;
}

function dependencyTaskId(
  proposal: CaptureProposalItem,
  proposalById: Map<string, CaptureProposalItem>,
): string | null {
  if (proposal.dependsOnTaskId) return proposal.dependsOnTaskId;
  if (!proposal.dependsOnProposalId) return null;
  const target = proposalById.get(proposal.dependsOnProposalId);
  return target?.existingTaskId ?? target?.createdTaskId ?? null;
}

/**
 * Enrich resolved proposals with existing-record targets, dependency IDs and
 * notes. No field is filled without matching words from the message or an
 * existing record.
 */
export function applyCrossMessageUnderstanding(input: {
  proposals: CaptureProposalItem[];
  context: CaptureGraphContext;
  rawText: string;
}): CaptureProposalItem[] {
  const byId = new Map(input.proposals.map((proposal) => [proposal.proposalId, { ...proposal }]));
  const resolved: CaptureProposalItem[] = input.proposals.map((proposal) => ({ ...proposal }));

  for (let index = 0; index < resolved.length; index += 1) {
    let proposal = resolved[index];
    const notes: string[] = [];

    if (proposal.meetingKind || proposal.meetingPerson || proposal.waiting) {
      const person = resolvePerson(proposal, input.context);
      if (person.person) {
        proposal = { ...proposal, meetingPerson: person.person };
      }
      if (person.note) notes.push(person.note);
    }

    if (proposal.legacyFields?.jobResolutionAmbiguous === true) {
      notes.push('More than one Job matches. No Job link was chosen; choose the right Job before adding.');
    }

    if (proposal.meetingKind) {
      const existingMeeting = chooseExistingMeeting(proposal, input.context);
      if (existingMeeting) {
        proposal = {
          ...proposal,
          operation: 'update',
          existingMeetingId: existingMeeting.id,
          legacyFields: {
            ...(proposal.legacyFields ?? {}),
            existingMeetingText: existingMeeting.text,
            existingMeetingStartAt: existingMeeting.startAt ?? null,
          },
        };
        notes.push(`Updates the saved meeting "${existingMeeting.text}".`);
      }
    }

    if (proposal.travelRequirement) {
      const travel = proposal.travelRequirement;
      const matches = (input.context.meetings ?? []).filter(openMeeting).filter((meeting) =>
        phraseOccurs(`${meeting.locationText ?? ''} ${meeting.text}`, travel.destination) ||
        normalizePlace(meeting.locationText) === normalizePlace(travel.destination),
      );
      if (matches.length === 1) {
        const meeting = matches[0];
        const date = dateOfInstant(meeting.startAt, input.context.timeZone);
        proposal = {
          ...proposal,
          actKind: 'trip_stop',
          existingMeetingId: meeting.id,
          ...(date && !proposal.surfaceDate && !proposal.dueDate ? { surfaceDate: date } : {}),
          legacyFields: {
            ...(proposal.legacyFields ?? {}),
            travelForMeetingId: meeting.id,
            travelForMeetingText: meeting.text,
          },
        };
        notes.push(`Travel for the saved meeting "${meeting.text}".`);
      }
    }

    // Travel can be linked to a meeting even when the capture context only
    // carries the meeting's location and not the word "Ellerslie" in its title.
    if (proposal.actKind === 'trip_stop' && !proposal.existingMeetingId) {
      const destination = proposal.travelRequirement?.destination ?? proposal.locationText ?? '';
      const matches = (input.context.meetings ?? []).filter(openMeeting).filter((meeting) =>
        phraseOccurs(`${meeting.locationText ?? ''} ${meeting.text}`, destination) ||
        normalizePlace(meeting.locationText) === normalizePlace(destination),
      );
      if (matches.length === 1) {
        const meeting = matches[0];
        const date = dateOfInstant(meeting.startAt, input.context.timeZone);
        proposal = {
          ...proposal,
          existingMeetingId: meeting.id,
          ...(date && !proposal.surfaceDate && !proposal.dueDate ? { surfaceDate: date } : {}),
          legacyFields: {
            ...(proposal.legacyFields ?? {}),
            travelForMeetingId: meeting.id,
            travelForMeetingText: meeting.text,
          },
        };
        notes.push(`Travel for the saved meeting "${meeting.text}".`);
      }
    }

    if (!proposal.existingTaskId && proposal.actKind !== 'meeting') {
      const quoteTask = quoteTaskMatch(proposal, input.context, proposal.jobId ?? null);
      if (quoteTask) {
        proposal = {
          ...proposal,
          operation: 'update',
          existingTaskId: quoteTask.id,
          legacyFields: {
            ...(proposal.legacyFields ?? {}),
            existingTaskText: quoteTask.text,
          },
        };
        notes.push(`Updates the saved task "${quoteTask.text}".`);
      }
    }

    const dependsOnTaskId = dependencyTaskId(proposal, byId);
    if (dependsOnTaskId) {
      proposal = { ...proposal, dependsOnTaskId };
      const target = input.context.tasks.find((task) => task.id === dependsOnTaskId);
      if (target) notes.push(`After "${target.text}".`);
    }

    if (notes.length) {
      proposal = notes.reduce(appendNote, proposal);
    }
    resolved[index] = proposal;
    byId.set(proposal.proposalId, proposal);
  }

  // A proposal that targets an existing task carries that task id forward to
  // any later act that depends on it in the same message.
  for (let index = 0; index < resolved.length; index += 1) {
    const proposal = resolved[index];
    if (!proposal.dependsOnProposalId || proposal.dependsOnTaskId) continue;
    const target = byId.get(proposal.dependsOnProposalId);
    if (!target?.existingTaskId) continue;
    resolved[index] = {
      ...proposal,
      dependsOnTaskId: target.existingTaskId,
    };
  }

  return resolved;
}
