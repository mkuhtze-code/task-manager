import { parseCaptureProposalEnrichment, type CaptureProposalEnrichment } from './captureProposalSchema';

export type CaptureProposalEnrichmentInput = {
  rawText: string;
  proposals: Array<{ proposalId: string; summary: string; sourceText?: string; jobId?: string | null; existingTaskId?: string | null; blocked?: boolean }>;
  graph: {
    jobs: Array<{ id: string; name: string; aliases?: string[] }>;
    tasks: Array<{ id: string; text: string; status: string }>;
    places: Array<{ id?: string; name: string; keywords?: string[] }>;
  };
};

const REQUEST_TIMEOUT_MS = 3_000;
const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const PROPOSAL_INSTRUCTION = [
  'You provide advisory enrichment for an already compiled deterministic task-proposal set.',
  'Return one JSON object with keys estimateSuggestions, placeSuggestions, jobSuggestions, taskUpdateSuggestions, titleRevisions.',
  'Never add, remove, split, merge, or reinterpret actions. Never create, update, or write anything.',
  'Never invent graph entities or identifiers. Only use job/task/place IDs and names present in the supplied graph.',
  'Do not return dates or times. Never move dates, times, dependencies, or act boundaries between proposals.',
  'Suggest minutes only when a proposal has no duration. Suggest a place/job only when that exact entity is named or uniquely aliased in that proposal source span.',
  'Only suggest graph links when the proposal has no current link and the graph entity is clearly grounded in the utterance.',
  'Do not override existing jobId, locationText, existingTaskId, estimateMins, or a deterministic title that is already specific.',
  'Use confidence from 0.7 to 1.0. Use empty arrays when there are no suggestions. JSON only.',
].join(' ');

/** Optional advisory-only Gemini enrichment shared by Capture and inbound email. */
export async function requestCaptureProposalSuggestions(
  input: CaptureProposalEnrichmentInput,
  apiKey = process.env.GEMINI_API_KEY,
): Promise<CaptureProposalEnrichment | null> {
  if (process.env.CAPTURE_BOOST_ENABLED !== 'true' || !apiKey || !input.rawText.trim() || input.rawText.length > 900) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const response = await fetch(`${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROPOSAL_INSTRUCTION }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 900, responseMimeType: 'application/json', responseSchema: {
          type: 'OBJECT', properties: {
            estimateSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { proposalId: { type: 'STRING' }, estimateMins: { type: 'INTEGER', minimum: 1, maximum: 1440 }, confidence: { type: 'NUMBER' } }, required: ['proposalId', 'estimateMins', 'confidence'] } },
            placeSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { proposalId: { type: 'STRING' }, locationText: { type: 'STRING' }, confidence: { type: 'NUMBER' } }, required: ['proposalId', 'locationText', 'confidence'] } },
            jobSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { proposalId: { type: 'STRING' }, jobId: { type: 'STRING' }, confidence: { type: 'NUMBER' } }, required: ['proposalId', 'jobId', 'confidence'] } },
            taskUpdateSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { proposalId: { type: 'STRING' }, existingTaskId: { type: 'STRING' }, confidence: { type: 'NUMBER' } }, required: ['proposalId', 'existingTaskId', 'confidence'] } },
            titleRevisions: { type: 'ARRAY', items: { type: 'OBJECT', properties: { proposalId: { type: 'STRING' }, summary: { type: 'STRING' } }, required: ['proposalId', 'summary'] } },
          }, required: ['estimateSuggestions', 'placeSuggestions', 'jobSuggestions', 'taskUpdateSuggestions', 'titleRevisions'],
        } },
      }),
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const parts = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> })?.candidates?.[0]?.content?.parts;
    const content = Array.isArray(parts) ? parts.find((part) => typeof part?.text === 'string')?.text : null;
    if (typeof content !== 'string') return null;
    let decoded: unknown;
    try { decoded = JSON.parse(content); } catch { return null; }
    return parseCaptureProposalEnrichment(decoded);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
