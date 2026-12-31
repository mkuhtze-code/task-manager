import type { CommitmentKind } from '@/lib/meetingTypes';
import { parseThought } from '@/lib/unifiedInput/parse';
import { localDateStr, parseClockText } from '@/lib/timeFormat';
import { extractExplicitStreetAddress, formatCaptureStreetAddress, normalizeCaptureAmbiguousClock, stripCaptureLabelPrefix, stripAppliedCaptureTemporalPhrase } from './captureSemantics';
import type { CaptureProposalItem } from './proposal';

/**
 * Clear, meeting-like phrases become commitments. Everything else stays on the
 * normal task/list path. This never blocks a capture and never asks a question.
 */
export type CaptureMeetingFields = {
  meetingKind: CommitmentKind;
  meetingPerson: string | null;
  meetingAbout: string | null;
  location?: string | null;
};

function meetingDurationMins(text: string): number | null {
  const numeric = text.match(/\b(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);
  if (numeric) {
    const amount = Number(numeric[1]);
    const mins = /^h/i.test(numeric[2]) ? amount * 60 : amount;
    return Number.isFinite(mins) && mins > 0 && mins <= 1440 ? mins : null;
  }
  if (/\bhalf\s+an\s+hour\b/i.test(text)) return 30;
  if (/\bquarter\s+of\s+an\s+hour\b/i.test(text)) return 15;
  if (/\b(?:an?|one)\s+hour\b/i.test(text)) return 60;
  return null;
}

const TIME_OR_JOINER = /^(?:about|regarding|re|around|tomorrow|today|tonight|this|next|on|at|for|in|before|after|by|from|with|and|then|to|please)$/i;
const NOT_A_PERSON = /^(?:the|a|an|my|our|his|her|their|them|him|it|back|up|out|in|off|over|down|around|through|plumber|builder|supplier|client|customer|office|team|everyone|someone|somebody)$/i;
const LIST_SENTENCE = /\b(?:shopping|grocery|groceries|packing|materials|snag|question|idea)\s+list\b|\b(?:add|put)\b.+\bto\s+the\s+.+\blist\b/i;

function titleCase(value: string): string {
  if (!value) return value;
  return value.charAt(0).toLocaleUpperCase() + value.slice(1);
}

function cleanPhrase(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/^[\s,.;:!?-]+|[\s,.;:!?-]+$/g, '').trim();
}

function personAfter(rest: string, allowArticle = false): string | null {
  const cut = cleanPhrase(rest.split(/\s+(?:about|regarding|re|around|tomorrow|today|tonight|this\b|next\b|on\s+|at\s+|in\s+|for\s+|by\s+|with\s+|\d{1,2}(?::\d{2})?\s*(?:am|pm))|[,.;!?]/i)[0] ?? '');
  if (!cut) return null;
  const words = cut.split(' ').filter(Boolean).slice(0, 3);
  if (!words.length) return null;
  const leading = allowArticle && /^(?:the|a|an)$/i.test(words[0]) ? words.slice(1) : words;
  if (!leading.length || NOT_A_PERSON.test(leading[0])) return null;
  if (/\b(?:yard|depot|warehouse|office|shop|store|supplier|builder|plumber|electrician|roofer|scaffold|surveyor|company|business|team|job|site)\b/i.test(leading.join(' '))) return null;
  if (leading.some((word) => TIME_OR_JOINER.test(word))) return null;
  return leading.join(' ');
}

function aboutAfter(text: string): string | null {
  const match = text.match(/\b(?:about|regarding|re|to\s+discuss)\s+(.+?)(?=\s+(?:tomorrow|today|tonight|this\s+(?:morning|afternoon|evening)|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|in\s+\d+\s*(?:mins?|minutes?|hours?))(?:\b|$)|[.!?;]|$)/i);
  const candidate = match ? cleanPhrase(match[1]) : '';
  if (candidate && !/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|this|next|\d)/i.test(candidate)) return candidate;
  const forMatch = text.match(/\bfor\s+(?!\d+\s*(?:mins?|minutes?|hours?|hrs?)\b)(.+?)(?=\s+(?:tomorrow|today|tonight|this\s+(?:morning|afternoon|evening)|next\s+\w+|on\s+\w+|at\s+\d)|[.!?;]|$)/i);
  const fallback = forMatch ? cleanPhrase(forMatch[1]) : '';
  if (!fallback || /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|this|next|\d)/i.test(fallback)) return null;
  return fallback;
}

