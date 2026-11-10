'use client';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

/**

* Capture — pen to paper.
* Primary path: type (or speak) → Dock.
* Speech goes through processCaptureSpeech before filling the line.
* List phrases map onto tasks + subtasks (taskListBridge), not collections tables.
  */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import type {
EstimateSuggestion,
LocationSuggestion,
JobSuggestion,
LocationMemorySuggestion,
} from '@/lib/taskIntelligence';
import type { CaptureContextDecision } from '@/lib/thinking/types';
import { fmtMins, minsToInput, fmtClock, localDateStr } from '@/lib/timeFormat';
import type { Job } from '@/lib/jobTypes';
import { parseThought, type ThoughtParts } from '@/lib/unifiedInput/parse';
import {
hasEntityResolution,
resolveJobAndLocation,
type EntityRelationshipMemory,
type JobLocationResolution,
type JobLocationCandidate,
} from '@/lib/unifiedInput/resolve';
import { oneShotGate } from '@/lib/unifiedInput/oneShot';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import MicButton from '@/components/MicButton';
import { useCaptureSpeech, textForCaptureField } from '@/hooks/useCaptureSpeech';
import {
detectCaptureCollection,
type CaptureProposal,
type SpeechUnderstandingContext,
} from '@/lib/speech';
import type { CollectionIntent } from '@/lib/collections';
import {
applyListIntent,
detectListIntent,
loadActiveListState,
canUseActiveList,
type TaskListOps,
type ListTaskCandidate,
} from '@/lib/speech/taskListBridge';
import {
hydrateEngineStateRemote,
loadActiveRequestLocal,
loadWorkingMemoryLocal,
pushEngineStateRemote,
saveActiveRequestLocal,
type EngineRequest,
type LearningEvidence,
type WorkingMemorySnapshot,
} from '@/lib/engine';
import { runCaptureDock, loadPriorForDock } from '@/lib/engine/captureDock';
import { allowCreate, classifyCaptureDockOutcome } from '@/lib/engine/dockOutcome';
import { canonicalMeaningFromSpeech } from '@/lib/engine/canonicalFromSpeech';
import { executeCpuDecision } from '@/lib/cpu';
import { MapPinIcon } from '@/components/icons';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { shouldShowEstimateHint, markEstimateHintSeen } from '@/lib/uxFlags';
import { classifyCaptureTimeRole, isBookingForEvent } from '@/lib/capture/timeRole';
import { canUseEnrichedItemSplit, captureSchedulingFields, extractCaptureEstimate, extractCapturePlaceCandidate, hasStrongJobNameMatch, resolveCaptureDueDate, stripAppliedCaptureTemporalPhrase, stripCaptureReminderLead, stripEncounterConditionPhrase } from '@/lib/capture/captureSemantics';
import { extractEncounterConditionText, isEncounterCondition } from '@/lib/speech/semantic/conditions';
import { findSavedPlaceMatch, validateSavedPlaceDraft, type SavedPlace } from '@/lib/capture/savedPlaces';
import { requestCaptureEnrichment } from '@/lib/enrichment/client';
import { shouldBoost } from '@/lib/enrichment/shouldBoost';
import {
  captureProposalToReviewed,
  createCaptureInterpretation,
  type CaptureProposalItem,
} from '@/lib/capture/proposal';
import { interpretCapture } from '@/lib/capture/interpret';
import type { EnrichedMeaning } from '@/lib/enrichment/types';
import { areEnrichedItemsGrounded, applyEnrichedItemSummaries, mergeEnrichmentProposal } from '@/lib/enrichment/mergeProposal';

/** Optional structured dock from the personal operating engine. */
export type EngineDockOverrides = {
text: string;
/** Keep Capture mounted while a reviewed multi-item batch commits. */
preserveCaptureState?: boolean;
/** Stable task row ID for retry-safe reviewed batch creation. */
idempotencyTaskId?: string;
timeRole?: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
triggerCondition?: string | null;
/** Parsed from the exact local draft at Dock time, not parent debounce state. */
parsedThought?: ThoughtParts;
locationText?: string | null;
jobId?: string | null;
surfaceDate?: string | null;
dueDate?: string | null;
estimateMins?: number;
originalInput?: string;
explanation?: string;
updateTaskId?: string;
engineRequest?: EngineRequest;
evidence?: LearningEvidence[];
workingMemory?: WorkingMemorySnapshot;
};

type ReviewedCaptureProposal = CaptureProposal & {
  proposalId: string;
  /** Stable across sessionStorage restoration; used as the task row ID. */
  idempotencyTaskId?: string;
  selected: boolean;
  status: 'pending' | 'created' | 'failed' | 'excluded';
  error?: string;
};
type PendingCaptureBatch = {
  ownerUserId: string | null;
  rawText: string;
  proposals: ReviewedCaptureProposal[];
  completed?: boolean;
};

function proposalPlaceCandidate(proposal: Pick<CaptureProposal, 'summary' | 'entityLinks'>): string | null {
  return proposal.entityLinks?.find((link) => link.kind === 'place')?.label
    ?? extractCapturePlaceCandidate(proposal.summary);
}

function finishCaptureSuccess(rawText: string, args: {
  userId: string | null;
  clearDraftText: () => void;
  setPendingCaptureBatch: (value: PendingCaptureBatch | null) => void;
  setCollectionFeedback: (value: string | null) => void;
  setSavePlaceOpen: (value: boolean) => void;
  setPendingClarification: (value: null) => void;
  clearSpeechStatus: () => void;
  onClose: () => void;
}) {
  removePendingCaptureBatch(args.userId, rawText);
  args.clearDraftText();
  args.setPendingCaptureBatch(null);
  args.setCollectionFeedback(null);
  args.setSavePlaceOpen(false);
  args.setPendingClarification(null);
  args.clearSpeechStatus();
  args.onClose();
}

function createBatchTaskId(): string {
  // Persist this ID with the review before commit so retry after an ambiguous
  // network response targets the same task row rather than creating another.
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function captureBatchStorageKey(userId: string | null, rawText: string): string {
  // The key is content-derived without exposing the capture text in storage keys.
  let hash = 2166136261;
  const value = `${userId ?? 'anon'}\\u0000${rawText}`;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `dokkit.capture-batch.v1.${(hash >>> 0).toString(36)}`;
}

function loadPendingCaptureBatch(
  userId: string | null,
  rawText: string
): PendingCaptureBatch | null {
  if (typeof window === 'undefined' || !rawText.trim()) return null;
  try {
    const stored = window.sessionStorage.getItem(captureBatchStorageKey(userId, rawText));
    if (!stored) return null;
    const parsed = JSON.parse(stored) as PendingCaptureBatch;
    return parsed.ownerUserId === userId && parsed.rawText === rawText && Array.isArray(parsed.proposals) ? parsed : null;
  } catch {
    return null;
  }
}

function savePendingCaptureBatch(userId: string | null, batch: PendingCaptureBatch): void {
  if (typeof window === 'undefined' || batch.ownerUserId !== userId) return;
  try {
    window.sessionStorage.setItem(
      captureBatchStorageKey(userId, batch.rawText),
      JSON.stringify(batch)
    );
  } catch {
    // Session storage may be unavailable; the in-memory review still protects
    // against duplicate submission for as long as this sheet remains mounted.
  }
}

function removePendingCaptureBatch(userId: string | null, rawText: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(captureBatchStorageKey(userId, rawText));
  } catch {
    // Storage cleanup is best-effort and never blocks capture.
  }
}

type CaptureDraftController = { flush: () => void; clear: () => void };

/**
 * Isolate keystroke renders from CaptureSheet's interpretation, suggestions,
 * speech and authorization state. The shared ref lets Dock synchronously read
 * the exact visible text without making the whole sheet controlled per key.
 */
const CaptureTextInput = memo(function CaptureTextInput(props: {
  value: string;
  setTaskText: React.Dispatch<React.SetStateAction<string>>;
  draftRef: React.MutableRefObject<string>;
  controllerRef: React.MutableRefObject<CaptureDraftController | null>;
  speechStatusActive: boolean;
  clearSpeechStatus: () => void;
  collectionFeedbackActive: boolean;
  clearCollectionFeedback: () => void;
  error: string;
  onSubmit: () => void;
  onDraftChange: (next: string) => void;
}) {
  const {
    value,
    setTaskText,
    draftRef,
    controllerRef,
    speechStatusActive,
    clearSpeechStatus,
    collectionFeedbackActive,
    clearCollectionFeedback,
    error,
    onSubmit,
    onDraftChange,
  } = props;
  const [draft, setDraft] = useState(value);
  const lastPropValueRef = useRef(value);

  useEffect(() => {
    // A parent rerender with unchanged, still-debouncing state must not erase
    // newer keystrokes. Only treat an actual prop transition as an external
    // update (speech insertion, clear-after-success, or a reset).
    if (value === lastPropValueRef.current) return;
    lastPropValueRef.current = value;
    if (value === draftRef.current) return;
    draftRef.current = value;
    setDraft(value);
  }, [value, draftRef]);

  useEffect(() => {
    // Publish only at an interaction boundary. Draft keystrokes stay local so
    // Today’s parsing and intelligence hooks do not run on every typing pause.
    const flush = () => setTaskText(draftRef.current);
    const clear = () => {
      draftRef.current = '';
      setDraft('');
    };
    controllerRef.current = { flush, clear };
    return () => {
      if (controllerRef.current?.flush === flush) controllerRef.current = null;
    };
  }, [controllerRef, draftRef, setTaskText]);

  function handleDraftChange(next: string) {
    onDraftChange(next);
    draftRef.current = next;
    setDraft(next);
    if (speechStatusActive) clearSpeechStatus();
    if (collectionFeedbackActive) clearCollectionFeedback();
  }

  return (
    <input
      id="capture-task-text"
      type="text"
      value={draft}
      onChange={(e) => handleDraftChange(e.target.value)}
      onBlur={(e) => {
        // Moving focus to Dock is not a draft commit: Dock reads draftRef
        // directly and must not trigger TodayPage's debounced parse cascade.
        const nextTarget = e.relatedTarget as HTMLElement | null;
        if (nextTarget?.closest('.capture-dock-btn')) return;
        controllerRef.current?.flush();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSubmit();
        }
      }}
      placeholder="What needs doing…"
      autoComplete="off"
      autoFocus
      aria-invalid={!!error}
      aria-describedby={error ? 'capture-error' : undefined}
    />
  );
});

