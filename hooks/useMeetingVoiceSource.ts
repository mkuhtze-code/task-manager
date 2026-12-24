'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  STANDARD_VOICE_SOURCE,
  buildVoiceChoices,
  clearRememberedVoiceSource,
  readRememberedVoiceSource,
  recordVoiceSourceChoice,
  resolveVoicePicker,
  type RememberedVoiceSource,
  type VoiceSource,
} from '@/lib/meetings/voiceSource';
import {
  detectVoiceSources,
  nativeVoiceSourcesBridgeFrom,
  startNativeVoiceSource,
} from '@/lib/meetings/voiceSourceBridge';

export type VoiceSourceChooserState = {
  options: VoiceSource[];
  selectedId: string;
};

export type MeetingVoiceSourceHandlers = {
  /** Start the existing standard voice path (audio note / browser recording). */
  onStandard: () => void | Promise<void>;
  /** Append recognised or dictated text into the open meeting note. */
  onText: (text: string) => void;
};

/**
 * Owns the +Voice decision for meeting notes:
 * detect (device-only) → remember or ask → start → put text back in the note.
 * It runs before recording starts and never blocks saving a capture.
 */
export function useMeetingVoiceSource({ onStandard, onText }: MeetingVoiceSourceHandlers) {
  const onStandardRef = useRef(onStandard);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onStandardRef.current = onStandard;
  }, [onStandard]);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  const [chooser, setChooser] = useState<VoiceSourceChooserState | null>(null);
  const [remembered, setRemembered] = useState<RememberedVoiceSource | null>(() =>
    readRememberedVoiceSource(),
  );
  const [lastSourceLabel, setLastSourceLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busyRef = useRef(false);

  const startSource = useCallback(async (source: VoiceSource) => {
    setNotice(null);
    setLastSourceLabel(source.label);
    const bridge = nativeVoiceSourcesBridgeFrom();

    if (source.id !== STANDARD_VOICE_SOURCE.id) {
      if (bridge?.start) {
        const result = await startNativeVoiceSource(bridge, source.id, { language: 'en-NZ' });
        if (result?.text) {
          onTextRef.current(result.text);
          return;
        }
        setNotice(
          result?.message ||
            source.hint ||
            `${source.label} opened. Copy the text back into this note.`,
        );
        return;
      }
      setNotice(`${source.label} could not be started. Using standard voice input.`);
      await onStandardRef.current();
      return;
    }

    // Standard Android: prefer the native Android speech recogniser when the
    // shell provides it; otherwise use the browser/recording path below.
    if (bridge?.start) {
      const result = await startNativeVoiceSource(bridge, STANDARD_VOICE_SOURCE.id, {
        language: 'en-NZ',
      });
      if (result?.text) {
        onTextRef.current(result.text);
        return;
      }
      if (result?.opened) {
        setNotice(result.message || 'Voice input opened. Add the spoken text to this note.');
        return;
      }
    }
    await onStandardRef.current();
  }, []);

  const requestVoice = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setNotice(null);
      const detected = await detectVoiceSources();
      const rememberedNow = readRememberedVoiceSource();
      setRemembered(rememberedNow);
      const resolution = resolveVoicePicker({
        detected: detected.options,
        rememberedId: rememberedNow?.id ?? null,
      });
      if (resolution.mode === 'start') {
        setChooser(null);
        await startSource(resolution.source);
        return;
      }
      setChooser({ options: resolution.options, selectedId: resolution.selectedId });
    } finally {
      busyRef.current = false;
    }
  }, [startSource]);

  const choose = useCallback(
    async (sourceId: string, remember: boolean) => {
      const current = chooser;
      const source =
        current?.options.find((option) => option.id === sourceId) ?? STANDARD_VOICE_SOURCE;
      setChooser(null);
      if (remember) {
        recordVoiceSourceChoice(undefined, source, true);
        setRemembered({ id: source.id, label: source.label });
      }
      // "Just once" never writes or clears the remembered choice.
      await startSource(source);
    },
    [chooser, startSource],
  );

  const cancelChooser = useCallback(() => setChooser(null), []);

  const changeSource = useCallback(async () => {
    clearRememberedVoiceSource();
    setRemembered(null);
    setLastSourceLabel(null);
    setNotice(null);
    const detected = await detectVoiceSources();
    const options = buildVoiceChoices(detected.options);
    if (options.length <= 1) {
      setNotice('No other voice source was found on this device.');
      return;
    }
    setChooser({ options, selectedId: STANDARD_VOICE_SOURCE.id });
  }, []);

  const sourceLabel = lastSourceLabel ?? remembered?.label ?? STANDARD_VOICE_SOURCE.label;

  return {
    chooser,
    remembered,
    sourceLabel,
    notice,
    requestVoice,
    choose,
    cancelChooser,
    changeSource,
  };
}
