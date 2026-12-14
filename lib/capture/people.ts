/**
 * People for Capture.
 *
 * Dokkit only uses people it already holds: the client on a job, the people
 * listed on a meeting, and the members of the person's teams. Nothing is
 * invented. A matched name is spelled the way the workspace spells it, so the
 * card carries the right person.
 */
import type { CaptureGraphJob } from './resolve';

export type CapturePerson = {
  id: string;
  name: string;
  aliases?: string[];
};

function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function key(value: string): string {
  return clean(value).toLocaleLowerCase();
}

/** One person per client name, taken from the jobs that already hold it. */
export function peopleFromJobs(
  jobs: ReadonlyArray<Pick<CaptureGraphJob, 'id' | 'name' | 'client'>>,
): CapturePerson[] {
  const byName = new Map<string, CapturePerson>();
  for (const job of jobs) {
    const client = clean(job.client);
    if (!client) continue;
    const id = `client:${key(client)}`;
    const existing = byName.get(id);
    if (existing) {
      const alias = clean(job.name);
      if (alias && !existing.aliases?.includes(alias)) {
        existing.aliases = [...(existing.aliases ?? []), alias];
      }
      continue;
    }
    byName.set(id, {
      id,
      name: client,
      aliases: [clean(job.name)].filter(Boolean),
    });
  }
  return [...byName.values()];
}

/** Meeting participants, as stored on the meeting. */
export function peopleFromMeetingRows(
  rows: ReadonlyArray<{ id?: string | null; name?: string | null }>,
): CapturePerson[] {
  const byName = new Map<string, CapturePerson>();
  for (const row of rows) {
    const name = clean(row.name);
    if (!name) continue;
    const id = `person:${key(name)}`;
    if (byName.has(id)) continue;
    byName.set(id, { id, name });
  }
  return [...byName.values()];
}

/** Team members with a display name. A member without a name is skipped. */
export function peopleFromTeamMembers(
  members: ReadonlyArray<{ userId?: string | null; displayName?: string | null }>,
): CapturePerson[] {
  const byName = new Map<string, CapturePerson>();
  for (const member of members) {
    const name = clean(member.displayName);
    if (!name) continue;
    const id = `member:${clean(member.userId) || key(name)}`;
    if (byName.has(id)) continue;
    byName.set(id, { id, name });
  }
  return [...byName.values()];
}

/** Merge sources, keeping the first spelling of a name and every alias. */
export function mergePeople(...lists: ReadonlyArray<ReadonlyArray<CapturePerson>>): CapturePerson[] {
  const byName = new Map<string, CapturePerson>();
  for (const list of lists) {
    for (const person of list) {
      const name = clean(person.name);
      if (!name) continue;
      const id = key(name);
      const existing = byName.get(id);
      if (!existing) {
        byName.set(id, { ...person, name, aliases: [...(person.aliases ?? [])] });
        continue;
      }
      const aliases = new Set([...(existing.aliases ?? []), ...(person.aliases ?? [])]);
      existing.aliases = [...aliases].filter((alias) => key(alias) !== id);
    }
  }
  return [...byName.values()];
}

/** Every name and alias, for the shared spelling pass. */
export function peopleLexicon(people: ReadonlyArray<CapturePerson>): string[] {
  return people.flatMap((person) => [person.name, ...(person.aliases ?? [])]).filter(Boolean);
}

type TeamListResponse = { teams?: Array<{ teamId?: string; id?: string }> };
type TeamDetailResponse = {
  team?: { members?: Array<{ userId?: string; displayName?: string | null }> };
};

/**
 * Load the people the workspace already holds.
 *
 * Best-effort: a missing table, an offline device or a failed team request
 * returns the people that did load. It never blocks capture.
 */
export async function loadCapturePeople(input: {
  userId: string | null;
  jobs: ReadonlyArray<Pick<CaptureGraphJob, 'id' | 'name' | 'client'>>;
  fetchImpl?: typeof fetch;
}): Promise<CapturePerson[]> {
  const fromJobs = peopleFromJobs(input.jobs);
  if (!input.userId) return fromJobs;

  const fetchImpl = input.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  const [meetingPeople, teamPeople] = await Promise.all([
    (async () => {
      try {
        const { supabase } = await import('@/lib/supabaseClient');
        const { data, error } = await supabase
          .from('meeting_participants')
          .select('id,name')
          .eq('user_id', input.userId);
        if (error) return [];
        return peopleFromMeetingRows((data ?? []) as Array<{ id?: string; name?: string }>);
      } catch {
        return [];
      }
    })(),
    (async () => {
      if (!fetchImpl) return [];
      try {
        const listResponse = await fetchImpl('/api/teams', { credentials: 'same-origin' });
        if (!listResponse.ok) return [];
        const list = (await listResponse.json()) as TeamListResponse;
        const teamIds = (list.teams ?? [])
          .map((team) => team.teamId ?? team.id ?? '')
          .filter(Boolean);
        const details = await Promise.all(teamIds.map(async (teamId) => {
          try {
            const response = await fetchImpl(`/api/teams/${teamId}`, { credentials: 'same-origin' });
            if (!response.ok) return [];
            const detail = (await response.json()) as TeamDetailResponse;
            return peopleFromTeamMembers(detail.team?.members ?? []);
          } catch {
            return [];
          }
        }));
        return details.flat();
      } catch {
        return [];
      }
    })(),
  ]);

  return mergePeople(fromJobs, meetingPeople, teamPeople);
}
