import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Constructed day-loop acts', () => {
  const capture = read('components/CaptureSheet.tsx');
  const proposal = read('lib/capture/proposal.ts');
  const close = read('components/RealityCheckSheet.tsx');
  const surfaces = read('app/surfaces.css');
  const components = read('app/components.css');
  const today = read('components/today/TodayPage.tsx');

  it('constructs Capture as a dump workspace followed by proposal review cards', () => {
    expect(capture).toContain('capture-dump-workspace');
    expect(capture).toContain('capture-review-workspace');
    expect(capture).toContain('<article className="capture-review-item"');
    expect(capture).toContain('<span className="day-act-kicker">SOURCE</span>');
    expect(capture).not.toContain('capture-review-source');
    expect(capture).not.toContain('Review before anything reaches Today.');
    expect(capture).toContain('capture-interpreting-state');
    expect(capture).toContain('data-status={proposal.status}');
    expect(capture).toContain('capture-proposal-facets');
    expect(capture).toContain('capture-proposal-actions');
    expect(capture).toContain(": 'Review'}");
    expect(capture).toContain('REVIEW / EDIT BEFORE ADDING');
    expect(capture).not.toContain('Nothing is saved until you add the selected proposals.');
    expect(capture).toContain('Add selected to Today');
    expect(capture).toContain('const canReview = (proposal: CaptureProposalItem)');
    expect(capture).not.toContain('currentGate.ready');
    expect(capture).not.toContain('unresolvedCurrentResolution');
    expect(proposal).toContain('positive_action_low_confidence');
    expect(proposal).toContain('contextualAnchorToCaptureProposal');
    expect(capture).toContain('isListIntent && collectionIntent && !hasIndependentTaskProposal');
    expect(capture).toContain('Back to Today');
    expect(capture).toContain('MicButton onResult={onSpeechResult}');
  });

  it('uses Capture and Review wording with no day dump labels on the sheet', () => {
    expect(capture).not.toContain('Review day dump');
    expect(capture).not.toContain('DUMP · THE WHOLE DAY');
    expect(capture).not.toContain('>DUMP<');
    expect(capture).not.toContain('Original day dump');
    expect(capture).not.toContain('Reading the day dump');
    expect(capture).not.toContain('type your day dump');
    expect(capture).not.toContain('The day dump changed');
    expect(capture).not.toContain('Re-interpret day');
    expect(capture).not.toContain('Nothing is saved until you add the selected proposals.');
    expect(capture).toContain('Ready — speak or type.');
    expect(capture).not.toContain('Ready — speak naturally or type.');
    expect(capture).toContain('capture-plan');
    expect(capture).toContain('capture-more');
    expect(capture).toContain('capture-speech-live');
  });

  it('keeps the canonical interpretation, resolve, enrich, review and commit sequence', () => {
    const interpret = capture.indexOf('interpretCapture(');
    const resolve = capture.indexOf('resolveCaptureProposals(');
    const enrich = capture.indexOf('enrichCaptureInterpretation(');
    const review = capture.indexOf('setPendingCaptureBatch(review)');
    expect(interpret).toBeGreaterThan(-1);
    expect(resolve).toBeGreaterThan(-1);
    expect(enrich).toBeGreaterThan(-1);
    expect(review).toBeGreaterThan(-1);
    expect(capture).toContain('geminiSuggested');
    expect(capture).toContain('commitCaptureProposals');
  });


  it('keeps Capture proposal facets in a scroll region above a fixed safe-area commit footer', () => {
    expect(capture).toContain('data-testid="capture-review-scroll-region"');
    expect(capture).toContain('className="capture-act-body"');
    expect(capture).toContain('className="capture-act-footer ins-day-act-footer"');
    expect(capture).toContain('<textarea');
    expect(capture).toContain('rows={2}');
    expect(capture).toContain('capture-review-item__header');
    expect(capture).toContain('capture-review-item__facets');
    expect(capture).toContain('capture-review-item__footer');
    expect(capture).toContain("pendingCaptureBatch.proposals.length === 1 ? '1 proposed action'");
    expect(capture).not.toContain('Show original dump');
    expect(capture.indexOf('capture-act-body')).toBeLessThan(capture.indexOf('capture-act-footer'));
    expect(surfaces).toContain('.capture-sheet.day-act-sheet {');
    expect(surfaces).toContain('.capture-sheet .day-act-header');
    expect(surfaces).toContain('grid-template-rows: auto minmax(0, 1fr) auto;');
    expect(surfaces).toContain('.capture-act-body {');
    expect(surfaces).toContain('overflow-y: auto;');
    expect(surfaces).toContain('.capture-act-footer {');
    expect(surfaces).toContain('env(safe-area-inset-bottom, 0px)');
    expect(surfaces).toContain('.capture-act-footer .capture-dock-btn {');
    expect(surfaces).toContain('position: static;');
  });

  it('constructs Reality Check as a planned-versus-actual close-out stage', () => {
    expect(close).toContain('reality-check-ledger');
    expect(close).toContain('Planned');
    expect(close).toContain('Recorded');
    expect(close).toContain('reality-check-workspace');
    expect(close).toContain('reality-task-row__header');
    expect(close).toContain('reality-outcome');
    expect(close).toContain('Commit close-out');
    expect(close).toContain('Nothing to close out');
    expect(close).toContain('remainingMins, setRemainingMins');
    expect(close).toContain('useState<Record<string, RealityOutcome>>(() => prefill.outcomes)');
    expect(today).toContain('validateRealityUpdates(updates)');
    expect(close).toContain('Estimated work still remaining');
    expect(close).toContain('Exact time recorded');
    expect(close).toContain('invalidActualCount > 0');
    expect(close).toContain('Dokkit will not guess this from the original estimate.');
    expect(close).toContain('incompletePartialCount > 0');
    expect(close).toContain('remainingMins: outcome === \'partial\' ? remainingMins[task.id] ?? null : null');
    expect(today).toContain('const remaining = u.remainingMins!;');
    expect(today).toContain('totalEstimateAfterPartial(spent, remaining)');
    expect(today).toContain('estimate_mins: totalEstimate');
    expect(today).not.toContain('estimate_mins: remaining');
    expect(today).not.toContain('u.remainingMins ?? Math.max(5, Math.round(task.estimate_mins / 2))');
    for (const outcome of ["key: 'done'", "key: 'partial'", "key: 'carried'", "key: 'skipped'"]) {
      expect(close).toContain(outcome);
    }
  });

  it('uses one shared sheet system and responsive/reduced-motion rules', () => {
    expect(capture).toContain('day-act-backdrop capture-act-backdrop');
    expect(close).toContain('day-act-backdrop reality-check-backdrop');
    expect(surfaces).toContain('.day-act-sheet');
    expect(surfaces).toContain('.capture-review-item');
    expect(surfaces).toContain('.reality-check-ledger');
    expect(surfaces).toContain('@media (max-width: 520px)');
    expect(surfaces).toContain('@media (max-width: 359px)');
    expect(surfaces).toContain('@media (prefers-reduced-motion: reduce)');
    expect(components).toContain('.sheet-overlay,');
  });

  it('keeps Today entry points and close-day visibility authority intact', () => {
    expect(today).toContain('onRealityCheck={');
    expect(today).toContain('setRealityCheckOpen(true)');
    expect(today).toContain('showRealityCheck={showRealityCheck}');
    expect(today).toContain('showCloseDayOnToday={showCloseDayOnToday}');
    expect(today).toContain('shouldShowCloseDayOnToday({');
    expect(today).toContain('hasWorkEnd: workEndConfigured');
    expect(today).toContain('addTaskWithOverrides={async (o) => await addTask(o)}');
    expect(today).toContain('refreshDayModel');
  });

  it('limits the implementation to the existing five root CSS imports', () => {
    const layout = read('app/layout.tsx');
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual(['./tokens.css', './reset/base.css', './shell.css', './components.css', './surfaces.css']);
  });
});
