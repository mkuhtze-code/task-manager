/**
 * Dokkit CPU specialist brains.
 *
 * Phase 6 activates deterministic adapters around intelligence that already
 * exists in the repository. Brains observe; the CPU reconciles and decides.
 * No brain is allowed to veto authority or execute mutations.
 */

import type {
  CpuBrain,
  CpuBrainContribution,
  CpuInput,
  CpuObservation,
  UniversalContext,
} from './types';
import type { InteractionResult } from '@/lib/engine/interactionTypes';
import {
  buildOperationalReasoning,
  toWallClockDate,
  wallClockMinutes,
} from '@/lib/intelligence/operationalReasoning';
import { localDateStrInTimeZone } from '@/lib/travelContext';

function contribution(
  brain: CpuBrain['id'],
  observations: CpuObservation[] = [],
  relationships: CpuBrainContribution['relationships'] = [],
  evidence: CpuBrainContribution['evidence'] = [],
): CpuBrainContribution {
  return { brain, observations, relationships, evidence };
}

function observation(
  brain: CpuBrain['id'],
  kind: CpuObservation['kind'],
  value: string,
  confidence: CpuObservation['confidence'],
  evidence?: string[],
): CpuObservation {
  return { brain, kind, value, confidence, ...(evidence?.length ? { evidence } : {}) };
}

function coreBrainContribution(
  input: CpuInput,
  _context: UniversalContext,
  interaction: InteractionResult,
): CpuBrainContribution {
  return contribution(
    'thinking',
    [
      observation('thinking', 'decision', `interaction_outcome=${interaction.outcome}`, interaction.confidence, interaction.facts),
      observation('authority', 'constraint', interaction.authority.reason, interaction.confidence),
      observation('memory', 'fact', `working_memory_available=${Boolean(interaction.workingMemory)}`, 'high'),
      ...(interaction.request.locationText
        ? [observation('location', 'fact', `location=${interaction.request.locationText}`, interaction.request.confidence)]
        : []),
      ...(interaction.request.relatedJobText
        ? [observation('jobs', 'relationship', `job_reference=${interaction.request.relatedJobText}`, interaction.request.confidence)]
        : []),
      ...(input.input.type === 'speech_transcript'
        ? [observation('speech', 'fact', 'speech_transcript_received', input.input.confidence ?? 'medium')]
        : []),
    ],
    [],
    interaction.evidence,
  );
}

export const coreBrain: CpuBrain = {
  id: 'thinking',
  contribute: coreBrainContribution,
};

