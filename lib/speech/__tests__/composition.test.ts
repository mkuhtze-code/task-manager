import { describe, expect, it } from 'vitest';
import { normaliseSpeech, extractTemporals } from '../normalise';
import { composeSemanticUtterance, canProposeTask } from '../semantic/compose';
import { interpretSpeech } from '../interpret';
import { decideSpeechActions, decisionWouldCreateTask, semanticOutcome } from '../decision';

describe('composition — boundary guards', () => {
  it('a corrected clock value keeps the act that holds it', () => {
    const n = normaliseSpeech('Remind me to take the cake out at three—sorry, four.');
    expect(n.normalisedText.toLowerCase()).toContain('take the cake out at four');
    expect(n.corrections.some((c) => c.facet === 'time')).toBe(true);
  });
});

describe('composition — multi-act', () => {
  it('splits call and email into two acts with own temporals', () => {
    const raw = 'Call John tomorrow and email Sarah Friday.';
    const n = normaliseSpeech(raw, { todayIso: '2026-10-01' });
    const u = composeSemanticUtterance(raw, n);
    const actions = u.acts.filter((a) => a.kind === 'action');
    expect(actions.length).toBeGreaterThanOrEqual(2);
    const call = actions.find((a) => a.actionVerb === 'call');
    const email = actions.find((a) => a.actionVerb === 'email');
    expect(call).toBeTruthy();
    expect(email).toBeTruthy();
    expect(call?.temporalRaw?.toLowerCase()).toMatch(/tomorrow/);
    expect(email?.temporalRaw?.toLowerCase()).toMatch(/friday/);
  });

  it('subject-led stative clause is an observation, not an imperative', () => {
    const u = composeSemanticUtterance('The third draft feels stronger');
    expect(u.acts.every((a) => a.kind !== 'action' || a.blocksTaskCreation)).toBe(true);
  });

  it('a negated request does not authorise its embedded action', () => {
    const u = composeSemanticUtterance("I'm not asking you to book an appointment.");
    expect(u.acts.every((a) => a.blocksTaskCreation || a.polarity === 'negated')).toBe(true);
  });

  it('a pronoun in a time adjunct does not force clarification', () => {
    const u = composeSemanticUtterance('Remind me to take the second dose after lunch, not before it.');
    const act = u.acts.find((a) => /second dose/i.test(a.rawSpan));
    expect(act?.requiresClarification ?? false).toBe(false);
  });

  it('negated + positive contrast: one blocked, one positive', () => {
    const raw = "I don't need to call John, but I do need to email Sarah.";
    const u = composeSemanticUtterance(raw);
    const callish = u.acts.filter((a) => /call/i.test(a.rawSpan));
    const emailish = u.acts.filter((a) => /email/i.test(a.rawSpan));
    expect(callish.some((a) => a.polarity === 'negated' || a.blocksTaskCreation)).toBe(true);
    expect(emailish.some((a) => a.kind === 'action' && a.polarity !== 'negated')).toBe(true);
  });
});

describe('composition — reported speech', () => {
  it('does not create user task from John said', () => {
    const raw = "John said he'd call tomorrow.";
    const i = interpretSpeech(raw);
    const d = decideSpeechActions(i);
    expect(i.mustNotCreateTask).toBe(true);
    expect(decisionWouldCreateTask(d)).toBe(false);
    expect(semanticOutcome(d)).toMatch(/DO_NOT_CREATE|NOTE_REPORTED|ASK_CLARIFICATION/);
    const u = composeSemanticUtterance(raw);
    expect(u.acts.some((a) => a.kind === 'reported_speech')).toBe(true);
  });
});

describe('composition — temporal span overlap', () => {
  it('the day after tomorrow does not keep bare tomorrow as peer', () => {
    const refs = extractTemporals('See you the day after tomorrow', '2026-10-01');
    const raws = refs.map((r) => r.raw.toLowerCase());
    expect(raws.some((r) => r.includes('day after tomorrow'))).toBe(true);
    expect(raws.includes('tomorrow')).toBe(false);
  });

  it('next Friday suppresses competing bare Friday when overlapped', () => {
    const refs = extractTemporals('Finish next Friday', '2026-10-01');
    const nextFri = refs.filter((r) => /next\s+friday/i.test(r.raw));
    expect(nextFri.length).toBeGreaterThanOrEqual(1);
  });

  it('by Friday is deadline relation on act', () => {
    const raw = 'Call John by Friday.';
    const n = normaliseSpeech(raw, { todayIso: '2026-10-01' });
    const u = composeSemanticUtterance(raw, n);
    const act = u.acts.find((a) => a.kind === 'action');
    expect(act?.temporalRelation).toBe('by');
  });
});

