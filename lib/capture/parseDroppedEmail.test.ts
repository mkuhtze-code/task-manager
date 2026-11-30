import { describe, expect, it } from 'vitest';
import { parseDroppedEmailText } from './parseDroppedEmail';

describe('dropped email parsing', () => {
  it('preserves subject, sender, date and body as Capture source text', () => {
    const email = parseDroppedEmailText({
      plain: [
        'From: Morgan Smith <morgan@example.com>',
        'To: me@example.com, Alex Lee <alex@example.com>',
        'Date: Mon, 30 Nov 2026 09:15:00 +1300',
        'Subject: Riverside inspection',
        '',
        'Can we meet at Riverside Apartments tomorrow at 10am?',
        'Please bring the revised quote.',
      ].join('\n'),
    });
    expect(email).not.toBeNull();
    expect(email?.subject).toBe('Riverside inspection');
    expect(email?.sender).toContain('Morgan Smith');
    expect(email?.attendees).toContain('Alex Lee <alex@example.com>');
    expect(email?.rawText).toContain('Subject: Riverside inspection');
    expect(email?.rawText).toContain('tomorrow at 10am');
    expect(email?.notes).toContain('morgan@example.com');
  });

  it('extracts useful text from HTML and retains a message link', () => {
    const email = parseDroppedEmailText({
      html: '<html><head><title>Work order</title></head><body><p>Please inspect the pump room.</p></body></html>',
      uriList: 'https://mail.example.com/message/123',
    });
    expect(email?.title).toBe('Work order');
    expect(email?.rawText).toContain('Please inspect the pump room.');
    expect(email?.messageUrl).toBe('https://mail.example.com/message/123');
  });

  it('returns null for an empty drag payload', () => {
    expect(parseDroppedEmailText({})).toBeNull();
  });
});