const semanticBrain: CpuBrain = {
  id: 'semantics',
  contribute(input, context) {
    const envelope = input.semanticEnvelope;
    const normalized = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
    if (!envelope || normalized(envelope.source.rawText) !== normalized(input.input.text)) {
      return contribution('semantics', [
        observation('semantics', 'no_signal', 'no_shared_semantic_envelope', 'high'),
      ]);
    }

    const observations: CpuObservation[] = [
      observation('semantics', 'fact', `semantic_contract=${envelope.contract}:v${envelope.version}`, 'high'),
      observation('semantics', 'fact', `semantic_producer=${envelope.source.system};input=${envelope.source.kind}`, 'high'),
      observation('semantics', 'fact', `semantic_act_count=${envelope.acts.length}`, envelope.context.confidence),
      observation('semantics', 'fact', `semantic_lossy_projection=${envelope.provenance.lossyProjection};transcription_confidence=${envelope.source.transcriptionConfidence ?? 'not_applicable'}`, 'high'),
      observation('semantics', 'fact', `semantic_entities=${envelope.entities.map(entity => `${entity.kind}:${entity.raw}->${entity.resolvedId ?? 'unresolved'}`).join(';') || 'none'}`, envelope.context.confidence),
      observation('semantics', 'fact', `semantic_temporals=${envelope.temporalExpressions.map(item => `${item.kind}:${item.raw}->${item.resolvedDate ?? item.resolvedTime ?? 'unresolved'}`).join(';') || 'none'}`, envelope.context.confidence),
    ];

    for (const act of envelope.acts) {
      observations.push(observation(
        'semantics',
        act.blocksTaskCreation ? 'constraint' : act.requiresClarification ? 'suggestion' : 'fact',
        `act=${act.id};kind=${act.kind};span=${act.rawSpan.slice(0, 160)};verb=${act.actionVerb ?? 'none'};object=${act.objectText ?? 'none'};polarity=${act.polarity};date=${act.temporalResolvedDate ?? 'unresolved'};condition=${act.condition?.raw ?? 'none'};dependency=${act.dependency?.raw ?? 'none'};references=${act.references.map(reference => `${reference.pronoun}->${reference.resolvedTo ?? 'unresolved'}`).join(',') || 'none'};entities=${act.entityLinks.map(link => link.label).join(',') || 'none'}`,
        act.confidence,
        act.evidence.map(item => item.signal),
      ));
    }

    if (envelope.correctionChain.length) {
      observations.push(observation(
        'semantics', 'fact',
        `correction_chain=${envelope.correctionChain.map(item => `${item.from}->${item.to}(${item.facet})`).join(';')}`,
        envelope.context.confidence,
      ));
    }
    if (envelope.context.mustNotCreateTask) {
      observations.push(observation('semantics', 'constraint', 'semantic_policy=must_not_create_task', envelope.context.confidence));
    }
    if (envelope.context.requiresConfirmation) {
      observations.push(observation('semantics', 'constraint', 'semantic_policy=requires_confirmation', envelope.context.confidence));
    }

    const relationships: CpuBrainContribution['relationships'] = [];
    for (const act of envelope.acts) {
      for (const link of act.entityLinks) {
        if (link.kind !== 'job') continue;
        const job = (context.work.jobs.items ?? []).find(item =>
          item.id === link.entityId ||
          item.name.toLocaleLowerCase() === link.label.toLocaleLowerCase()
        );
        if (job) {
          relationships.push({
            sourceId: act.id,
            targetId: job.id,
            relation: 'belongs_to',
            confidence: link.confidence ?? act.confidence,
            reason: `semantic_entity_link:${link.label}`,
          });
        }
      }
      for (const reference of act.references) {
        if (reference.resolvedTo && !reference.requiresClarification) {
          relationships.push({
            sourceId: act.id,
            targetId: reference.resolvedTo,
            relation: 'associated_with',
            confidence: reference.confidence,
            reason: `semantic_reference:${reference.pronoun}`,
          });
        }
      }
    }

    return contribution('semantics', observations, relationships);
  },
};

const speechBrain: CpuBrain = {
  id: 'speech',
  contribute(input, _context, interaction) {
    const req = interaction.request;
    const observations: CpuObservation[] = [
      observation('speech', 'fact', `input_type=${input.input.type}`, input.input.type === 'speech_transcript' ? (input.input.confidence ?? 'medium') : 'high'),
    ];
    if (req.objectText) observations.push(observation('speech', 'fact', `object=${req.objectText}`, req.confidence));
    if (req.dateHint) observations.push(observation('speech', 'fact', `date=${req.dateHint}`, req.confidence));
    if (req.timeHint) observations.push(observation('speech', 'fact', `time=${req.timeHint}`, req.confidence));
    if (req.commitment === 'hard') observations.push(observation('speech', 'fact', 'explicit_hard_commitment', 'high'));
    return contribution('speech', observations, [], interaction.evidence.filter(e => e.kind === 'interpretation' || e.kind === 'correction'));
  },
};

