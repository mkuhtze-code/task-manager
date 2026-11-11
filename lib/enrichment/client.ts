import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import type { EnrichInput, EnrichedMeaning } from './types';
import { parseEnrichedMeaning } from './schema';
import { parseCaptureProposalEnrichment, type CaptureProposalEnrichment } from './captureProposalSchema';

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

/** Proposal enrichment shares the authenticated endpoint and runs after C4 resolve. */
export async function requestCaptureProposalEnrichment(input: {
  rawText: string;
  proposals: Array<{ proposalId: string; summary: string; sourceText?: string; jobId?: string | null; existingTaskId?: string | null; blocked?: boolean }>;
  graph: {
    jobs: Array<{ id: string; name: string; aliases?: string[] }>;
    tasks: Array<{ id: string; text: string; status: string }>;
    places: Array<{ id?: string; name: string; keywords?: string[] }>;
  };
}): Promise<CaptureProposalEnrichment | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
  try {
    const { data, error } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (error || !token) return null;
    const response = await fetch(apiUrl('/api/enrich-capture'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...input, mode: 'proposals' }), signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return parseCaptureProposalEnrichment((payload as { suggestions?: unknown }).suggestions);
  } catch { return null; }
  finally { clearTimeout(timeout); }
}