export function CaptureSheet(props: {
taskText: string;
setTaskText: React.Dispatch<React.SetStateAction<string>>;
entityMemory?: EntityRelationshipMemory;
taskTime: string;
setTaskTime: (v: string) => void;
captureSuggestion: EstimateSuggestion | null;
captureLocationSuggestion: LocationSuggestion | null;
captureLocationMemorySuggestion: LocationMemorySuggestion | null;
captureJobSuggestion: JobSuggestion | null;
captureContext: CaptureContextDecision | null;
locationFieldVisible: boolean;
addTask: () => void;
captureLocation: string;
setCaptureLocation: (v: string) => void;
captureLocationCoords: { lat: number; lng: number } | null;
setCaptureLocationCoords: (c: { lat: number; lng: number } | null) => void;
manualLocationToggle: boolean;
setManualLocationToggle: (v: boolean) => void;
showReminderField: boolean;
setShowReminderField: (v: boolean) => void;
captureSurfaceDate: string;
setCaptureSurfaceDate: (v: string) => void;
jobs: Job[];
captureJobId: string | null;
setCaptureJobId: (v: string | null) => void;
thought: ThoughtParts | null;
intendedTime: string;
locationResolution: JobLocationResolution | null;
declinedResolution: boolean;
onConfirmResolution: (c: JobLocationCandidate) => void;
onDeclineResolution: () => void;
confirmedJobId?: string | null;
durationExplain?: string | null;
error: string;
onClose: () => void;
userId?: string | null;
listOps?: TaskListOps | null;
listTasks?: ListTaskCandidate[];
/** When set, dock may pass engine-structured fields instead of only the text line. */
addTaskWithOverrides?: (o: EngineDockOverrides) => void | Promise<string | null>;
/** Remaining capacity today (mins) for engine planning. */
remainingMinsToday?: number | null;
/** Timed meetings / calendar for ANSWER feasibility. */
dockMeetings?: Array<{ id: string; text: string; startAt?: string | null }>;
/** Route travel minutes for capacity reasoning. */
travelMins?: number | null;
/** Optional on-site visit duration for feasibility questions. */
visitDurationMins?: number | null;
}) {
const {
taskText,
setTaskText,
entityMemory = { aliases: [], activeEntityIds: new Set<string>() },
taskTime,
setTaskTime,
captureSuggestion,
captureLocationSuggestion,
captureLocationMemorySuggestion,
captureJobSuggestion,
captureContext,
locationFieldVisible,
addTask,
captureLocation,
setCaptureLocation,
captureLocationCoords,
setCaptureLocationCoords,
manualLocationToggle,
setManualLocationToggle,
showReminderField,
setShowReminderField,
captureSurfaceDate,
setCaptureSurfaceDate,
jobs,
captureJobId,
setCaptureJobId,
thought,
intendedTime,
locationResolution,
declinedResolution,
onConfirmResolution,
onDeclineResolution,
confirmedJobId = null,
durationExplain = null,
error,
onClose,
userId = null,
listOps = null,
listTasks = [],
addTaskWithOverrides,
remainingMinsToday = null,
dockMeetings = [],
travelMins = null,
visitDurationMins = null,
} = props;

// The input owns its keystroke state; this ref is the synchronous source of
// truth for Dock/Enter while parent state receives only committed drafts.
const draftTextRef = useRef(taskText);
const draftControllerRef = useRef<CaptureDraftController | null>(null);
const enrichmentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
const enrichmentRef = useRef<{ raw: string; proposal: EnrichedMeaning } | null>(null);
const enrichmentRequestRef = useRef<{ raw: string; promise: Promise<EnrichedMeaning | null> } | null>(null);
useEffect(() => () => {
  if (enrichmentTimerRef.current) clearTimeout(enrichmentTimerRef.current);
}, []);

function flushDraftText() {
  draftControllerRef.current?.flush();
  setTaskText(draftTextRef.current);
}

function clearDraftText() {
  draftTextRef.current = '';
  draftControllerRef.current?.clear();
  setTaskText('');
}

const [showJobField, setShowJobField] = useState(false);
const [showTimeField, setShowTimeField] = useState(false);
const [moreOpen, setMoreOpen] = useState(false);
const [estimateHintVisible, setEstimateHintVisible] = useState(false);
const [collectionFeedback, setCollectionFeedback] = useState<string | null>(null);
const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
const [savePlaceName, setSavePlaceName] = useState('');
const [savePlaceKeywords, setSavePlaceKeywords] = useState('');
const [savePlaceNote, setSavePlaceNote] = useState('');
const [savePlaceOpen, setSavePlaceOpen] = useState(false);
const [savePlaceBusy, setSavePlaceBusy] = useState(false);
const [savePlaceMessage, setSavePlaceMessage] = useState<string | null>(null);
const [pendingCaptureBatch, setPendingCaptureBatch] = useState<PendingCaptureBatch | null>(
  () => loadPendingCaptureBatch(userId, taskText)
);
useEffect(() => {
  if (pendingCaptureBatch) savePendingCaptureBatch(userId, pendingCaptureBatch);
}, [pendingCaptureBatch, userId]);
const captureBatchOwnerRef = useRef(userId);
useEffect(() => {
  if (captureBatchOwnerRef.current === userId) return;
  captureBatchOwnerRef.current = userId;
  setPendingCaptureBatch(
    loadPendingCaptureBatch(userId, draftTextRef.current.trim() || taskText)
  );
}, [userId]);
const [listBusy, setListBusy] = useState(false);
const [dockBusy, setDockBusy] = useState(false);
const dockBusyRef = useRef(false);
// Prevent an accidental second Dock after a successful create when the user
// has not changed the capture. Editing the draft starts a new capture.
const completedDraftRef = useRef<string | null>(null);
const [pendingClarification, setPendingClarification] = useState<{
spoken: string;
candidates: Array<{ taskId: string; title: string; reason: string }>;
pendingIntent: Exclude<CollectionIntent, { type: 'clarification_required' }> | null;
} | null>(null);
const [enginePriorRequest, setEnginePriorRequest] = useState<EngineRequest | null>(() =>
loadActiveRequestLocal(userId)
);
const [engineHydratedUserId, setEngineHydratedUserId] = useState<string | null>(null);
const engineStateReady = !userId || engineHydratedUserId === userId;
const [engineExplain, setEngineExplain] = useState<string | null>(null);
const { speechStatus, processSpokenText, clearSpeechStatus, confirmSpeechLearning } =
useCaptureSpeech({
userId,
});

// Hydrate the account-scoped remote snapshot before allowing a capture to
// execute. This makes cross-session references available on a fresh device
// and prevents a stale local request from winning over the remote state.
useEffect(() => {
let cancelled = false;
if (!userId) {
  setEnginePriorRequest(null);
  setEngineHydratedUserId(null);
  return () => { cancelled = true; };
}

setEngineHydratedUserId(null);
void hydrateEngineStateRemote(supabase as never, userId).then(({ activeRequest }) => {
  if (cancelled) return;
  setEnginePriorRequest(activeRequest);
  setEngineHydratedUserId(userId);
}).catch(() => {
  if (cancelled) return;
  setEnginePriorRequest(loadActiveRequestLocal(userId));
  setEngineHydratedUserId(userId);
});

return () => { cancelled = true; };
}, [userId]);

useEffect(() => {
  let cancelled = false;
  if (!userId) { setSavedPlaces([]); return () => { cancelled = true; }; }
  void (async () => {
    try {
      const { data, error: loadError } = await supabase.from('saved_places')
        .select('id,user_id,name,keywords,note,created_at,updated_at')
        .eq('user_id', userId).order('created_at', { ascending: false });
      if (!cancelled && !loadError) setSavedPlaces((data ?? []) as SavedPlace[]);
    } catch {
      // Missing/unapplied migration must not block ordinary capture.
    }
  })();
  return () => { cancelled = true; };
}, [userId]);

const matchedSavedPlace = useMemo(() => {
  const source = `${taskText} ${captureLocation}`.trim();
  return source ? findSavedPlaceMatch(source, savedPlaces) : null;
}, [taskText, captureLocation, savedPlaces]);

async function confirmSavePlace() {
  if (!userId || savePlaceBusy) return;
  let draft;
  try {
    draft = validateSavedPlaceDraft({ name: savePlaceName, keywords: savePlaceKeywords.split(','), note: savePlaceNote });
  } catch (error) {
    setSavePlaceMessage(error instanceof Error ? error.message : 'Enter a place name.');
    return;
  }
  setSavePlaceBusy(true);
  setSavePlaceMessage(null);
  let data: SavedPlace | null = null;
  let error: { message?: string } | null = null;
  try {
    const result = await supabase.from('saved_places').insert({
      user_id: userId, name: draft.name, keywords: draft.keywords, note: draft.note,
    }).select('id,user_id,name,keywords,note,created_at,updated_at').single();
    data = result.data as SavedPlace | null;
    error = result.error;
  } catch (saveError) {
    error = { message: saveError instanceof Error ? saveError.message : 'request failed' };
  }
  setSavePlaceBusy(false);
  if (error || !data) {
    setSavePlaceMessage(/duplicate|unique/i.test(error?.message ?? '')
      ? 'A place with that name already exists. Choose another name or use the existing match.'
      : 'Place could not be saved. The capture text is unchanged; retry when ready.');
    return;
  }
  setSavedPlaces((current) => [data as SavedPlace, ...current]);
  setSavePlaceOpen(false);
  setSavePlaceMessage('Place saved.');
}

function buildSpeechContext(): SpeechUnderstandingContext {
const jobEntities =
jobs?.map((j) => ({
id: j.id,
label: j.name,
kind: 'job' as const,
// Do not invent first-word aliases: 'test' must not link 'test results' to 'test job'.
aliases: j.name ? [j.name] : [],
})) ?? [];

// A sole available job is not evidence that an unrelated task belongs to it.
const focus = captureJobId != null ? [captureJobId] : undefined;

return {
  jobs: jobEntities,
  people: [],
  focusEntityIds: focus,
};

}

function buildCollectionContext() {
const active = loadActiveListState();
const eligible = canUseActiveList(active);

return {
  activeCollectionId: eligible ? active.taskId : null,
  activeCollectionTitle: eligible ? active.title : null,
  collections: (listTasks ?? []).map((t) => ({
    id: t.id,
    userId: userId ?? '',
    title: t.text,
    normalizedTitle: t.text.toLowerCase(),
    collectionType: 'generic' as const,
    status: 'open' as const,
    contextType: null as null,
    contextId: null as null,
    aliases: [] as string[],
    isActive: active.taskId === t.id,
    createdAt: '',
    updatedAt: '',
    lastActivityAt: '',
    closedAt: null as null,
  })),
  jobs: (jobs ?? []).map((j) => ({ id: j.id, name: j.name })),
  msSinceLastActivity: active.lastInteractionAt
    ? Date.now() - Date.parse(active.lastInteractionAt)
    : null,
};

}

function startCaptureEnrichment(raw: string): Promise<EnrichedMeaning | null> {
  const normalized = raw.trim();
  if (!normalized || normalized.length > 900) return Promise.resolve(null);
  if (enrichmentRequestRef.current?.raw === normalized) return enrichmentRequestRef.current.promise;

  const active = loadActiveListState();
  const activeListExists = !!active.taskId && canUseActiveList(active);
  const signals = {
    activeListExists,
    listActionAmbiguous: /\b(?:add|append|put|include|another|new list|to the list)\b/i.test(normalized),
    deterministicLocationOrJobWeak: !captureLocation.trim() && !captureJobId &&
      /\b(?:at|near|by|to)\s+[A-Z0-9]|\b(?:road|rd|street|st|avenue|ave|lane|drive)\b/i.test(normalized),
  };
  if (!shouldBoost({ raw: normalized }, signals)) return Promise.resolve(null);

  const promise = requestCaptureEnrichment({
    raw: normalized.slice(0, 900),
    activeListId: activeListExists ? active.taskId : null,
    activeListTitle: activeListExists ? active.title : null,
  }).then((proposal) => {
    if (proposal && draftTextRef.current.trim() === normalized) {
      enrichmentRef.current = { raw: normalized, proposal };
    }
    return proposal;
  });
  enrichmentRequestRef.current = { raw: normalized, promise };
  return promise;
}

function prefetchCaptureEnrichment(raw: string) {
  if (enrichmentTimerRef.current) clearTimeout(enrichmentTimerRef.current);
  enrichmentRef.current = null;
  enrichmentRequestRef.current = null;
  const normalized = raw.trim();
  if (!normalized || normalized.length > 900) return;
  enrichmentTimerRef.current = setTimeout(() => {
    enrichmentTimerRef.current = null;
    void startCaptureEnrichment(normalized);
  }, 220);
}

/** Dock waits for the current draft's in-flight proposal instead of racing it. */
async function resolveCaptureEnrichment(raw: string): Promise<EnrichedMeaning | null> {
  const normalized = raw.trim();
  if (enrichmentRef.current?.raw === normalized) return enrichmentRef.current.proposal;
  if (enrichmentTimerRef.current) {
    clearTimeout(enrichmentTimerRef.current);
    enrichmentTimerRef.current = null;
  }
  return startCaptureEnrichment(normalized);
}

function onSpeechResult(spoken: string) {
const uid = userId ?? 'anon';
const collectionContext = buildCollectionContext();

const result = processSpokenText(spoken, {
  understandingContext: buildSpeechContext(),
  userId: uid,
  collectionContext,
});

if (!result) {
  const combined = [draftTextRef.current.trim(), spoken].filter(Boolean).join(' ');
  prefetchCaptureEnrichment(combined);
  setTaskText((prev) => (prev ? `${prev.trim()} ${spoken}` : spoken));
  return;
}

const next = textForCaptureField(result);
const existing = draftTextRef.current.trim();
const combined = !existing || next.toLowerCase().includes(existing.toLowerCase())
  ? next
  : `${existing} ${next}`;
prefetchCaptureEnrichment(combined);

setTaskText((prev) => {
  if (!prev.trim()) return next;
  if (next.toLowerCase().includes(prev.trim().toLowerCase())) return next;
  return `${prev.trim()} ${next}`;
});

}

useEffect(() => {
setEstimateHintVisible(shouldShowEstimateHint());
}, []);

useEffect(() => {
if (captureJobId) return;

if (
  captureContext &&
  captureContext.authority !== 'observe' &&
  captureContext.suggestedJobId
) {
  const suggestedJob = jobs.find((j) => j.id === captureContext.suggestedJobId);
  if (suggestedJob) setCaptureJobId(suggestedJob.id);
}

}, [captureContext, captureJobId, jobs, setCaptureJobId]);

useEffect(() => {
if (locationFieldVisible || manualLocationToggle || captureLocation.trim()) {
setMoreOpen(true);
setManualLocationToggle(true);
}
}, [locationFieldVisible]); // eslint-disable-line react-hooks/exhaustive-deps

useEffect(() => {
if (showReminderField || captureSurfaceDate) setMoreOpen(true);
}, [showReminderField, captureSurfaceDate]);

useEffect(() => {
if (captureJobId || showJobField) setMoreOpen(true);
}, [captureJobId, showJobField]);

const dialogRef = useDialogA11y(onClose);

const chosenJob =
captureJobId != null ? jobs.find((j) => j.id === captureJobId) ?? null : null;

/**

* An explicit confirmation/selection is authoritative for this capture.
*
* The resolver may briefly continue reporting `proposed` or `choose` while
* parent state and derived interpretation settle. That must never re-lock
* Dock after the user has already answered the question.
*
* Skip is likewise an explicit decision and is already represented by
* declinedResolution.
  */
  const resolutionNeedsAttention =
  confirmedJobId == null &&
  !declinedResolution &&
  !!locationResolution &&
  (locationResolution.state === 'proposed' ||
  locationResolution.state === 'choose');

const showEstimateChip =
!!captureSuggestion &&
(captureSuggestion.confidence !== 'low' || captureSuggestion.source === 'measured');

const hasOptionalActive =
!!taskTime.trim() ||
!!captureLocation.trim() ||
!!captureJobId ||
!!captureSurfaceDate ||
showTimeField ||
manualLocationToggle ||
showReminderField ||
showJobField;

/** Live list intent from the capture line (not only speech result). */
const liveListIntent = useMemo(() => {
const line = taskText.trim();
if (!line) return null;

const ctx = buildCollectionContext();
const detected = detectCaptureCollection(line, ctx);

// Keep the fallback lazy: the live preview runs during renders as well as
// Dock, so eagerly evaluating it here defeats the redundant-work reduction.
return detected?.intent ?? detectListIntent(line, listTasks);
// Classification is synchronous; don't repeat it for unrelated sheet state
// changes. Inputs that affect intent/context remain explicit dependencies.
}, [taskText, listTasks, jobs, userId, captureJobId]);

const isLiveListIntent =
!!liveListIntent &&
(liveListIntent.type === 'create_collection' ||
liveListIntent.type === 'append_collection' ||
liveListIntent.type === 'complete_collection_items' ||
liveListIntent.type === 'remove_collection_items' ||
liveListIntent.type === 'update_collection_item' ||
liveListIntent.type === 'close_collection' ||
liveListIntent.type === 'reopen_collection' ||
liveListIntent.type === 'query_collection' ||
liveListIntent.type === 'clarification_required');

async function applyListDock(intent: CollectionIntent) {
if (!listOps) {
setCollectionFeedback('List actions need an active session.');
return;
}

if (intent.type === 'clarification_required') {
  setPendingClarification({
    spoken: intent.spoken,
    candidates: intent.candidates.map((c) => ({
      taskId: c.collectionId,
      title: c.title,
      reason: c.reason,
    })),
    pendingIntent: intent.pendingIntent,
  });
  setCollectionFeedback(null);
  return;
}

setListBusy(true);

try {
  const applied = await applyListIntent(intent, listOps);

  confirmSpeechLearning();
  clearSpeechStatus();
  setPendingClarification(null);

  if (applied.needsClarification) {
    setPendingClarification(applied.needsClarification);
    setCollectionFeedback(applied.message);
  } else {
    setCollectionFeedback(
      applied.message || (applied.ok ? 'List updated.' : 'Could not update list.')
    );

    // Preserve the user's words when a list mutation was not confirmed.
    if (applied.ok) {
      clearDraftText();
      if (applied.openTaskId) onClose();
    }
  }
} finally {
  setListBusy(false);
}

}

function resolveClarification(taskId: string) {
if (!pendingClarification?.pendingIntent) {
setPendingClarification(null);
return;
}

const pending = pendingClarification.pendingIntent;
let next: CollectionIntent = pending;

if ('target' in pending) {
  next = {
    ...pending,
    target: { kind: 'id', collectionId: taskId },
  } as CollectionIntent;
}

if (dockBusyRef.current) return;
dockBusyRef.current = true;
setDockBusy(true);
void applyListDock(next).finally(() => {
  dockBusyRef.current = false;
  setDockBusy(false);
});

}

async function executeReviewedCaptureBatch() {
  const batch = pendingCaptureBatch;
  if (!batch || !addTaskWithOverrides) return;
  const eligible = batch.proposals.filter(
    (proposal) =>
      proposal.selected &&
      (proposal.status === 'pending' || proposal.status === 'failed')
  );
  if (eligible.length === 0) {
    setCollectionFeedback('Select at least one action that is ready to create.');
    return;
  }

  let createdCount = 0;
  let failedCount = 0;
  for (const proposal of eligible) {
    // Batch creation is deliberately limited to independently createable acts.
    // Existing-object updates, questions and blocked interpretations stay out of
    // the mutation path; they must never be converted into new tasks by fallback.
    if (
      proposal.blocked ||
      !['positive_action', 'commitment_signal'].includes(proposal.reason)
    ) {
      setPendingCaptureBatch((current) => current ? ({
        ...current,
        proposals: current.proposals.map((item) =>
          item.actId === proposal.actId
            ? { ...item, status: 'excluded', selected: false, error: undefined }
            : item
        ),
      }) : current);
      continue;
    }

    setPendingCaptureBatch((current) => current ? ({
      ...current,
      proposals: current.proposals.map((item) =>
        item.actId === proposal.actId ? { ...item, error: undefined } : item
      ),
    }) : current);

    try {
      // Resolve the date for this act, not from the entire day-dump sentence.
      // Include its temporal phrase for the existing deterministic thought parser.
      const summary = proposal.summary.trim();
      const temporalRaw = proposal.temporalRaw?.trim();
      // The summary commonly already contains the temporal phrase. Append
      // temporalRaw only when it is not already present, otherwise parsers can
      // duplicate weekday words (for example, "Email Sarah Friday Friday").
      const itemText = temporalRaw && !summary.toLowerCase().includes(temporalRaw.toLowerCase())
        ? [summary, temporalRaw].join(' ')
        : summary;
      const estimate = extractCaptureEstimate(itemText);
      const cleanItemText = estimate.text || proposal.summary;
      const triggerCondition = proposal.conditionRaw && isEncounterCondition(proposal.conditionRaw)
        ? proposal.conditionRaw
        : null;
      const timeRole = triggerCondition ? 'conditional' : classifyCaptureTimeRole(itemText);
      const bookingAsAct = isBookingForEvent(itemText);
      // For a single captured act, the original utterance is authoritative:
      // semantic proposal summaries can duplicate action wording and may omit
      // the temporal token needed by the deterministic date parser.
      const parseSource = batch.proposals.length === 1
        ? extractCaptureEstimate(batch.rawText).text
        : cleanItemText;
      const parsedBase = parseThought(stripCaptureReminderLead(parseSource), captureSurfaceDate || undefined);
      const parsed = bookingAsAct || triggerCondition ? { ...parsedBase, date: null, time: null } : parsedBase;
      const resolvedDate = triggerCondition ? null : resolveCaptureDueDate(itemText, parsed.date ?? proposal.temporalResolvedDate, localDateStr(new Date()));
      const scheduling = captureSchedulingFields({ timeRole, date: resolvedDate, bookingAsAct });
      const jobLink = proposal.entityLinks?.find((link) => link.kind === 'job');
      const linkedJob = jobLink ? jobs.find((job) => job.id === jobLink.entityId) : undefined;
      const linkedJobId = jobLink && linkedJob && hasStrongJobNameMatch(proposal.summary, linkedJob.name)
        ? jobLink.entityId
        : null;
      const placeCandidate = proposalPlaceCandidate(proposal);
      const cleanTitle = stripEncounterConditionPhrase(
        stripEncounterConditionPhrase(
          stripAppliedCaptureTemporalPhrase(
            parsed.intent || cleanItemText,
            itemText,
            !!(scheduling.dueDate || scheduling.surfaceDate),
          ),
          itemText,
        ),
        triggerCondition ?? '',
      );
      const taskId = await addTaskWithOverrides({
        text: cleanTitle || parsed.intent || cleanItemText,
        timeRole,
        triggerCondition,
        parsedThought: parsed,
        locationText: placeCandidate,
        jobId: linkedJobId,
        surfaceDate: scheduling.surfaceDate ?? (timeRole === 'unknown' ? captureSurfaceDate || null : null),
        dueDate: scheduling.dueDate,
        estimateMins: estimate.estimateMins,
        originalInput: batch.rawText,
        preserveCaptureState: true,
        idempotencyTaskId: proposal.idempotencyTaskId,
      });
      if (!taskId) throw new Error('Save was not confirmed. This action remains available to retry.');

      createdCount += 1;
      setPendingCaptureBatch((current) => current ? ({
        ...current,
        proposals: current.proposals.map((item) =>
          item.actId === proposal.actId
            ? { ...item, status: 'created', selected: false, error: undefined }
            : item
        ),
      }) : current);
    } catch (error) {
      failedCount += 1;
      const message = error instanceof Error ? error.message : 'Could not save this action.';
      setPendingCaptureBatch((current) => current ? ({
        ...current,
        proposals: current.proposals.map((item) =>
          item.actId === proposal.actId
            ? { ...item, status: 'failed', error: message }
            : item
        ),
      }) : current);
    }
  }

  const excludedCount = batch.proposals.filter((item) => item.status === 'excluded').length;
  setCollectionFeedback(
    failedCount > 0
      ? `Created ${createdCount}; ${failedCount} need retry. The original capture is preserved.`
      : excludedCount > 0
        ? `Created ${createdCount}; ${excludedCount} action${excludedCount === 1 ? '' : 's'} need individual review and were not created.`
        : `Created ${createdCount} ${createdCount === 1 ? 'task' : 'tasks'}.`
  );
  confirmSpeechLearning();
  clearSpeechStatus();

  // Full success is the dismissal boundary. Failures keep the review open so
  // the user can retry only failed rows; never dismiss while a selected save failed.
  if (failedCount === 0 && createdCount === eligible.length && createdCount > 0) {
    removePendingCaptureBatch(userId, batch.rawText);
    completedDraftRef.current = batch.rawText;
    finishCaptureSuccess(batch.rawText, {
      userId, clearDraftText, setPendingCaptureBatch, setCollectionFeedback, setSavePlaceOpen,
      setPendingClarification, clearSpeechStatus, onClose,
    });
    return;
  }

  // Keep the original dump and per-item outcomes visible whenever anything
  // remains unresolved. A later retry only sees pending/failed selected items;
  // already-created items are never submitted again in this mounted review.
  setPendingCaptureBatch((current) => {
    if (!current) return null;
    const unresolved = current.proposals.some(
      (item) => item.status === 'pending' || item.status === 'failed'
    );
    if (unresolved) return current;
    completedDraftRef.current = current.rawText;
    return { ...current, completed: true };
  });
}

async function tryDock() {
if (!engineStateReady) return;
if (dockBusyRef.current) return;
const draftToDock = draftTextRef.current.trim();
if (!draftToDock) return;
if (!pendingCaptureBatch) {
  const storedBatch = loadPendingCaptureBatch(userId, draftToDock);
  if (storedBatch) {
    setPendingCaptureBatch(storedBatch);
    setCollectionFeedback(
      storedBatch.completed
        ? 'This capture was already processed. Edit the text to start another capture.'
        : 'Restored your previous action review. Completed items will not be submitted again.'
    );
    return;
  }
}
if (pendingCaptureBatch && pendingCaptureBatch.rawText === draftToDock) {
  if (pendingCaptureBatch.completed) {
    setCollectionFeedback('This capture was already processed. Edit the text to start another capture.');
    return;
  }
  dockBusyRef.current = true;
  setDockBusy(true);
  try {
    await executeReviewedCaptureBatch();
  } finally {
    dockBusyRef.current = false;
    setDockBusy(false);
  }
  return;
}
if (completedDraftRef.current === draftToDock) {
  setCollectionFeedback('This capture was already saved. Edit the text to create another task.');
  return;
}
dockBusyRef.current = true;
setDockBusy(true);
try {
// Keep Phase 2's paint opportunity, but do not publish the draft to TodayPage.
// The input ref remains authoritative while synchronous interpretation runs.
await new Promise<void>((resolve) => setTimeout(resolve, 0));
// The input ref is authoritative. Do not flush into TodayPage here: that
// would trigger its full parse/intelligence cascade before the dock completes.
const currentText = draftTextRef.current;
const line = currentText.trim();
const estimate = extractCaptureEstimate(line);
const parsedCurrentThought = estimate.text ? parseThought(stripCaptureReminderLead(estimate.text)) : null;
const currentThought = extractEncounterConditionText(line) && parsedCurrentThought
  ? { ...parsedCurrentThought, date: null, time: null }
  : parsedCurrentThought;
const draftChanged = currentText !== taskText;
const currentResolution = currentThought
  ? resolveJobAndLocation(currentThought, jobs, entityMemory)
  : locationResolution;
const currentConfirmedJobId = draftChanged
  ? currentResolution?.state === 'known'
    ? currentResolution.candidate.jobId
    : null
  : (confirmedJobId ??
      (currentResolution?.state === 'known' ? currentResolution.candidate.jobId : null));
const currentDeclinedResolution = draftChanged ? false : declinedResolution;
const currentGate = oneShotGate({
  rawText: currentText,
  thought: currentThought,
  locationResolution: currentResolution,
  declinedResolution: currentDeclinedResolution,
  confirmedJobId: currentConfirmedJobId ?? null,
});
const effectiveCaptureJobId =
  currentResolution?.state === 'known'
    ? currentResolution.candidate.jobId
    : (currentConfirmedJobId ?? captureJobId);
const speechResult = speechStatus?.result ?? null;
const speechMatchesLine =
  !!speechResult && textForCaptureField(speechResult).trim() === line;
// Both entry sources produce the same canonical result. Reuse the hook's
// interpretation when its transcript is what currently occupies the field.
const canonicalInterpretation =
  speechMatchesLine && speechStatus?.interpretation
    ? speechStatus.interpretation
    : interpretCapture({
        text: line,
        source: speechMatchesLine ? 'speech_transcript' : 'text',
        todayIso: captureSurfaceDate || undefined,
        understandingContext: buildSpeechContext(),
        userId: userId ?? 'anon',
        collectionContext: buildCollectionContext(),
        speechResult: speechResult && speechResult.rawText.trim() === line ? speechResult : null,
      });
const enrichment = await resolveCaptureEnrichment(line);
const mergedEnrichment = mergeEnrichmentProposal({
  title: currentThought?.intent || estimate.text,
  locationText: captureLocation.trim() || currentThought?.locationHint || null,
  possibleJobId: effectiveCaptureJobId,
  titleIsStrong: !!(currentThought?.intent || estimate.text),
  locationIsStrong: !!(captureLocation.trim() || currentThought?.locationHint),
  jobIsStrong: !!effectiveCaptureJobId,
  listActionIsStrong: true,
}, enrichment);
const proposedLocation = mergedEnrichment.locationText?.trim() || null;
const safeProposedLocation = proposedLocation && line.toLocaleLowerCase().includes(proposedLocation.toLocaleLowerCase())
  ? proposedLocation
  : null;
const proposedJob = mergedEnrichment.possibleJobId
  ? jobs.find((job) => job.id === mergedEnrichment.possibleJobId && line.toLocaleLowerCase().includes(job.name.toLocaleLowerCase()))
  : null;
const enrichedLocationFallback = !captureLocation.trim() && !currentThought?.locationHint && safeProposedLocation
  ? safeProposedLocation
  : null;
const enrichedJobFallback = !effectiveCaptureJobId && proposedJob ? proposedJob.id : null;


// The capture field is authoritative at Dock time.
// Speech classification is an interpretation aid, not a persistent mode.
// In particular, an active list must never turn an explicit new task into
// another list item just because the speech result carried a collection
// interpretation from the active-list context.
let collectionIntent: CollectionIntent | null = null;

if (line) {
  const ctx = buildCollectionContext();
  const detected = detectCaptureCollection(line, ctx);
  // The fallback detector is only needed when the primary classifier has no
  // intent. Both classifiers are deterministic, but running both on every
  // list-shaped capture duplicates parsing and candidate work.
  collectionIntent = detected?.intent ?? detectListIntent(line, listTasks);
}

// Only use a speech-only collection result when there is no current capture
// text to classify. This prevents stale/over-eager collection classification
// from blocking an explicit task capture.
if (!line && speechResult?.collection?.intent) {
  collectionIntent = speechResult.collection.intent;
}

const isListIntent =
  !!collectionIntent &&
  (collectionIntent.type === 'create_collection' ||
    collectionIntent.type === 'append_collection' ||
    collectionIntent.type === 'complete_collection_items' ||
    collectionIntent.type === 'remove_collection_items' ||
    collectionIntent.type === 'update_collection_item' ||
    collectionIntent.type === 'close_collection' ||
    collectionIntent.type === 'reopen_collection' ||
    collectionIntent.type === 'query_collection' ||
    collectionIntent.type === 'clarification_required');

if (isListIntent && collectionIntent) {
  if (!listOps) {
    setCollectionFeedback('Sign in to use lists.');
    return;
  }

  await applyListDock(collectionIntent);
  return;
}

// Multi-act capture is reviewed before any task mutation. Speech and typed
// entry use the same deterministic interpretation contract; collections keep
// their dedicated path above.
const createableBatchItems = canonicalInterpretation.proposals.filter(
  (proposal) =>
    !proposal.blocked &&
    ['positive_action', 'commitment_signal'].includes(proposal.reason ?? '')
);
if (
  !pendingCaptureBatch &&
  canonicalInterpretation.outcome === 'multiple' &&
  createableBatchItems.length <= 1
) {
  setCollectionFeedback(
    'This capture mixes actions that need different handling. Nothing was created; split or clarify the actions before trying again.'
  );
  return;
}

if (
  !pendingCaptureBatch &&
  canonicalInterpretation.outcome === 'multiple' &&
  createableBatchItems.length > 1
) {
  // Provider items are still only proposals: each item must be grounded in
  // the source and independently produce exactly one deterministic action.
  // Keep the original source visible as context so global constraints (for
  // example, "at least a day before the meeting") are not silently discarded.
  let providerStructuredProposals: CaptureProposalItem[] | null = null;
  const enrichedItems = mergedEnrichment.items ?? [];
  if (canUseEnrichedItemSplit(areEnrichedItemsGrounded(enrichedItems, line), canonicalInterpretation.proposals)) {
    const itemResults = enrichedItems.map((item) => interpretCapture({
      text: item,
      source: 'text',
      todayIso: captureSurfaceDate || undefined,
      understandingContext: buildSpeechContext(),
      userId: userId ?? 'anon',
      collectionContext: buildCollectionContext(),
    }));
    const itemActions = itemResults.map((result) => result.proposals.filter(
      (proposal) =>
        !proposal.blocked &&
        ['positive_action', 'commitment_signal'].includes(proposal.reason ?? ''),
    ));
    if (itemResults.every((result, index) =>
      result.outcome === 'single' && itemActions[index].length === 1
    )) {
      providerStructuredProposals = itemActions.map((actions, index) => ({
        ...actions[0],
        proposalId: `enriched-${index}-${actions[0].proposalId}`,
        actId: `enriched-${index}-${actions[0].actId ?? actions[0].proposalId}`,
      }));
    }
  }
  const reviewedInterpretationProposals = providerStructuredProposals
    ?? applyEnrichedItemSummaries(canonicalInterpretation.proposals, mergedEnrichment.items, line);
  const reviewedRows = reviewedInterpretationProposals.map((proposal) => {
    const canCreate =
      !proposal.blocked &&
      ['positive_action', 'commitment_signal'].includes(proposal.reason ?? '');
    return {
      ...proposal,
      idempotencyTaskId: createBatchTaskId(),
      selected: canCreate,
      status: canCreate ? 'pending' as const : 'excluded' as const,
    };
  });
  // Persist the review rows through the same interpretation/item contract used
  // for single speech proposals. CaptureSheet keeps its current UI shape only
  // as a boundary adapter until the review owner moves in C5.
  const reviewedContract = createCaptureInterpretation(
    line,
    reviewedRows,
    'Review each action and its date before creating tasks.'
  );
  setPendingCaptureBatch({
    ownerUserId: userId,
    rawText: line,
    proposals: reviewedContract.proposals.map((proposal) =>
      captureProposalToReviewed<ReviewedCaptureProposal>(proposal)
    ),
  });
  setCollectionFeedback('Review each action and its date before creating tasks.');
  return;
}

// Personal operating engine — processInteraction via runCaptureDock.
// Outcomes: ACT / ANSWER / DEFER / CLARIFY / fallthrough → ordinary dock.
const unresolvedCurrentResolution =
  !!currentResolution &&
  !currentDeclinedResolution &&
  currentConfirmedJobId == null &&
  (currentResolution.state === 'proposed' || currentResolution.state === 'choose');
if (unresolvedCurrentResolution) {
  // Commit only when fresh parsing shows a confirmation is required. This
  // lets Today render the existing Yes/Skip UI without parsing every Dock.
  if (draftChanged) setTaskText(currentText);
  setCollectionFeedback(
    currentGate.blockReason ||
      (currentResolution.state === 'choose'
        ? 'Pick which place, or skip'
        : 'Confirm or skip the place first')
  );
  return;
}
const currentTriggerCondition =
  canonicalInterpretation.proposals.length > 1
    ? canonicalInterpretation.proposals.find((proposal) => !proposal.blocked && proposal.triggerCondition && isEncounterCondition(proposal.triggerCondition))?.triggerCondition ?? null
    : canonicalInterpretation.proposals.find((proposal) => !proposal.blocked && proposal.triggerCondition && isEncounterCondition(proposal.triggerCondition))?.triggerCondition
      ?? extractEncounterConditionText(line);
const currentTimeRole = currentTriggerCondition ? 'conditional' : classifyCaptureTimeRole(line);
const bookingAsAct = isBookingForEvent(line);
const resolvedCurrentDate = currentTimeRole === 'conditional'
  ? null
  : resolveCaptureDueDate(line, currentThought?.date ?? null, localDateStr(new Date()));
// An explicitly selected day is a deliberate manual override; natural-language dates are the fallback.
// Encounter-dependent work is never assigned a calendar date by a conflicting "not today" phrase.
const effectiveCurrentDate = currentTimeRole === 'conditional' ? null : (captureSurfaceDate || resolvedCurrentDate);
const currentScheduling = captureSchedulingFields({ timeRole: currentTimeRole, date: effectiveCurrentDate, bookingAsAct });
const currentThoughtForDock = (bookingAsAct || currentTimeRole === 'conditional') && currentThought
  ? { ...currentThought, date: null, time: null }
  : currentThought;
const parsedTaskTextRaw =
  currentThought?.hadFacets && currentThought.intent && currentThought.intent.length > 0
    ? currentThought.intent
    : estimate.text;
const parsedTaskText = stripEncounterConditionPhrase(
  stripAppliedCaptureTemporalPhrase(
    parsedTaskTextRaw,
    line,
    !!(currentScheduling.dueDate || currentScheduling.surfaceDate),
  ),
  line,
) || parsedTaskTextRaw;

if (line && addTaskWithOverrides) {
  try {
    const prior = loadPriorForDock(userId) ?? enginePriorRequest ?? null;

    const dock = runCaptureDock({
      line,
      userId: userId ?? null,
      priorRequest: prior,
      jobs: jobs.map((j) => ({
        id: j.id,
        name: j.name,
        locationText: j.location_text ?? null,
      })),
      captureJobId: effectiveCaptureJobId,
      captureSurfaceDate,
      remainingMinsToday,
      openTaskCount: listTasks.length,
      inputType: speechStatus?.result ? 'speech_transcript' : 'text',
      canonicalMeaning:
        speechStatus?.result?.pipeline.interpretation &&
        textForCaptureField(speechStatus.result).trim() === line
          ? canonicalMeaningFromSpeech(speechStatus.result.pipeline.interpretation, line)
          : undefined,
      meetings: dockMeetings,
      travelMins,
      visitDurationMins,
    });

    const dockOutcome = classifyCaptureDockOutcome(dock);
    if (!allowCreate('explicit_create', dockOutcome.class)) {
      setEngineExplain(dockOutcome.message);
      setCollectionFeedback(dockOutcome.message || 'This capture needs to be resolved before saving.');
      return;
    }

    if (dock.request) {
      setEnginePriorRequest(dock.request);
    }

    if (dock.kind === 'act_create' || dock.kind === 'act_update') {
      setEngineExplain(dock.message);
      setCollectionFeedback(dock.message);
      confirmSpeechLearning();
      clearSpeechStatus();
      const execution = await executeCpuDecision(dock.cpuCycle, {
        tasks: {
          createTask: async (action) => {
            if (!addTaskWithOverrides) {
              throw new Error('Capture task executor is not connected.');
            }

            const dateWasApplied = !!(currentScheduling.dueDate || currentScheduling.surfaceDate);
            const isReminderCapture = /^\s*remind\s+me\s+(?:to\s+)?/i.test(line);
            const reminderTitle = stripAppliedCaptureTemporalPhrase(
              stripCaptureReminderLead(parsedTaskText),
              line,
              dateWasApplied,
            );
            const normalizedReminderTitle = reminderTitle
              ? reminderTitle.charAt(0).toLocaleUpperCase() + reminderTitle.slice(1)
              : '';
            const actionTitle = stripEncounterConditionPhrase(
              isReminderCapture
                ? (normalizedReminderTitle || stripCaptureReminderLead(action.text))
                : stripAppliedCaptureTemporalPhrase(action.text, line, dateWasApplied),
              line,
            );
            const createdId = await addTaskWithOverrides({
              text: actionTitle || action.text,
              timeRole: currentTimeRole,
              triggerCondition: currentTriggerCondition,
              parsedThought: currentThoughtForDock ?? undefined,
              locationText: action.locationText ?? enrichedLocationFallback,
              jobId: action.jobId ?? enrichedJobFallback,
              surfaceDate: currentTimeRole === 'conditional' || bookingAsAct || currentScheduling.dueDate
                ? null
                : (action.surfaceDate ?? currentScheduling.surfaceDate),
              dueDate: currentTimeRole === 'conditional' || bookingAsAct ? null : currentScheduling.dueDate,
              estimateMins: action.estimateMins ?? estimate.estimateMins,
              originalInput: line,
              explanation: dock.overrides.explanation,
              engineRequest: dock.overrides.engineRequest,
              evidence: dock.overrides.evidence,
              workingMemory: dock.overrides.workingMemory,
            });
            if (!createdId) {
              throw new Error('Could not confirm the save. Your capture is still here; retry when ready.');
            }
            return createdId;
          },
          updateTask: async (action) => {
            if (!addTaskWithOverrides) {
              throw new Error('Capture task executor is not connected.');
            }

            const updatedId = await addTaskWithOverrides({
              text: action.text ?? dock.overrides.text,
              timeRole: currentTimeRole,
              triggerCondition: currentTriggerCondition,
              parsedThought: currentThoughtForDock ?? undefined,
              locationText: action.locationText,
              jobId: action.jobId,
              surfaceDate: action.surfaceDate,
              estimateMins: action.estimateMins ?? undefined,
              originalInput: line,
              explanation: dock.overrides.explanation,
              updateTaskId: action.taskId,
              engineRequest: dock.overrides.engineRequest,
              evidence: dock.overrides.evidence,
              workingMemory: dock.overrides.workingMemory,
            });
            if (!updatedId) {
              throw new Error('Could not confirm the update. Your capture is still here; retry when ready.');
            }
          },
        },
      });

      if (execution.execution?.status === 'executed') {
        if (dock.kind === 'act_create') {
          completedDraftRef.current = line;
          // A completed create is a boundary between captures, not an unfinished
          // request to resume. Keep active-request state only for refinements.
          setEnginePriorRequest(null);
          saveActiveRequestLocal(null, userId);
          if (userId) {
            void pushEngineStateRemote(
              supabase as never,
              userId,
              loadWorkingMemoryLocal(userId),
              null,
              [],
            );
          }
          completedDraftRef.current = line;
  finishCaptureSuccess(line, {
            userId, clearDraftText, setPendingCaptureBatch, setCollectionFeedback, setSavePlaceOpen,
            setPendingClarification, clearSpeechStatus, onClose,
          });
        }
        return;
      }

      setCollectionFeedback(
        execution.execution?.message || 'Could not complete that action.'
      );
      return;
    }

    if (dock.kind === 'answer' || dock.kind === 'defer') {
      // Explicit Dock is a write intent. Capacity/fit commentary is advisory:
      // surface it, then save the user's wording below instead of soft-vetoing.
      setEngineExplain(dock.message);
      setCollectionFeedback(dock.message);
    }

    if (
      (dock.kind === 'clarify' || dock.kind === 'fallthrough') &&
      /no hard day set/i.test(dock.message || '') &&
      addTaskWithOverrides
    ) {
      // A missing day is planning uncertainty, not a reason to reject an
      // explicit Dock. Save the user's exact wording as a flexible task;
      // leave the date unset so Dokkit can learn/refine it later.
      const savedId = await addTaskWithOverrides({
        text: parsedTaskText,
        timeRole: currentTimeRole,
        triggerCondition: currentTriggerCondition,
        parsedThought: currentThoughtForDock ?? undefined,
        originalInput: line,
        locationText: captureLocation.trim() || enrichedLocationFallback,
        jobId: captureJobId ?? enrichedJobFallback,
        surfaceDate: currentScheduling.surfaceDate ?? (currentTimeRole === 'unknown' ? captureSurfaceDate || null : null),
        dueDate: currentScheduling.dueDate,
        estimateMins: estimate.estimateMins,
      });
      if (!savedId) {
        setCollectionFeedback('Could not confirm the save. Your capture is still here; retry when ready.');
        return;
      }
      completedDraftRef.current = line;
      finishCaptureSuccess(line, {
        userId, clearDraftText, setPendingCaptureBatch, setCollectionFeedback, setSavePlaceOpen,
        setPendingClarification, clearSpeechStatus, onClose,
      });
      setEngineExplain('Saved as a flexible task. No day was assigned.');
      confirmSpeechLearning();
      return;
    }

    if (dock.kind === 'clarify') {
      // A clarification question is visible, but explicit Dock can still save
      // the user's wording when no required-field / one-shot hard gate applies.
      setEngineExplain(dock.message);
      setCollectionFeedback(dock.message);
    }

    if (dock.kind === 'fallthrough' && dock.message) {
      setEngineExplain(dock.message);
      setCollectionFeedback(dock.message);
    }
  } catch (err) {
    console.error('processInteraction dock', err);
    setCollectionFeedback(
      err instanceof Error ? err.message : 'Could not complete that action.'
    );
    // An engine failure is not permission to fall through and create a second,
    // ordinary task. Keep the draft available for an explicit retry instead.
    return;
  }
}

if (!currentGate.ready) return;

confirmSpeechLearning();
clearSpeechStatus();
if (addTaskWithOverrides) {
  const savedId = await addTaskWithOverrides({
    text: parsedTaskText,
    timeRole: currentTimeRole,
    triggerCondition: currentTriggerCondition,
    parsedThought: currentThoughtForDock ?? undefined,
    originalInput: line,
    jobId: effectiveCaptureJobId,
    surfaceDate: currentScheduling.surfaceDate,
    dueDate: currentScheduling.dueDate,
    estimateMins: estimate.estimateMins,
  });
  if (!savedId) {
    setCollectionFeedback('Could not confirm the save. Your capture is still here; retry when ready.');
    return;
  }
  completedDraftRef.current = line;
  finishCaptureSuccess(line, {
    userId, clearDraftText, setPendingCaptureBatch, setCollectionFeedback, setSavePlaceOpen,
    setPendingClarification, clearSpeechStatus, onClose,
  });
} else {
  // Compatibility path for callers that have not adopted structured payloads.
  flushDraftText();
  addTask();
  completedDraftRef.current = line;
}

} finally {
  dockBusyRef.current = false;
  setDockBusy(false);
}
}

function applySuggestedMins() {
if (!captureSuggestion) return;

setTaskTime(minsToInput(captureSuggestion.suggestedMins));
setShowTimeField(true);
setMoreOpen(true);

if (estimateHintVisible) {
  markEstimateHintSeen();
  setEstimateHintVisible(false);
}

}

return ( <div className="sheet-overlay" onClick={onClose}>
<div
className="sheet-panel capture-sheet capture-sheet-paper capture-sheet-product"
role="dialog"
aria-modal="true"
aria-labelledby="capture-sheet-title"
aria-describedby={error ? 'capture-error' : undefined}
ref={dialogRef}
onClick={(e) => e.stopPropagation()}
> <div className="capture-sheet-header"> <h2 id="capture-sheet-title" className="capture-sheet-title">
        Capture
      </h2>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <SheetDismiss onDismiss={onClose} label="Close" />
      </div>
    </div>

    <div className="capture-text-row">
      <CaptureTextInput
        value={taskText}
        setTaskText={setTaskText}
        draftRef={draftTextRef}
        controllerRef={draftControllerRef}
        speechStatusActive={!!speechStatus}
        clearSpeechStatus={clearSpeechStatus}
        collectionFeedbackActive={!!collectionFeedback}
        clearCollectionFeedback={() => setCollectionFeedback(null)}
        error={error}
        onSubmit={tryDock}
        onDraftChange={(next) => {
          prefetchCaptureEnrichment(next);
          completedDraftRef.current = null;
          // Preserve any unfinished batch in session storage for the original
          // dump, but detach it from the newly edited draft.
          setPendingCaptureBatch(null);
        }}
      />

      <MicButton onResult={onSpeechResult} />
    </div>

    {speechStatus && speechStatus.message ? (
      <div
        className={`capture-speech-status capture-speech-status-${speechStatus.tone}`}
        role="status"
        aria-live="polite"
      >
        {speechStatus.tone !== 'neutral' ? (
          <span className="capture-speech-status-label">
            {speechStatus.tone === 'propose'
              ? 'Suggestion'
              : speechStatus.tone === 'ask'
                ? 'Needs your input'
                : 'No action taken'}
          </span>
        ) : null}
        <span>{speechStatus.message}</span>

        <button
          type="button"
          className="btn-text capture-speech-status-dismiss"
          onClick={clearSpeechStatus}
          aria-label="Dismiss"
        >
          Dismiss
        </button>
      </div>
    ) : null}

    {pendingCaptureBatch ? (
      <div className="capture-batch-review" role="group" aria-label="Review actions to create">
        <p className="settings-help">
          {pendingCaptureBatch.completed
            ? 'This capture has been processed. Edit the text to start a new capture.'
            : 'Review the actions below. Each date is resolved independently; completed actions will not be submitted again during this review.'}
        </p>
        <p className="settings-help"><strong>Source context:</strong> {pendingCaptureBatch.rawText}</p>
        <ul className="capture-batch-review-list">
          {pendingCaptureBatch.proposals.map((proposal) => (
            <li key={proposal.actId} className="capture-batch-review-item">
              <div className="capture-batch-review-choice">
                <input
                  type="checkbox"
                  aria-label={`Select action: ${proposal.summary || proposal.objectText || 'Unclear action'}`}
                  checked={proposal.selected}
                  disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                  onChange={(event) => setPendingCaptureBatch((current) => current ? ({
                    ...current,
                    proposals: current.proposals.map((item) =>
                      item.actId === proposal.actId
                        ? { ...item, selected: event.target.checked }
                        : item
                    ),
                  }) : current)}
                />
                <span>
                  <input
                    type="text"
                    className="capture-batch-review-edit"
                    aria-label={`Edit action: ${proposal.summary || proposal.objectText || 'Unclear action'}`}
                    value={proposal.summary || proposal.objectText || ''}
                    disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                    onChange={(event) => {
                      const summary = event.target.value;
                      setPendingCaptureBatch((current) => current ? ({
                        ...current,
                        proposals: current.proposals.map((item) =>
                          item.actId === proposal.actId
                            ? { ...item, summary }
                            : item
                        ),
                      }) : current);
                    }}
                  />
                  <span> · Role: {classifyCaptureTimeRole([proposal.summary, proposal.temporalRaw].filter(Boolean).join(' '))}</span>
                  {proposalPlaceCandidate(proposal) && !findSavedPlaceMatch(proposalPlaceCandidate(proposal)!, savedPlaces) ? (
                    <button type="button" className="btn-text" onClick={() => {
                      const candidate = proposalPlaceCandidate(proposal) ?? '';
                      if (!candidate) return;
                      setCaptureLocation(candidate);
                      setManualLocationToggle(true);
                      setCaptureLocationCoords(null);
                      setSavePlaceName(candidate);
                      setSavePlaceKeywords('');
                      setSavePlaceNote('');
                      setSavePlaceMessage(null);
                      setSavePlaceOpen(true);
                    }}>Save as a place?</button>
                  ) : null}
                  {proposal.temporalRaw ? <span> · Time phrase: {proposal.temporalRaw}</span> : null}
                  {proposal.temporalResolvedDate ? <span> · {proposal.temporalResolvedDate}</span> : null}
                  {proposal.status === 'created' ? <span> · Created</span> : null}
                  {proposal.status === 'excluded' ? <span> · Needs individual review</span> : null}
                  {proposal.status === 'failed' ? <span role="alert"> · {proposal.error || 'Failed; select to retry'}</span> : null}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="btn-text"
          disabled={pendingCaptureBatch.completed || pendingCaptureBatch.proposals.some((item) => item.status === 'created' || item.status === 'failed')}
          onClick={() => {
            removePendingCaptureBatch(userId, pendingCaptureBatch.rawText);
            setPendingCaptureBatch(null);
            setCollectionFeedback(null);
          }}
        >
          Cancel review
        </button>
      </div>
    ) : null}

    {collectionFeedback ? (
      <div
        className="capture-speech-status capture-speech-status-propose"
        role="status"
        aria-live="polite"
      >
        <span>{collectionFeedback}</span>

        <button
          type="button"
          className="btn-text capture-speech-status-dismiss"
          onClick={() => setCollectionFeedback(null)}
          aria-label="Dismiss"
        >
          Dismiss
        </button>
      </div>
    ) : null}

    {pendingClarification ? (
      <div
        className="unified-thought-choose"
        role="group"
        aria-label="Which list"
      >
        <span className="unified-thought-prompt">Which list?</span>

        <div className="sheet-inline-options">
          {pendingClarification.candidates.map((c) => (
            <button
              type="button"
              key={c.taskId}
              className="move-day-option"
              onClick={() => resolveClarification(c.taskId)}
            >
              {c.title}
            </button>
          ))}

          <button
            type="button"
            className="btn-text"
            onClick={() => setPendingClarification(null)}
          >
            Cancel
          </button>
        </div>
      </div>
    ) : null}

    {thought && thought.hadFacets && (
      <div className="capture-facet-strip" aria-live="polite">
        {thought.date && (
          <span className="capture-facet-chip">
            {thought.date === new Date().toISOString().slice(0, 10)
              ? 'Today'
              : thought.date}
          </span>
        )}

        {thought.time && (
          <span className="capture-facet-chip">
            {fmtClock(thought.time.label)}
          </span>
        )}

        {thought.locationHint && (
          <span className="capture-facet-chip">
            {thought.locationHint}
          </span>
        )}
      </div>
    )}

    {resolutionNeedsAttention &&
      !isLiveListIntent &&
      locationResolution?.state === 'proposed' && (
        <div
          className="capture-entity-chip capture-entity-chip-ask"
          role="group"
          aria-label="Possible job match"
        >
          <span className="capture-entity-chip-text">
            <strong>
              {locationResolution.candidate.matchedField === 'location' &&
              locationResolution.candidate.locationText
                ? locationResolution.candidate.locationText
                : locationResolution.candidate.jobName}
            </strong>

            {locationResolution.candidate.matchedField === 'location'
              ? ` · ${locationResolution.candidate.jobName}`
              : ''}
          </span>

          <span className="capture-entity-chip-actions">
            <button
              type="button"
              className="btn-text capture-entity-chip-yes"
              onClick={() =>
                onConfirmResolution(locationResolution.candidate)
              }
            >
              Yes
            </button>

            <button
              type="button"
              className="btn-text"
              onClick={onDeclineResolution}
            >
              Skip
            </button>
          </span>
        </div>
      )}

    {resolutionNeedsAttention &&
      !isLiveListIntent &&
      locationResolution?.state === 'choose' && (
        <div className="unified-thought-choose">
          <span className="unified-thought-prompt">Job</span>

          <div className="sheet-inline-options">
            {locationResolution.candidates.map((c) => (
              <button
                type="button"
                key={c.jobId}
                className="move-day-option"
                onClick={() => onConfirmResolution(c)}
              >
                {c.matchedField === 'location' && c.locationText
                  ? `${c.locationText} (${c.jobName})`
                  : c.jobName}
              </button>
            ))}

            <button
              type="button"
              className="btn-text"
              onClick={onDeclineResolution}
            >
              Skip
            </button>
          </div>
        </div>
      )}

    {showEstimateChip && captureSuggestion && (
      <button
        type="button"
        className="estimate-suggestion-chip"
        onClick={applySuggestedMins}
      >
        Usually {fmtMins(captureSuggestion.suggestedMins)}
        {estimateHintVisible ? ' · tap to use' : ''}
      </button>
    )}

    {durationExplain && showTimeField && (
      <p className="settings-help capture-duration-explain">
        {durationExplain}
      </p>
    )}

    <button
      type="button"
      className="btn btn-steel capture-dock-btn"
      disabled={
        !engineStateReady ||
        listBusy ||
        dockBusy ||
        !!pendingCaptureBatch?.completed
      }
      onClick={tryDock}
    >
      {dockBusy ? (pendingCaptureBatch ? 'Saving…' : 'Docking…') : pendingCaptureBatch?.completed ? 'Processed' : pendingCaptureBatch ? `Create selected (${pendingCaptureBatch.proposals.filter((item) => item.selected && (item.status === 'pending' || item.status === 'failed')).length})` : 'Dock'}
    </button>

    {error && (
      <p id="capture-error" role="alert" className="capture-error-line">
        {error}
      </p>
    )}

    <div className="capture-more">
      <button
        type="button"
        className={moreOpen ? 'capture-more-toggle open' : 'capture-more-toggle'}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        {moreOpen
          ? 'Less'
          : hasOptionalActive
            ? 'Details'
            : 'Time, place, job…'}
      </button>

      {moreOpen && (
        <div className="capture-more-body">
          {!showTimeField && !taskTime.trim() ? (
            <button
              type="button"
              className="reveal-reminder-link"
              onClick={() => setShowTimeField(true)}
            >
              + Time estimate
            </button>
          ) : (
            <div className="capture-row">
              <input
                id="capture-task-time"
                type="text"
                inputMode="text"
                value={taskTime}
                onChange={(e) => setTaskTime(e.target.value)}
                placeholder="e.g. 25m or 1.5h"
                aria-label="Time estimate"
              />

              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setTaskTime('');
                  setShowTimeField(false);
                }}
              >
                Clear
              </button>
            </div>
          )}

{matchedSavedPlace && !captureLocation.trim() ? (
            <button type="button" className="estimate-suggestion-chip" onClick={() => {
              setCaptureLocation(matchedSavedPlace.name);
              setManualLocationToggle(true);
              setCaptureLocationCoords(null);
            }}>Use saved place: {matchedSavedPlace.name}</button>
          ) : null}
          {!matchedSavedPlace && !captureLocation.trim() && thought?.locationHint?.trim() && userId ? (
            <button type="button" className="btn-text" onClick={() => {
              const candidate = thought.locationHint?.trim() ?? '';
              setCaptureLocation(candidate);
              setManualLocationToggle(true);
              setCaptureLocationCoords(null);
              setSavePlaceName(candidate);
              setSavePlaceKeywords('');
              setSavePlaceNote('');
              setSavePlaceMessage(null);
              setSavePlaceOpen(true);
            }}>Save as a place?</button>
          ) : null}

                    {!manualLocationToggle && !captureLocation.trim() ? (
            <button
              type="button"
              className="reveal-reminder-link"
              onClick={() => setManualLocationToggle(true)}
            >
              + Place
            </button>
          ) : (
            <>
              <LocationAutocomplete
                value={captureLocation}
                placeholder="Where?"
                onChange={setCaptureLocation}
                onPlaceSelected={(result) => {
                  setCaptureLocation(result.formattedAddress);
                  setCaptureLocationCoords({
                    lat: result.lat,
                    lng: result.lng,
                  });
                }}
              />

              {captureLocationMemorySuggestion &&
                !captureLocation.trim() && (
                  <button
                    type="button"
                    className="estimate-suggestion-chip"
                    onClick={() => {
                      const mem = captureLocationMemorySuggestion;
                      setCaptureLocation(mem.locationText);

                      if (mem.lat != null && mem.lng != null) {
                        setCaptureLocationCoords({
                          lat: mem.lat,
                          lng: mem.lng,
                        });
                      }
                    }}
                  >
                    <MapPinIcon size={13} />
                    <span>{captureLocationMemorySuggestion.locationText}</span>
                  </button>
                )}

              {captureLocationSuggestion &&
                !captureLocationMemorySuggestion &&
                !captureLocation.trim() && (
                  <button
                    type="button"
                    className="estimate-suggestion-chip"
                    onClick={() => {
                      setCaptureLocation(
                        captureLocationSuggestion.location.text
                      );
                      setCaptureLocationCoords({
                        lat: captureLocationSuggestion.location.lat,
                        lng: captureLocationSuggestion.location.lng,
                      });
                    }}
                  >
                    <MapPinIcon size={13} />
                    <span>{captureLocationSuggestion.location.text}</span>
                  </button>
                )}

              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setCaptureLocation('');
                  setCaptureLocationCoords(null);
                  setManualLocationToggle(false);
                }}
              >
                Clear place
              </button>

              {matchedSavedPlace && !captureLocation.trim().toLocaleLowerCase().includes(matchedSavedPlace.name.toLocaleLowerCase()) ? (
                <button type="button" className="estimate-suggestion-chip" onClick={() => {
                  setCaptureLocation(matchedSavedPlace.name);
                  setCaptureLocationCoords(null);
                }}>
                  Use saved place: {matchedSavedPlace.name}
                </button>
              ) : null}

              {userId && captureLocation.trim() ? (
                <div className="saved-place-capture">
                  {!savePlaceOpen ? (
                    <button type="button" className="btn-text" onClick={() => {
                      setSavePlaceName(captureLocation.trim());
                      setSavePlaceKeywords('');
                      setSavePlaceNote('');
                      setSavePlaceMessage(null);
                      setSavePlaceOpen(true);
                    }}>Save as a place?</button>
                  ) : (
                    <div role="group" aria-label="Save as a place">
                      <p className="settings-help">Save as a place?</p>
                      <label className="settings-label" htmlFor="capture-saved-place-name">Name</label>
                      <input id="capture-saved-place-name" value={savePlaceName} onChange={(e) => setSavePlaceName(e.target.value)} required />
                      <label className="settings-label" htmlFor="capture-saved-place-keywords">Keywords (optional)</label>
                      <input id="capture-saved-place-keywords" value={savePlaceKeywords} onChange={(e) => setSavePlaceKeywords(e.target.value)} placeholder="Comma-separated" />
                      <label className="settings-label" htmlFor="capture-saved-place-note">Note (optional)</label>
                      <input id="capture-saved-place-note" value={savePlaceNote} onChange={(e) => setSavePlaceNote(e.target.value)} />
                      <button type="button" disabled={savePlaceBusy} onClick={() => void confirmSavePlace()}>{savePlaceBusy ? 'Saving…' : 'Save place'}</button>
                      <button type="button" className="btn-text" disabled={savePlaceBusy} onClick={() => { setSavePlaceOpen(false); setSavePlaceMessage(null); }}>Not now</button>
                    </div>
                  )}
                  {savePlaceMessage ? <p role="status" className="settings-help">{savePlaceMessage}</p> : null}
                </div>
              ) : null}
            </>
          )}

          {!showJobField && !captureJobId ? (
            <button
              type="button"
              className="reveal-reminder-link"
              onClick={() => setShowJobField(true)}
            >
              + Job
            </button>
          ) : captureJobId ? (
            <div
              className="capture-row"
              style={{ alignItems: 'center', gap: 8 }}
            >
              <span
                className="settings-help"
                style={{ margin: 0 }}
              >
                {chosenJob?.name ?? 'Job'}
              </span>

              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setCaptureJobId(null);
                  setShowJobField(false);
                }}
              >
                Clear
              </button>
            </div>
          ) : (
            <div className="job-picker">
              {jobs.map((j) => (
                <button
                  type="button"
                  key={j.id}
                  className="move-day-option"
                  onClick={() => {
                    setCaptureJobId(j.id);
                    setShowJobField(false);
                  }}
                >
                  {j.name}
                </button>
              ))}

              <button
                type="button"
                className="btn-text"
                onClick={() => setShowJobField(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {!showReminderField && !captureSurfaceDate ? (
            <button
              type="button"
              className="reveal-reminder-link"
              onClick={() => setShowReminderField(true)}
            >
              + Day
            </button>
          ) : (
            <div className="capture-row">
              <input
                type="date"
                value={captureSurfaceDate}
                onChange={(e) => setCaptureSurfaceDate(e.target.value)}
                aria-label="Surface date"
              />

              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setCaptureSurfaceDate('');
                  setShowReminderField(false);
                }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  </div>
</div>

);
}