const tasksBrain: CpuBrain = {
  id: 'tasks',
  contribute(input, context, interaction) {
    const req = interaction.request;
    const action = interaction.action;
    const slice = context.snapshot.slices.tasks;
    // One shared reasoning pipeline for every surface. The Tasks brain reports
    // its result; it does not run a separate assessment path.
    //
    // V3 needs a real clock, a real window and the workspace zone. A surface
    // that owns the day model passes them in `dayModel`. Without them the
    // remaining window is derived from the context, and V3 reports itself as
    // unavailable rather than pretending the day is clear.
    const timeZone = input.dayModel?.timeZone ?? context.snapshot.timeZone ?? 'UTC';
    const nowInstant = input.dayModel?.now
      ? new Date(input.dayModel.now)
      : new Date(context.nowIso);
    const nowWall = toWallClockDate(nowInstant, timeZone);
    const day = context.work.today.date ?? localDateStrInTimeZone(nowInstant, timeZone);
    const remainingWindowMins =
      input.dayModel?.remainingWindowMins ??
      context.work.today.remainingMins ??
      context.constraints.remainingMinsToday ??
      null;
    const workEndMins =
      input.dayModel?.workEndMins ??
      (remainingWindowMins != null
        ? wallClockMinutes(nowWall) + Math.max(0, remainingWindowMins)
        : null);
    const reasoning = buildOperationalReasoning({
      snapshot: context.snapshot,
      day,
      timeZone,
      now: nowWall,
      remainingWindowMins,
      ...(workEndMins != null ? { workEndMins } : {}),
      history: input.dayModel?.history ?? [],
      runtime: input.dayModel?.runtime ?? null,
    });
    const operationalAssessment = reasoning.operationalAssessment;
    const observations: CpuObservation[] = [
      observation(
        'tasks',
        slice.availability === 'unavailable' ? 'no_signal' : 'fact',
        `task_context=${slice.availability};known_open_tasks=${slice.knownCount ?? 'unknown'};loaded=${slice.items.length};omitted=${slice.omittedCount}`,
        slice.availability === 'available' ? 'high' : 'medium',
      ),
    ];
    observations.push(observation(
      'tasks',
      operationalAssessment.coverage.complete ? 'fact' : 'no_signal',
      `workspace_assessment=${operationalAssessment.summary.status};fixed=${operationalAssessment.summary.fixedCommitments};overlaps=${operationalAssessment.summary.overlapConflicts};transitions=${operationalAssessment.summary.transitionConflicts};coverage=${operationalAssessment.coverage.status}`,
      operationalAssessment.coverage.complete ? 'high' : 'medium',
      operationalAssessment.conflicts.map((item) => item.id),
    ));
    observations.push(observation(
      'tasks',
      reasoning.v3Day.supplied ? 'fact' : 'no_signal',
      `v3_day_inputs=${reasoning.v3Day.supplied ? 'supplied' : 'unavailable'};clock=${input.dayModel?.now ? 'supplied' : 'context_clock'};window=${input.dayModel?.remainingWindowMins != null ? 'supplied' : remainingWindowMins != null ? 'derived_from_remaining_mins' : 'unavailable'};window_mins=${remainingWindowMins ?? 'unknown'};work_end_mins=${workEndMins ?? 'unknown'};time_zone=${timeZone}`,
      reasoning.v3Day.supplied ? 'high' : 'low',
    ));
    observations.push(observation(
      'tasks',
      reasoning.consensus.status === 'clear' ? 'fact' : 'constraint',
      `operational_reasoning=${reasoning.consensus.status};conflicts=${reasoning.consensus.conflictCount};unverifiable=${reasoning.consensus.unverifiableCount};v3_day=${reasoning.v3Day.status}`,
      reasoning.consensus.status === 'unknown' ? 'low' : 'medium',
      reasoning.consensus.reasons,
    ));
    if (req.action === 'create_task' || req.action === 'remind' || req.action === 'pickup') {
      observations.push(observation('tasks', 'decision', `task_intent=${req.action}`, req.confidence));
    }
    if (action?.kind === 'create_task') {
      observations.push(observation('tasks', 'decision', `task_action=${action.text}`, interaction.confidence));
    }
    if (context.work.today.remainingMins != null) {
      observations.push(observation('tasks', 'constraint', `remaining_today_mins=${context.work.today.remainingMins}`, 'high'));
    }
    if (req.relatedJobText && slice.availability !== 'unavailable') {
      const needle = req.relatedJobText.toLocaleLowerCase();
      const linkedTasks = slice.items.filter((task) =>
        task.jobId && (task.text.toLocaleLowerCase().includes(needle) || task.locationText?.toLocaleLowerCase().includes(needle))
      );
      if (linkedTasks.length) {
        observations.push(observation('tasks', 'relationship', `tasks_linked_to_job_reference=${linkedTasks.length}`, slice.availability === 'available' ? 'high' : 'medium', linkedTasks.map((task) => task.id)));
      }
    }
    return { ...contribution('tasks', observations), reasoning };
  },
};

