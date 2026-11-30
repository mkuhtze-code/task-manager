import type { SemanticEnvelopeAct } from '@/lib/semantic-contract/envelope';
import type { UniversalContext } from '../types';
import type { InteractionResult } from '@/lib/engine/interactionTypes';
import type { ReconciledOpportunity } from './types';

export type ActMatchKind = 'job' | 'meeting' | 'location' | 'temporal' | 'dependency';

export type ActReasoningMatch = {
  kind: ActMatchKind;
  targetId: string;
  targetLabel: string;
  confidence: 'low' | 'medium' | 'high';
  confidenceScore: number;
  priorityScore: number;
  evidence: string[];
  relation: string;
};

export type ActReasoningFrame = {
  actId: string;
  kind: SemanticEnvelopeAct['kind'];
  sourceSpan: string;
  action: string | null;
  object: string | null;
  polarity: SemanticEnvelopeAct['polarity'];
  confidence: 'low' | 'medium' | 'high';
  confidenceScore: number;
  constraints: string[];
  matches: ActReasoningMatch[];
};

export type ActReasoningResult = {
  frames: ActReasoningFrame[];
  opportunities: ReconciledOpportunity[];
};

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'at', 'before', 'by', 'for', 'from', 'i', 'in', 'is',
  'it', 'of', 'on', 'or', 'the', 'to', 'with', 'you', 'your', 'me', 'my',
  'need', 'please', 'can', 'could', 'would', 'should', 'will', 'do', 'get',
  'go', 'about', 'that', 'this', 'then', 'there', 'them', 'their',
]);

