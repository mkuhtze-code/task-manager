import { parseInboundEmail, type InboundEmailContentInput, type ParsedInboundEmail } from './inboundEmailContent';

export type EmailActIntent = 'user_request' | 'sender_commitment' | 'completed_update' | 'question' | 'information' | 'unclear';
export type EmailActTriage = {
  intent: EmailActIntent;
  responsibility: 'user' | 'sender' | 'none' | 'unclear';
  confidence: number;
  explanation: string;
};

/** Split the webhook's "Subject/From + blank line + body" audit text. */
export function parseRawInboundEmail(rawText: string): ParsedInboundEmail {
  const normalised = rawText.replace(/\r\n?/g, '\n');
  const boundary = /\n\n/.exec(normalised);
  const prefix = boundary ? normalised.slice(0, boundary.index) : '';
  const hasHeaders = !!boundary && /^(?:subject|from|to|date|cc|reply-to):/im.test(prefix);
  const header = (name: string) => prefix.match(new RegExp('^' + name + ':\\s*(.*)$', 'im'))?.[1]?.trim() ?? '';
  const body = hasHeaders && boundary ? normalised.slice(boundary.index + 2) : normalised;
  return parseInboundEmail({
    subject: hasHeaders ? header('Subject') : '',
    from: hasHeaders ? header('From') : '',
    receivedAt: hasHeaders ? header('Date') || null : null,
    text: body,
  });
}

export function extractNewestEmailBody(rawText: string): string {
  return parseRawInboundEmail(rawText).authoredText;
}

// ── Clause-level act evidence ───────────────────────────────────────────
// Patterns are unanchored to the start of the whole email: people put a
// greeting or a sentence of context before the real request. Each clause is
// classified on its own, then the email act is chosen from the evidence.
const ACTION_VERB = '(?:send|email|call|ring|phone|message|text|prepare|draft|write|create|make|finish|complete|check|inspect|measure|quote|invoice|order|book|schedule|confirm|chase|follow\\s+up|reply|respond|review|arrange|deliver|collect|pick\\s+up|pay|repair|replace|update|provide|supply|organi[sz]e|install|attend|meet|visit|bring|forward|return|fix|clean|remove|sort|review|sign|approve|lodge|submit|renew|refund|issue|provide|resend|pass\\s+on|drop\\s+off|come\\s+(?:out|over|in)|look\\s+at)';
const ACTION_PAST = '(?:sent|completed|finished|done|provided|supplied|attached|forwarded|paid|booked|confirmed|updated|repaired|installed|replaced|cleaned|removed|fixed|ordered|delivered|collected|submitted|signed|approved|lodged|renewed|refunded|issued|organi[sz]ed|reviewed|checked|inspected|measured|quoted|invoiced|scheduled|arranged|met|visited|brought|returned|picked\\s+up|dropped\\s+off|replied|responded)';