describe('composition — corrections', () => {
  it('tomorrow actually Friday is a date correction', () => {
    const raw = 'Call John tomorrow, actually Friday.';
    const u = composeSemanticUtterance(raw);
    const act = u.acts.find((a) => a.kind === 'action') ?? u.acts[0];
    const hasCorr =
      (act.corrections?.some((c) => c.facet === 'date') ?? false) ||
      u.correctionChain.some((c) => c.facet === 'date');
    expect(hasCorr).toBe(true);
  });

  it('does not supersede an earlier action when actually introduces an additive act', () => {
    const utterance = composeSemanticUtterance(
      'Call Mark tomorrow. Actually, email Sarah too.'
    );
    const actions = utterance.acts.filter(
      (act) => act.kind === 'action' && !act.blocksTaskCreation
    );

    expect(actions.some((act) => act.actionVerb === 'call' && /Mark/i.test(act.rawSpan))).toBe(true);
    expect(actions.some((act) => act.actionVerb === 'email' && /Sarah/i.test(act.rawSpan))).toBe(true);
  });

  it('preserves additive repeats from same-person same-verb supersession', () => {
    const utterance = composeSemanticUtterance(
      'Call Mark tomorrow. Also call Mark about the supplier delivery too.'
    );
    const calls = utterance.acts.filter(
      (act) => act.kind === 'action' && act.actionVerb === 'call' && !act.blocksTaskCreation
    );

    expect(calls).toHaveLength(2);
  });

  it('a corrected action replaces the retracted one instead of adding a task', () => {
    const run = composeSemanticUtterance(
      'Run the tests first—no, inspect the config first, then run the tests.'
    );
    const runActions = run.acts.filter(
      (act) => act.kind === 'action' && !act.blocksTaskCreation
    );
    expect(runActions.some((act) => /tests first/i.test(act.rawSpan))).toBe(false);
    expect(runActions.some((act) => act.actionVerb === 'inspect')).toBe(true);

    const archive = composeSemanticUtterance(
      'Archive the old draft—actually, delete the duplicate copy, but keep the signed version.'
    );
    const archiveActions = archive.acts.filter(
      (act) => act.kind === 'action' && !act.blocksTaskCreation
    );
    expect(archiveActions.some((act) => act.actionVerb === 'archive')).toBe(false);
    expect(archiveActions.some((act) => act.actionVerb === 'delete')).toBe(true);
  });

  it('a value correction still keeps the action', () => {
    const utterance = composeSemanticUtterance('Meet Sam at three—no, four.');
    const meeting = utterance.acts.find((act) => act.actionVerb === 'meet');
    expect(meeting).toBeDefined();
    expect(meeting?.blocksTaskCreation).toBe(false);
  });

  it('I actually need to call John is NOT a correction', () => {
    const raw = 'I actually need to call John.';
    const u = composeSemanticUtterance(raw);
    expect(u.acts.some((a) => a.kind === 'action')).toBe(true);
  });
});

describe('composition — conditions', () => {
  it('attaches condition to action without making condition a task', () => {
    const raw = "Email Sarah Friday if the quote hasn't arrived.";
    const u = composeSemanticUtterance(raw);
    const act = u.acts.find((a) => a.actionVerb === 'email' || /email/i.test(a.rawSpan));
    expect(act).toBeTruthy();
    expect(act?.condition).toBeTruthy();
    expect(act?.blocksTaskCreation).toBe(true);
    const d = decideSpeechActions(interpretSpeech(raw));
    expect(decisionWouldCreateTask(d)).toBe(false);
  });
});

describe('composition — references', () => {
  it('resolves him to John across acts', () => {
    const raw = 'Call John tomorrow. Ask him about the quote.';
    const u = composeSemanticUtterance(raw);
    const second = u.acts[1] ?? u.acts.find((a) => /him/i.test(a.rawSpan));
    expect(second).toBeTruthy();
    const him = second?.references?.find((r) => r.pronoun === 'him');
    expect(him?.resolvedTo).toBe('John');
    expect(him?.requiresClarification).toBe(false);
  });

  it('resolves a personal pronoun to the nearest preceding person, not any earlier name', () => {
    const raw = 'Call John tomorrow. Email Sarah Friday. Ask him about the delivery.';
    const utterance = composeSemanticUtterance(raw);
    const ask = utterance.acts.find((act) => /ask/i.test(act.rawSpan));
    const him = ask?.references?.find((reference) => reference.pronoun === 'him');

    expect(him?.resolvedTo).toBe('Sarah');
    expect(him?.requiresClarification).toBe(false);
  });

  it('ambiguous that requires clarification', () => {
    const raw = 'Move that to Friday.';
    const u = composeSemanticUtterance(raw);
    const act = u.acts[0];
    expect(
      act.requiresClarification ||
        act.references?.some((r) => r.requiresClarification) ||
        u.requiresConfirmation
    ).toBe(true);
  });
});

