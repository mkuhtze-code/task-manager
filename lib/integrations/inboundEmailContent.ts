/**
 * Deterministic understanding of an email sent or forwarded to Dokkit.
 *
 * The readable thread is kept as evidence. A narrower authored message is used
 * to choose the title, summary and Capture input. Older quoted replies are
 * history; the message the owner forwarded is the email they asked Dokkit to
 * read.
 */

export type InboundEmailContentInput = {
  subject?: string | null;
  from?: string | null;
  receivedAt?: string | null;
  text?: string | null;
};

export type ParsedInboundEmail = {
  subject: string;
  from: string | null;
  receivedAt: string | null;
  /** Subject when meaningful, otherwise the main request sentence. */
  title: string;
  /** Short, readable answer to "what is this email about?". */
  summary: string;
  /** Newest authored request text, with quote history and signatures removed. */
  authoredText: string;
  /** Clean readable thread retained for the Info / full-email view. */
  readableBody: string;
  /** True when the useful message came from inside a forwarded envelope. */
  forwarded: boolean;
};

const SIGN_OFF = /^(?:thanks|thank you|many thanks|cheers|kind regards|regards|best regards|best|sent from my .*)[,.!]?$/i;
const GREETING = /^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|dear)\b[^.!?\n]{0,60}[,!:]?\s*$/i;
const GENERIC_SUBJECT = /^(?:email|message|mail|inbox|no subject|untitled|forwarded (?:message|email)|fwd?|re)$/i;
const TRAILER_LINE = /^(?:get outlook for (?:android|ios|mac|windows)|sent from (?:my|mail|outlook)|please consider the environment|caution:\s*this email originated|this e-?mail(?: and any (?:attachments|files))? (?:is|are|contains|contain|and any files transmitted with it contain) confidential|this e-?mail and any (?:attachments|files)|the information (?:in|contained in) this email|if you (?:are|have) received this (?:email|message) in error|confidentiality (?:notice|disclaimer)|disclaimer:)/i;
const SIGNATURE_TAIL = /confidential|unsubscribe|please notify|notify the sender|intended recipient|named addressee|www\.|https?:\/\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\+?\d[\d()\s-]{7,}/i;
const REQUEST_SIGNAL = /\b(?:please|kindly|could you|can you|would you|will you|need you to|i need|we need|send|email|call|ring|phone|text|message|book|schedule|quote|invoice|order|pay|fix|repair|replace|check|inspect|measure|review|confirm|arrange|prepare|provide|supply|deliver|collect|pick up|install|attend|visit|complete|finish|chase|follow up|reply|respond|update|sort|organi[sz]e|clean|remove|come (?:out|over|in)|look at)\b/i;
const NON_REQUEST = /^(?:fyi|for your information|just to let you know|see below|please see below|forwarding (?:this|below)|forwarded|thanks|thank you|cheers|hi|hello|hey|good (?:morning|afternoon|evening))\b[\s.!?,:-]*$/i;
const BARE_LINK = /^(?:<)?https?:\/\/\S+(?:>)?$/i;

function normaliseNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function cleanLine(value: string): string {
  return value.replace(/[ \t]+/g, ' ').trim();
}

/** Remove the trailer/signature tail while keeping requests above it. */
function stripFooter(text: string): string {
  const lines = normaliseNewlines(text).split('\n');
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = cleanLine(lines[index]);
    const lower = line.toLowerCase();
    if (/^--\s*$/.test(line) || /^_{5,}$/.test(line)) break;
    if (TRAILER_LINE.test(lower)) break;
    if (/^get outlook for /i.test(lower)) break;
    if (/^<https?:\/\/aka\.ms\//i.test(line)) continue;
    if (/^sent from my /i.test(lower)) break;
    if (/^confidential(?:ity)?\b/i.test(lower)) break;
    // An exact sign-off followed by only a short signature block is the tail.
    if (SIGN_OFF.test(line) && line.split(/\s+/).length <= 4) {
      const tail = lines.slice(index + 1).map(cleanLine).filter(Boolean);
      if (tail.length > 0 && tail.length <= 25) {
        const rest = tail.join(' ');
        if (SIGNATURE_TAIL.test(rest) || !REQUEST_SIGNAL.test(rest) ||
            (tail.length <= 8 && tail.every((item) => item.length <= 100 || BARE_LINK.test(item)))) {
          break;
        }
      }
    }
    kept.push(lines[index]);
  }
  return kept.join('\n');
}