const POLITE_REQUEST = new RegExp(
  String.raw`\b(?:could|can|would|will)\s+(?:you|someone)\s+(?:please\s+|kindly\s+|possibly\s+|just\s+)?(?:(?:also|please)\s+)?${ACTION_VERB}\b`,
  'i',
);
const PLEASE_REQUEST = new RegExp(
  String.raw`\bplease\s+(?:kindly\s+)?(?:also\s+)?${ACTION_VERB}\b`,
  'i',
);
const NEED_YOU_REQUEST = new RegExp(
  String.raw`\b(?:i|we)\s+(?:need|want|would\s+like|'d\s+like|’d\s+like)\s+(?:you|someone)\s+to\s+${ACTION_VERB}\b`,
  'i',
);
const IMPERATIVE_START = new RegExp(String.raw`^${ACTION_VERB}\b`, 'i');
const SENDER_COMMITMENT = new RegExp(
  String.raw`\b(?:i|we)(?:'ll|’ll|\s+will|\s+am\s+going\s+to|'m\s+going\s+to|’m\s+going\s+to|\s+are\s+going\s+to|'re\s+going\s+to|’re\s+going\s+to|\s+plan\s+to|\s+intend\s+to|\s+shall)\s+(?:also\s+|just\s+|get\s+)?${ACTION_VERB}\b`,
  'i',
);
const SENDER_COMMITMENT_GOING = /\b(?:i|we)\s+(?:am|are|'m|'re|’m|’re)\s+going\s+to\s+(?:get\s+.+?\s+(?:sorted|fixed|done)|[a-z]+\s+)/i;
const COMPLETED_FIRST_PERSON = new RegExp(
  String.raw`\b(?:i|we)(?:['’]ve|\s+(?:have|had|just|already|recently))*\s+(?:already\s+|just\s+)?${ACTION_PAST}\b`,
  'i',
);
const COMPLETED_PASSIVE = new RegExp(
  String.raw`\b(?:has|have|had|was|were)\s+been\s+${ACTION_PAST}\b|\bthe\s+(?:quote|invoice|work|job|documents?|report|claim|order|part|parts|materials?)\s+(?:is|are)\s+(?:complete|completed|finished|done|ready|sent|attached)\b`,
  'i',
);
const QUESTION_START = /^(?:have you|has the|did you|do you|does the|are you|is the|was the|can you tell|when can|when will|when is|when are|what is|what's|what are|where is|where are|who is|who will|could you tell|would you mind telling|any idea|did the|has it|is it|are they|is there|are there)\b/i;
const INFO_QUESTION = /\b(?:could|can|would|will)\s+you\s+(?:please\s+)?(?:tell|let\s+me\s+know|advise|confirm\s+(?:whether|if)|explain|clarify)\b/i;
const INFORMATION_START = /^(?:fyi\b|for your information\b|just to let you know\b|just an update\b|quick update\b|please find attached\b|attached (?:is|are)\b|please see (?:attached|below)\b|see attached\b|here (?:is|are)\b|following up with the information\b|forwarding (?:this|below)\b|sharing (?:this|these)\b)/i;
const GREETING = /^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|dear)\b[^.!?\n]{0,60}[,!:]?\s*$/i;
const SIGN_OFF = /^(?:thanks|thank you|many thanks|cheers|kind regards|regards|best regards|best|sent from my .*|get outlook for .*)[,.!]?$/i;
const HEDGE = /\b(?:maybe|perhaps|possibly|probably|might|may|not\s+sure|unsure|hopefully|when\s+i\s+can|if\s+i\s+get\s+a\s+chance|at\s+some\s+point|one\s+day|someday|soon|later)\b/i;
const VAGUE_DEADLINE_NO_OWNER = /^(?:need|needs|required|must\s+be|should\s+be|has\s+to\s+be)\b/i;

type ClauseEvidence = {
  clause: string;
  intent: EmailActIntent;
  signals: string[];
  hedge: boolean;
  question: boolean;
};

function splitClauses(value: string): string[] {
  return value
    .replace(/\r\n?/g, '\n')
    .split(/\n+|(?<=[.!?])\s+/)
    .map((part) => part.trim().replace(/^[-*•\s]+/, '').trim())
    .map((part) => part.replace(/^(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|dear)\b[^.!?\n]{0,60}[,!:]\s*/i, '').trim())
    .filter((part) => part.length >= 2 && !GREETING.test(part) && !SIGN_OFF.test(part));
}

