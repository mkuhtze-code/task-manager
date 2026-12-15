import { describe, expect, it } from 'vitest';
import { teamTaskOffer } from '@/lib/email/templates';

describe('teamTaskOffer email', () => {
  it('links to Today with the pushed task and says it is already waiting there', () => {
    const content = teamTaskOffer({
      teamName: 'Crew',
      title: 'Order tiles',
      fromName: 'Alex',
      todayUrl: 'https://www.dokkit.space/app/?task=task-1',
    });

    expect(content.subject).toBe('Alex gave you a task in Crew');
    expect(content.text).toContain('It is waiting in your Today, marked new.');
    expect(content.text).toContain('https://www.dokkit.space/app/?task=task-1');
    expect(content.html).toContain('href="https://www.dokkit.space/app/?task=task-1"');
    expect(content.html).toContain('Open Today');
    expect(content.html).not.toContain('/teams/');
    expect(content.text).not.toContain('Nothing is added');
  });
});