function stripLead(value: string): string {
  let text = value.trim();
  // Remove a leading date / soft request wrapper while keeping the meeting phrase.
  for (let i = 0; i < 4; i++) {
    const next = text
      .replace(/^(?:tomorrow|today|tonight|this\s+(?:morning|afternoon|evening)|next\s+\w+)\s*,?\s+/i, '')
      .replace(/^(?:please|can\s+you|could\s+you|would\s+you|i\s+need\s+to|i\s+have\s+to|i\s+must|i\s+should|don'?t\s+forget\s+to)\s+/i, '')
      .replace(/^i(?:'ve|’ve|\s+have)\s+got\s+(?:a\s+)?/i, '')
      .replace(/^i(?:'ve|’ve|\s+have)\s+(?:a\s+)?/i, '')
      .replace(/^there(?:'s|\s+is)\s+(?:a\s+)?/i, '')
      .replace(/^remind\s+me\s+(?:to\s+)?/i, '');
    if (next === text) break;
    text = next;
  }
  return text.trim();
}

/** Detect one clear meeting-like phrase from a single capture span. */
export function detectCaptureMeetingFields(
  raw: string,
  options?: { date?: string | null; time?: string | null; todayIso?: string },
): (CaptureMeetingFields & { title: string; date: string | null; time: string | null }) | null {
  const original = cleanPhrase(raw);
  if (!original || /\?\s*$/.test(original)) return null;
  if (LIST_SENTENCE.test(original)) return null;
  if (/^(?:maybe|perhaps|possibly|might|could|should)\b/i.test(original)) return null;
  if (/\b(?:already\s+)?(?:called|rang|met|visited|attended|booked)\b/i.test(original) && !/\bremind\s+me\b/i.test(original)) return null;
  if (/\b(?:leave|keep|cancel|change|move|check|review|edit|update)\s+(?:the\s+|my\s+|a\s+|an\s+)?(?:booking|appointment|inspection|event|viewing)\b/i.test(original)) return null;
  if (/\b(?:book|schedule|arrange|prepare|organize|organise|complete|finish)\b[^.!?;]*\b(?:inspection|appointment|viewing|event|booking)\b/i.test(original)) return null;

  const labelled = stripCaptureLabelPrefix(original);
  const labelPrefix = labelled.prefix;
  const originalBody = labelled.text || original;
  const text = stripLead(originalBody).replace(/[.!?]+$/g, '').trim();
  const rest = text;
  const rawStreet = extractExplicitStreetAddress(originalBody);
  const location = rawStreet ? formatCaptureStreetAddress(rawStreet) : null;
  const locationPlace = location ? location.split(',')[0].trim() : null;

  let kind: CommitmentKind | null = null;
  let title = '';
  let person: string | null = null;

  const checkInBooking = /^(?:hotel\s+)?check[\s-]?in\s+to\b/i.test(rest);
  const siteVisit = rest.match(/^(?:site\s+visit)\b([\s\S]*)$/i);
  const catchUp = rest.match(/^catch\s+up\s+with\s+([\s\S]+)$/i);
  const meetWith = rest.match(/^meet(?:ing)?\s+with\s+([\s\S]+)$/i);
  const genericMeeting = rest.match(/^meeting\b([\s\S]*)$/i);
  const callLike = rest.match(/^(?:phone\s+call|call|ring)(?:\s+with)?\s+([\s\S]+)$/i);
  const seePerson = rest.match(/^see\s+([\s\S]+)$/i);
  const appointment = rest.match(/^(?:(.+?)\s+)?appointment\b([\s\S]*)$/i) ?? rest.match(/\bappointment\b([\s\S]*)$/i);
  const inspection = rest.match(/^(?:(.+?)\s+)?inspection\b([\s\S]*)$/i) ?? rest.match(/\binspection\b([\s\S]*)$/i);
  const viewing = rest.match(/^(?:(.+?)\s+)?viewing\b([\s\S]*)$/i) ?? rest.match(/\bviewing\b([\s\S]*)$/i);
  const booking = rest.match(/^(?:(.+?)\s+)?booking\b([\s\S]*)$/i) ?? rest.match(/\bbooking\b([\s\S]*)$/i);
  const event = rest.match(/^(?:(.+?)\s+)?event\b([\s\S]*)$/i) ?? rest.match(/\bevent\b([\s\S]*)$/i);

  if (checkInBooking) {
    kind = 'booking';
    person = null;
    const tidied = stripAppliedCaptureTemporalPhrase(original, original, true);
    title = titleCase(cleanPhrase(tidied)) || 'Booking';
  } else if (siteVisit) {
    kind = 'inspection';
    person = personAfter(siteVisit[1]);
    title = 'Site visit' + (person ? ` with ${person}` : '');
  } else if (catchUp) {
    kind = 'meeting';
    person = personAfter(catchUp[1]);
    title = 'Catch up with' + (person ? ` ${person}` : '');
  } else if (meetWith) {
    kind = 'meeting';
    const meetingRest = cleanPhrase(meetWith[1]);
    const role = meetingRest.match(/^(?:the\s+)?(client|customer)\b/i)?.[1] ?? null;
    person = personAfter(meetWith[1], true) ?? role;
    title = role ? `${titleCase(role)} meeting` : 'Meet with' + (person ? ` ${person}` : '');
  } else if (genericMeeting) {
    kind = 'meeting';
    const tail = genericMeeting[1] ?? '';
    const withPerson = tail.match(/\bwith\s+([\s\S]+)$/i);
    person = withPerson ? personAfter(withPerson[1], true) : null;
    title = person
      ? `Meeting with ${person}`
      : locationPlace ? `Meeting at ${locationPlace}` : 'Meeting';
  } else if (callLike) {
    kind = 'call';
    const rawPersonPhrase = cleanPhrase(callLike[1]
      .split(/\s+(?=at\s+\d|tomorrow\b|today\b|tonight\b|this\b|next\b|on\s+|about\b|regarding\b)/i)[0] ?? '');
    person = personAfter(callLike[1], true);
    if (!person || !rawPersonPhrase) return null;
    // A compound action list ("call James ..., finish ..., get back ...") is
    // not one call to every person named in the rest of the sentence.
    const afterCall = rest.slice(rest.toLocaleLowerCase().indexOf(person.toLocaleLowerCase()) + person.length);
    if (/[,;]\s*(?:and\s+)?(?:then\s+)?(?:call|email|send|message|text|meet|finish|complete|get|pick|buy|order|prepare|write|check|inspect|pay|book|schedule|go|head|drive|travel|visit|remind|tell|ask)\b/i.test(afterCall)) {
      return null;
    }
    title = `Call ${rawPersonPhrase}`;
  } else if (seePerson) {
    kind = 'meeting';
    person = personAfter(seePerson[1]);
    if (!person) return null;
    title = `See ${person}`;
  } else if (appointment) {
    const prefix = cleanPhrase(appointment[1] ?? '');
    const withPerson = appointment[2]?.match(/\bwith\s+([\s\S]+)$/i);
    person = withPerson ? personAfter(withPerson[1], true) : (prefix ? personAfter(prefix, true) : null);
    kind = 'appointment';
    title = (prefix && !TIME_OR_JOINER.test(prefix.split(' ')[0]) ? titleCase(prefix) + ' ' : 'Appointment ') + 'appointment' + (person ? ` with ${person}` : '');
    title = title.replace(/^Appointment appointment/i, 'Appointment');
  } else if (inspection) {
    const prefix = cleanPhrase(inspection[1] ?? '');
    const withPerson = inspection[2]?.match(/\bwith\s+([\s\S]+)$/i);
    person = withPerson ? personAfter(withPerson[1], true) : null;
    kind = 'inspection';
    const descriptor = prefix && !TIME_OR_JOINER.test(prefix.split(' ')[0]) ? titleCase(prefix) + ' ' : '';
    title = descriptor + 'Inspection' + (person ? ` with ${person}` : '');
  } else if (viewing) {
    const prefix = cleanPhrase(viewing[1] ?? '');
    const withPerson = viewing[2]?.match(/\bwith\s+([\s\S]+)$/i);
    person = withPerson ? personAfter(withPerson[1], true) : null;
    kind = 'inspection';
    const descriptor = prefix && !TIME_OR_JOINER.test(prefix.split(' ')[0]) ? titleCase(prefix) + ' ' : '';
    title = descriptor + 'Viewing' + (person ? ` with ${person}` : '');
  } else if (booking) {
    const prefix = cleanPhrase(booking[1] ?? '');
    person = prefix && !TIME_OR_JOINER.test(prefix.split(' ')[0]) ? personAfter(prefix) : null;
    kind = 'booking';
    title = person ? `${titleCase(person)} booking` : 'Booking';
  } else if (event) {
    const prefix = cleanPhrase(event[1] ?? '');
    person = prefix && !TIME_OR_JOINER.test(prefix.split(' ')[0]) ? personAfter(prefix) : null;
    kind = 'event';
    title = person ? `${titleCase(person)} event` : 'Event';
  }

  if (!kind || !title) return null;
  if (labelPrefix && !title.toLocaleLowerCase().startsWith(labelPrefix.toLocaleLowerCase())) {
    title = `${labelPrefix} ${title}`;
  }

  const about = aboutAfter(originalBody);
  const today = options?.todayIso ?? localDateStr(new Date());
  const parsed = parseThought(originalBody, today);
  let date = options?.date ?? parsed.date ?? null;
  let time = options?.time ?? parsed.time?.label ?? null;
  if (!time) {
    // A bare generic meeting ("Meeting at 10:30") may not be picked up by the
    // general thought parser; read the explicit clock next to "at".
    const clockMatch = originalBody.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
      ?? originalBody.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i);
    if (clockMatch) {
      time = parseClockText(`${clockMatch[1]}${clockMatch[2] ? ':' + clockMatch[2] : ''}${clockMatch[3] ?? ''}`)?.label
        ?? `${clockMatch[1].padStart(2, '0')}:${clockMatch[2] ?? '00'}`;
    }
  }
  if (time && !options?.time) {
    time = parseClockText(time)?.label ?? time;
  }
  time = normalizeCaptureAmbiguousClock(originalBody, time);
  if (time && !date) date = today;
  const locationMatch = location ? null : originalBody.match(/\b(?:at|in)\s+(?:the\s+)?([A-Z][\p{L}'’-]+(?:\s+(?!(?:at|on|in|by|for|with|tomorrow|today|tonight|should|about|regarding)\b)[\p{L}'’-]+){0,2})(?=\s*(?:[,.;!?]|$|\s+(?:at|on|in|by|for|with|tomorrow|today|tonight|should|about|regarding)\b))/u);
  const fallbackLocation = locationMatch && !/^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Today|Tomorrow)$/i.test(locationMatch[1])
    ? locationMatch[1].trim()
    : null;
  return { meetingKind: kind, meetingPerson: person, meetingAbout: about, location: location ?? fallbackLocation, title, date, time };
}

/** Apply clear meeting phrases to the canonical proposals before review. */
export function applyCaptureMeetingProposals(
  proposals: CaptureProposalItem[],
  rawText: string,
  todayIso?: string,
  includeUncovered = true,
): CaptureProposalItem[] {
  if (!proposals.length && !includeUncovered) return proposals;
  const mapped = proposals.map((proposal) => {
    if (proposal.operation !== 'create' || proposal.blocked || proposal.subtaskParentTaskId) return proposal;
    const source = proposal.sourceText || (proposals.length === 1 ? rawText : proposal.summary);
    const options = {
      date: proposal.surfaceDate ?? proposal.dueDate ?? null,
      time: proposal.intendedTime ?? null,
      todayIso,
    };
    let found = detectCaptureMeetingFields(source, options);
    // A free-text idiom ("give Ben a bell") was normalised to "Call Ben" by
    // the parser. Detect the meeting from that canonical title while keeping
    // the owner's original source span for review evidence.
    if (!found && proposal.reason === 'free_text_parse' && proposal.summary && proposal.summary !== source) {
      found = detectCaptureMeetingFields(proposal.summary, options);
    }
    if (!found) return proposal;
    const existingLocation = proposal.locationText?.trim() || null;
    const personName = found.meetingPerson?.trim().toLocaleLowerCase() ?? '';
    const existingIsPerson = !!existingLocation && !!personName &&
      (existingLocation.toLocaleLowerCase() === personName || personName.includes(existingLocation.toLocaleLowerCase()));
    return {
      ...proposal,
      summary: found.title,
      sourceText: proposal.sourceText || rawText,
      surfaceDate: found.date,
      dueDate: found.date,
      intendedTime: found.time,
      meetingKind: found.meetingKind,
      meetingPerson: found.meetingPerson,
      meetingAbout: found.meetingAbout,
      locationText: found.location ?? (existingIsPerson ? null : existingLocation),
      // Every captured commitment, including a call, keeps the day and time
      // the owner stated so Today can place it on the right day.
      timeRole: found.meetingKind === 'call' ? proposal.timeRole : 'event' as const,
      estimateMins: proposal.estimateMins ?? meetingDurationMins(source),
      legacyFields: {
        ...(proposal.legacyFields ?? {}),
        kind: 'meeting',
        meetingKind: found.meetingKind,
        actionConfidence: 'high',
      },
    };
  });

  if (!includeUncovered) return mapped;

  // A clear meeting sentence that the speech projection dropped completely
  // is still kept as a meeting proposal rather than silently lost.
  const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const covered = mapped.map((proposal) => normalize(proposal.sourceText ?? proposal.summary)).filter(Boolean);
  const rawSentences = rawText.split(/(?<=[.!?…])\s+|\r?\n+/).map((value) => value.trim()).filter(Boolean);
  const extras: CaptureProposalItem[] = [];
  rawSentences.forEach((sentence, index) => {
    const key = normalize(sentence);
    if (!key || covered.some((text) => text === key || text.includes(key) || key.includes(text))) return;
    // Only scan sentences that explicitly name a meeting-like commitment, so
    // ordinary call actions are never duplicated by learned-word rewrites.
    if (!/\b(?:meeting|appointment|inspection|viewing|site\s+visit|catch\s+up|booking|event)\b/i.test(sentence)) return;
    const found = detectCaptureMeetingFields(sentence, { todayIso });
    if (!found) return;
    extras.push({
      proposalId: `capture-meeting-${index}-${sentence.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`,
      operation: 'create',
      summary: found.title,
      sourceText: sentence,
      surfaceDate: found.date,
      dueDate: found.date,
      intendedTime: found.time,
      timeRole: found.meetingKind === 'call' ? 'act' : 'event',
      meetingKind: found.meetingKind,
      meetingPerson: found.meetingPerson,
      meetingAbout: found.meetingAbout,
      locationText: found.location ?? null,
      estimateMins: meetingDurationMins(sentence),
      blocked: false,
      blockReason: null,
      selected: true,
      status: 'pending',
      reason: 'meeting_intent',
      legacyFields: { kind: 'meeting', meetingKind: found.meetingKind, actionConfidence: 'high' },
    });
  });
  return [...mapped, ...extras];
}