function evaluateClause(clause: string): ClauseEvidence | null {
  const question = /\?\s*$/.test(clause) || QUESTION_START.test(clause) || INFO_QUESTION.test(clause);
  const hedge = HEDGE.test(clause);
  const signals: string[] = [];

  // Explicit information prefixes first: "Please find attached" is not a request.
  if (INFORMATION_START.test(clause)) {
    return { clause, intent: 'information', signals: ['explicit information phrase'], hedge, question: false };
  }
  // Information questions ("Can you tell me when...") are questions, not tasks.
  if (INFO_QUESTION.test(clause)) {
    return { clause, intent: 'question', signals: ['asks for information'], hedge, question: true };
  }
  // Completed reports before request: "I've sent it, thanks".
  if (COMPLETED_PASSIVE.test(clause)) {
    signals.push('passive completed report');
    if (/\b(?:already|just|now|today|yesterday)\b/i.test(clause)) signals.push('time evidence');
    return { clause, intent: 'completed_update', signals, hedge, question };
  }
  if (COMPLETED_FIRST_PERSON.test(clause)) {
    // Avoid treating "I've checked and need you to..." as only completed.
    if (NEW_REQUEST_IN_CLAUSE(clause)) {
      // fall through to request checks below
    } else {
      signals.push('first-person completed report');
      if (/\b(?:already|just|now|today|yesterday)\b/i.test(clause)) signals.push('time evidence');
      return { clause, intent: 'completed_update', signals, hedge, question };
    }
  }

  // Direct requests: polite question form, please + verb, need you to, or a
  // clear imperative at the start of a clause.
  const polite = POLITE_REQUEST.exec(clause);
  if (polite) {
    signals.push('polite request frame');
    if (/\bplease\b/i.test(clause)) signals.push('explicit please');
    if (/\b(?:could|would)\b/i.test(polite[0])) signals.push('courteous modal');
    const verb = clause.slice(polite.index + polite[0].length - 1).match(/^[a-z]+(?:\s+[a-z]+)?/i)?.[0];
    if (verb) signals.push(`action verb: ${verb.split(/\s+/)[0].toLowerCase()}`);
    return { clause, intent: 'user_request', signals, hedge, question: /\?\s*$/.test(clause) };
  }
  const please = PLEASE_REQUEST.exec(clause);
  if (please) {
    signals.push('please request frame');
    if (/\bkindly\b/i.test(clause)) signals.push('kindly');
    return { clause, intent: 'user_request', signals, hedge, question };
  }
  const needYou = NEED_YOU_REQUEST.exec(clause);
  if (needYou) {
    signals.push('explicit request to recipient');
    return { clause, intent: 'user_request', signals, hedge, question };
  }
  if (!VAGUE_DEADLINE_NO_OWNER.test(clause) && IMPERATIVE_START.test(clause)) {
    signals.push('imperative action at clause start');
    if (/\b(?:today|tomorrow|by\s+\w+|before\s+\w+|asap|please)\b/i.test(clause)) signals.push('clear timing or politeness');
    return { clause, intent: 'user_request', signals, hedge, question };
  }

  // Sender commitments: "I'll send...", "We will..." not addressed to the owner.
  if (SENDER_COMMITMENT.test(clause) || SENDER_COMMITMENT_GOING.test(clause)) {
    signals.push('first-person future commitment');
    if (/\b(?:i'll|i’ll|we'll|we’ll|will)\b/i.test(clause)) signals.push('explicit future modal');
    else signals.push('going-to form');
    return { clause, intent: 'sender_commitment', signals, hedge, question };
  }

  if (question) {
    signals.push(/\?\s*$/.test(clause) ? 'question mark' : 'question word');
    if (QUESTION_START.test(clause)) signals.push('information question start');
    return { clause, intent: 'question', signals, hedge, question: true };
  }

  // A bare action verb with an unknown owner stays unclear.
  if (new RegExp(String.raw`\b${ACTION_VERB}\b`, 'i').test(clause)) {
    signals.push('action verb without an explicit owner');
    return { clause, intent: 'unclear', signals, hedge, question };
  }
  return null;
}

function NEW_REQUEST_IN_CLAUSE(clause: string): boolean {
  return POLITE_REQUEST.test(clause) || PLEASE_REQUEST.test(clause) || NEED_YOU_REQUEST.test(clause);
}

function clampConfidence(value: number): number {
  return Math.max(0.2, Math.min(0.98, Math.round(value * 100) / 100));
}

