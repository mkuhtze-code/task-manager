import { describe, expect, it } from 'vitest';
import { classifyEmailAct, extractNewestEmailBody, prepareEmailInterpretationText } from '../emailTriage';

describe('inbound email triage', () => {
  it('keeps only the newest authored reply for interpretation', () => {
    const raw = 'Subject: Quote\nFrom: client@example.com\n\nPlease send the revised quote by Friday.\n\nOn Monday, Alex wrote:\n> Can you send the old quote?';
    expect(extractNewestEmailBody(raw)).toBe('Please send the revised quote by Friday.');
  });
  it('preserves a plain-text first paragraph when there are no transport headers', () => {
    expect(extractNewestEmailBody('Please review the quote.\n\nCall Ben after lunch.'))
      .toBe('Please review the quote.\n\nCall Ben after lunch.');
  });
  it('reads the forwarded message body when the outer note is only FYI', () => {
    const raw = 'Subject: Fwd: Quote\nFrom: miles@example.com\n\nFYI\n\n---------- Forwarded message ---------\nFrom: client@example.com\nDate: Tue\nSubject: Quote\nTo: miles@example.com\n\nPlease send the revised quote by Friday.';
    expect(extractNewestEmailBody(raw)).toBe('Please send the revised quote by Friday.');
  });

  it('reads the message inside a Begin forwarded message envelope', () => {
    const raw = 'Subject: Fwd: Quote\nFrom: miles@example.com\n\nPlease see below.\n\nBegin forwarded message:\nFrom: client@example.com\nSubject: Quote\n\nPlease send the revised quote by Friday.';
    expect(extractNewestEmailBody(raw)).toBe('Please send the revised quote by Friday.');
  });
  it('does not let an action-like subject become a task when the body is informational', () => {
    expect(prepareEmailInterpretationText('Subject: Call Ben tomorrow\nFrom: client@example.com\n\nFYI, the quote is attached.'))
      .toBe('FYI, the quote is attached.');
  });
  it('assigns a direct request to the recipient', () => {
    expect(classifyEmailAct('Could you please send the revised quote by Friday?')).toMatchObject({ intent: 'user_request', responsibility: 'user' });
  });
  it('does not turn a sender commitment into recipient work', () => {
    expect(classifyEmailAct("I'll send the revised quote by Friday.")).toMatchObject({ intent: 'sender_commitment', responsibility: 'sender' });
  });
  it('recognises completed work as an update', () => {
    expect(classifyEmailAct("I've sent the compliance documents.")).toMatchObject({ intent: 'completed_update', responsibility: 'none' });
  });
  it('recognises simple past-tense sender updates', () => {
    expect(classifyEmailAct('I sent the revised quote yesterday.')).toMatchObject({ intent: 'completed_update', responsibility: 'none' });
  });
  it('recognises plural sender commitments', () => {
    expect(classifyEmailAct('We will send the revised quote tomorrow.')).toMatchObject({ intent: 'sender_commitment', responsibility: 'sender' });
  });
  it('does not assign vague deadlines to the recipient without an explicit request', () => {
    expect(classifyEmailAct('Need the quote by Friday.')).toMatchObject({ intent: 'unclear', responsibility: 'unclear' });
  });
  it('does not turn an information question into a task', () => {
    expect(classifyEmailAct('Have you received the quote?')).toMatchObject({ intent: 'question', responsibility: 'unclear' });
  });
  it('recognises informational attachments', () => {
    expect(classifyEmailAct('Please find attached the job photos.')).toMatchObject({ intent: 'information', responsibility: 'none' });
  });
  it('keeps ambiguous language explicit instead of guessing an owner', () => {
    expect(classifyEmailAct('The quote should be sorted soon.')).toMatchObject({ intent: 'unclear', responsibility: 'unclear' });
  });
});
