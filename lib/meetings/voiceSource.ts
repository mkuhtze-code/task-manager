/**
 * Meeting note voice-source choice logic.
 *
 * This module is pure and device-local: it holds the source catalog, the
 * chooser decision, and the remembered-choice storage rules. It never calls
 * the network and never scans anything by itself. Detection lives in
 * `voiceSourceBridge.ts`; the Android shell owns the on-device package check.
 */

export type VoiceSourceKind = 'standard' | 'recognizer' | 'app' | 'service';

export type VoiceSource = {
  id: string;
  label: string;
  kind: VoiceSourceKind;
  packageName?: string | null;
  /** True when Dokkit can start the source and receive recognised text back. */
  returnsText: boolean;
  hint?: string | null;
};

export type VoiceSourceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type RememberedVoiceSource = { id: string; label: string };

export type VoicePickerResolution =
  | { mode: 'start'; source: VoiceSource }
  | { mode: 'choose'; options: VoiceSource[]; selectedId: string };

export const VOICE_SOURCE_STORAGE_KEY = 'dokkit-meeting-voice-source:v1';

export const STANDARD_VOICE_SOURCE: VoiceSource = {
  id: 'standard',
  label: 'Standard Android',
  kind: 'standard',
  returnsText: true,
  hint: 'Android speech recognition.',
};

/**
 * Known dictation apps. Both package names are confirmed from their Google
 * Play listings. Neither app exposes a public "start dictation and return the
 * text" intent, so choosing one opens the app and keeps the note open for the
 * user to copy the text back.
 *
 * Wispr Flow — com.wispr.flowapp
 * Granola — ai.granola
 */
export const KNOWN_VOICE_APPS: readonly VoiceSource[] = [
  {
    id: 'wispr-flow',
    label: 'Wispr Flow',
    kind: 'app',
    packageName: 'com.wispr.flowapp',
    returnsText: false,
    hint: 'Opens Wispr Flow. Copy the text back into this note.',
  },
  {
    id: 'granola',
    label: 'Granola',
    kind: 'app',
    packageName: 'ai.granola',
    returnsText: false,
    hint: 'Opens Granola. Copy the note text back into this note.',
  },
];

function resolveStorage(storage?: VoiceSourceStorage | null): VoiceSourceStorage | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Validate what a native bridge reports. Any malformed entry, duplicate id or
 * claim to be "standard" is ignored instead of trusted.
 */
export function sanitizeDetectedVoiceSources(input: unknown): VoiceSource[] {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>([STANDARD_VOICE_SOURCE.id]);
  const options: VoiceSource[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    const kind =
      raw.kind === 'recognizer' || raw.kind === 'service' || raw.kind === 'app'
        ? raw.kind
        : 'app';
    const packageName = typeof raw.packageName === 'string' ? raw.packageName.trim() : null;
    const hint = typeof raw.hint === 'string' ? raw.hint.trim() : null;
    options.push({
      id,
      label,
      kind,
      packageName: packageName || null,
      returnsText: raw.returnsText === true,
      hint: hint || null,
    });
  }
  return options;
}

/** Standard Android is always first; detected sources follow without duplicates. */
export function buildVoiceChoices(detected: readonly VoiceSource[]): VoiceSource[] {
  const seen = new Set<string>([STANDARD_VOICE_SOURCE.id]);
  const options: VoiceSource[] = [STANDARD_VOICE_SOURCE];
  for (const source of detected) {
    if (!source || !source.id || !source.label) continue;
    if (seen.has(source.id)) continue;
    seen.add(source.id);
    options.push(source);
  }
  return options;
}

/**
 * Decide what a +Voice tap does:
 * - no other source → go straight to Standard Android (no chooser)
 * - remembered choice still present → start it directly
 * - otherwise → show the chooser, with Standard Android preselected
 */
export function resolveVoicePicker(input: {
  detected: readonly VoiceSource[];
  rememberedId?: string | null;
}): VoicePickerResolution {
  const options = buildVoiceChoices(input.detected);
  if (options.length === 1) return { mode: 'start', source: STANDARD_VOICE_SOURCE };
  const remembered = input.rememberedId
    ? options.find((option) => option.id === input.rememberedId)
    : undefined;
  if (remembered) return { mode: 'start', source: remembered };
  return { mode: 'choose', options, selectedId: STANDARD_VOICE_SOURCE.id };
}

export function readRememberedVoiceSource(
  storage?: VoiceSourceStorage | null,
): RememberedVoiceSource | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(VOICE_SOURCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RememberedVoiceSource>;
    const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
    if (!id) return null;
    const label =
      typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : id;
    return { id, label };
  } catch {
    return null;
  }
}

export function rememberVoiceSource(
  storage: VoiceSourceStorage | null | undefined,
  source: Pick<VoiceSource, 'id' | 'label'>,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      VOICE_SOURCE_STORAGE_KEY,
      JSON.stringify({ id: source.id, label: source.label } satisfies RememberedVoiceSource),
    );
  } catch {
    /* storage is best-effort; never block voice input */
  }
}

export function clearRememberedVoiceSource(storage?: VoiceSourceStorage | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(VOICE_SOURCE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Persist the pick only when the user chose "Always". "Just once" leaves any
 * existing remembered choice untouched.
 */
export function recordVoiceSourceChoice(
  storage: VoiceSourceStorage | null | undefined,
  source: Pick<VoiceSource, 'id' | 'label'>,
  remember: boolean,
): void {
  if (!remember) return;
  rememberVoiceSource(storage, source);
}
