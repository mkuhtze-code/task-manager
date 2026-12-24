import { describe, expect, it } from 'vitest';
import {
  KNOWN_VOICE_APPS,
  STANDARD_VOICE_SOURCE,
  VOICE_SOURCE_STORAGE_KEY,
  buildVoiceChoices,
  clearRememberedVoiceSource,
  readRememberedVoiceSource,
  recordVoiceSourceChoice,
  resolveVoicePicker,
  sanitizeDetectedVoiceSources,
  type VoiceSource,
  type VoiceSourceStorage,
} from '../voiceSource';

function memoryStorage(initial: Record<string, string> = {}): VoiceSourceStorage & {
  dump: () => Record<string, string>;
} {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map),
  };
}

const wispr: VoiceSource = KNOWN_VOICE_APPS[0];
const granola: VoiceSource = KNOWN_VOICE_APPS[1];

describe('meeting voice-source choice', () => {
  it('goes straight to Standard Android when there is no other option', () => {
    const resolution = resolveVoicePicker({ detected: [] });
    expect(resolution).toEqual({ mode: 'start', source: STANDARD_VOICE_SOURCE });
  });

  it('shows the chooser with Standard Android plus one other app', () => {
    const resolution = resolveVoicePicker({ detected: [wispr] });
    expect(resolution.mode).toBe('choose');
    if (resolution.mode !== 'choose') return;
    expect(resolution.options.map((option) => option.id)).toEqual(['standard', 'wispr-flow']);
    expect(resolution.options[0].label).toBe('Standard Android');
    expect(resolution.selectedId).toBe('standard');
  });

  it('uses a remembered choice directly when it is still present', () => {
    const resolution = resolveVoicePicker({ detected: [wispr, granola], rememberedId: 'wispr-flow' });
    expect(resolution).toEqual({ mode: 'start', source: wispr });
  });

  it('asks again when the remembered app is no longer present', () => {
    const resolution = resolveVoicePicker({ detected: [granola], rememberedId: 'wispr-flow' });
    expect(resolution.mode).toBe('choose');
    if (resolution.mode !== 'choose') return;
    expect(resolution.options.map((option) => option.id)).toEqual(['standard', 'granola']);
  });

  it('remembers the choice for "Always" on this device', () => {
    const storage = memoryStorage();
    recordVoiceSourceChoice(storage, wispr, true);
    expect(readRememberedVoiceSource(storage)).toEqual({ id: 'wispr-flow', label: 'Wispr Flow' });
    expect(storage.getItem(VOICE_SOURCE_STORAGE_KEY)).toContain('wispr-flow');
    // Future +Voice taps use the remembered choice.
    const resolution = resolveVoicePicker({
      detected: [wispr, granola],
      rememberedId: readRememberedVoiceSource(storage)?.id,
    });
    expect(resolution).toEqual({ mode: 'start', source: wispr });
  });

  it('does not remember a "Just once" choice', () => {
    const storage = memoryStorage();
    recordVoiceSourceChoice(storage, wispr, false);
    expect(readRememberedVoiceSource(storage)).toBeNull();
    expect(Object.keys(storage.dump())).toHaveLength(0);

    // And "Just once" does not overwrite an existing remembered choice.
    recordVoiceSourceChoice(storage, wispr, true);
    recordVoiceSourceChoice(storage, granola, false);
    expect(readRememberedVoiceSource(storage)).toEqual({ id: 'wispr-flow', label: 'Wispr Flow' });
  });

  it('lets the user change the choice later by clearing the remembered source', () => {
    const storage = memoryStorage();
    recordVoiceSourceChoice(storage, granola, true);
    expect(readRememberedVoiceSource(storage)?.id).toBe('granola');
    clearRememberedVoiceSource(storage);
    expect(readRememberedVoiceSource(storage)).toBeNull();
    const resolution = resolveVoicePicker({
      detected: [granola, wispr],
      rememberedId: readRememberedVoiceSource(storage)?.id ?? null,
    });
    expect(resolution.mode).toBe('choose');
    if (resolution.mode !== 'choose') return;
    expect(resolution.selectedId).toBe('standard');
  });

  it('always includes Standard Android once and ignores duplicates or bogus bridge entries', () => {
    const cleaned = sanitizeDetectedVoiceSources([
      { id: 'standard', label: 'Fake standard', kind: 'standard' },
      { id: 'wispr-flow', label: 'Wispr Flow', kind: 'app', packageName: 'com.wispr.flowapp' },
      { id: 'wispr-flow', label: 'Duplicate', kind: 'app' },
      { id: '', label: 'No id' },
      null,
      'nope',
    ]);
    expect(cleaned.map((source) => source.id)).toEqual(['wispr-flow']);
    const options = buildVoiceChoices(cleaned);
    expect(options.map((option) => option.id)).toEqual(['standard', 'wispr-flow']);
    expect(options.filter((option) => option.id === 'standard')).toHaveLength(1);
    expect(buildVoiceChoices([STANDARD_VOICE_SOURCE])).toHaveLength(1);
  });

  it('accepts a JSON string from a synchronous Android bridge and tolerates bad JSON', () => {
    expect(
      sanitizeDetectedVoiceSources(
        JSON.stringify([{ id: 'recognizer:com.example/Recognizer', label: 'Example Voice', kind: 'recognizer', returnsText: true }]),
      ),
    ).toEqual([
      {
        id: 'recognizer:com.example/Recognizer',
        label: 'Example Voice',
        kind: 'recognizer',
        packageName: null,
        returnsText: true,
        hint: null,
      },
    ]);
    expect(sanitizeDetectedVoiceSources('not json')).toEqual([]);
  });

  it('ignores storage failures so voice input is never blocked', () => {
    const broken: VoiceSourceStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readRememberedVoiceSource(broken)).toBeNull();
    expect(() => recordVoiceSourceChoice(broken, wispr, true)).not.toThrow();
    expect(() => clearRememberedVoiceSource(broken)).not.toThrow();
  });
});
