// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ui/confirm', () => ({ requestConfirm: confirmMock }));

const mocks = vi.hoisted(() => ({
  loadModel: vi.fn(),
  saveModel: vi.fn(),
  syncRules: vi.fn(),
  removeAlias: vi.fn(),
  removeEntry: vi.fn(),
  loadTimes: vi.fn(),
  removeTime: vi.fn(),
  saveTimes: vi.fn(),
}));

vi.mock('@/lib/capture/learnedLexicon', () => ({
  buildLearnedLexicon: () => ({
    rules: [{ kind: 'word', spoken: 'dozy', preferred: 'Dokkit' }],
  }),
}));
vi.mock('@/lib/capture/learnedTimePhrases', () => ({
  loadLearnedTimePhrases: mocks.loadTimes,
  removeTimePhrase: mocks.removeTime,
  saveLearnedTimePhrases: mocks.saveTimes,
}));
vi.mock('@/lib/capture/learnedAliases', () => ({
  removeNameAlias: mocks.removeAlias,
  removeVocabularyEntry: mocks.removeEntry,
}));
vi.mock('@/lib/speech/speechModelStore', () => ({
  loadSpeechLanguageModel: mocks.loadModel,
  saveSpeechLanguageModel: mocks.saveModel,
}));
vi.mock('@/lib/speech/learnedRuleSync', () => ({
  syncSpeechLearnedRules: mocks.syncRules,
}));

import LearnedCapturePanel from '@/components/LearnedCapturePanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(true);
});

function setup() {
  mocks.loadModel.mockReturnValue({});
  mocks.removeAlias.mockReturnValue({});
  mocks.removeEntry.mockReturnValue({ entries: [] });
  mocks.syncRules.mockResolvedValue(undefined);
  mocks.loadTimes.mockReturnValue([{ phrase: 'at lunch', time: '12:00' }]);
  mocks.removeTime.mockReturnValue([]);
}

describe('Preferences learned corrections', () => {
  it('uses danger actions and keeps a rule when removal is cancelled', async () => {
    setup();
    render(<LearnedCapturePanel userId="user-1" />);
    await screen.findByText('dozy');
    confirmMock.mockResolvedValueOnce(false);

    const button = screen.getByRole('button', { name: 'Remove learned rule dozy' });
    expect(button.className).toContain('btn-danger');
    fireEvent.click(button);
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());

    expect(mocks.saveModel).not.toHaveBeenCalled();
    expect(screen.getByText('dozy')).toBeTruthy();
  });

  it('removes a learned rule after confirmation', async () => {
    setup();
    render(<LearnedCapturePanel userId="user-1" />);
    await screen.findByText('dozy');
    confirmMock.mockResolvedValueOnce(true);

    fireEvent.click(screen.getByRole('button', { name: 'Remove learned rule dozy' }));

    await waitFor(() => expect(mocks.saveModel).toHaveBeenCalled());
    expect(mocks.syncRules).toHaveBeenCalled();
  });
});
