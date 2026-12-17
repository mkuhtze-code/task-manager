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

const SENDER_COMMITMENT = /^(?:i'll|i’ll|we'll|we’ll|i will|we will|i am going to|we are going to|i'm going to|i’m going to|we're going to|we’re going to)\s+(?:send|email|call|message|text|prepare|draft|write|create|make|finish|complete|check|inspect|measure|quote|invoice|order|book|schedule|confirm|chase|follow up|reply|respond|review|arrange|deliver|collect|pick up|pay|repair|replace|update|provide|supply|organise|organize|install|attend|meet|visit|bring|forward|return)\b/i;
const COMPLETED = /^(?:(?:i|we)(?: have|'ve| just)?\s+(?:sent|completed|finished|done|provided|attached|forwarded|paid|booked|confirmed|updated|repaired|installed)|this has been\s+(?:sent|completed|finished|provided|attached|forwarded|paid|booked|confirmed|updated|repaired|installed)|the (?:quote|invoice|work|job|documents?) (?:has|have) been\s+(?:sent|completed|finished|provided|attached|forwarded|paid|booked|confirmed|updated|repaired|installed)|the (?:work|job|quote|invoice) is\s+(?:complete|finished|done))\b/i;
const REQUEST = /^(?:(?:please\s+)?(?:could|can|would|will)\s+you\b|(?:i|we)\s+need\s+you\s+to\b|please\s+(?:send|email|call|prepare|draft|write|provide|supply|confirm|check|review|arrange|book|schedule|pay|complete|finish|forward|reply|respond|quote|invoice|order|install|repair|replace|update|deliver|collect|attend|visit)\b|(?:send|email|call|message|text|prepare|draft|write|create|make|finish|complete|check|inspect|measure|quote|invoice|order|book|schedule|confirm|chase|follow up|reply|respond|review|arrange|deliver|collect|pick up|pay|repair|replace|update|provide|supply|organise|organize|install|attend|meet|visit|bring|forward|return)\b)/i;
const QUESTION = /^(?:have you|has the|did you|do you know|are you|is the|when can|when will|what is|what's|where is|who is|could you tell me|can you confirm whether|do we have)\b/i;
const INFORMATION = /^(?:fyi\b|for your information\b|just to let you know\b|please find attached\b|attached (?:is|are)\b|here (?:is|are)\b|following up with the information\b|the (?:work|job|quote|invoice|documents?) (?:is|are|has been|have been)\b)/i;

export function classifyEmailAct(value: string): EmailActTriage {
  const text = value.trim().replace(/^[-*•\s]+/, '');
  if (!text) return { intent: 'unclear', responsibility: 'unclear', confidence: 0, explanation: 'No authored email text was available.' };
  if (SENDER_COMMITMENT.test(text)) return { intent: 'sender_commitment', responsibility: 'sender', confidence: 0.94, explanation: 'The sender describes an action they intend to perform.' };
  if (COMPLETED.test(text)) return { intent: 'completed_update', responsibility: 'none', confidence: 0.92, explanation: 'The sender reports work already completed.' };
  if (REQUEST.test(text)) return { intent: 'user_request', responsibility: 'user', confidence: 0.88, explanation: 'The sender makes a direct request or gives an actionable instruction.' };
  if (QUESTION.test(text) || /\?\s*$/.test(text)) return { intent: 'question', responsibility: 'unclear', confidence: 0.82, explanation: 'The sender asks for information; this is not automatically a task.' };
  if (INFORMATION.test(text)) return { intent: 'information', responsibility: 'none', confidence: 0.86, explanation: 'The sender is providing information or documents.' };
  return { intent: 'unclear', responsibility: 'unclear', confidence: 0.45, explanation: 'The sender intent or action owner is not explicit.' };
}

export function prepareEmailInterpretationText(rawText: string): string {
  // Subject is used for the task title, never as a standalone Capture action.
  return extractNewestEmailBody(rawText);
}

export type { InboundEmailContentInput, ParsedInboundEmail };