function normalize(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function tokens(value: string): string[] {
  return [...new Set(normalize(value).split(/\s+/).filter(token => token.length > 1 && !STOP_WORDS.has(token)))];
}

function lexicalScore(left: string, right: string): number {
  const a = normalize(left);
  const b = normalize(right);
  if (!a || !b) return 0;
  if (a === b) return 0.94;
  if (a.includes(b) || b.includes(a)) return 0.86;
  const at = tokens(a);
  const bt = tokens(b);
  if (!at.length || !bt.length) return 0;
  const shared = at.filter(token => bt.includes(token));
  if (!shared.length) return 0;
  const precision = shared.length / at.length;
  const recall = shared.length / bt.length;
  const f1 = (2 * precision * recall) / (precision + recall);
  return Math.min(0.82, f1 * 0.82);
}

function confidenceBand(score: number): 'low' | 'medium' | 'high' {
  return score >= 0.85 ? 'high' : score >= 0.65 ? 'medium' : 'low';
}

function actText(act: SemanticEnvelopeAct): string {
  return [act.rawSpan, act.actionVerb, act.objectText, act.subjectText]
    .filter(Boolean).join(' ');
}

function actPriority(act: SemanticEnvelopeAct, interaction: InteractionResult): number {
  let score = 35;
  const temporal = normalize([act.temporalRaw, act.temporalRelation].filter(Boolean).join(' '));
  if (/\b(deadline|urgent|asap|immediately|today|now)\b/.test(temporal)) score += 20;
  if (act.temporalRelation === 'by' || act.temporalRelation === 'until') score += 12;
  if (act.dependency) score += 8;
  if (act.condition) score -= 4;
  if (act.polarity === 'negated' || ['refusal', 'retraction'].includes(act.kind)) score = 0;
  if (interaction.request.urgency === 'high' && act.temporalRaw) score += 8;
  return Math.max(0, Math.min(100, score));
}

function temporalMatch(act: SemanticEnvelopeAct, startAt: string | null | undefined): { score: number; evidence: string[] } {
  if (!startAt) return { score: 0, evidence: [] };
  const date = act.temporalResolvedDate;
  const hasResolvedDate = Boolean(date && /^\\d{4}-\\d{2}-\\d{2}$/.test(date));
  const meetingDate = startAt.slice(0, 10);
  const evidence: string[] = [];
  let score = 0;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    if (date !== meetingDate) return { score: 0, evidence: [] };
    score = 0.9;
    evidence.push(`resolved_date_match:${date}`);
  }
  const raw = act.temporalRaw ?? '';
  if (!hasResolvedDate) return { score: 0, evidence: [] };
  const meeting = new Date(startAt);
  if (Number.isNaN(meeting.getTime())) return { score: 0, evidence: [] };
  const period = raw.match(/\b(morning|afternoon|evening|night)\b/i)?.[1]?.toLowerCase();
  if (period) {
    const hour = meeting.getHours();
    const inPeriod = period === 'morning' ? hour >= 5 && hour < 12
      : period === 'afternoon' ? hour >= 12 && hour < 17
        : hour >= 17 && hour < 23;
    if (!inPeriod) {
      evidence.push('time_of_day_conflict');
      return { score: 0, evidence };
    }
    score = Math.max(score, 0.82);
    evidence.push(`time_of_day_match:${period}`);
  }
  const clock = raw.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = Number(clock[2] ?? 0);
    if (clock[3].toLowerCase() === 'pm' && hour < 12) hour += 12;
    if (clock[3].toLowerCase() === 'am' && hour === 12) hour = 0;
    if (meeting.getHours() === hour && meeting.getMinutes() === minute) {
      score = Math.max(score, 0.96);
      evidence.push(`exact_clock_match:${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
    } else if (score > 0) {
      evidence.push('clock_time_conflict');
      return { score: 0, evidence };
    } else {
      return { score: 0, evidence: [] };
    }
  }
  if (!clock && !period) return { score: 0, evidence: [] };
  return { score, evidence };
}

function addMatch(
  frame: ActReasoningFrame,
  kind: ActMatchKind,
  targetId: string,
  targetLabel: string,
  rawScore: number,
  evidence: string[],
  relation: string,
  priorityScore: number,
): void {
  if (rawScore < 0.58) return;
  const sourceAdjustment = frame.confidence === 'high' ? 0.04 : frame.confidence === 'low' ? -0.08 : 0;
  const score = Math.max(0, Math.min(0.99, rawScore + sourceAdjustment));
  frame.matches.push({
    kind,
    targetId,
    targetLabel,
    confidence: confidenceBand(score),
    confidenceScore: Number(score.toFixed(2)),
    priorityScore,
    evidence,
    relation,
  });
}

function opportunityFromMatch(act: SemanticEnvelopeAct, match: ActReasoningMatch): ReconciledOpportunity {
  const kind = match.kind === 'location' ? 'spatial'
    : match.kind === 'temporal' ? 'temporal'
      : match.kind;
  return {
    kind,
    message: `Act “${act.rawSpan.slice(0, 100)}” connects to ${match.targetLabel}.`,
    confidence: match.confidence,
    confidenceScore: match.confidenceScore,
    priorityScore: match.priorityScore,
    evidence: match.evidence,
    actId: act.id,
    entityIds: [match.targetId],
    reason: `act_${match.kind}_match`,
  };
}

/**
 * Reasons over each semantic act independently. This is an evidence join over
 * the supplied context snapshot, not a second parser or an execution path.
 */
export function reasonAcrossSemanticActs(
  envelope: import('@/lib/semantic-contract/envelope').SemanticEnvelope | undefined,
  context: UniversalContext,
  interaction: InteractionResult,
): ActReasoningResult {
  const normalizeUtterance = (value: string) => value.normalize('NFKC').replace(/\\s+/g, ' ').trim().toLocaleLowerCase();
  if (!envelope?.acts.length || normalizeUtterance(envelope.source.rawText) !== normalizeUtterance(interaction.request.rawUtterances[0] ?? '')) {
    return { frames: [], opportunities: [] };
  }

  const frames: ActReasoningFrame[] = envelope.acts.map(act => {
    const constraints: string[] = [];
    if (act.condition) constraints.push(`condition:${act.condition.kind}:${act.condition.raw}`);
    if (act.dependency) constraints.push(`dependency:${act.dependency.kind}:${act.dependency.raw}`);
    if (act.requiresClarification) constraints.push('requires_clarification');
    if (act.blocksTaskCreation) constraints.push('blocks_task_creation');
    if (act.polarity === 'negated') constraints.push('negated_act');
    if (act.corrections.length) constraints.push(...act.corrections.map(c => `correction:${c.facet}:${c.from}->${c.to}`));
    return {
      actId: act.id,
      kind: act.kind,
      sourceSpan: act.rawSpan,
      action: act.actionVerb,
      object: act.objectText,
      polarity: act.polarity,
      confidence: act.confidence,
      confidenceScore: act.confidence === 'high' ? 0.85 : act.confidence === 'medium' ? 0.68 : 0.48,
      constraints,
      matches: [],
    };
  });

  const opportunities: ReconciledOpportunity[] = [];
  const jobs = context.work.jobs.items ?? [];
  const meetings = context.commitments.meetings.items ?? [];
  const knownLocations = [
    ...context.movement.location.knownLocations.map(label => ({ id: `location:${label}`, label })),
    ...context.memory.working.recentLocations.map(item => ({ id: item.id, label: item.label })),
  ];

  envelope.acts.forEach((act, index) => {
    const frame = frames[index];
    const text = actText(act);
    const priority = actPriority(act, interaction);
    const suppressed = act.polarity === 'negated' || ['refusal', 'retraction'].includes(act.kind);

    if (!suppressed) {
      for (const link of act.entityLinks) {
        const linkScore = link.confidence === 'high' ? 0.97 : link.confidence === 'medium' ? 0.82 : 0.62;
        if (link.kind === 'job') {
          const job = jobs.find(item => item.id === link.entityId || normalize(item.name) === normalize(link.label));
          if (job) {
            addMatch(frame, 'job', job.id, job.name, linkScore,
              [`explicit_entity_link:${link.label}`, `source_act:${act.id}`], 'belongs_to', priority);
          }
        } else if (link.kind === 'meeting') {
          const meeting = meetings.find(item => item.id === link.entityId || normalize(item.text) === normalize(link.label));
          if (meeting) {
            addMatch(frame, 'meeting', meeting.id, meeting.text, linkScore,
              [`explicit_entity_link:${link.label}`, `source_act:${act.id}`], 'related_to', priority);
          }
        } else if (link.kind === 'location') {
          const location = knownLocations.find(item => item.id === link.entityId || normalize(item.label) === normalize(link.label));
          if (location) {
            addMatch(frame, 'location', location.id, location.label, linkScore,
              [`explicit_entity_link:${link.label}`, `source_act:${act.id}`], 'located_at', priority);
          }
        }
      }

      for (const job of jobs) {
        const nameScore = lexicalScore(text, job.name);
        const locationScore = lexicalScore(text, job.locationText ?? '');
        const score = Math.max(nameScore, locationScore * 0.96);
        if (score >= 0.58 && !frame.matches.some(m => m.kind === 'job' && m.targetId === job.id)) {
          addMatch(frame, 'job', job.id, job.name, score,
            [nameScore >= locationScore ? `job_name_overlap:${job.name}` : `job_site_overlap:${job.locationText}`, `source_act:${act.id}`],
            locationScore > nameScore ? 'located_at' : 'belongs_to', priority);
        }
      }

      for (const meeting of meetings) {
        const textScore = lexicalScore(text, meeting.text);
        const time = temporalMatch(act, meeting.startAt);
        if (time.evidence.includes('clock_time_conflict') || time.evidence.includes('time_of_day_conflict')) frame.constraints.push(`meeting_time_conflict:${meeting.id}`);
        const score = Math.max(textScore, time.score);
        if (score >= 0.58) {
          addMatch(frame, time.score >= textScore && time.score > 0 ? 'temporal' : 'meeting',
            meeting.id, meeting.text, score,
            [...(textScore >= 0.58 ? [`meeting_text_overlap:${meeting.text}`] : []), ...time.evidence, `source_act:${act.id}`],
            time.score >= textScore && time.score > 0 ? 'scheduled_for' : 'related_to', priority);
        }
      }

      for (const location of knownLocations) {
        const score = lexicalScore(text, location.label);
        if (score >= 0.58) {
          addMatch(frame, 'location', location.id, location.label, score,
            [`known_location_overlap:${location.label}`, `source_act:${act.id}`],
            'located_at', priority);
        }
      }

      // Explicit semantic dependencies are attached to the closest preceding
      // act only when the language denotes sequence. Otherwise retain the
      // dependency as a constraint instead of inventing a target.
      if (act.dependency && index > 0 && /after that|once (?:that|it|this) (?:is|has been) done|following that|before that/i.test(act.dependency.raw)) {
        const previous = envelope.acts[index - 1];
        addMatch(frame, 'dependency', previous.id, previous.rawSpan.slice(0, 100), 0.78,
          [`explicit_sequence:${act.dependency.raw}`, `predecessor_act:${previous.id}`],
          act.dependency.kind === 'before' ? 'precedes' : 'depends_on', priority);
      }
    }

    for (const match of frame.matches) opportunities.push(opportunityFromMatch(act, match));
  });

  return { frames, opportunities };
}
