import type { CaptureGraphJob, CaptureGraphTask } from './resolve';
import type { SavedPlace } from './savedPlaces';
import type { SpeechUnderstandingContext } from '@/lib/speech/semantic/context';

export type CaptureSpeechContextInput = {
  jobs: CaptureGraphJob[];
  places?: SavedPlace[];
  tasks?: CaptureGraphTask[];
  meetings?: Array<{ id: string; text: string }>;
  /**
   * People the workspace already holds: job clients, meeting participants and
   * team members. Empty when no real source supplied them.
   */
  people?: Array<{ id: string; name: string; aliases?: string[] }>;
  focusJobId?: string | null;
};

function uniqueTerms(terms: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const term of terms) {
    const value = (term ?? '').trim();
    if (!value) continue;
    const key = value.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

function isOpenTask(task: CaptureGraphTask): boolean {
  return !/^(?:done|completed|closed|cancelled|canceled)$/i.test(task.status.trim());
}

/**
 * Build the entity context for capture interpretation.
 *
 * It only passes entities the workspace already holds. It never invents a
 * person, job, place, task or meeting. People stay empty until the workspace
 * has a real people source.
 */
export function buildCaptureSpeechContext(
  input: CaptureSpeechContextInput
): SpeechUnderstandingContext {
  const jobs = input.jobs.map((job) => ({
    id: job.id,
    label: job.name,
    kind: 'job' as const,
    aliases: uniqueTerms([job.name, ...(job.aliases ?? [])]),
  }));

  const tasks = (input.tasks ?? [])
    .filter(isOpenTask)
    .map((task) => ({
      id: task.id,
      label: task.text,
      kind: 'task' as const,
    }));

  const places = (input.places ?? []).map((place) => ({
    id: place.id,
    label: place.name,
    kind: 'place' as const,
    aliases: uniqueTerms([place.name, ...(place.keywords ?? [])]),
  }));

  const meetings = (input.meetings ?? []).map((meeting) => ({
    id: meeting.id,
    label: meeting.text,
    kind: 'meeting' as const,
  }));

  const people = (input.people ?? [])
    .filter((person) => !!person.name.trim())
    .map((person) => ({
      id: person.id,
      label: person.name,
      kind: 'person' as const,
      aliases: uniqueTerms([person.name, ...(person.aliases ?? [])]),
    }));

  return {
    jobs,
    tasks,
    places,
    meetings,
    people,
    focusEntityIds: input.focusJobId ? [input.focusJobId] : undefined,
  };
}