function stripQuotedHistory(text: string): string {
  const lines = normaliseNewlines(text).split('\n');
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = cleanLine(lines[index]);
    if (/^-{2,}\s*(?:original message|forwarded message)\s*-{2,}$/i.test(line)) break;
    if (/^begin forwarded message:\s*$/i.test(line)) break;
    if (/^on .{3,200}wrote:\s*$/i.test(line)) break;
    if (/^(?:from|sent|to|subject):\s+/i.test(line)) break;
    if (/^>/.test(line)) break;
    kept.push(lines[index]);
  }
  return kept.join('\n');
}

function tidy(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function meaningfulSubject(raw: string | null | undefined): string {
  let value = (raw ?? '').replace(/\s+/g, ' ').trim();
  for (let index = 0; index < 6; index += 1) {
    const next = value.replace(/^(?:re|fwd?|fw)\s*:\s*/i, '').trim();
    if (next === value) break;
    value = next;
  }
  if (!value || GENERIC_SUBJECT.test(value) || TRAILER_LINE.test(value) || BARE_LINK.test(value) || /^https?:\/\//i.test(value)) {
    return '';
  }
  if (!/[\p{L}\p{N}]/u.test(value)) return '';
  // A single generic topic word ("Quote", "Invoice") does not describe the
  // action well enough to replace the request sentence. A request verb or a
  // two-word topic ("Roof repair") does.
  const words = value.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (words.length < 2) return '';
  return value.slice(0, 180);
}

function headerValue(block: string, names: string[]): string {
  for (const name of names) {
    const match = block.match(new RegExp('^\\s*' + name + '\\s*:\\s*(.+)$', 'im'));
    if (match?.[1]) return cleanLine(match[1]);
  }
  return '';
}

type ForwardBlock = { subject: string; from: string; sent: string; body: string; markerLine: number };

/** Read the first forwarded envelope, including Apple and Outlook forms. */
function extractForwarded(text: string): ForwardBlock | null {
  const lines = normaliseNewlines(text).split('\n');
  let marker = -1;
  let apple = false;
  for (let index = 0; index < lines.length; index += 1) {
    const line = cleanLine(lines[index]);
    if (/^-{2,}\s*forwarded message\s*-{2,}$/i.test(line)) { marker = index; break; }
    if (/^begin forwarded message:\s*$/i.test(line)) { marker = index; apple = true; break; }
    // Outlook mobile writes a line of underscores before an inline forward
    // envelope (From / Sent / Subject). Unlike quoted history, this is the
    // message the owner forwarded for Dokkit to read.
    if (/^_{5,}$/.test(line)) {
      const block = lines.slice(index + 1, index + 10).join('\n');
      if (/^from\s*:/im.test(block) && /^subject\s*:/im.test(block)) { marker = index; break; }
    }
  }
  if (marker < 0) return null;
  let cursor = marker + 1;
  while (cursor < lines.length && !cleanLine(lines[cursor])) cursor += 1;
  const headers: string[] = [];
  while (cursor < lines.length) {
    const line = cleanLine(lines[cursor]);
    if (!line) break;
    headers.push(line);
    cursor += 1;
  }
  const block = headers.join('\n');
  // Outlook sometimes has no blank line between the envelope and body.
  if (!/^subject\s*:/im.test(block) && !/^from\s*:/im.test(block)) {
    return { subject: '', from: '', sent: '', body: lines.slice(marker + 1).join('\n'), markerLine: marker };
  }
  let body = lines.slice(cursor).join('\n');
  if (apple) {
    // Apple's "Begin forwarded message" may have no blank line after headers;
    // the header-like lines are already consumed above.
    body = lines.slice(cursor).join('\n');
  }
  return {
    subject: headerValue(block, ['Subject']),
    from: headerValue(block, ['From']),
    sent: headerValue(block, ['Date', 'Sent']),
    body,
    markerLine: marker,
  };
}

function hasRequest(text: string): boolean {
  return text.split('\n').some((line) => {
    const value = cleanLine(line);
    return value.length > 0 && !GREETING.test(value) && !NON_REQUEST.test(value) && REQUEST_SIGNAL.test(value);
  });
}

function splitSentences(text: string): string[] {
  const paragraphs = normaliseNewlines(text)
    .replace(/(?:^|\n)\s*(?:>.*|[^\n]*wrote:\s*)\n?/g, '\n')
    .split(/\n+/)
    .map((line) => cleanLine(line))
    .filter(Boolean);
  const sentences: string[] = [];
  for (const line of paragraphs) {
    if (GREETING.test(line) || SIGN_OFF.test(line) || NON_REQUEST.test(line) || BARE_LINK.test(line)) continue;
    // Keep punctuation and split only on clear sentence ends.
    const parts = line.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [line];
    for (const part of parts) {
      const clean = cleanLine(part);
      if (clean.length >= 2 && !NON_REQUEST.test(clean) && !SIGN_OFF.test(clean)) sentences.push(clean);
    }
  }
  return sentences;
}

function chooseMainSentence(text: string): string {
  const sentences = splitSentences(text);
  if (!sentences.length) return '';
  const request = sentences.find((sentence) => REQUEST_SIGNAL.test(sentence) && !/\?\s*$/.test(sentence))
    ?? sentences.find((sentence) => REQUEST_SIGNAL.test(sentence));
  return (request ?? sentences[0]).slice(0, 240);
}

function makeSummary(text: string): string {
  const sentences = splitSentences(text);
  if (!sentences.length) return '';
  const main = sentences.find((sentence) => REQUEST_SIGNAL.test(sentence)) ?? sentences[0];
  const index = sentences.indexOf(main);
  const next = sentences[index + 1] && sentences[index + 1].length <= 180 ? ' ' + sentences[index + 1] : '';
  const summary = (main + next).replace(/\s+/g, ' ').trim();
  if (summary.length <= 320) return summary;
  return summary.slice(0, 317).replace(/\s+\S*$/, '') + '…';
}

/** Keep the whole thread readable while removing phone trailers and disclaimers. */
function readableThread(text: string): string {
  const lines = normaliseNewlines(text).split('\n').filter((raw) => {
    const line = cleanLine(raw);
    const lower = line.toLowerCase();
    if (TRAILER_LINE.test(lower) || /^get outlook for /i.test(lower) || /^this e-?mail\b/i.test(lower) || BARE_LINK.test(line)) return false;
    if (/^<https?:\/\/aka\.ms\//i.test(line)) return false;
    if (/^if you (?:are|have) received this (?:email|message) in error/i.test(lower)) return false;
    return true;
  });
  return tidy(lines.join('\n')).slice(0, 20_000);
}

export function parseInboundEmail(input: InboundEmailContentInput): ParsedInboundEmail {
  const source = normaliseNewlines(input.text ?? '');
  const readable = readableThread(source);
  const outerSubject = cleanLine(input.subject ?? '');
  const forward = extractForwarded(source);
  const outerRaw = forward ? normaliseNewlines(source).split('\n').slice(0, forward.markerLine).join('\n') : source;
  const outerCleaned = tidy(stripQuotedHistory(stripFooter(outerRaw)));
  const forwardBody = forward ? tidy(stripQuotedHistory(stripFooter(forward.body))) : '';
  const outerHasRealRequest = hasRequest(outerCleaned);
  const useInner = !!forward && !!forwardBody && !outerHasRealRequest;
  const authoredText = (useInner ? forwardBody : (outerCleaned || forwardBody || tidy(stripFooter(source)))).slice(0, 20_000);

  const innerSubject = meaningfulSubject(forward?.subject);
  const outerMeaningful = meaningfulSubject(outerSubject);
  // If the outer subject only says "Fwd: X", the real subject is on the envelope.
  const subject = (useInner ? (innerSubject || outerMeaningful) : (outerMeaningful || innerSubject)) || outerSubject || forward?.subject || '';
  const meaningful = meaningfulSubject(subject);
  const fallbackTitle = chooseMainSentence(authoredText);
  const title = (meaningful || fallbackTitle || 'Email').slice(0, 180);
  const summary = makeSummary(authoredText);
  const from = forward?.from || cleanLine(input.from ?? '') || null;
  const receivedAt = input.receivedAt ?? null;
  return {
    subject: subject.slice(0, 1000),
    from,
    receivedAt,
    title,
    summary,
    authoredText,
    readableBody: readable,
    forwarded: useInner,
  };
}

/** True when a subject can label a single task without hiding the body. */
export function isMeaningfulEmailSubject(subject: string | null | undefined): boolean {
  return !!meaningfulSubject(subject);
}
