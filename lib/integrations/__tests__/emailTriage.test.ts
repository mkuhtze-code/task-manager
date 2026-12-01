import { describe, expect, it } from 'vitest';
import { classifyEmailAct, extractNewestEmailBody, prepareEmailInterpretationText } from './emailTriage';

describe('inbound email triage', () => {
  it('keeps only the newest authored reply for interpretation', () => {
    const raw = 'Subject: Quote\nFrom: client@example.com\n\nPlease send the revised quote by Friday.\n\nOn Monday, Alex wrote:\n> Can you send the old quote?';
    expect(extractNewestEmailBody(raw)).toBe('Please send the revised quote by Friday.');
  });
  it('retains the subject as context but never includes sender metadata as body instructions', () => {
    expect(prepareEmailInterpretationText('Subject: Warranty\nFrom: client@example.com\n\nPlease send the warranty documents.'))
      .toBe('Subject: Warranty\n\nPlease send the warranty documents.');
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
