'use client';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

/**

* Capture — pen to paper.
* Primary path: type (or speak) → Dock.
* Speech goes through processCaptureSpeech before filling the line.
* List phrases map onto tasks + subtasks (taskListBridge), not collections tables.
  */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { HoldToConfirm, RollingLabel, SentState, ShimmerText, StateSwap, useDissolveGhost, useErrorShake } from '@/lib/ui/motion';
import { supabase } from '@/lib/supabaseClient';
import type {
EstimateSuggestion,
LocationSuggestion,
JobSuggestion,
LocationMemorySuggestion,
} from '@/lib/taskIntelligence';
import type { CaptureContextDecision } from '@/lib/thinking/types';
import { minsToInput, parseMins, localDateStr } from '@/lib/timeFormat';
import type { Job } from '@/lib/jobTypes';
import { parseThought, type ThoughtParts } from '@/lib/unifiedInput/parse';
import {
resolveJobAndLocation,
type EntityRelationshipMemory,
type JobLocationResolution,
type JobLocationCandidate,
} from '@/lib/unifiedInput/resolve';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import MicButton from '@/components/MicButton';
import { useCaptureSpeech } from '@/hooks/useCaptureSpeech';
import {
detectCaptureCollection,
type CaptureProposal,
} from '@/lib/speech';
import type { CollectionIntent } from '@/lib/collections';
import { collapseWhitespace, normalizeKey } from '@/lib/collections/normalize';
import type { TranscriptionEvidence } from '@/lib/speech/transcriptionEvidence';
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
type EngineRequest,
} from '@/lib/engine';
import { runCaptureDock, loadPriorForDock } from '@/lib/engine/captureDock';
import type { UniversalContextSnapshot } from '@/lib/cpu/context/contract';
import { MapPinIcon } from '@/components/icons';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { signalHelpActivity } from '@/lib/help/activity';
import { emitWalkthroughAction } from '@/lib/help/walkthrough';
import { shouldShowEstimateHint, markEstimateHintSeen } from '@/lib/uxFlags';
import { canUseEnrichedItemSplit, extractCaptureEstimate, stripCaptureReminderLead } from '@/lib/capture/captureSemantics';
import { extractEncounterConditionText } from '@/lib/speech/semantic/conditions';
import { findSavedPlaceMatch, validateSavedPlaceDraft, type SavedPlace } from '@/lib/capture/savedPlaces';
import { saveCaptureDraft } from '@/lib/offline/captureDraft';
import { requestCaptureEnrichment, requestCaptureProposalEnrichment } from '@/lib/enrichment/client';
import type { CaptureProposalEnrichment } from '@/lib/enrichment/captureProposalSchema';
import { enrichCaptureInterpretation } from '@/lib/capture/enrich';
import { shouldBoost } from '@/lib/enrichment/shouldBoost';
import {
  captureGeminiSuggestions,
  captureProposalToReviewed,
  decideCaptureGeminiSuggestion,
  reviewedProposalsToCaptureInterpretation,
  type CaptureProposalItem,
} from '@/lib/capture/proposal';
import { interpretCapture } from '@/lib/capture/interpret';
import { reconcileCaptureReview } from '@/lib/capture/reconcileReview';
import { ensureCaptureKept } from '@/lib/capture/draftFallback';
import { loadCapturePeople, peopleLexicon, type CapturePerson } from '@/lib/capture/people';
import { jobAliasCandidate, learnNameAlias } from '@/lib/capture/learnedAliases';
import {
  learnTimePhrase,
  loadLearnedTimePhrases,
  saveLearnedTimePhrases,
  type LearnedTimePhrase,
} from '@/lib/capture/learnedTimePhrases';
import { normalizeClock, type CaptureSchedule } from '@/lib/capture/looseTime';
import { buildCaptureSpeechContext } from '@/lib/capture/speechContext';
import { applyCaptureSpeechCorrections, cleanCaptureTranscript, learnCaptureSpeechCorrection } from '@/lib/capture/cleanTranscript';
import { buildCaptureSpeechCorrectionMap, promoteAcceptedCaptureCorrections, type CaptureSpeechCorrectionEntry } from '@/lib/capture/speechDictionary';
import { loadSpeechLanguageModel, saveSpeechLanguageModel } from '@/lib/speech/speechModelStore';
import { learnAcceptedTokenCorrections } from '@/lib/speech/learning';
import { syncSpeechLearnedRules } from '@/lib/speech/learnedRuleSync';
import { requestConfirm } from '@/lib/ui/confirm';
import { commitCaptureProposals, type CaptureCommitOverrides, type CaptureMeetingCreate, type CaptureTripStopCreate, type CaptureWaitCreate } from '@/lib/capture/commit';
import { commitmentKindLabel } from '@/lib/commitments/project';
import type { CommitmentKind } from '@/lib/meetingTypes';
import { applyListAppendAttachment, listAppendCandidates } from '@/lib/capture/listAppend';
import { jobCodesFromName, resolveCaptureProposals, type CaptureGraphTask } from '@/lib/capture/resolve';
import type { EnrichedMeaning } from '@/lib/enrichment/types';
import { mergeEnrichmentProposal } from '@/lib/enrichment/mergeProposal';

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
  proposals: CaptureProposalItem[];
  /** Provenance of the transcript behind this review; kept through commit. */
  transcription?: TranscriptionEvidence | null;
  completed?: boolean;
};

function plainCaptureError(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message.trim() : typeof error === 'string' ? error.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|relation |column |syntax error|invalid input|schema|database|request failed|fetch failed|econn|\{|\}|<html|\b[45]\d\d\b/i.test(text)) return fallback;
  return text;
}

function captureTimeRoleLabel(role: string | null | undefined): string {
  const labels: Record<string, string> = {
    act: 'Action',
    deadline: 'Deadline',
    fixed: 'Fixed time',
    surface: 'Planned day',
    event: 'On the day',
    reminder: 'Reminder',
    unknown: 'No fixed time',
  };
  return role ? (labels[role] || 'Timing set') : 'No fixed time';
}

