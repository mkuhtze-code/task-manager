import type { EnrichInput } from './types';

export type EnrichmentSignals = {
  activeListExists: boolean;
  listActionAmbiguous: boolean;
  deterministicLocationOrJobWeak: boolean;
};

export function shouldBoost(input: EnrichInput, signals: EnrichmentSignals): boolean {
  const raw = input.raw.trim();
  if (!raw || raw.length > 900) return false;
  const multiItem = /[,;\n]|\b(?:and(?:\s+then)?|also|plus)\b/i.test(raw);
  return (signals.activeListExists && signals.listActionAmbiguous) ||
    multiItem || signals.deterministicLocationOrJobWeak;
}
