import { describe, expect, it } from 'vitest';
import {
  TRADES,
  TRADE_LABELS,
  describeOnboardingAnswers,
  sanitizeOnboardingAnswers,
} from '@/lib/onboardingAnswers';
import { profileFromAnswers } from '@/lib/userProfile';
import { buildStarterPackSpec, buildTradeStarterTasks } from '@/lib/starterPack';
import { orderedTutorialsForTrade, tutorialSlugs, tutorials } from '@/lib/help/tutorials';
import type { OnboardingAnswers, Trade } from '@/lib/onboardingTypes';

function tradeAnswers(trade: Trade): OnboardingAnswers {
  return {
    role: 'professional',
    workType: 'trades_field',
    trade,
    carryStyle: 'unsure',
  };
}

describe('trade choice in the welcome setup', () => {
  it('offers the seven trade options with plain labels', () => {
    expect(TRADES).toEqual([
      'roofing',
      'building',
      'plumbing',
      'electrical',
      'landscaping',
      'painting',
      'other',
    ]);
    expect(TRADE_LABELS.roofing).toBe('Roofing');
  });

  it('keeps a valid trade answer and drops an unknown one', () => {
    expect(sanitizeOnboardingAnswers(tradeAnswers('roofing'))).toEqual(tradeAnswers('roofing'));
    const invalid = sanitizeOnboardingAnswers({
      role: 'professional',
      workType: 'trades_field',
      trade: 'welding',
      carryStyle: 'unsure',
    });
    expect(invalid?.trade).toBeUndefined();
  });

  it('stores the trade on the profile and in setup text', () => {
    const answers = tradeAnswers('plumbing');
    const profile = profileFromAnswers(answers);
    expect(profile.trade).toBe('plumbing');
    expect(profile.workType).toBe('trades_field');
    expect(profile.jobsEmphasis).toBe('heavy');
    expect(describeOnboardingAnswers(answers)).toContain('Trade: Plumbing');
  });
});

describe('starter tasks follow the trade', () => {
  it('gives roofing the real-day sample tasks', () => {
    const answers = tradeAnswers('roofing');
    const spec = buildStarterPackSpec(answers, profileFromAnswers(answers));
    expect(spec.tasks.map((task) => task.text)).toEqual([
      'Order 6 sheets',
      'Follow up quote for Julian',
      'Measure at 29 Maritime',
    ]);
  });

  it('gives every trade three or four sample tasks and no blank starter', () => {
    for (const trade of TRADES) {
      const answers = tradeAnswers(trade);
      const spec = buildStarterPackSpec(answers, profileFromAnswers(answers));
      const texts = spec.tasks.map((task) => task.text);
      expect(texts.length).toBeGreaterThanOrEqual(3);
      expect(texts.length).toBeLessThanOrEqual(4);
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts.every((text) => text.trim().length > 3)).toBe(true);
      expect(spec.welcomeLine).toMatch(/Change or delete/);
    }
    // Samples are copies so editing one never changes the stored template.
    const first = buildTradeStarterTasks('roofing');
    first[0].text = 'Changed';
    expect(buildTradeStarterTasks('roofing')[0].text).toBe('Order 6 sheets');
  });

  it('falls back to the other trade samples for an unknown trade', () => {
    const fallback = buildTradeStarterTasks('welding' as Trade);
    expect(fallback).toEqual(buildTradeStarterTasks('other'));
    expect(fallback.length).toBeGreaterThanOrEqual(3);
  });
});

describe('tutorial order follows the trade', () => {
  it('keeps every tutorial and reorders them per trade', () => {
    const defaultOrder = tutorials.map((tutorial) => tutorial.slug);
    for (const trade of TRADES) {
      const ordered = orderedTutorialsForTrade(trade);
      expect(ordered.map((tutorial) => tutorial.slug).sort()).toEqual([...tutorialSlugs].sort());
    }
    expect(orderedTutorialsForTrade('roofing')[2].slug).toBe('offline-sync');
    expect(orderedTutorialsForTrade('building')[0].slug).toBe('call-to-job');
    expect(orderedTutorialsForTrade('plumbing')[1].slug).toBe('client-call-site-meeting');
    expect(orderedTutorialsForTrade('electrical')[0].slug).toBe('keep-calendar-honest');
    expect(orderedTutorialsForTrade('landscaping')[0].slug).toBe('shape-your-day');
    expect(orderedTutorialsForTrade(null).map((tutorial) => tutorial.slug)).toEqual(defaultOrder);
    expect(orderedTutorialsForTrade('welding').map((tutorial) => tutorial.slug)).toEqual(defaultOrder);
  });
});