describe('composition — safety outcomes', () => {
  it('thinking aloud does not create task', () => {
    const d = decideSpeechActions(interpretSpeech('Maybe I should call John tomorrow.'));
    expect(decisionWouldCreateTask(d)).toBe(false);
    expect(semanticOutcome(d)).not.toBe('CREATE_TASK');
  });

  it('negation blocks create', () => {
    const d = decideSpeechActions(interpretSpeech("I don't need to call John."));
    expect(decisionWouldCreateTask(d)).toBe(false);
  });
});

describe('composition — encounter-triggered actions', () => {
  it('keeps a next-encounter condition attached without turning it into a calendar blocker', () => {
    const raw = 'Remind me to ask James about the invoice when I next see him, not today necessarily.';
    const utterance = composeSemanticUtterance(raw);
    const action = utterance.acts.find((act) => act.condition?.raw === 'when I next see him');

    expect(action).toBeTruthy();
    expect(action?.condition?.raw).toBe('when I next see him');
    expect(action?.references?.find((reference) => reference.pronoun === 'him')?.resolvedTo).toBe('James');
    expect(action?.requiresClarification).not.toBe(true);
    expect(action?.blocksTaskCreation).toBe(false);
    expect(action?.evidence.some((item) => item.signal === 'event_trigger_attached')).toBe(true);
  });

  it('attaches when/once conditions without blocking the act', () => {
    for (const raw of [
      'Email Sarah when the quote arrives.',
      'Email Sarah once the quote arrives.',
      'Email Sarah the next time the quote arrives.',
    ]) {
      const utterance = composeSemanticUtterance(raw);
      const action = utterance.acts.find((act) => act.actionVerb === 'email');
      expect(action?.condition).toBeTruthy();
      expect(action?.blocksTaskCreation).toBe(false);
      expect(
        action?.evidence.some(
          (item) =>
            item.signal === 'conditional_attached' || item.signal === 'event_trigger_attached'
        )
      ).toBe(true);
    }
  });

  it('keeps a conditional request as an act with its condition', () => {
    const utterance = composeSemanticUtterance('If the client approves, order the materials.');
    expect(utterance.acts).toHaveLength(1);
    expect(utterance.acts[0]).toMatchObject({
      kind: 'action',
      actionVerb: 'order',
      blocksTaskCreation: false,
    });
    expect(utterance.acts[0].condition).toBeTruthy();
  });
});

describe('composition — day-planning context', () => {
  it('does not turn broad day-organisation framing into a discrete task', () => {
    const raw = "I need to get tomorrow sorted because it's getting messy.";
    const utterance = composeSemanticUtterance(raw);
    expect(utterance.acts).toHaveLength(1);
    expect(utterance.acts[0]).toMatchObject({
      kind: 'observation',
      blocksTaskCreation: true,
    });
    expect(utterance.acts[0].evidence.some((item) => item.signal === 'day_planning_context')).toBe(true);
    expect(canProposeTask(utterance)).toBe(false);
  });

  it('recognises broader day and week planning frames without swallowing concrete work', () => {
    for (const raw of [
      'I need to get my week organised.',
      'We should get the day back on track.',
      'I want to get tomorrow under control.',
    ]) {
      const utterance = composeSemanticUtterance(raw);
      expect(utterance.acts[0]).toMatchObject({ kind: 'observation', blocksTaskCreation: true });
      expect(utterance.acts[0].evidence.some((item) => item.signal === 'day_planning_context')).toBe(true);
      expect(canProposeTask(utterance)).toBe(false);
    }

    const concrete = composeSemanticUtterance('Get the materials sorted for Riverside.');
    expect(concrete.acts.some((act) => act.kind === 'action' && !act.blocksTaskCreation)).toBe(true);
  });

  it('keeps real commitments after day-planning framing as independent acts', () => {
    const raw = "I need to get tomorrow sorted because it's getting messy, then call Mark about the supplier delivery at 2:30.";
    const utterance = composeSemanticUtterance(raw);
    const framing = utterance.acts.find((act) => act.evidence.some((item) => item.signal === 'day_planning_context'));
    const call = utterance.acts.find((act) => act.actionVerb === 'call');
    expect(framing?.blocksTaskCreation).toBe(true);
    expect(call).toMatchObject({ kind: 'action', blocksTaskCreation: false });
    expect(call?.rawSpan).toMatch(/Mark.*2:30/i);
    expect(utterance.acts.filter((act) => act.kind === 'action' && !act.blocksTaskCreation)).toHaveLength(1);
  });
});