function score(intent: EmailActIntent, evidence: ClauseEvidence[], chosen: ClauseEvidence): number {
  const signals = chosen.signals.length;
  const hedgePenalty = chosen.hedge ? 0.22 : 0;
  const multi = evidence.length > 1 ? 0.02 : 0;
  switch (intent) {
    case 'user_request': {
      let value = 0.62;
      if (chosen.signals.includes('polite request frame')) value += 0.12;
      if (chosen.signals.includes('explicit please')) value += 0.05;
      if (chosen.signals.includes('please request frame')) value += 0.1;
      if (chosen.signals.includes('explicit request to recipient')) value += 0.13;
      if (chosen.signals.includes('imperative action at clause start')) value += 0.09;
      if (chosen.signals.includes('clear timing or politeness')) value += 0.04;
      if (chosen.signals.includes('courteous modal')) value += 0.03;
      value += Math.min(0.06, signals * 0.015) + multi;
      // A direct request carrying a question mark is still a request, but slightly less crisp.
      if (chosen.question) value -= 0.02;
      return clampConfidence(value - hedgePenalty);
    }
    case 'sender_commitment': {
      let value = 0.66;
      if (chosen.signals.includes('explicit future modal')) value += 0.12;
      if (chosen.signals.includes('first-person future commitment')) value += 0.08;
      value += Math.min(0.06, signals * 0.02) + multi;
      return clampConfidence(value - hedgePenalty);
    }
    case 'completed_update': {
      let value = 0.7;
      if (chosen.signals.includes('first-person completed report')) value += 0.1;
      if (chosen.signals.includes('passive completed report')) value += 0.07;
      if (chosen.signals.includes('time evidence')) value += 0.04;
      value += Math.min(0.04, signals * 0.015) + multi;
      return clampConfidence(value - hedgePenalty);
    }
    case 'question': {
      let value = 0.58;
      if (chosen.signals.includes('question mark')) value += 0.08;
      if (chosen.signals.includes('question word')) value += 0.07;
      if (chosen.signals.includes('information question start')) value += 0.1;
      if (chosen.signals.includes('asks for information')) value += 0.09;
      value += Math.min(0.04, signals * 0.015) + multi;
      return clampConfidence(value - hedgePenalty);
    }
    case 'information': {
      let value = 0.68;
      if (chosen.signals.includes('explicit information phrase')) value += 0.14;
      value += Math.min(0.04, signals * 0.02) + multi;
      return clampConfidence(value - hedgePenalty);
    }
    default: {
      let value = 0.32;
      if (chosen.signals.includes('action verb without an explicit owner')) value += 0.12;
      if (chosen.hedge) value += 0.03;
      return clampConfidence(value);
    }
  }
}

const RESPONSIBILITY: Record<EmailActIntent, EmailActTriage['responsibility']> = {
  user_request: 'user',
  sender_commitment: 'sender',
  completed_update: 'none',
  question: 'unclear',
  information: 'none',
  unclear: 'unclear',
};

export function classifyEmailAct(value: string): EmailActTriage {
  const text = value.trim().replace(/^[-*•\s]+/, '');
  if (!text) {
    return {
      intent: 'unclear', responsibility: 'unclear', confidence: 0,
      explanation: 'No authored email text was available.',
    };
  }
  const clauses = splitClauses(text);
  const evidence = clauses
    .map((clause) => evaluateClause(clause))
    .filter((item): item is ClauseEvidence => item !== null);

  if (evidence.length === 0) {
    return {
      intent: 'unclear', responsibility: 'unclear', confidence: 0.26,
      explanation: 'No explicit request, commitment, completed update or question was found in the authored text.',
    };
  }

  // Choose the strongest actionable act for the owner. A completed update or
  // question in one clause must not be hidden by a hedge elsewhere.
  const firstOf = (intent: EmailActIntent) => evidence.find((item) => item.intent === intent);
  const request = firstOf('user_request');
  const completed = firstOf('completed_update');
  const sender = firstOf('sender_commitment');
  const question = firstOf('question');
  const info = firstOf('information');
  const unclear = firstOf('unclear');

  let chosen: ClauseEvidence;
  if (request && !request.hedge) chosen = request;
  else if (completed) chosen = completed;
  else if (request) chosen = request;
  else if (sender) chosen = sender;
  else if (question) chosen = question;
  else if (info) chosen = info;
  else chosen = unclear!;

  // A direct, polite request wins even beside context clauses.
  const intent = chosen.intent;
  const confidence = score(intent, evidence, chosen);
  const position = clauses.indexOf(chosen.clause) + 1;
  const where = clauses.length > 1 ? ` in clause ${position} of ${clauses.length}` : '';
  const explanation = intent === 'user_request'
    ? `The sender makes a direct request or gives an actionable instruction${where} (${chosen.signals.join(', ')}).`
    : intent === 'sender_commitment'
      ? `The sender describes an action they intend to perform${where} (${chosen.signals.join(', ')}).`
      : intent === 'completed_update'
        ? `The sender reports work already completed${where} (${chosen.signals.join(', ')}).`
        : intent === 'question'
          ? `The sender asks for information${where}; this is not automatically a task.`
          : intent === 'information'
            ? `The sender is providing information or documents${where}.`
            : `The sender intent or action owner is not explicit${where}.`;
  return {
    intent,
    responsibility: RESPONSIBILITY[intent],
    confidence,
    explanation,
  };
}

export function prepareEmailInterpretationText(rawText: string): string {
  // Subject is used for the task title, never as a standalone Capture action.
  return extractNewestEmailBody(rawText);
}

export type { InboundEmailContentInput, ParsedInboundEmail };
