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
  contribute(_input, context, interaction) {
    const req = interaction.request;
    const action = interaction.action;
    const observations: CpuObservation[] = [
      observation('tasks', 'fact', `known_open_tasks=${context.work.tasks.knownCount}`, 'high'),
    ];
    if (req.action === 'create_task' || req.action === 'remind' || req.action === 'pickup') {
      observations.push(observation('tasks', 'decision', `task_intent=${req.action}`, req.confidence));
    }
    if (action?.kind === 'create_task') {
      observations.push(observation('tasks', 'decision', `task_action=${action.text}`, interaction.confidence));
    }
    if (context.work.today.remainingMins != null) {
      observations.push(observation('tasks', 'constraint', `remaining_today_mins=${context.work.today.remainingMins}`, 'high'));
    }
    return contribution('tasks', observations);
  },
};

const jobsBrain: CpuBrain = {
  id: 'jobs',
  contribute(_input, context, interaction) {
    const req = interaction.request;
    const jobs = context.work.jobs.items ?? [];
    const observations: CpuObservation[] = [
      observation('jobs', 'fact', `known_jobs=${jobs.length}`, 'high'),
    ];
    if (req.relatedJobText) {
      const needle = req.relatedJobText.toLowerCase();
      const match = jobs.find(j => j.name.toLowerCase().includes(needle) || needle.includes(j.name.toLowerCase()));
      observations.push(observation('jobs', match ? 'relationship' : 'fact',
        match ? `matched_job=${match.id}` : `unmatched_job_reference=${req.relatedJobText}`,
        match ? 'high' : req.confidence));
    }
    return contribution('jobs', observations);
  },
};

const meetingsBrain: CpuBrain = {
  id: 'meetings',
  contribute(_input, context, interaction) {
    const req = interaction.request;
    const meetings = context.commitments.meetings.items ?? [];
    const observations: CpuObservation[] = [
      observation('meetings', 'fact', `known_meetings=${meetings.length}`, 'high'),
    ];
    if (req.relatedMeetingText) {
      const needle = req.relatedMeetingText.toLowerCase();
      const match = meetings.find(m => m.text.toLowerCase().includes(needle) || needle.includes(m.text.toLowerCase()));
      observations.push(observation('meetings', match ? 'relationship' : 'fact',
        match ? `matched_meeting=${match.id}` : `unmatched_meeting_reference=${req.relatedMeetingText}`,
        match ? 'high' : req.confidence));
    }
    return contribution('meetings', observations);
  },
};

const travelBrain: CpuBrain = {
  id: 'travel',
  contribute(_input, context) {
    const t = context.snapshot.slices.travel.items[0];
    if (context.snapshot.slices.travel.availability === 'unavailable' || !t) {
      return contribution('travel', [observation('travel', 'no_signal', 'travel_context_not_available', 'high')]);
    }
    return contribution('travel', [
      observation('travel', 'fact', `active_trip=${t.tripId}`, 'high'),
      observation('travel', 'fact', `trip_remaining_mins=${t.remainingMins ?? 'unknown'}`, t.remainingMins != null ? 'high' : 'medium'),
      observation('travel', 'fact', `trip_stops=${t.stops?.length ?? 'not_supplied'}`, context.snapshot.slices.travel.availability === 'partial' ? 'medium' : 'high'),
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
  contribute(_input, _context, interaction) {
    return contribution('learning', [
      observation('learning', 'fact', `evidence_events=${interaction.evidence.length}`, interaction.evidence.length ? 'high' : 'medium'),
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
