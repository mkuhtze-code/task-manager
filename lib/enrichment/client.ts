import type { EnrichInput, EnrichedMeaning } from './types';
import { parseEnrichedMeaning } from './schema';

const CLIENT_TIMEOUT_MS = 3_500;

/** Browser talks only to Dokkit's same-origin route; provider credentials stay server-side. */
export async function requestCaptureEnrichment(input: EnrichInput): Promise<EnrichedMeaning | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const response = await fetch('/api/enrich-capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return parseEnrichedMeaning((payload as { proposal?: unknown }).proposal);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
