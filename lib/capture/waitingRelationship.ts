/**
 * Outstanding-information waiting relationships extracted from a day dump.
 *
 * A clear promise of information that blocks a named act becomes two linked
 * proposals: the blocked act (for example "Finalise James's quote") and a real
 * waiting record shape that the Waiting screen, Today and what-next already
 * read. This never asks a question and never writes; review confirms it.
 */
import type { CaptureProposalItem } from './proposal';
import type { WaitKind } from '@/lib/intelligence/waitingOn';
import { parseThought } from '@/lib/unifiedInput/parse';

export type WaitingInformationRelationship = {
  sourceText: string;
  quote: CaptureProposalItem;
  wait: CaptureProposalItem;
};

const SEND_VERB = /\b(?:send|get|provide|email|deliver|give|bring|return|come\s+back\s+with|share)\b/i;
const DATE_WORDS = /\b(?:today|tomorrow|tonight|this\s+(?:morning|afternoon|evening)|next\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))\b/i;

function stableWaitingProposalId(source: string, kind: 'quote' | 'wait'): string {
  const value = `${source}\u0000${kind}`;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-${(hash >>> 0).toString(36)}`;
}

function clean(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/^[,\s.;:!?-]+|[,\s.;:!?-]+$/g, '')
    .trim();
}

function stripArticle(value: string): string {
  return value.replace(/^(?:the|a|an)\s+/i, '');
}

function titleCase(value: string): string {
  return value ? value.charAt(0).toLocaleUpperCase() + value.slice(1) : value;
}

function possessiveFor(person: string, object: string): string {
  return object.replace(/\b(?:his|her|their)\b/i, `${person}'s`);
}

function waitKindFor(object: string): WaitKind {
  if (/\b(?:quote|estimate|pricing|price)\b/i.test(object)) return 'quote';
  if (/\b(?:email|reply|response|answer)\b/i.test(object)) return 'email';
  if (/\b(?:meeting|appointment|availability)\b/i.test(object)) return 'meeting_ask';
  return 'other';
}

/**
 * Find sentences where someone promised information and the speaker cannot
 * complete a named act until it arrives. Conservative: both the promise and
 * the blocking "until" clause must be present in the same sentence.
 */
export function detectWaitingInformationRelationships(
  text: string,
  todayIso?: string,
): WaitingInformationRelationship[] {
  const sentences = text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const results: WaitingInformationRelationship[] = [];

  for (const sentence of sentences) {
    if (!/\buntil\b/i.test(sentence) || !/\b(?:can't|cannot|can\s+not|couldn't|could\s+not|won't|will\s+not)\b/i.test(sentence)) {
      continue;
    }
    const promiseMatch = sentence.match(
      /^(?:[^A-Z]*?)([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+)?)\s+(?:said|says|told\s+me|mentioned|will|would|is\s+going\s+to|has\s+agreed\s+to)\b([\s\S]*)$/u,
    );
    if (!promiseMatch) continue;
    const person = promiseMatch[1].trim();
    const afterPerson = promiseMatch[2];
    const sendMatch = afterPerson.match(SEND_VERB);
    if (!sendMatch || sendMatch.index == null) continue;
    const afterSend = afterPerson.slice(sendMatch.index + sendMatch[0].length);
    const infoMatch = afterSend.match(
      /^\s+(?:through\s+|over\s+|back\s+|across\s+)?([^,.;!?]+?)(?=\s*,|\s+\b(?:so|but|and)\b|$)/i,
    );
    if (!infoMatch) continue;
    let rawInfo = clean(infoMatch[1]);
    if (!rawInfo) continue;
    let followUpOn: string | null = null;
    const dateToken = rawInfo.match(DATE_WORDS);
    if (dateToken) {
      const today = todayIso ?? new Date().toISOString().slice(0, 10);
      followUpOn = parseThought(dateToken[0], today).date ?? null;
      rawInfo = clean(rawInfo.replace(dateToken[0], ''));
    }
    if (!rawInfo) continue;

    const blockingMatch = sentence.match(
      /\b(?:so\s+)?(?:I|we)\s+(?:can't|cannot|can\s+not|couldn't|could\s+not|won't|will\s+not)\s+([^.!?]*?)\s+until\b/i,
    );
    if (!blockingMatch) continue;
    const blockedRaw = clean(blockingMatch[1]);
    if (!blockedRaw) continue;
    const actionMatch = blockedRaw.match(
      /^(finalise|finalize|finish|complete|send|issue|lock|confirm|sign\s+off|approve|submit|do)\s+(.+)$/i,
    );
    const actionVerb = (actionMatch?.[1] ?? 'finish').toLocaleLowerCase();
    let object = clean(actionMatch?.[2] ?? blockedRaw);
    if (!object) continue;
    object = possessiveFor(person, object);
    const summary = `${titleCase(actionMatch?.[1] ?? 'Finish')} ${object}`;
    const waitTitleSeed = stripArticle(object);
    const waitTitle = `${titleCase(stripArticle(rawInfo))} for ${waitTitleSeed.startsWith(`${person}'s`) ? waitTitleSeed : `${person}'s ${waitTitleSeed}`}`;
    const waitKind = waitKindFor(object);

    const quoteId = stableWaitingProposalId(sentence, 'quote');
    const waitId = stableWaitingProposalId(sentence, 'wait');
    const today = todayIso ?? null;

    const quote: CaptureProposalItem = {
      proposalId: quoteId,
      operation: 'create',
      summary,
      sourceText: sentence,
      surfaceDate: null,
      dueDate: null,
      intendedTime: null,
      timeRole: 'act',
      triggerCondition: null,
      estimateMins: null,
      jobId: null,
      locationText: null,
      blocked: false,
      blockReason: null,
      selected: true,
      status: 'pending',
      confidence: 0.68,
      reason: 'waiting_information',
      legacyFields: {
        kind: 'action',
        actionVerb,
        objectText: object,
        temporalRaw: null,
        temporalRelation: null,
        actionConfidence: 'medium',
        waitingFor: {
          person,
          information: rawInfo,
          followUpOn,
          waitProposalId: waitId,
          sourceText: sentence,
          awaitingInformation: true,
        },
      },
    };

    const wait: CaptureProposalItem = {
      proposalId: waitId,
      operation: 'create',
      summary: `Wait for ${person}: ${stripArticle(rawInfo)}`,
      sourceText: sentence,
      surfaceDate: null,
      dueDate: null,
      intendedTime: null,
      timeRole: 'unknown',
      estimateMins: null,
      jobId: null,
      locationText: null,
      blocked: false,
      blockReason: null,
      selected: true,
      status: 'pending',
      confidence: 0.68,
      reason: 'waiting_information',
      waiting: {
        kind: waitKind,
        waitingOn: person,
        title: waitTitle,
        blocksProposalId: quoteId,
        blocksSummary: summary,
        sinceDate: today,
        followUpOn,
        followUpDefault: 'message',
        forInformation: rawInfo,
      },
      legacyFields: {
        kind: 'waiting',
        actionVerb: 'wait',
        objectText: rawInfo,
        temporalRaw: null,
        temporalRelation: null,
        actionConfidence: 'medium',
        waitingFor: {
          person,
          information: rawInfo,
          followUpOn,
          blocksProposalId: quoteId,
          sourceText: sentence,
        },
      },
    };

    results.push({ sourceText: sentence, quote, wait });
  }

  return results;
}
