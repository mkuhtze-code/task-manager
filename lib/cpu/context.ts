/**
 * Universal Context assembly.
 *
 * Phase 2 promotes existing context into stable domain-shaped slices. It does
 * not fetch new data, infer relationships, or mutate state.
 */

import { assembleContext } from '@/lib/engine/contextAssembly';
import type { CpuInput, CpuInterface, UniversalContext } from './types';
import type { SituationModel } from './types';
import type { InteractionResult } from '@/lib/engine/interactionTypes';
import { emptyBeliefGraph, type BeliefGraph } from './beliefs';
import { resolveContextReference } from './referenceResolver';
import { snapshotFromInteractionContext } from './context/contract';

function normalizeInterface(value: string | undefined): CpuInterface {
  switch (value) {
    case 'capture':
    case 'today':
    case 'jobs':
    case 'meetings':
    case 'travel':
    case 'voice':
    case 'android':
    case 'android_auto':
      return value;
    default:
      return 'unknown';
  }
}

export function assembleUniversalContext(input: CpuInput, interaction?: InteractionResult, beliefs: BeliefGraph = emptyBeliefGraph()): UniversalContext {
  const ctx = input.context;
  const snapshot = input.contextSnapshot ?? snapshotFromInteractionContext({
    userId: input.userId,
    surface: ctx.surface ?? ctx.interface,
    capturedAt: new Date().toISOString(),
    jobs: ctx.jobs,
    meetings: ctx.meetings,
    openTaskCount: ctx.openTaskCount,
    travel: ctx.travel,
  });
  const interfaceName = normalizeInterface(
    input.cpu?.interface ?? ctx.interface
  );

  const workingMemory =
    input.workingMemory ??
    assembleContext({ workingMemory: undefined }).workingMemory;

  // Context is assembled from information already supplied to the interaction.
  // Do not invent world state or perform broad database reads here. Working
  // memory is the first cheap cross-surface bridge; richer selectors can be
  // added later behind an explicit context budget.
  const memoryEntities = [
    ...workingMemory.recentEntities,
    ...workingMemory.recentJobs,
    ...workingMemory.recentLocations,
  ].map((item) => ({
    id: item.id,
    kind:
      item.type === 'job'
        ? 'job' as const
        : item.type === 'location'
          ? 'location' as const
          : 'unknown' as const,
    label: item.label,
    metadata: {
      source: item.source,
      confidence: item.confidence,
    },
  }));

  const currentFocus = ctx.currentFocus ?? workingMemory.currentFocus ?? null;

  const snapshotJobs = snapshot.slices.jobs.items;
  const snapshotMeetings = snapshot.slices.meetings.items;
  const snapshotTravel = snapshot.slices.travel.items[0] ?? null;
  const contextJobs = input.contextSnapshot ? snapshotJobs : (ctx.jobs ?? []);
  const contextMeetings = input.contextSnapshot ? snapshotMeetings : (ctx.meetings ?? []);
  const contextTravel = input.contextSnapshot ? snapshotTravel : (ctx.travel ?? null);
  const snapshotLocations = [
    ...snapshot.slices.tasks.items.map((item) => item.locationText),
    ...snapshot.slices.jobs.items.map((item) => item.locationText),
    ...snapshot.slices.meetings.items.map((item) => item.locationText),
    ...snapshot.slices.calendar.items.map((item) => item.locationText),
    ...snapshot.slices.travel.items.flatMap((item) => [
      item.baseLocationText,
      ...(item.stops ?? []).map((stop) => stop.locationText),
    ]),
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  const reasoning = assembleContext({
    nowIso: new Date().toISOString(),
    surfaceDate: ctx.surface ?? ctx.todayDate ?? null,
    remainingMinsToday: ctx.remainingMinsToday,
    openTaskCount: ctx.openTaskCount,
    jobs: contextJobs,
    meetings: contextMeetings,
    workingMemory,
    travel: contextTravel
      ? {
          tripId: contextTravel.tripId,
          tripName: contextTravel.tripName,
          intent: contextTravel.intent ?? null,
          dayId: contextTravel.dayId ?? null,
          dayDate: contextTravel.dayDate ?? null,
          remainingMins: contextTravel.remainingMins ?? null,
          plannedMins: contextTravel.plannedMins ?? 0,
          baseLocationText: contextTravel.baseLocationText ?? null,
        }
      : null,
  });

  const todayDate = ctx.todayDate ?? reasoning.surfaceDate ?? null;
  const meetings = contextMeetings;
  const jobs = contextJobs;

  const request = interaction?.request ?? {
    id: 'unresolved',
    action: 'unknown' as const,
    objectText: null,
    locationText: null,
    relatedJobText: null,
    relatedMeetingText: null,
    dateHint: null,
    timeHint: null,
    urgency: 'none' as const,
    flexibility: 'high' as const,
    commitment: 'weak' as const,
    consequence: null,
    constraints: [],
    rawUtterances: input.input.text ? [input.input.text] : [],
    titleText: null,
    confidence: 'low' as const,
    updatedAt: reasoning.nowIso,
  };
  const references = resolveContextReference(input, interaction?.request ?? null, workingMemory);

  const authority = interaction?.authority ?? {
    commitmentClass: 'NEW_REQUEST' as const,
    autonomy: 'observe' as const,
    mayAct: false,
    maySuggest: false,
    reason: 'Interaction has not been evaluated yet.',
  };

  const contextBase = {
    nowIso: reasoning.nowIso,
    interface: interfaceName,
    activity: ctx.activity ?? null,
    surface: ctx.surface ?? null,
    currentFocus,

    user: { id: input.userId },

    current: {
      interface: interfaceName,
      surface: ctx.surface ?? null,
      activity: ctx.activity ?? null,
      focus: currentFocus,
    },

    work: {
      today: {
        date: todayDate,
        remainingMins: ctx.remainingMinsToday ?? null,
        openTaskCount: input.contextSnapshot
          ? snapshot.slices.tasks.knownCount ?? 0
          : ctx.openTaskCount ?? 0,
      },
      tasks: {
        knownCount: snapshot.slices.tasks.knownCount ?? (input.contextSnapshot ? null : ctx.openTaskCount ?? 0),
      },
      jobs: {
        items: jobs,
      },
    },

    commitments: {
      // Calendar integration is not yet part of InteractionInput. Do not
      // pretend meeting data is calendar data.
      calendar: {
        available: snapshot.slices.calendar.availability !== 'unavailable',
        commitments: snapshot.slices.calendar.items.map((item) => ({
          id: item.id,
          text: item.title,
          startAt: item.startAt,
        })),
      },
      meetings: {
        items: meetings,
      },
    },

    movement: {
      location: {
        currentText: null,
        knownLocations: [...new Map(
          [...reasoning.knownLocations, ...snapshotLocations].map((value) => [value.trim().toLocaleLowerCase(), value.trim()] as const)
        ).values()],
      },
      travel: reasoning.travel,
      route: {
        available: false,
      },
    },

    collections: {
      lists: [],
    },

    memory: {
      working: workingMemory,
      learned: memoryEntities,
    },

    relationships: [],

    constraints: {
      remainingMinsToday: ctx.remainingMinsToday ?? null,
      hasActiveTravel: Boolean(reasoning.travel),
    },

    reasoning,
    interaction: ctx,
  };

  const situation: SituationModel = {
    version: 1,
    nowIso: reasoning.nowIso,
    userId: input.userId,
    interface: interfaceName,
    surface: ctx.surface ?? null,
    activity: ctx.activity ?? null,
    focus: currentFocus,
    request,
    authority,
    work: contextBase.work,
    commitments: contextBase.commitments,
    movement: contextBase.movement,
    memory: contextBase.memory,
    constraints: contextBase.constraints,
    confidence: interaction?.confidence ?? 'low',
    beliefs,
    references,
  };

  const normalizeUtterance = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  const semanticEnvelope = input.semanticEnvelope &&
    normalizeUtterance(input.semanticEnvelope.source.rawText) === normalizeUtterance(input.input.text)
    ? input.semanticEnvelope
    : undefined;

  const context: UniversalContext = {
    ...contextBase,
    snapshot,
    evidence: snapshot.evidence,
    situation,
    semanticEnvelope,
    beliefs,
    references,
  };

  return context;
}