const jobsBrain: CpuBrain = {
  id: 'jobs',
  contribute(_input, context, interaction) {
    const req = interaction.request;
    const slice = context.snapshot.slices.jobs;
    const jobs = slice.items;
    const observations: CpuObservation[] = [
      observation(
        'jobs',
        slice.availability === 'unavailable' ? 'no_signal' : 'fact',
        `job_context=${slice.availability};known_jobs=${slice.knownCount ?? 'unknown'};loaded=${jobs.length};omitted=${slice.omittedCount}`,
        slice.availability === 'available' ? 'high' : 'medium',
      ),
    ];
    if (req.relatedJobText) {
      const needle = req.relatedJobText.toLocaleLowerCase();
      const match = jobs.find((job) => job.name.toLocaleLowerCase().includes(needle) || needle.includes(job.name.toLocaleLowerCase()));
      observations.push(observation(
        'jobs',
        match ? 'relationship' : slice.availability === 'unavailable' ? 'no_signal' : 'fact',
        match ? `matched_job=${match.id}` : `job_reference_unresolved=${req.relatedJobText};context=${slice.availability}`,
        match ? 'high' : slice.availability === 'available' ? req.confidence : 'low',
      ));
    }

    // Stored foreign-key links are strong cross-surface evidence. They are
    // emitted only when both ends are present in this bounded snapshot.
    const jobIds = new Set(jobs.map((job) => job.id));
    const relationships: CpuBrainContribution['relationships'] = [];
    for (const task of context.snapshot.slices.tasks.items) {
      if (task.jobId && jobIds.has(task.jobId)) relationships.push({
        sourceId: task.id,
        targetId: task.jobId,
        relation: 'belongs_to',
        confidence: 'high',
        reason: 'stored_task_job_link',
      });
    }
    for (const meeting of context.snapshot.slices.meetings.items) {
      if (meeting.jobId && jobIds.has(meeting.jobId)) relationships.push({
        sourceId: meeting.id,
        targetId: meeting.jobId,
        relation: 'associated_with',
        confidence: 'high',
        reason: 'stored_meeting_job_link',
      });
    }
    for (const trip of context.snapshot.slices.travel.items) {
      for (const stop of trip.stops ?? []) {
        if (stop.jobId && jobIds.has(stop.jobId)) relationships.push({
          sourceId: stop.id,
          targetId: stop.jobId,
          relation: 'associated_with',
          confidence: 'high',
          reason: 'stored_travel_stop_job_link',
        });
      }
    }
    return contribution('jobs', observations, relationships);
  },
};

const meetingsBrain: CpuBrain = {
  id: 'meetings',
  contribute(_input, context, interaction) {
    const req = interaction.request;
    const slice = context.snapshot.slices.meetings;
    const meetings = slice.items;
    const observations: CpuObservation[] = [
      observation(
        'meetings',
        slice.availability === 'unavailable' ? 'no_signal' : 'fact',
        `meeting_context=${slice.availability};known_meetings=${slice.knownCount ?? 'unknown'};loaded=${meetings.length};omitted=${slice.omittedCount}`,
        slice.availability === 'available' ? 'high' : 'medium',
      ),
    ];
    if (req.relatedMeetingText) {
      const needle = req.relatedMeetingText.toLocaleLowerCase();
      const match = meetings.find((meeting) => meeting.text.toLocaleLowerCase().includes(needle) || needle.includes(meeting.text.toLocaleLowerCase()));
      observations.push(observation(
        'meetings',
        match ? 'relationship' : slice.availability === 'unavailable' ? 'no_signal' : 'fact',
        match ? `matched_meeting=${match.id}` : `meeting_reference_unresolved=${req.relatedMeetingText};context=${slice.availability}`,
        match ? 'high' : slice.availability === 'available' ? req.confidence : 'low',
      ));
    }
    return contribution('meetings', observations);
  },
};

const travelBrain: CpuBrain = {
  id: 'travel',
  contribute(_input, context) {
    const slice = context.snapshot.slices.travel;
    const t = slice.items[0];
    if (slice.availability === 'unavailable') {
      return contribution('travel', [observation('travel', 'no_signal', 'travel_context_not_available', 'high')]);
    }
    if (!t && slice.availability === 'partial' && slice.knownCount == null) {
      return contribution('travel', [observation('travel', 'no_signal', 'travel_context_restricted_or_incomplete', 'low')]);
    }
    if (!t) {
      return contribution('travel', [observation('travel', 'fact', 'no_active_trip_for_context_date', slice.availability === 'available' ? 'high' : 'medium')]);
    }
    return contribution('travel', [
      observation('travel', 'fact', `active_trip=${t.tripId};trip_timezone=${t.timeZone ?? 'unknown'}`, 'high'),
      observation('travel', 'fact', `trip_remaining_mins=${t.remainingMins ?? 'unknown'}`, t.remainingMins != null ? 'high' : 'medium'),
      observation('travel', 'fact', `trip_stops=${t.stops?.length ?? 'not_supplied'};context=${slice.availability}`, slice.availability === 'partial' ? 'medium' : 'high'),
      ...(t.baseLocationText ? [observation('travel', 'fact', `base_location=${t.baseLocationText}`, 'high')] : []),
    ]);
  },
};

