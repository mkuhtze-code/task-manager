/**
 * Client-independent capture authorization session for web and native clients.
 *
 * Utterance interpretation belongs to lib/capture/interpret. This module only
 * wraps that proposal in a one-time confirmation session; it does not persist
 * tasks or execute mutations.
 */
import {
  type CaptureCollectionSummary,
  type ProcessCaptureSpeechInput,
} from './captureAdapter';
import { detectCaptureCollection } from './collectionBridge';
import { interpretCapture } from '@/lib/capture/interpret';
import type { CaptureInterpretation } from '@/lib/capture/proposal';
import type { CaptureSpeechCorrectionEntry } from '@/lib/capture/speechDictionary';

export const CAPTURE_CONTRACT_VERSION = 1 as const;

export type CaptureSource = 'typed' | 'transcript';

export type CaptureContractInput = Omit<ProcessCaptureSpeechInput, 'text'> & {
  requestId: string;
  source: CaptureSource;
  text: string;
  /**
   * Durable accepted corrections. Passing them here keeps this boundary on the
   * same learned lexicon as typed Capture instead of introducing a second
   * rewrite path.
   */
  acceptedCorrections?: readonly CaptureSpeechCorrectionEntry[] | null;
};

export type CaptureProposalStatus =
  | 'confirmation_required'
  | 'collection_confirmation_required'
  | 'clarification_required'
  | 'observation'
  | 'non_action';

export type PreparedCapture = {
  contractVersion: typeof CAPTURE_CONTRACT_VERSION;
  requestId: string;
  source: CaptureSource;
  status: CaptureProposalStatus;
  authorizationRequired: boolean;
  result: CaptureInterpretation;
  collection: CaptureCollectionSummary | null;
};

export type PrepareCaptureResult =
  | { status: 'prepared'; proposal: PreparedCapture }
  | { status: 'invalid_request'; reason: 'missing_request_id' | 'missing_text' }
  | { status: 'request_id_conflict' };

export type CaptureAuthorizationResult =
  | {
      status: 'authorized';
      requestId: string;
      operation: 'task' | 'context_update' | 'collection';
      proposalSummaries: string[];
    }
  | {
      status:
        | 'confirmation_required'
        | 'cancelled'
        | 'already_authorized'
        | 'not_authorizable'
        | 'unknown_request';
      requestId: string;
    };

type SessionEntry = {
  fingerprint: string;
  proposal: PreparedCapture;
  state: 'pending' | 'cancelled' | 'authorized';
};

function proposalStatus(
  result: CaptureInterpretation,
  collection: CaptureCollectionSummary | null,
): CaptureProposalStatus {
  if (
    result.outcome === 'clarify' ||
    collection?.intent.type === 'clarification_required'
  ) {
    return 'clarification_required';
  }
  if (
    !!collection?.blocksTaskCreate &&
    collection.intent.type !== 'query_collection'
  ) {
    return 'collection_confirmation_required';
  }
  if (result.proposals.some((proposal) => !proposal.blocked)) {
    return 'confirmation_required';
  }
  return result.message ? 'observation' : 'non_action';
}

function fingerprint(input: CaptureContractInput): string {
  // Deliberately in-memory only; never log or persist this content-bearing key.
  return JSON.stringify([input.source, input.text]);
}

/**
 * Create an in-memory, single-session coordinator. Authorization is not a
 * durable transaction or cross-device lock; the eventual executor owns writes.
 */
export function createCaptureContractSession() {
  const entries = new Map<string, SessionEntry>();

  function prepare(input: CaptureContractInput): PrepareCaptureResult {
    const requestId = input.requestId.trim();
    if (!requestId || requestId.length > 128) {
      return { status: 'invalid_request', reason: 'missing_request_id' };
    }
    if (!input.text.trim()) {
      return { status: 'invalid_request', reason: 'missing_text' };
    }

    const normalizedInput = { ...input, requestId };
    const key = fingerprint(normalizedInput);
    const existing = entries.get(requestId);
    if (existing) {
      if (existing.fingerprint !== key) return { status: 'request_id_conflict' };
      return { status: 'prepared', proposal: existing.proposal };
    }

    const collection = detectCaptureCollection(
      normalizedInput.text,
      normalizedInput.collectionContext ?? null,
    );
    const result = interpretCapture({
      text: normalizedInput.text,
      source: normalizedInput.source === 'typed' ? 'text' : 'speech_transcript',
      todayIso: normalizedInput.todayIso,
      languageModel: normalizedInput.languageModel,
      acceptedCorrections: normalizedInput.acceptedCorrections,
      understandingContext: normalizedInput.understandingContext,
      profile: normalizedInput.profile,
      userId: normalizedInput.userId,
      collectionContext: normalizedInput.collectionContext,
    });
    const status = proposalStatus(result, collection);
    const proposal: PreparedCapture = {
      contractVersion: CAPTURE_CONTRACT_VERSION,
      requestId,
      source: normalizedInput.source,
      status,
      authorizationRequired:
        status === 'confirmation_required' || status === 'collection_confirmation_required',
      result,
      collection,
    };

    entries.set(requestId, { fingerprint: key, proposal, state: 'pending' });
    return { status: 'prepared', proposal };
  }

  function authorize(input: {
    requestId: string;
    explicitlyConfirmed: boolean;
  }): CaptureAuthorizationResult {
    const entry = entries.get(input.requestId);
    if (!entry) return { status: 'unknown_request', requestId: input.requestId };
    if (entry.state === 'cancelled') return { status: 'cancelled', requestId: input.requestId };
    if (entry.state === 'authorized') {
      return { status: 'already_authorized', requestId: input.requestId };
    }
    if (!input.explicitlyConfirmed) {
      return { status: 'confirmation_required', requestId: input.requestId };
    }

    const { proposal } = entry;
    if (!proposal.authorizationRequired) {
      return { status: 'not_authorizable', requestId: input.requestId };
    }

    let operation: 'task' | 'context_update' | 'collection';
    if (proposal.status === 'collection_confirmation_required') {
      operation = 'collection';
    } else if (proposal.result.proposals.some((item) => item.operation === 'update' && !item.blocked)) {
      operation = 'context_update';
    } else if (proposal.result.proposals.some((item) => item.operation === 'create' && !item.blocked)) {
      operation = 'task';
    } else {
      return { status: 'not_authorizable', requestId: input.requestId };
    }

    entry.state = 'authorized';
    return {
      status: 'authorized',
      requestId: input.requestId,
      operation,
      proposalSummaries: proposal.result.proposals
        .filter((item) => !item.blocked)
        .map((item) => item.summary),
    };
  }

  function cancel(requestId: string): boolean {
    const entry = entries.get(requestId);
    if (!entry || entry.state !== 'pending') return false;
    entry.state = 'cancelled';
    return true;
  }

  function getState(requestId: string): 'pending' | 'cancelled' | 'authorized' | 'unknown' {
    return entries.get(requestId)?.state ?? 'unknown';
  }

  return { prepare, authorize, cancel, getState };
}

export type CaptureContractSession = ReturnType<typeof createCaptureContractSession>;
