import type { EnrichInput, EnrichedMeaning } from './types';
import { parseEnrichedMeaning } from './schema';

/** Browser talks only to Dokkit's same-origin route; provider credentials stay server-side. */
export async function requestCaptureEnrichment(input: EnrichInput): Promise<EnrichedMeaning | null> {
  try {
    const response = await fetch('/api/enrich-capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return parseEnrichedMeaning((payload as { proposal?: unknown }).proposal);
  } catch {
    return null;
  }
}