const calendarBrain: CpuBrain = {
  id: 'calendar',
  contribute(_input, context) {
    const calendar = context.snapshot.slices.calendar;
    if (calendar.availability === 'unavailable') {
      return contribution('calendar', [observation('calendar', 'no_signal', 'calendar_context_not_available', 'high')]);
    }
    return contribution('calendar', [
      observation(
        'calendar',
        'fact',
        `calendar_commitments=${calendar.knownCount ?? calendar.items.length};availability=${calendar.availability}`,
        calendar.availability === 'available' ? 'high' : 'medium',
      ),
    ]);
  },
};

const locationBrain: CpuBrain = {
  id: 'location',
  contribute(_input, context, interaction) {
    const location = interaction.request.locationText;
    const known = context.movement.location.knownLocations;
    const observations: CpuObservation[] = [
      observation('location', 'fact', `known_locations=${known.length}`, 'high'),
    ];
    if (location) {
      const normalized = location.toLowerCase();
      const match = known.find(x => x.toLowerCase().includes(normalized) || normalized.includes(x.toLowerCase()));
      observations.push(observation('location', match ? 'relationship' : 'fact',
        match ? `known_location_match=${match}` : `requested_location=${location}`,
        match ? 'high' : interaction.request.confidence));
    }
    return contribution('location', observations);
  },
};

const memoryBrain: CpuBrain = {
  id: 'memory',
  contribute(_input, context) {
    const wm = context.memory.working;
    return contribution('memory', [
      observation('memory', 'fact', `recent_tasks=${wm.recentTasks.length}`, 'high'),
      observation('memory', 'fact', `recent_jobs=${wm.recentJobs.length}`, 'high'),
      observation('memory', 'fact', `recent_locations=${wm.recentLocations.length}`, 'high'),
      observation('memory', 'fact', `active_request=${wm.activeRequestId ?? 'none'}`, 'high'),
    ]);
  },
};

const learningBrain: CpuBrain = {
  id: 'learning',
  contribute(_input, context, interaction) {
    const evidence = context.evidence;
    const byKind = evidence.reduce<Record<string, number>>((counts, item) => {
      counts[item.kind] = (counts[item.kind] ?? 0) + 1;
      return counts;
    }, {});
    const sources = [...new Set(evidence.map((item) => item.source))];
    return contribution('learning', [
      observation('learning', 'fact', `interaction_evidence_events=${interaction.evidence.length}`, interaction.evidence.length ? 'high' : 'medium'),
      observation('learning', 'fact', `workspace_evidence_events=${evidence.length};kinds=${Object.entries(byKind).map(([kind, count]) => `${kind}:${count}`).join(',') || 'none'}`, evidence.length ? 'medium' : 'low', evidence.map((item) => item.id)),
      observation('learning', 'fact', `workspace_evidence_sources=${sources.join(',') || 'none'}`, sources.length ? 'medium' : 'low'),
      observation('learning', 'fact', `workspace_evidence_truncated=${context.snapshot.budget.evidenceTruncated};omitted=${context.snapshot.budget.omittedEvidence}`, context.snapshot.budget.evidenceTruncated ? 'medium' : 'high'),
    ], [], interaction.evidence);
  },
};

const authorityBrain: CpuBrain = {
  id: 'authority',
  contribute(_input, _context, interaction) {
    return contribution('authority', [
      observation('authority', 'decision',
        `commitment=${interaction.authority.commitmentClass};autonomy=${interaction.authority.autonomy};mayAct=${interaction.authority.mayAct}`,
        'high'),
      observation('authority', 'constraint', interaction.authority.reason, 'high'),
    ]);
  },
};

/**
 * Every activated brain is observational. The existing deterministic
 * interaction core remains the execution authority until the universal
 * dispatcher is fully wired.
 */
export const DEFAULT_BRAINS: CpuBrain[] = [
  coreBrain,
  semanticBrain,
  speechBrain,
  tasksBrain,
  jobsBrain,
  meetingsBrain,
  travelBrain,
  calendarBrain,
  locationBrain,
  memoryBrain,
  learningBrain,
  authorityBrain,
];
