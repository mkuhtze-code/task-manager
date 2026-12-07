import { describe, expect, it } from 'vitest';
import { getOnboardingDefaults } from '@/lib/onboardingDefaults';
import { profileFromAnswers, profileFromSettings } from '@/lib/userProfile';
import type { OnboardingAnswers } from '@/lib/onboardingTypes';

describe('onboarding profile defaults', () => {
  it('elevates travel and Jobs for mobile field work', () => {
    const defaults = getOnboardingDefaults({
      role: 'professional',
      workType: 'trades_field',
      dayShape: 'mostly_on_the_move',
      dayEaters: ['travel', 'unexpected_jobs'],
      carryStyle: 'mixed',
    });

    expect(defaults.jobsEmphasis).toBe('heavy');
    expect(defaults.travelEmphasis).toBe(true);
  });

  it('uses student pressure and fixed-commitment context as initial priors', () => {
    const defaults = getOnboardingDefaults({
      role: 'student',
      studentLevel: 'undergraduate',
      studentPressures: ['assignments', 'exams'],
      hasFixedCommitments: 'yes',
      carryStyle: 'unsure',
    });

    expect(defaults.softCostScale).toBeGreaterThan(1);
    expect(defaults.sameDayProtection).toBe('high');
    expect(defaults.summaryLines.some((line) => line.includes('estimate floor'))).toBe(true);
  });

  it('uses interruption load and a simplicity preference', () => {
    const defaults = getOnboardingDefaults({
      role: 'knowledge_worker',
      dayFeel: 'interrupt_driven',
      helpWith: ['one_calm_place'],
      carryStyle: 'mixed',
    });

    expect(defaults.jobsEmphasis).toBe('off');
    expect(defaults.softCostScale).toBeGreaterThan(1);
  });

  it('keeps later saved preferences authoritative over the original answers', () => {
    const answers: OnboardingAnswers = {
      role: 'professional',
      workType: 'trades_field',
      dayShape: 'mostly_on_the_move',
      carryStyle: 'mixed',
    };
    const profile = profileFromSettings({
      onboarding_answers: answers,
      jobs_emphasis: 'light',
      travel_emphasis: false,
      meetings_emphasis: true,
      same_day_protection: 'low',
      sort_mode: 'due_today_first',
      soft_cost_scale: 1.15,
    });

    expect(profile.jobsEmphasis).toBe('light');
    expect(profile.travelEmphasis).toBe(false);
    expect(profile.meetingsEmphasis).toBe(true);
    expect(profile.sameDayProtection).toBe('low');
    expect(profile.suggestedSortMode).toBe('due_today_first');
    expect(profile.softCostScale).toBe(1.15);
  });
});
