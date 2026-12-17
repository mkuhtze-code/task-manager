import { describe, expect, it } from 'vitest';
import { parseInboundEmail } from '../inboundEmailContent';

describe('parseInboundEmail', () => {
  it('uses a meaningful subject and strips Outlook signature and footer links from the request', () => {
    const parsed = parseInboundEmail({
      subject: 'Re: Fwd: Roof leak at 42 Main St',
      from: 'client@example.com',
      receivedAt: '2026-12-17T08:43:00.000Z',
      text: [
        'Hi Mike,',
        '',
        'Could you please inspect the roof leak at 42 Main Street and send a quote by Friday?',
        '',
        'Thanks,',
        'Client',
        'Get Outlook for Android<https://aka.ms/AAexample>',
      ].join('\n'),
    });
    expect(parsed.subject).toBe('Roof leak at 42 Main St');
    expect(parsed.title).toBe('Roof leak at 42 Main St');
    expect(parsed.authoredText).toContain('inspect the roof leak');
    expect(parsed.authoredText).not.toMatch(/Get Outlook|aka\.ms|Thanks,/i);
    expect(parsed.summary).toContain('inspect the roof leak');
    expect(parsed.readableBody).not.toContain('aka.ms');
  });

  it('falls back to the main request sentence when the subject is only a forward prefix', () => {
    const parsed = parseInboundEmail({
      subject: 'Fwd:',
      text: 'Hi,\n\nPlease call Ben about the revised quote tomorrow morning.\n\nSent from my iPhone',
    });
    expect(parsed.title).toBe('Please call Ben about the revised quote tomorrow morning.');
    expect(parsed.authoredText).not.toContain('Sent from my iPhone');
    expect(parsed.title).not.toMatch(/Sent from my iPhone/i);
  });

  it('reads the forwarded message when the outer body is only FYI and a phone footer', () => {
    const parsed = parseInboundEmail({
      subject: 'Fwd: Warranty documents',
      from: 'owner@example.com',
      receivedAt: '2026-12-17T08:43:00.000Z',
      text: [
        'FYI',
        '',
        'Get Outlook for Android<https://aka.ms/AAexample>',
        '',
        '---------- Forwarded message ---------',
        'From: builder@example.com',
        'Sent: Wednesday, 16 December 2026 4:15 PM',
        'To: owner@example.com',
        'Subject: Material warranty documents',
        '',
        'Could you please send through the material warranty documents by Friday?',
        '',
        'Sent from my iPhone',
      ].join('\n'),
    });
    expect(parsed.forwarded).toBe(true);
    expect(parsed.subject).toBe('Material warranty documents');
    expect(parsed.title).toBe('Material warranty documents');
    expect(parsed.authoredText).toContain('send through the material warranty documents by Friday');
    expect(parsed.authoredText).not.toMatch(/Get Outlook|Sent from my iPhone|aka\.ms/i);
    expect(parsed.summary).toContain('material warranty documents');
  });

  it('keeps older quoted replies in the readable thread but out of the title and request', () => {
    const parsed = parseInboundEmail({
      subject: 'Re: Quote follow-up',
      text: [
        'Please send the revised quote by Friday.',
        '',
        'On Monday, Alex wrote:',
        '> Can you send the old quote?',
        '> Old price was $500.',
      ].join('\n'),
    });
    expect(parsed.title).toBe('Quote follow-up');
    expect(parsed.authoredText).toBe('Please send the revised quote by Friday.');
    expect(parsed.readableBody).toContain('On Monday, Alex wrote:');
  });

  it('never turns a footer-only message into a title or summary', () => {
    const parsed = parseInboundEmail({
      subject: '',
      text: 'Get Outlook for Android<https://aka.ms/AAexample>',
    });
    expect(parsed.authoredText).toBe('');
    expect(parsed.summary).toBe('');
    expect(parsed.title).toBe('Email');
    expect(parsed.readableBody).not.toContain('Get Outlook');
  });

  it('removes confidentiality disclaimers before choosing the request', () => {
    const parsed = parseInboundEmail({
      subject: 'Invoice query',
      text: [
        'Please confirm the invoice total by Thursday.',
        '',
        'This email and any attachments is confidential. If you received this email in error, delete it.',
      ].join('\n'),
    });
    expect(parsed.authoredText).toBe('Please confirm the invoice total by Thursday.');
    expect(parsed.title).toBe('Invoice query');
  });
});
