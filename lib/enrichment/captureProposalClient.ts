import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { parseCaptureProposalEnrichment, type CaptureProposalEnrichment } from './captureProposalSchema';

export async function requestCaptureProposalEnrichment(input: {
  rawText: string;
  proposals: Array<{ proposalId: string; summary: string; sourceText?: string; jobId?: string | null; existingTaskId?: string | null; blocked?: boolean }>;
  graph: {
    jobs: Array<{ id: string; name: string; aliases?: string[] }>;
    tasks: Array<{ id: string; text: string; status: string }>;
    places: Array<{ id?: string; name: string; keywords?: string[] }>;
  };
}): Promise<CaptureProposalEnrichment | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (error || !token) return null;
    const response = await fetch(apiUrl('/api/enrich-capture-proposals'), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input), signal: AbortSignal.timeout(3_500),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return parseCaptureProposalEnrichment((payload as { suggestions?: unknown }).suggestions);
  } catch { return null; }
}
