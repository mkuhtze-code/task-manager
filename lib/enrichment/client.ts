import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import type { EnrichInput, EnrichedMeaning } from './types';
import { parseEnrichedMeaning } from './schema';

const CLIENT_TIMEOUT_MS = 3_500;

/** Browser talks only to Dokkit's authenticated, same-origin API route. */
export async function requestCaptureEnrichment(input: EnrichInput): Promise<EnrichedMeaning | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const { data, error } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    // The server route intentionally requires a verified Supabase bearer token.
    if (error || !token) return null;

    const response = await fetch(apiUrl('/api/enrich-capture'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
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