const NZ_TIME_ZONE = 'Pacific/Auckland';
const CAPTURE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CAPTURE_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Today's calendar date in New Zealand, as YYYY-MM-DD. */
function nzTodayIso(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: NZ_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    const iso = `${get('year')}-${get('month')}-${get('day')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  } catch {
    // Fall through to the device's local date.
  }
  return localDateStr(now);
}

function isoDateParts(value: string): { y: number; m: number; d: number } | null {
  const match = value.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return null;
  return { y, m, d };
}

/** Human day text: "Today", "Tomorrow", or "Thu 31 Dec". */
function formatCaptureDay(
  value: string | null | undefined,
  options: { relative?: boolean } = { relative: true },
): string | null {
  if (!value) return null;
  const parts = isoDateParts(value);
  if (!parts) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return formatCaptureDay(localDateStr(date), options);
  }
  if (options.relative !== false) {
    const today = isoDateParts(nzTodayIso());
    const diff = today
      ? Math.round((Date.UTC(parts.y, parts.m - 1, parts.d) - Date.UTC(today.y, today.m - 1, today.d)) / 86400000)
      : null;
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
  }
  const date = new Date(Date.UTC(parts.y, parts.m - 1, parts.d));
  return `${CAPTURE_WEEKDAYS[date.getUTCDay()]} ${parts.d} ${CAPTURE_MONTHS[parts.m - 1]}`;
}

/** A clock time a person reads at a glance: "10:00 am", "2:30 pm". */
function fmtClockWords(raw: string): string {
  const value = String(raw).trim().toLowerCase();
  if (!value) return '';
  const match = value.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return String(raw).trim();
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return String(raw).trim();
  const meridiem = match[3];
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  const suffix = hour >= 12 ? 'pm' : 'am';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** A duration in words, never an opaque shorthand: "8 min", "1 hr 30 min". */
function fmtMinsWords(mins: number): string {
  const rounded = Math.max(0, Math.round(mins));
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

function proposalPlaceCandidate(proposal: Pick<CaptureProposal, 'summary' | 'entityLinks'>): string | null {
  return proposal.entityLinks?.find((link) => link.kind === 'place')?.label ?? null;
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
  signalHelpActivity('capture');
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

function buildListReviewProposal(
  intent: Extract<CollectionIntent, { type: 'create_collection' }>,
  rawText: string,
  todayIso?: string,
): CaptureProposalItem {
  let title = (intent.title || 'List').trim() || 'List';
  const items = intent.items.map((item) => item.content.trim()).filter(Boolean);
  const jobId = intent.contextType === 'job' && intent.contextId ? intent.contextId : null;
  const unresolvedHint = !jobId && intent.contextHint ? collapseWhitespace(intent.contextHint) : null;
  if (unresolvedHint && !normalizeKey(title).includes(normalizeKey(unresolvedHint))) {
    title = `${title} — ${unresolvedHint}`;
  }
  return {
    proposalId: `list-${createBatchTaskId()}`,
    operation: 'create',
    summary: title,
    sourceText: rawText,
    info: null,
    surfaceDate: todayIso || localDateStr(new Date()),
    dueDate: null,
    intendedTime: null,
    timeRole: 'unknown',
    bookingAsAct: false,
    estimateMins: 0,
    jobId,
    locationText: unresolvedHint,
    listItems: items,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: 1,
    reason: 'list_create',
    idempotencyTaskId: createBatchTaskId(),
    legacyFields: { kind: 'list', actionConfidence: 'high' },
  };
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
    if (parsed.ownerUserId !== userId || parsed.rawText !== rawText || !Array.isArray(parsed.proposals)) return null;
    // C3 stores canonical items. Adapt v1 rows written by the pre-C3 batch
    // model so an in-progress review keeps its idempotency IDs and outcomes.
    const canonical = parsed.proposals.every((proposal) =>
      proposal && ['create', 'update', 'link'].includes(proposal.operation)
    )
      ? parsed.proposals
      : reviewedProposalsToCaptureInterpretation(
          rawText,
          parsed.proposals as never,
        ).proposals;
    return { ...parsed, transcription: parsed.transcription ?? null, proposals: canonical };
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
  /** Keep the visible words on this device; local storage may refuse. */
  persistDraft?: (next: string) => void;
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
    persistDraft,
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
    // Parent state publishes at an interaction boundary, but the words are kept
    // on this device on every keystroke so a closed tab cannot lose them.
    persistDraft?.(next);
    draftRef.current = next;
    setDraft(next);
    if (speechStatusActive) clearSpeechStatus();
    if (collectionFeedbackActive) clearCollectionFeedback();
  }

  const dissolveGhost = useDissolveGhost(draft);

  return (
    <div className="capture-dissolve-wrap">
      <textarea
        id="capture-task-text"
        data-walkthrough="capture-input"
        rows={3}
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
          // Plain Enter adds a line; the modifier shortcut submits the dump.
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder="Dump the whole day — calls, jobs, places, timings, loose ends…"
        autoComplete="off"
        autoFocus
        aria-label="Capture your thoughts"
        aria-invalid={!!error}
        aria-describedby={error ? 'capture-error' : undefined}
      />
      {dissolveGhost ? (
        <span key={dissolveGhost.id} className="motion-dissolve-ghost capture-dissolve-ghost" aria-hidden="true">
          {dissolveGhost.text}
        </span>
      ) : null}
    </div>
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
captureOrigin?: { x: number; y: number } | null;
userId?: string | null;
listOps?: TaskListOps | null;
listTasks?: ListTaskCandidate[];
/** The single persistence writer used by the Capture proposal executor. */
addTaskWithOverrides: (o: CaptureCommitOverrides) => void | Promise<string | null>;
  /** Meeting proposals save through the same meeting API as the Meetings page. */
  createMeeting?: (meeting: CaptureMeetingCreate) => Promise<string | null>;
  /** Waiting proposals save through the same waiting_items API as Waiting. */
  createWait?: (wait: CaptureWaitCreate) => Promise<string | null>;
  /** Trip stops save through the existing itinerary activities writer. */
  createTripStop?: (stop: CaptureTripStopCreate) => Promise<string | null>;
  /** A correction updates a saved meeting instead of making a copy. */
  updateMeeting?: (meeting: CaptureMeetingCreate & { meetingId: string }) => Promise<string | null>;
/** Whether this surface's writer can update an already-resolved task. */
supportsCaptureUpdates?: boolean;
graphTasks?: CaptureGraphTask[];
graphCurrentJobId?: string | null;
/** Remaining capacity today (mins) for engine planning. */
remainingMinsToday?: number | null;
/** Timed meetings / calendar for ANSWER feasibility and correction matching. */
dockMeetings?: Array<{ id: string; text: string; startAt?: string | null; durationMins?: number | null; jobId?: string | null; locationText?: string | null; status?: string | null }>;
/** Route travel minutes for capacity reasoning. */
travelMins?: number | null;
/** Optional on-site visit duration for feasibility questions. */
visitDurationMins?: number | null;
/** Shared bounded workspace snapshot from the originating surface. */
contextSnapshot?: UniversalContextSnapshot;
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
captureOrigin = null,
userId = null,
listOps = null,
listTasks = [],
  addTaskWithOverrides,
  createMeeting,
  createWait,
  createTripStop,
  updateMeeting,

supportsCaptureUpdates = false,
graphTasks = [],
graphCurrentJobId = null,
remainingMinsToday = null,
dockMeetings = [],
travelMins = null,
visitDurationMins = null,
contextSnapshot,
} = props;
const errorShake = useErrorShake(error);

// The input owns its keystroke state; this ref is the synchronous source of
// truth for Dock/Enter while parent state receives only committed drafts.
const draftTextRef = useRef(taskText);
const speechBaseTextRef = useRef('');
// Preserve the exact settled ASR text until the user's first edit so correction
// learning does not depend on unrelated draft state or render timing.
const pendingSpeechCorrectionSourceRef = useRef('');
const speechCorrectionsRef = useRef<Record<string, string>>({});
const pendingAutoReviewRef = useRef<string | null>(null);
const [settledSpeechRevision, setSettledSpeechRevision] = useState(0);
const [durableSpeechDictionary, setDurableSpeechDictionary] = useState<CaptureSpeechCorrectionEntry[]>([]);
const [transcriptNeedsInterpretation, setTranscriptNeedsInterpretation] = useState(false);
const speechOriginRef = useRef(false);
// Provenance for the transcript that seeded this draft. It is passed into
// interpretCapture so the semantic envelope keeps the transport evidence.
const speechEvidenceRef = useRef<TranscriptionEvidence | null>(null);
const [speechUiState, setSpeechUiState] = useState<'idle' | 'listening' | 'processing' | 'error' | 'denied' | 'unsupported'>('idle');
const [speechMode, setSpeechMode] = useState<'live' | 'after-stop'>('live');
const draftControllerRef = useRef<CaptureDraftController | null>(null);
const enrichmentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
const enrichmentRef = useRef<{ raw: string; proposal: EnrichedMeaning } | null>(null);
const enrichmentRequestRef = useRef<{ raw: string; promise: Promise<EnrichedMeaning | null> } | null>(null);
const proposalEnrichmentRef = useRef<{ raw: string; suggestions: CaptureProposalEnrichment } | null>(null);
const proposalEnrichmentRequestRef = useRef<{ raw: string; promise: Promise<CaptureProposalEnrichment | null> } | null>(null);
useEffect(() => () => {
  if (enrichmentTimerRef.current) clearTimeout(enrichmentTimerRef.current);
}, []);

// The guided walkthrough can advance when Capture opens.
useEffect(() => {
  emitWalkthroughAction('capture-open');
}, []);

function flushDraftText() {
  draftControllerRef.current?.flush();
  setTaskText(draftTextRef.current);
}

function clearDraftText() {
  draftTextRef.current = '';
  draftControllerRef.current?.clear();
  setDraftHasText(false);
  setTaskText('');
}

const [showJobField, setShowJobField] = useState(false);
const [showTimeField, setShowTimeField] = useState(false);
const [moreOpen, setMoreOpen] = useState(false);
const [estimateHintVisible, setEstimateHintVisible] = useState(false);
const [collectionFeedback, setCollectionFeedback] = useState<string | null>(null);
const [draftHasText, setDraftHasText] = useState(() => taskText.trim().length > 0);
useEffect(() => {
  setDraftHasText(draftTextRef.current.trim().length > 0 || taskText.trim().length > 0);
}, [taskText]);
const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
// People the workspace already holds: job clients, meeting participants and
// team members. Empty until a real source supplies them.
const [capturePeople, setCapturePeople] = useState<CapturePerson[]>([]);
// The person's own work hours, for loose time phrases such as "first thing".
const [captureSchedule, setCaptureSchedule] = useState<CaptureSchedule | null>(null);
// Time phrases he already corrected in review.
const [learnedTimePhrases, setLearnedTimePhrases] = useState<LearnedTimePhrase[]>(
  () => loadLearnedTimePhrases(userId ?? 'anon')
);
const captureGraphContext = useMemo(() => ({
  tasks: graphTasks,
  jobs: jobs.map((job) => ({
    id: job.id,
    name: job.name,
    client: job.client ?? null,
    codes: jobCodesFromName(job.name),
    aliases: entityMemory.aliases.filter((alias) => alias.entityId === job.id && alias.entityType === 'job').map((alias) => alias.alias),
  })),
  places: savedPlaces.map((place) => ({ id: place.id, name: place.name, keywords: place.keywords ?? [] })),
  meetings: dockMeetings.map((meeting) => ({
    id: meeting.id,
    text: meeting.text,
    startAt: meeting.startAt ?? null,
    durationMins: meeting.durationMins ?? null,
    jobId: meeting.jobId ?? null,
    locationText: meeting.locationText ?? null,
    status: meeting.status ?? null,
  })),
  people: capturePeople.map((person) => ({ id: person.id, name: person.name, aliases: person.aliases ?? [] })),
  currentJobId: graphCurrentJobId ?? captureJobId,
}), [graphTasks, jobs, savedPlaces, dockMeetings, capturePeople, graphCurrentJobId, captureJobId, entityMemory.aliases]);
const captureSpeechLexicon = useMemo(() => [
  ...captureGraphContext.jobs.flatMap((job) => [job.name, ...(job.aliases ?? []), ...(job.client ? [job.client] : [])]),
  ...captureGraphContext.places.flatMap((place) => [place.name, ...(place.keywords ?? [])]),
  ...peopleLexicon(capturePeople),
], [captureGraphContext, capturePeople]);
useEffect(() => {
  let cancelled = false;
  setLearnedTimePhrases(loadLearnedTimePhrases(userId ?? 'anon'));
  if (!userId) {
    setCapturePeople([]);
    setCaptureSchedule(null);
    return () => { cancelled = true; };
  }
  void (async () => {
    try {
      const { data } = await supabase
        .from('user_settings')
        .select('work_start,work_end')
        .eq('user_id', userId)
        .maybeSingle();
      if (!cancelled && data) {
        const settings = data as { work_start?: string | null; work_end?: string | null };
        setCaptureSchedule({
          workStart: settings.work_start ?? null,
          workEnd: settings.work_end ?? null,
        });
      }
    } catch {
      // No work hours: a loose phrase stays a period, never a guessed clock.
    }
  })();
  return () => { cancelled = true; };
}, [userId]);
// A stable key keeps the people load from re-running on every render when the
// parent passes a new jobs array with the same content.
const capturePeopleSourceKey = useMemo(
  () => captureGraphContext.jobs.map((job) => `${job.id}:${job.name}:${job.client ?? ''}`).join('|'),
  [captureGraphContext.jobs],
);
useEffect(() => {
  let cancelled = false;
  if (!userId) {
    setCapturePeople([]);
    return () => { cancelled = true; };
  }
  void loadCapturePeople({ userId, jobs: captureGraphContext.jobs }).then((people) => {
    if (cancelled) return;
    setCapturePeople((current) =>
      JSON.stringify(current) === JSON.stringify(people) ? current : people,
    );
  });
  return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [userId, capturePeopleSourceKey]);
const [savePlaceName, setSavePlaceName] = useState('');
const [savePlaceKeywords, setSavePlaceKeywords] = useState('');
const [savePlaceNote, setSavePlaceNote] = useState('');
const [savePlaceOpen, setSavePlaceOpen] = useState(false);
const [savePlaceBusy, setSavePlaceBusy] = useState(false);
const [savePlaceMessage, setSavePlaceMessage] = useState<string | null>(null);
const [pendingCaptureBatch, setPendingCaptureBatch] = useState<PendingCaptureBatch | null>(
  () => loadPendingCaptureBatch(userId, taskText)
);
const [splitDrafts, setSplitDrafts] = useState<Record<string, string>>({});
const [commitConfirmation, setCommitConfirmation] = useState<string | null>(null);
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
const [isClosing, setIsClosing] = useState(false);
const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
const requestClose = () => {
  if (isClosing) return;
  setIsClosing(true);
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  closeTimerRef.current = setTimeout(onClose, reducedMotion ? 0 : 180);
};
useEffect(() => () => { if (closeTimerRef.current) clearTimeout(closeTimerRef.current); }, []);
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
const { clearSpeechStatus } =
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

// Load account-confirmed speech corrections alongside jobs and saved places.
useEffect(() => {
  let cancelled = false;
  if (!userId) { setDurableSpeechDictionary([]); return () => { cancelled = true; }; }
  // Make device-local learning readable by server capture on this session.
  void syncSpeechLearnedRules(loadSpeechLanguageModel(userId));
  void (async () => {
    try {
      const { data, error: loadError } = await supabase.from('capture_speech_dictionary')
        .select('source_token,target_token')
        .eq('user_id', userId);
      if (!cancelled && !loadError) {
        setDurableSpeechDictionary((data ?? []) as CaptureSpeechCorrectionEntry[]);
      }
    } catch {
      // An unapplied dictionary migration must not block ordinary Capture.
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
    setSavePlaceMessage(plainCaptureError(error, 'Enter a place name.'));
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
  setSavePlaceMessage('Saved. This place is ready to reuse.');
}

function buildSpeechContext() {
  // Use only workspace data. People stay empty until a real people source exists.
  return buildCaptureSpeechContext({
    jobs: captureGraphContext.jobs,
    places: savedPlaces,
    tasks: graphTasks,
    meetings: dockMeetings,
    people: capturePeople,
    focusJobId: captureJobId,
  });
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
  if (!activeListExists || !signals.listActionAmbiguous || !shouldBoost({ raw: normalized }, signals)) return Promise.resolve(null);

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

function startCaptureProposalEnrichment(raw: string): Promise<CaptureProposalEnrichment | null> {
  const normalized = raw.trim();
  if (!normalized || normalized.length > 900) return Promise.resolve(null);
  if (proposalEnrichmentRequestRef.current?.raw === normalized) return proposalEnrichmentRequestRef.current.promise;

  // Compile and ground first. The model only receives the existing proposal set;
  // it cannot become a source of actions or a gate to opening review.
  const deterministic = interpretCapture({
    text: normalized,
    source: speechOriginRef.current ? 'speech_transcript' : 'text',
    todayIso: captureSurfaceDate || undefined,
    lexicon: captureSpeechLexicon,
    languageModel: loadSpeechLanguageModel(userId ?? 'anon'),
    acceptedCorrections: durableSpeechDictionary,
    understandingContext: buildSpeechContext(),
    userId: userId ?? 'anon',
    collectionContext: buildCollectionContext(),
    transcription: speechOriginRef.current ? speechEvidenceRef.current : null,
  });
  const grounded = resolveCaptureProposals({
    rawText: normalized,
    proposals: deterministic.proposals,
    context: captureGraphContext,
  });
  if (grounded.length === 0) return Promise.resolve(null);

  const promise = requestCaptureProposalEnrichment({
    rawText: normalized,
    proposals: grounded.map((proposal) => ({
      proposalId: proposal.proposalId,
      summary: proposal.summary,
      sourceText: proposal.sourceText,
      jobId: proposal.jobId ?? null,
      existingTaskId: proposal.existingTaskId ?? null,
      blocked: proposal.blocked ?? false,
    })),
    graph: {
      jobs: captureGraphContext.jobs,
      tasks: captureGraphContext.tasks.map((task) => ({ id: task.id, text: task.text, status: task.status })),
      places: captureGraphContext.places,
    },
  }).then((suggestions) => {
    if (suggestions && draftTextRef.current.trim() === normalized) {
      proposalEnrichmentRef.current = { raw: normalized, suggestions };
      const originalById = new Map(grounded.map((proposal) => [proposal.proposalId, proposal]));
      // If the advisory finishes after Review opens, merge only fields the
      // user has not changed since the deterministic review was staged.
      setPendingCaptureBatch((current) => {
        if (!current || current.rawText !== normalized) return current;
        const currentInterpretation = {
          rawText: current.rawText,
          outcome: current.proposals.length > 1 ? 'multiple' as const : current.proposals.length ? 'single' as const : 'none' as const,
          proposals: current.proposals,
        };
        const enriched = enrichCaptureInterpretation({
          interpretation: currentInterpretation,
          graph: captureGraphContext,
          rawText: normalized,
          suggestions,
        });
        return {
          ...current,
          proposals: enriched.proposals.map((proposal) => {
            const previous = current.proposals.find((item) => item.proposalId === proposal.proposalId);
            const original = originalById.get(proposal.proposalId);
            if (!previous) return proposal;
            return {
              ...proposal,
              summary: original && previous.summary !== original.summary ? previous.summary : proposal.summary,
              estimateMins: original && previous.estimateMins !== original.estimateMins ? previous.estimateMins : proposal.estimateMins,
              locationText: original && previous.locationText !== original.locationText ? previous.locationText : proposal.locationText,
              jobId: previous.jobId ?? proposal.jobId,
              existingTaskId: previous.existingTaskId ?? proposal.existingTaskId,
              selected: previous.selected,
              status: previous.status,
              idempotencyTaskId: previous.idempotencyTaskId,
              createdTaskId: previous.createdTaskId,
              error: previous.error,
            };
          }),
        };
      });
    }
    return suggestions;
  });
  proposalEnrichmentRequestRef.current = { raw: normalized, promise };
  return promise;
}

function prefetchCaptureEnrichment(raw: string) {
  if (enrichmentTimerRef.current) clearTimeout(enrichmentTimerRef.current);
  enrichmentRef.current = null;
  enrichmentRequestRef.current = null;
  proposalEnrichmentRef.current = null;
  proposalEnrichmentRequestRef.current = null;
  const normalized = raw.trim();
  if (!normalized || normalized.length > 900) return;
  enrichmentTimerRef.current = setTimeout(() => {
    enrichmentTimerRef.current = null;
    void startCaptureEnrichment(normalized);
    void startCaptureProposalEnrichment(normalized);
  }, 220);
}

function onSpeechStart() {
  speechEvidenceRef.current = null;
  speechBaseTextRef.current = draftTextRef.current.trim();
  pendingSpeechCorrectionSourceRef.current = '';
  pendingAutoReviewRef.current = null;
  setTranscriptNeedsInterpretation(false);
  setSpeechUiState('listening');
  speechOriginRef.current = true;
  clearSpeechStatus();
}

function onSpeechStateChange(state: 'idle' | 'listening' | 'processing' | 'error' | 'denied' | 'unsupported') {
  setSpeechUiState(state);
  if (state === 'denied' || state === 'unsupported' ||
    (state === 'error' && draftTextRef.current === speechBaseTextRef.current)) {
    speechOriginRef.current = false;
  }
}

function onSpeechTranscript(partial: string) {
  const merged = [speechBaseTextRef.current, partial.trim()].filter(Boolean).join(' ');
  draftTextRef.current = merged;
  setTaskText(merged);
  setPendingCaptureBatch(null);
  setTranscriptNeedsInterpretation(false);
  setCommitConfirmation(null);
}

function onSpeechResult(spoken: string, evidence?: TranscriptionEvidence) {
  speechEvidenceRef.current = evidence ?? null;
  const cleaned = applyCaptureSpeechCorrections(
    cleanCaptureTranscript(spoken, captureSpeechLexicon),
    { ...buildCaptureSpeechCorrectionMap(durableSpeechDictionary, captureSpeechLexicon), ...speechCorrectionsRef.current },
  );
  const merged = [speechBaseTextRef.current, cleaned].filter(Boolean).join(' ');
  pendingSpeechCorrectionSourceRef.current = merged;
  draftTextRef.current = merged;
  setTaskText(merged);
  setSpeechUiState('idle');
  setPendingCaptureBatch(null);
  setCommitConfirmation(null);
  completedDraftRef.current = null;
  speechOriginRef.current = true;
  setTranscriptNeedsInterpretation(false);
  prefetchCaptureEnrichment(merged);
  // Stop is the hand-off: compile and stage review as soon as text settles.
  // This opens cards only; commit still requires an explicit user action.
  pendingAutoReviewRef.current = merged.trim() ? merged : null;
  setSettledSpeechRevision((revision) => revision + 1);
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

const planDayIso = (captureSurfaceDate || thought?.date || nzTodayIso()).slice(0, 10);
const planDayRelative = formatCaptureDay(planDayIso, { relative: true }) ?? planDayIso;
const planDayAbsolute = formatCaptureDay(planDayIso, { relative: false });
const planDaySecondary = planDayAbsolute && planDayAbsolute !== planDayRelative ? planDayAbsolute : 'Tap to change day';
const planRawTime = String(thought?.time?.label ?? intendedTime ?? '').trim();
const planTimeLabel = planRawTime ? fmtClockWords(planRawTime) : 'No fixed time';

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
  // Creates from a day dump always go through the review cards above.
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
      if (applied.openTaskId) {
        onClose();
      } else {
        // Never leave a cleared draft under a dead Review button.
        setCollectionFeedback(null);
        setCommitConfirmation(applied.message || 'List updated.');
      }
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

async function executeReviewedCaptureBatch(batchOverride?: PendingCaptureBatch) {
  const batch = batchOverride ?? pendingCaptureBatch;
  if (!batch || !addTaskWithOverrides) return;
  const selected = batch.proposals.filter(
    (proposal) =>
      proposal.selected !== false &&
      proposal.status !== 'created' &&
      proposal.status !== 'excluded'
  );
  if (selected.length === 0) {
    setCollectionFeedback('Select at least one action that is ready to create.');
    return;
  }

  const transcription = batch.transcription ?? speechEvidenceRef.current ?? null;
  const committed = await commitCaptureProposals({
    rawText: batch.rawText,
    proposals: batch.proposals,
    transcription,
    write: (overrides) => addTaskWithOverrides(overrides),
    createMeeting,
    updateMeeting,
    createTripStop,
    createWait,
    createList: listOps
      ? async (list) => {
          const created = await listOps.createListTask(list.title, list.items, {
            jobId: list.jobId,
            locationText: list.locationText,
            originalInput: list.originalInput,
            idempotencyTaskId: list.idempotencyTaskId,
          });
          return created?.taskId ?? null;
        }
      : undefined,
    appendSubtask: listOps
      ? async (parentTaskId, text) => {
          const added = await listOps.appendSubtasks(parentTaskId, [text]);
          return typeof added === 'number' ? added > 0 : added !== false;
        }
      : undefined,
    context: {
      surfaceDate: captureSurfaceDate || null,
      jobId: captureJobId,
      locationText: captureLocation.trim() || null,
      supportsUpdates: supportsCaptureUpdates,
      defaultEstimateMins: parseMins(taskTime) ?? 0,
    },
  });
  // Learn from the immutable settled transcript at acceptance as a fallback
  // for input-event timing. This remains in-memory until the user accepts a
  // proposal containing the corrected workspace token.
  const pendingSpeechSource = pendingSpeechCorrectionSourceRef.current;
  if (pendingSpeechSource) {
    const correction = learnCaptureSpeechCorrection(pendingSpeechSource, batch.rawText, captureSpeechLexicon);
    if (correction) speechCorrectionsRef.current[correction.source] = correction.target;
  }
  // Once this review has been committed, no later draft edit belongs to this
  // speech result's one-time correction-learning window.
  pendingSpeechCorrectionSourceRef.current = '';
  // commitCaptureProposals sets selected=false after a successful write.
  // Acceptance is represented by status=created, not the post-commit selection.
  const acceptedEvidence = committed.proposals
    .filter((proposal) => proposal.status === 'created')
    .map((proposal) => ({ summary: proposal.summary, sourceText: proposal.sourceText ?? '' }));
  // Learn the corrections he made on the cards he accepted: a time phrase, a
  // job nickname or a person's name. An unaccepted card teaches nothing.
  if (userId) {
    const acceptedCards = committed.proposals.filter((proposal) => proposal.status === 'created');
    const nextTimes = acceptedCards.reduce<LearnedTimePhrase[]>((entries, proposal) => {
      const rawPhrase = typeof proposal.legacyFields?.temporalRaw === 'string'
        ? proposal.legacyFields.temporalRaw.trim()
        : '';
      const time = normalizeClock(proposal.intendedTime);
      // A clock he typed is not a phrase to learn.
      if (!rawPhrase || !time || /\d/.test(rawPhrase)) return entries;
      return learnTimePhrase(entries, { phrase: rawPhrase, time });
    }, learnedTimePhrases);
    if (JSON.stringify(nextTimes) !== JSON.stringify(learnedTimePhrases)) {
      setLearnedTimePhrases(nextTimes);
      saveLearnedTimePhrases(userId, nextTimes);
    }

    let nextModel = loadSpeechLanguageModel(userId);
    let modelChanged = false;
    for (const proposal of acceptedCards) {
      const job = proposal.jobId ? jobs.find((item) => item.id === proposal.jobId) : null;
      if (!job) continue;
      const alias = jobAliasCandidate({
        sourceText: proposal.sourceText ?? batch.rawText,
        jobName: job.name,
        jobClient: job.client,
      });
      if (!alias) continue;
      nextModel = learnNameAlias(nextModel, { spoken: alias, canonical: job.name, kind: 'job' });
      modelChanged = true;
    }
    if (modelChanged) {
      saveSpeechLanguageModel(nextModel);
      void syncSpeechLearnedRules(nextModel);
    }
  }
  const dictionaryPromotions = promoteAcceptedCaptureCorrections(
    speechCorrectionsRef.current,
    acceptedEvidence,
    captureSpeechLexicon,
  );
  // Accepted review edits are also personal-model evidence. Learn the pair
  // here so it applies to the next typed capture in this session, to speech,
  // and (through the mirror) to server capture. The rule builder still gates
  // it exactly as it gates every other piece of evidence.
  const acceptedTokenCorrections = [
    ...dictionaryPromotions.map((entry) => ({
      source: entry.source_token,
      target: entry.target_token,
    })),
    ...acceptedEvidence.flatMap((proposal) => {
      const change = learnCaptureSpeechCorrection(
        proposal.sourceText || batch.rawText,
        proposal.summary,
        captureSpeechLexicon,
        { requireTypoShape: true },
      );
      return change ? [change] : [];
    }),
  ];
  if (userId && acceptedTokenCorrections.length > 0) {
    const nextModel = learnAcceptedTokenCorrections(
      loadSpeechLanguageModel(userId),
      acceptedTokenCorrections,
    );
    saveSpeechLanguageModel(nextModel);
    void syncSpeechLearnedRules(nextModel);
  }
  if (userId && dictionaryPromotions.length > 0) {
    const rows = dictionaryPromotions.map((entry) => ({
      user_id: userId,
      source_token: entry.source_token,
      target_token: entry.target_token,
    }));
    // Promotion is post-acceptance and non-blocking; it never delays commit or Today refresh.
    // Supabase returns a PromiseLike here, so handle rejection inside an async task
    // rather than chaining Promise.prototype.catch().
    void (async () => {
      try {
        const { error: dictionaryError } = await supabase.from('capture_speech_dictionary')
          .upsert(rows, { onConflict: 'user_id,source_token,target_token', ignoreDuplicates: true });
        if (dictionaryError) {
          console.warn('Dokkit: accepted speech correction could not be saved to the workspace dictionary.');
        }
      } catch {
        console.warn('Dokkit: accepted speech correction could not be saved to the workspace dictionary.');
      }
    })();
  }
  const nextBatch: PendingCaptureBatch = {
    ...batch,
    transcription: committed.transcription,
    proposals: committed.proposals,
    completed: committed.completed,
  };
  savePendingCaptureBatch(userId, nextBatch);

  const createdCount = committed.proposals.filter((p) => p.status === 'created').length;
  const failedCount = committed.results.filter((result) => result.status !== 'created').length;
  if (committed.completed) {
    const periodCounts = committed.proposals.filter((p)=>p.status==='created').reduce<Record<string,number>>((counts,p)=>{const m=(p.intendedTime??'').trim().match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);let period='Unplaced';if(m){let h=Number(m[1]);const mer=m[3]?.toLowerCase();if(mer==='pm'&&h<12)h+=12;if(mer==='am'&&h===12)h=0;period=h<11?'Morning':h<14?'Midday':h<17?'Afternoon':'Evening';}counts[period]=(counts[period]??0)+1;return counts;},{});
    const where=Object.entries(periodCounts).map(([period,count])=>`${period} ${count}`).join(' · ');
    clearSpeechStatus(); completedDraftRef.current=batch.rawText;
    finishCaptureSuccess(batch.rawText,{userId,clearDraftText,setPendingCaptureBatch,setCollectionFeedback,setSavePlaceOpen,setPendingClarification,clearSpeechStatus,onClose:()=>{}});
    setCommitConfirmation(`${createdCount} ${createdCount===1?'item':'items'} added. ${where||'They are in Today’s matching periods.'}`);
    return;
  }

  setPendingCaptureBatch(nextBatch);
  setCollectionFeedback(
    failedCount > 0
      ? `Created ${createdCount}; ${failedCount} need retry. The original capture is preserved.`
      : 'Nothing was created. Review the selected proposals before retrying.'
  );
}
async function tryDock(options: { reviewOnly?: boolean } = {}) {
  if (!engineStateReady || dockBusyRef.current) return;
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
  if (pendingCaptureBatch && pendingCaptureBatch.rawText === draftToDock && !transcriptNeedsInterpretation) {
    if (options.reviewOnly) return;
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
      if (pendingAutoReviewRef.current && engineStateReady) {
        setSettledSpeechRevision((revision) => revision + 1);
      }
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
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const currentText = draftTextRef.current;
    const line = currentText.trim();
    if (!line) return;

    const estimate = extractCaptureEstimate(line);
    const parsedCurrentThought = estimate.text
      ? parseThought(stripCaptureReminderLead(estimate.text), captureSurfaceDate || undefined)
      : null;
    const currentThought = extractEncounterConditionText(line) && parsedCurrentThought
      ? { ...parsedCurrentThought, date: null, time: null }
      : parsedCurrentThought;
    const draftChanged = currentText !== taskText;
    const currentResolution = currentThought
      ? resolveJobAndLocation(currentThought, jobs, entityMemory)
      : locationResolution;
    const currentConfirmedJobId = draftChanged
      ? currentResolution?.state === 'known' ? currentResolution.candidate.jobId : null
      : (confirmedJobId ?? (currentResolution?.state === 'known' ? currentResolution.candidate.jobId : null));
    const effectiveCaptureJobId =
      currentResolution?.state === 'known'
        ? currentResolution.candidate.jobId
        : (currentConfirmedJobId ?? captureJobId);
    const canonicalInterpretation = interpretCapture({
      text: line,
      source: speechOriginRef.current ? 'speech_transcript' : 'text',
      todayIso: captureSurfaceDate || undefined,
      lexicon: captureSpeechLexicon,
      languageModel: loadSpeechLanguageModel(userId ?? 'anon'),
      acceptedCorrections: durableSpeechDictionary,
      understandingContext: buildSpeechContext(),
      userId: userId ?? 'anon',
      collectionContext: buildCollectionContext(),
      schedule: captureSchedule,
      learnedTimePhrases,
      transcription: speechOriginRef.current ? speechEvidenceRef.current : null,
    });
    const resolvedCanonicalProposals = resolveCaptureProposals({ rawText: line, proposals: canonicalInterpretation.proposals, context: captureGraphContext });
    // Use only an already-completed proposal advisory. Never wait for Gemini:
    // deterministic + C4 proposals are reviewable immediately and remain authoritative.
    const proposalSuggestions = proposalEnrichmentRef.current?.raw === line
      ? proposalEnrichmentRef.current.suggestions
      : null;
    const enrichedInterpretation = enrichCaptureInterpretation({
      interpretation: { ...canonicalInterpretation, proposals: resolvedCanonicalProposals },
      graph: captureGraphContext, rawText: line, suggestions: proposalSuggestions,
    });

    // "Add Ryobi drill to Archtech list": when the named target is one of his
    // real tasks or lists, the card is the subtask, attached to that task.
    // With no match, the normal interpretation stays in place.
    const attachedProposals = applyListAppendAttachment({
      text: line,
      proposals: enrichedInterpretation.proposals,
      candidates: listOps ? listAppendCandidates(listTasks, graphTasks) : [],
    });
    const hasListAppendAttachment = attachedProposals !== enrichedInterpretation.proposals;
    const attachedInterpretation = hasListAppendAttachment
      ? { ...enrichedInterpretation, proposals: attachedProposals, outcome: 'single' as const }
      : enrichedInterpretation;

    // List and collection mutations remain outside the task-proposal executor.
    const detected = detectCaptureCollection(line, buildCollectionContext());
    const collectionIntent = detected?.intent ?? detectListIntent(line, listTasks);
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

    const canReview = (proposal: CaptureProposalItem) =>
      !proposal.blocked && proposal.operation !== 'link' && !!proposal.summary.trim();
    const reviewableCount = enrichedInterpretation.proposals.filter(canReview).length;
    const collectionOnlyVerbs = new Set([
      'add', 'put', 'create', 'start', 'make', 'remove', 'delete',
      'mark', 'complete', 'check', 'close', 'reopen', 'update',
    ]);
    const collectionItems = detected?.previewItems ?? [];
    const hasIndependentTaskProposal = attachedInterpretation.proposals.some((proposal) => {
      if (!canReview(proposal)) return false;
      if (proposal.reason === 'context_anchor' || proposal.timeRole === 'event') return true;
      const actionVerb = String(proposal.legacyFields?.actionVerb ?? '').toLocaleLowerCase();
      const summary = proposal.summary.toLocaleLowerCase();
      if (actionVerb && collectionOnlyVerbs.has(actionVerb)) return false;
      if (/\b(?:create|start|make)\b.*\b(?:grocery|shopping|packing|materials|snag|question|idea|observation)?\s*list\b/i.test(summary)) return false;
      if (collectionItems.some((item) => summary.includes(item.toLocaleLowerCase()))) return false;
      return true;
    });

    // Enrichment is advisory: it may supply legacy collection context, but cannot authorize a write.
    // Use only enrichment already completed in the background; never await a network call before review.
    const enrichment = enrichmentRef.current?.raw === line ? enrichmentRef.current.proposal : null;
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
    const safeProposedLocation = proposedLocation &&
      line.toLocaleLowerCase().includes(proposedLocation.toLocaleLowerCase())
      ? proposedLocation
      : null;
    const proposedJob = mergedEnrichment.possibleJobId
      ? jobs.find((job) =>
          job.id === mergedEnrichment.possibleJobId &&
          line.toLocaleLowerCase().includes(job.name.toLocaleLowerCase()))
      : null;
    const enrichedLocationFallback =
      !captureLocation.trim() && !currentThought?.locationHint ? safeProposedLocation : null;
    const enrichedJobFallback = !effectiveCaptureJobId && proposedJob ? proposedJob.id : null;

    const listReviewProposal =
      isListIntent && collectionIntent?.type === 'create_collection' && !hasListAppendAttachment && listOps
        ? buildListReviewProposal(collectionIntent, line, captureSurfaceDate)
        : null;

    if (isListIntent && collectionIntent && !hasIndependentTaskProposal && !hasListAppendAttachment) {
      if (options.reviewOnly) {
        setCollectionFeedback('A list action was detected but has not been applied. Use the explicit list action path to continue.');
        return;
      }
      if (!listOps) {
        setCollectionFeedback('Sign in to use lists.');
        return;
      }
      if (collectionIntent.type === 'create_collection' && listReviewProposal) {
        // A day-dump list is a review card first. Nothing is saved until Add.
        const review: PendingCaptureBatch = {
          ownerUserId: userId,
          rawText: line,
          transcription: speechOriginRef.current ? speechEvidenceRef.current : null,
          proposals: [listReviewProposal],
        };
        savePendingCaptureBatch(userId, review);
        setPendingCaptureBatch(review);
        setTranscriptNeedsInterpretation(false);
        setCollectionFeedback('Review the list and its items, then add the selected ones to Today.');
        return;
      }
      await applyListDock(collectionIntent);
      return;
    }

    // Every capture is kept. The gates mark confidence; they never throw his
    // words away. When nothing is ready, the raw dump becomes one draft card
    // that he can tidy in review.
    const proposalsBeforeReview = listReviewProposal
      ? [...attachedInterpretation.proposals, listReviewProposal]
      : attachedInterpretation.proposals;
    const keptProposals = ensureCaptureKept({
      rawText: line,
      proposals: proposalsBeforeReview,
    });
    const keptInterpretation = keptProposals === proposalsBeforeReview
      ? attachedInterpretation
      : { ...attachedInterpretation, proposals: keptProposals, outcome: 'single' as const };
    const keptReviewableCount = keptProposals.filter(canReview).length;

    // A concrete proposal is enough to enter review. Confidence, unresolved
    // place/job links and a blocked sibling are card-level facts, not reasons
    // to stop the entire dump before it reaches the review workspace.
    if (keptReviewableCount > 0) {
      const reviewedProposals = reconcileCaptureReview({
        proposals: resolveCaptureProposals({
          rawText: line, proposals: keptProposals, context: captureGraphContext,
        }),
        snapshot: contextSnapshot,
        day: captureSurfaceDate,
      }).proposals;
      const reviewedRows = reviewedProposals.map((proposal) => {
        const contextualProposal = {
          ...proposal,
          // An unresolved multi-Job act is an explicit decision, not a
          // missing value. Never reattach the sheet's focused Job to it.
          jobId: proposal.legacyFields?.jobResolutionAmbiguous === true
            ? null
            : proposal.jobId ?? effectiveCaptureJobId ?? enrichedJobFallback ?? null,
          locationText: proposal.locationText ?? (captureLocation.trim() || enrichedLocationFallback || null),
        };
        const selectable = canReview(contextualProposal);
        return {
          ...contextualProposal,
          idempotencyTaskId: proposal.idempotencyTaskId ?? createBatchTaskId(),
          selected: selectable,
          status: selectable ? 'pending' as const : 'excluded' as const,
        };
      });
      const review: PendingCaptureBatch = {
        ownerUserId: userId,
        rawText: line,
        transcription: speechOriginRef.current ? speechEvidenceRef.current : null,
        proposals: reviewedRows,
      };
      savePendingCaptureBatch(userId, review);
      setPendingCaptureBatch(review);
      setTranscriptNeedsInterpretation(false);
      const blockedCount = reviewedRows.filter((proposal) => proposal.blocked).length;
      setCollectionFeedback(
        blockedCount > 0
          ? `Review ${keptReviewableCount} ready ${keptReviewableCount === 1 ? 'action' : 'actions'}; ${blockedCount} uncertain line(s) are kept separate.`
          : 'Review the proposed actions, then add the selected ones to Today.'
      );
      return;
    }

    if (keptInterpretation.proposals.length > 0) {
      setCollectionFeedback(
        canonicalInterpretation.message ||
          keptInterpretation.proposals.find((proposal) => proposal.blocked)?.blockReason ||
          'This capture does not contain a confirmed task proposal. Nothing was created.'
      );
      return;
    }

    // Non-task answers may still receive engine explanation. An engine-generated
    // create/update cannot bypass the canonical proposal writer.
    const dock = runCaptureDock({
      line,
      userId: userId ?? null,
      priorRequest: loadPriorForDock(userId) ?? enginePriorRequest ?? null,
      jobs: jobs.map((job) => ({
        id: job.id,
        name: job.name,
        locationText: job.location_text ?? null,
      })),
      captureJobId: effectiveCaptureJobId,
      captureSurfaceDate,
      remainingMinsToday,
      openTaskCount: listTasks.length,
      inputType: speechOriginRef.current ? 'speech_transcript' : 'text',
      semanticEnvelope: canonicalInterpretation.semanticEnvelope,
      contextSnapshot,
      meetings: dockMeetings,
      travelMins,
      visitDurationMins,
    });
    if (dock.request) setEnginePriorRequest(dock.request);
    if (dock.kind === 'act_create' || dock.kind === 'act_update') {
      setCollectionFeedback('The engine suggested an action, but no canonical capture proposal was available. Nothing was created.');
      return;
    }
    setEngineExplain(dock.message || null);
    setCollectionFeedback(dock.message || 'No task proposal was created.');
  } catch (error) {
    console.error('capture proposal commit', error);
    setCollectionFeedback('Could not complete this capture. Your text is kept; try again.');
  } finally {
    dockBusyRef.current = false;
    setDockBusy(false);
    if (pendingAutoReviewRef.current && engineStateReady) {
      setSettledSpeechRevision((revision) => revision + 1);
    }
  }
}
useEffect(() => {
  const pendingText = pendingAutoReviewRef.current;
  if (!pendingText || !engineStateReady || dockBusyRef.current) return;
  if (draftTextRef.current.trim() !== pendingText.trim()) {
    pendingAutoReviewRef.current = null;
    return;
  }
  pendingAutoReviewRef.current = null;
  void tryDock({ reviewOnly: true });
}, [engineStateReady, settledSpeechRevision]);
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

async function discardPendingCapture(confirmed = false) {
    if (!pendingCaptureBatch) return;
    if (!confirmed && !(await requestConfirm({ message: 'Discard this capture? Nothing will be added.', title: 'Discard capture', confirmLabel: 'Discard', cancelLabel: 'Keep capture' }))) return;
    removePendingCaptureBatch(userId, pendingCaptureBatch.rawText);
    clearDraftText();
    setPendingCaptureBatch(null);
    setCollectionFeedback(null);
    clearSpeechStatus();
    setPendingClarification(null);
    onClose();
  }

  return ( <div className="sheet-overlay day-act-backdrop capture-act-backdrop" data-capture-origin={captureOrigin ? 'board' : 'other'} data-capture-closing={isClosing ? 'true' : undefined} onClick={requestClose}>
<div
className="sheet-panel act-sheet capture-sheet day-act-sheet"
data-capture-origin={captureOrigin ? 'board' : 'other'}
data-capture-closing={isClosing ? 'true' : undefined}
role="dialog"
aria-modal="true"
aria-labelledby="capture-sheet-title"
aria-describedby={error ? 'capture-error' : undefined}
ref={dialogRef}
onClick={(e) => e.stopPropagation()}
> <header className="capture-sheet-header day-act-header ins-day-act-header"><div className="capture-sheet-heading day-act-heading"><span className="capture-sheet-kicker">DUMP · THE WHOLE DAY</span><h2 id="capture-sheet-title" className="capture-sheet-title">Capture the day</h2><p>Nothing is saved until you add the selected proposals.</p></div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <SheetDismiss onDismiss={requestClose} label="Close" />
      </div>
    </header>

    <div className="capture-act-body" data-testid="capture-review-scroll-region">
    {commitConfirmation ? <div className="capture-commit-confirmation" role="status" aria-live="polite"><strong>{commitConfirmation}</strong><p>Today has been refreshed with the accepted work.</p></div> : null}
    <section className="capture-dump-workspace" aria-label="Day dump" aria-busy={dockBusy} data-review-open={pendingCaptureBatch ? "true" : "false"}>
      <div className="capture-dump-workspace__heading"><span className="day-act-kicker">{pendingCaptureBatch ? "SOURCE" : "DUMP"}</span><strong>{pendingCaptureBatch ? "Original day dump" : "Your day, unfiltered"}</strong></div>
    <div className="capture-text-row">
      <CaptureTextInput
        value={taskText}
        setTaskText={setTaskText}
        draftRef={draftTextRef}
        controllerRef={draftControllerRef}
        speechStatusActive={false}
        clearSpeechStatus={clearSpeechStatus}
        collectionFeedbackActive={!!collectionFeedback}
        clearCollectionFeedback={() => setCollectionFeedback(null)}
        error={error}
        onSubmit={tryDock}
        persistDraft={(next) => {
          saveCaptureDraft(userId, next);
        }}
        onDraftChange={(next) => {
          const speechSource = pendingSpeechCorrectionSourceRef.current;
          if (speechSource) {
            const correction = learnCaptureSpeechCorrection(speechSource, next, captureSpeechLexicon);
            if (correction) {
              speechCorrectionsRef.current[correction.source] = correction.target;
              // Close the learning window only after a valid one-token
              // correction is identified; unrelated edits must not consume it.
              pendingSpeechCorrectionSourceRef.current = '';
            }
          }
          // Typed capture learns from the same evidence: one whole-token edit
          // that is close to a known workspace term. Ordinary rewording is not
          // learned, and nothing is persisted until a proposal is accepted.
          const typedSource = pendingCaptureBatch?.rawText;
          if (!speechSource && typedSource && typedSource.trim() !== next.trim()) {
            const correction = learnCaptureSpeechCorrection(
              typedSource, next, captureSpeechLexicon, { requireTypoShape: true },
            );
            if (correction) speechCorrectionsRef.current[correction.source] = correction.target;
          }
          setDraftHasText(next.trim().length > 0);
          if (pendingCaptureBatch || speechOriginRef.current) setTranscriptNeedsInterpretation(true);
          prefetchCaptureEnrichment(next);
          speechOriginRef.current = false;
          completedDraftRef.current = null;
          // Keep previous cards visible but stale until this explicit
          // re-interpret replaces them. The footer cannot commit stale cards.
          setCommitConfirmation(null);
        }}
      />

      <MicButton onResult={onSpeechResult} onStart={onSpeechStart} onTranscript={onSpeechTranscript} onStateChange={onSpeechStateChange} onModeChange={setSpeechMode} />
    </div>
    <div className={`capture-speech-live capture-speech-live--${speechUiState}`} role="status" aria-live="polite" data-testid="capture-speech-state"><span aria-hidden="true">{speechUiState === 'listening' ? '●' : speechUiState === 'processing' ? '···' : speechUiState === 'idle' ? '○' : '!'}</span><span>{speechUiState === 'idle' ? 'Ready — speak naturally or type your day dump. Nothing is added until review.' : speechUiState === 'listening' ? speechMode === 'after-stop' ? 'Recording — full text appears when you stop' : 'Listening — your words appear here as you speak' : speechUiState === 'processing' ? speechMode === 'after-stop' ? 'Transcribing recording — full text will appear here when ready' : 'Settling transcript…' : speechUiState === 'denied' ? 'Microphone access was denied. You can still type your day dump.' : speechUiState === 'unsupported' ? 'Live dictation is unavailable in this browser. You can still type your day dump.' : 'Dictation stopped unexpectedly. Your text is still editable; try again or keep typing.'}</span></div>
    {!taskText.trim() && !pendingCaptureBatch ? <p className="capture-dump-empty">Review before anything reaches Today.</p> : null}
    </section>

    {dockBusy ? <div className="capture-interpreting-state" role="status" aria-live="polite"><span className="capture-interpreting-state__mark" aria-hidden="true">···</span><div><strong>Reading the day dump</strong><p>Separating actions and checking their dates. Nothing is committed yet.</p></div></div> : null}

    {pendingCaptureBatch ? (
      <section className="capture-batch-review capture-review-workspace" data-walkthrough="capture-review" role="group" aria-label="Review actions to create or update" aria-busy={dockBusy} data-stale={transcriptNeedsInterpretation ? 'true' : undefined}>
        {transcriptNeedsInterpretation ? <p className="settings-help" role="status">The day dump changed. Re-interpret to replace these cards before adding anything.</p> : null}
        <header className="capture-review-workspace__header"><div><span className="day-act-kicker">REVIEW / EDIT BEFORE ADDING</span><h3><StateSwap swapKey={pendingCaptureBatch.proposals.length}>{pendingCaptureBatch.proposals.length === 1 ? '1 proposed action' : `${pendingCaptureBatch.proposals.length} proposed actions`}</StateSwap></h3></div><span className="capture-review-workspace__count">{pendingCaptureBatch.proposals.filter((item) => item.selected !== false && item.status !== "created" && item.status !== "excluded").length} selected</span></header>
                        <ul className="capture-batch-review-list">
          {pendingCaptureBatch.proposals.map((proposal) => {
            const review = captureProposalToReviewed<ReviewedCaptureProposal>(proposal);
            const periodLabel = (() => { const raw=(proposal.intendedTime ?? String(proposal.legacyFields?.temporalRaw ?? '')).trim(); if (/\ball[\s-]+day|whole day|entire day|most of (?:the )?day\b/i.test(raw)) return 'All day'; if (/\bmorning\b/i.test(raw)) return 'Morning'; if (/\bafternoon\b/i.test(raw)) return 'Afternoon'; if (/\bevening\b/i.test(raw)) return 'Evening'; const m=raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i); if(!m)return 'No fixed period'; let h=Number(m[1]); const mer=m[3]?.toLowerCase(); if(mer==='pm'&&h<12)h+=12; if(mer==='am'&&h===12)h=0; return h<11?'Morning':h<14?'Midday':h<17?'Afternoon':'Evening'; })();
            const geminiSuggestions = captureGeminiSuggestions(proposal);
            const confidenceLabel = proposal.confidence != null ? `${Math.round(Math.max(0, Math.min(1, proposal.confidence)) * 100)}% confidence` : proposal.legacyFields?.actionConfidence === 'high' ? 'High confidence' : proposal.legacyFields?.actionConfidence === 'medium' ? 'Review details' : proposal.legacyFields?.actionConfidence === 'low' ? 'Needs review' : null;
            return (
              <li key={proposal.proposalId} className="capture-batch-review-item"><article className="capture-review-item" data-status={proposal.status} data-selected={proposal.selected !== false ? "true" : "false"} data-blocked={proposal.blocked ? "true" : "false"}>
                <div className="capture-batch-review-choice">
                  <label className="capture-batch-review-check">
                    <input
                      type="checkbox"
                      className="motion-checkbox"
                      aria-label={`Select action: ${proposal.summary || review.objectText || 'Unclear action'}`}
                      checked={proposal.selected !== false}
                      disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                      onChange={(event) => setPendingCaptureBatch((current) => current ? ({
                        ...current,
                        proposals: current.proposals.map((item) =>
                          item.proposalId === proposal.proposalId
                            ? { ...item, selected: event.target.checked }
                            : item
                        ),
                      }) : current)}
                    />
                  </label>
                  <div className="capture-batch-review-content">
                    <header className="capture-review-item__header">
                    <textarea
                      rows={2}
                      className="capture-batch-review-edit"
                      aria-label={`Edit action: ${proposal.summary || review.objectText || 'Unclear action'}`}
                      value={proposal.summary || review.objectText || ''}
                      disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                      onChange={(event) => {
                        const summary = event.target.value;
                        setPendingCaptureBatch((current) => current ? ({
                          ...current,
                          proposals: current.proposals.map((item) =>
                            item.proposalId === proposal.proposalId
                              ? { ...item, summary }
                              : item
                          ),
                        }) : current);
                      }}
                    />
                    <span className="capture-proposal-origin">DETERMINISTIC BASE</span>
                    <span> · Role: {proposal.listItems ? 'List' : captureTimeRoleLabel(proposal.timeRole)}</span>
                    {proposal.legacyFields?.geminiSuggested === true && geminiSuggestions.length === 0 ? <span> · Earlier Gemini advice — inspect fields</span> : null}
                    {proposal.operation === 'update' && proposal.existingTaskId ? <span> · Updates existing task</span> : null}
                    {proposal.subtaskParentTaskId && proposal.subtaskParentName ? <span> · Subtask of: {proposal.subtaskParentName}</span> : null}
                    {proposal.jobId ? <span> · Job: {jobs.find((job) => job.id === proposal.jobId)?.name ?? 'Linked job'}</span> : null}
                    {proposalPlaceCandidate(review) && !findSavedPlaceMatch(proposalPlaceCandidate(review)!, savedPlaces) ? (
                      <button type="button" className="btn-text" onClick={() => {
                        const candidate = proposalPlaceCandidate(review) ?? '';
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
                    {review.temporalRaw ? <span> · Time phrase: {review.temporalRaw}</span> : null}
                    {formatCaptureDay(proposal.surfaceDate ?? proposal.dueDate) ? <span> · {formatCaptureDay(proposal.surfaceDate ?? proposal.dueDate)}</span> : null}
                    {proposal.status === 'created' ? <span> · Created</span> : null}
                    {proposal.status === 'excluded' ? <span> · Needs individual review</span> : null}
                    {proposal.status === 'failed' ? <span role="alert"> · {plainCaptureError(proposal.error, 'Could not add this action. Check the details and try again.')}</span> : null}
                    </header>
                    {proposal.subtaskParentTaskId && proposal.subtaskParentName ? (
                      <p className="settings-help capture-proposal-parent" data-testid="capture-subtask-parent">
                        Adds <strong>{proposal.summary}</strong> as a subtask of <strong>{proposal.subtaskParentName}</strong>.
                      </p>
                    ) : null}
                    {geminiSuggestions.length > 0 ? (
                      <section className="capture-gemini-suggestions" aria-label="Optional Gemini suggestions">
                        <div className="capture-gemini-suggestions__header"><strong>Optional suggestions</strong><span>Nothing changes unless you accept it.</span></div>
                        {geminiSuggestions.map((suggestion) => {
                          const fieldLabel = suggestion.field === 'summary' ? 'Title'
                            : suggestion.field === 'estimateMins' ? 'Duration'
                              : suggestion.field === 'locationText' ? 'Place'
                                : suggestion.field === 'jobId' ? 'Job link' : 'Existing task';
                          const decisionLabel = proposal.status === 'created' && suggestion.status === 'pending'
                            ? 'Not applied'
                            : suggestion.status === 'accepted' ? 'Accepted'
                              : suggestion.status === 'superseded' ? 'Your edit kept' : 'Ignored';
                          const suggestedText = suggestion.field === 'estimateMins'
                            ? `${suggestion.suggestedValue} min`
                            : suggestion.field === 'jobId'
                              ? jobs.find((job) => job.id === suggestion.suggestedValue)?.name ?? 'Link to existing job'
                              : suggestion.field === 'existingTaskId'
                                ? graphTasks.find((task) => task.id === suggestion.suggestedValue)?.text ?? 'Match existing task'
                                : String(suggestion.suggestedValue);
                          return (
                            <div className="capture-gemini-suggestion" key={suggestion.field} data-state={suggestion.status}>
                              <div className="capture-gemini-suggestion__copy">
                                <strong>{fieldLabel}</strong>
                                <span>{suggestedText}</span>
                                <small>{suggestion.reason}</small>
                              </div>
                              {suggestion.status === 'pending' && proposal.status !== 'created' ? (
                                <div className="capture-gemini-suggestion__actions">
                                  <button type="button" aria-label={`Accept ${fieldLabel} suggestion`} onClick={() => setPendingCaptureBatch((current) => current ? ({
                                    ...current,
                                    proposals: current.proposals.map((item) => item.proposalId === proposal.proposalId
                                      ? decideCaptureGeminiSuggestion(item, suggestion.field, 'accept')
                                      : item),
                                  }) : current)}>Accept</button>
                                  <button type="button" aria-label={`Ignore ${fieldLabel} suggestion`} onClick={() => setPendingCaptureBatch((current) => current ? ({
                                    ...current,
                                    proposals: current.proposals.map((item) => item.proposalId === proposal.proposalId
                                      ? decideCaptureGeminiSuggestion(item, suggestion.field, 'ignore')
                                      : item),
                                  }) : current)}>Ignore</button>
                                </div>
                              ) : (
                                <span className="capture-gemini-suggestion__decision">{decisionLabel}</span>
                              )}
                            </div>
                          );
                        })}
                      </section>
                    ) : null}
                    <div className="capture-review-item__facets">
                    {proposal.listItems ? (
                      <section className="capture-list-items" aria-label={`List items for ${proposal.summary || 'list'}`}>
                        <div className="capture-list-items__head">
                          <strong>List items</strong>
                          <span>{proposal.listItems.length} {proposal.listItems.length === 1 ? 'item' : 'items'}</span>
                        </div>
                        {proposal.listItems.length === 0 ? (
                          <p className="settings-help">This list has no items yet.</p>
                        ) : (
                          <ul className="capture-list-items__list">
                            {proposal.listItems.map((item, itemIndex) => (
                              <li key={itemIndex} className="capture-list-items__row">
                                <input
                                  type="text"
                                  aria-label={`List item ${itemIndex + 1} for ${proposal.summary || 'list'}`}
                                  value={item}
                                  disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                                  onChange={(event) => {
                                    const nextValue = event.target.value;
                                    setPendingCaptureBatch((current) => current ? ({
                                      ...current,
                                      proposals: current.proposals.map((entry) =>
                                        entry.proposalId === proposal.proposalId
                                          ? { ...entry, listItems: (entry.listItems ?? []).map((value, index) => index === itemIndex ? nextValue : value) }
                                          : entry
                                      ),
                                    }) : current);
                                  }}
                                />
                                <button
                                  type="button"
                                  className="btn-text capture-list-items__remove"
                                  aria-label={`Remove ${item || `item ${itemIndex + 1}`} from ${proposal.summary || 'list'}`}
                                  disabled={proposal.status === 'created' || proposal.status === 'excluded'}
                                  onClick={() => {
                                    setPendingCaptureBatch((current) => current ? ({
                                      ...current,
                                      proposals: current.proposals.map((entry) =>
                                        entry.proposalId === proposal.proposalId
                                          ? { ...entry, listItems: (entry.listItems ?? []).filter((_, index) => index !== itemIndex) }
                                          : entry
                                      ),
                                    }) : current);
                                  }}
                                >Remove</button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    ) : proposal.meetingKind ? (
                      <div className="capture-proposal-facets capture-meeting-fields" aria-label={`Meeting details for ${proposal.summary}`}>
                        <label>Kind<select aria-label={`Kind for ${proposal.summary}`} value={proposal.meetingKind} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,meetingKind:e.target.value as CommitmentKind}:p)}):c)}>{(['call','meeting','appointment','inspection','booking','event','other'] as CommitmentKind[]).map((kind)=><option key={kind} value={kind}>{commitmentKindLabel(kind)}</option>)}</select></label>
                        <label>Title<input type="text" aria-label={`Meeting title for ${proposal.summary}`} value={proposal.summary} disabled={proposal.status === 'created'} onChange={(e)=>{const summary=e.target.value;setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,summary}:p)}):c);}} /></label>
                        <label>Person<input type="text" aria-label={`Person for ${proposal.summary}`} placeholder="No person" value={proposal.meetingPerson ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,meetingPerson:e.target.value||null}:p)}):c)} /></label>
                        <label>About<input type="text" aria-label={`About for ${proposal.summary}`} placeholder="Reason or topic" value={proposal.meetingAbout ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,meetingAbout:e.target.value||null}:p)}):c)} /></label>
                        <label>Day<input type="date" aria-label={`Day for ${proposal.summary}`} value={proposal.surfaceDate ?? proposal.dueDate ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,dueDate:e.target.value||null,surfaceDate:null}:p)}):c)} /></label>
                        <label>Time<input type="time" aria-label={`Time for ${proposal.summary}`} value={proposal.intendedTime ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,intendedTime:e.target.value||null}:p)}):c)} /><span>{proposal.intendedTime ? '' : 'No fixed time'}</span></label>
                        <label>Job<select aria-label={`Job for ${proposal.summary}`} value={proposal.jobId ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,jobId:e.target.value||null}:p)}):c)}><option value="">No job link</option>{jobs.map((job)=><option key={job.id} value={job.id}>{job.name}</option>)}</select></label>
                      </div>
                    ) : (
                    <div className="capture-proposal-facets">
                      <label>Day<input type="date" aria-label={`Day for ${proposal.summary}`} value={proposal.timeRole === 'deadline' ? proposal.dueDate ?? '' : proposal.surfaceDate ?? proposal.dueDate ?? ''} disabled={proposal.status === 'created'} onChange={(e) => setPendingCaptureBatch((c) => c ? ({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?(p.timeRole==='deadline'?{...p,dueDate:e.target.value||null}:{...p,surfaceDate:e.target.value||null}):p)}) : c)} /></label>
                      <label>Time<input type="text" aria-label={`Time for ${proposal.summary}`} placeholder="No fixed time" value={proposal.intendedTime ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,intendedTime:e.target.value||null}:p)}):c)} /></label>
                      <label>Period <span>{periodLabel}</span></label>
                      <label>Job<select aria-label={`Job for ${proposal.summary}`} value={proposal.jobId ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,jobId:e.target.value||null}:p)}):c)}><option value="">No job link</option>{jobs.map((job)=><option key={job.id} value={job.id}>{job.name}</option>)}</select></label>
                      <label>Place<input type="text" aria-label={`Place for ${proposal.summary}`} placeholder="No place linked" value={proposal.locationText ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,locationText:e.target.value||null}:p)}):c)} /></label>
                      <label>Minutes<input type="number" min="0" max="1440" aria-label={`Estimate for ${proposal.summary}`} value={proposal.estimateMins ?? ''} disabled={proposal.status === 'created'} onChange={(e)=>setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.map((p)=>p.proposalId===proposal.proposalId?{...p,estimateMins:e.target.value===''?null:Math.max(0,Number(e.target.value))}:p)}):c)} /></label>
                      {proposal.blocked || confidenceLabel ? <span className="capture-proposal-confidence">{proposal.blocked ? 'Not ready · ' + (proposal.blockReason || 'Needs a decision') : confidenceLabel}</span> : null}
                    </div>
                    )}
                    </div>
                    {proposal.listItems ? null : (<label className="capture-proposal-info">Notes / Info<textarea aria-label={`Notes for ${proposal.summary || 'capture'}`} rows={2} value={proposal.info ?? ''} disabled={proposal.status === 'created'} placeholder="What this task needs to remember…" onChange={(event) => { const info = event.target.value; setPendingCaptureBatch((current) => current ? ({ ...current, proposals: current.proposals.map((item) => item.proposalId === proposal.proposalId ? { ...item, info } : item) }) : current); }} /></label>)}
                    {proposal.status !== 'created' && !proposal.blocked ? <footer className="capture-review-item__footer"><div className="capture-proposal-actions"><label>Second action<input type="text" aria-label={`Second action from ${proposal.summary}`} placeholder="Enter another action to split out" value={splitDrafts[proposal.proposalId] ?? ''} onChange={(e)=>setSplitDrafts((c)=>({...c,[proposal.proposalId]:e.target.value}))} /></label>{proposal.listItems ? null : <button type="button" className="btn btn-ghost" disabled={!splitDrafts[proposal.proposalId]?.trim()} onClick={()=>{const second=splitDrafts[proposal.proposalId]?.trim();if(!second)return;const splitItem:CaptureProposalItem={...proposal,proposalId:`${proposal.proposalId}-split-${createBatchTaskId()}`,operation:'create',summary:second,sourceText:second,existingTaskId:null,subtaskParentTaskId:null,subtaskParentName:null,idempotencyTaskId:createBatchTaskId(),createdTaskId:null,status:'pending',selected:true,error:null};setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.flatMap((p)=>p.proposalId===proposal.proposalId?[p,splitItem]:[p])}):c);setSplitDrafts((c)=>({...c,[proposal.proposalId]:''}));}}>Split action</button>}<HoldToConfirm className="btn btn-danger" hint="Hold" onClickFallback={()=>{const actionName=(proposal.summary || review.objectText || 'this action').trim();void requestConfirm({ message: `Remove proposed action "${actionName}" from the review?`, title: 'Remove action', confirmLabel: 'Remove', cancelLabel: 'Keep it' }).then((ok)=>{if(!ok)return;setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.filter((p)=>p.proposalId!==proposal.proposalId)}):c);});}} onConfirm={()=>{setPendingCaptureBatch((c)=>c?({...c,proposals:c.proposals.filter((p)=>p.proposalId!==proposal.proposalId)}):c);}}>Remove</HoldToConfirm></div></footer> : null}
                  </div>
                </div>
              </article></li>
            );
          })}
        </ul>
        <HoldToConfirm
          className="btn btn-danger"
          hint="Hold to discard"
          disabled={dockBusy}
          onClickFallback={() => discardPendingCapture()}
          onConfirm={() => discardPendingCapture(true)}
        >
          Discard capture
        </HoldToConfirm>
      </section>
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

    {!pendingCaptureBatch ? (
      <section className="capture-plan" aria-label="Day and time">
        <div className="capture-plan__head">
          <span className="day-act-kicker">WHEN</span>
          {thought?.locationHint ? (
            <span className="capture-plan__place">
              <MapPinIcon size={12} />
              <span>{thought.locationHint}</span>
            </span>
          ) : null}
        </div>
        <div className="capture-plan__grid">
          <button
            type="button"
            className="capture-plan__cell"
            aria-label={`Day: ${planDayRelative}. Tap to change`}
            onClick={() => { setMoreOpen(true); setShowReminderField(true); }}
          >
            <span className="capture-plan__label">Day</span>
            <strong className="capture-plan__value">{planDayRelative}</strong>
            <small className="capture-plan__hint">{planDaySecondary}</small>
          </button>
          <button
            type="button"
            className="capture-plan__cell"
            aria-label={`Time: ${planTimeLabel}. Tap to edit your dump`}
            onClick={() => {
              const input = document.getElementById('capture-task-text') as HTMLTextAreaElement | null;
              input?.focus();
              input?.scrollIntoView({ block: 'nearest' });
            }}
          >
            <span className="capture-plan__label">Time</span>
            <strong className="capture-plan__value">{planTimeLabel}</strong>
            <small className="capture-plan__hint">{planRawTime ? 'From your dump' : 'Add a time in your dump'}</small>
          </button>
        </div>
        {showEstimateChip && captureSuggestion ? (
          <button
            type="button"
            className="capture-plan__estimate"
            aria-label={`Use usual duration of ${fmtMinsWords(captureSuggestion.suggestedMins)}`}
            onClick={applySuggestedMins}
          >
            <span className="capture-plan__estimate-copy">
              <strong>Usually {fmtMinsWords(captureSuggestion.suggestedMins)}</strong>
              <small>Sets the time estimate</small>
            </span>
            <span className="capture-plan__estimate-use" aria-hidden="true">Use</span>
          </button>
        ) : null}
      </section>
    ) : null}

    {resolutionNeedsAttention &&
      !pendingCaptureBatch &&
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
      locationResolution?.state === 'choose' &&
      !pendingCaptureBatch && (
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

    {durationExplain && showTimeField && (
      <p className="settings-help capture-duration-explain">
        {durationExplain}
      </p>
    )}



    {error && (
      <p id="capture-error" role="alert" className={`capture-error-line ${errorShake}`}>
        {error}
      </p>
    )}

    <div className="capture-more">
      <button
        type="button"
        className={moreOpen ? 'capture-more-toggle open' : 'capture-more-toggle'}
        aria-expanded={moreOpen}
        aria-label={moreOpen ? 'Less' : hasOptionalActive ? 'Details' : 'Time, place, job…'}
        onClick={() => setMoreOpen((v) => !v)}
      >
        <span className="capture-more-toggle__copy">
          <strong>{moreOpen ? 'Hide details' : hasOptionalActive ? 'Edit time, place, job…' : 'Add time, place, job…'}</strong>
          <small>{moreOpen ? 'Optional details' : hasOptionalActive ? 'Tap to edit or clear' : 'Time, place, job — optional'}</small>
        </span>
        <span className="capture-more-toggle__icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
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
                      <button type="button" disabled={savePlaceBusy} onClick={() => void confirmSavePlace()}>{savePlaceBusy ? <ShimmerText>Saving…</ShimmerText> : 'Save place'}</button>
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
    <footer className="capture-act-footer ins-day-act-footer" data-testid="capture-commit-footer">
    <button
      type="button"
      data-walkthrough="capture-commit"
      className="btn btn-steel capture-dock-btn"
      disabled={
        !engineStateReady ||
        listBusy ||
        dockBusy ||
        (!commitConfirmation && !draftHasText && !pendingCaptureBatch) ||
        (!!pendingCaptureBatch?.completed && !transcriptNeedsInterpretation)
      }
      onClick={() => commitConfirmation ? onClose() : tryDock()}
    >
      {commitConfirmation ? 'Back to Today' : dockBusy ? (pendingCaptureBatch ? <ShimmerText>Saving…</ShimmerText> : <ShimmerText>Interpreting…</ShimmerText>) : transcriptNeedsInterpretation ? 'Re-interpret day' : pendingCaptureBatch?.completed ? <SentState label="Sent" /> : pendingCaptureBatch ? <RollingLabel label={`Add selected to Today (${pendingCaptureBatch.proposals.filter((item) => item.selected !== false && (item.status === 'pending' || item.status === 'failed')).length})`} /> : 'Review day dump'}
    </button>
    </footer>
  </div>
</div>

);
}