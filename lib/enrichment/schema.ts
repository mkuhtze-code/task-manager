import type { EnrichedMeaning } from './types';

const MAX_TITLE = 180;
const MAX_ITEM = 120;
const MAX_ITEMS = 12;

export function parseEnrichedMeaning(value: unknown): EnrichedMeaning | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > MAX_TITLE) return null;
  if (typeof input.confidence !== 'number' || !Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) return null;

  const result: EnrichedMeaning = {
    title: input.title.trim(),
    confidence: input.confidence,
  };

  if (input.items !== undefined) {
    if (!Array.isArray(input.items) || input.items.length > MAX_ITEMS ||
      input.items.some((item) => typeof item !== 'string' || !item.trim() || item.length > MAX_ITEM)) return null;
    result.items = input.items.map((item) => (item as string).trim());
  }
  if (input.locationText !== undefined) {
    if (input.locationText !== null && (typeof input.locationText !== 'string' || input.locationText.length > 160)) return null;
    result.locationText = typeof input.locationText === 'string' ? input.locationText.trim() || null : null;
  }
  if (input.possibleJobId !== undefined) {
    if (input.possibleJobId !== null && (typeof input.possibleJobId !== 'string' || input.possibleJobId.length > 128)) return null;
    result.possibleJobId = typeof input.possibleJobId === 'string' ? input.possibleJobId : null;
  }
  if (input.listAction !== undefined) {
    if (input.listAction !== 'create' && input.listAction !== 'append' && input.listAction !== 'none') return null;
    result.listAction = input.listAction;
  }
  return result;
}
