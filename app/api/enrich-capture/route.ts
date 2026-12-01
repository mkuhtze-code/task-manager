import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { parseEnrichedMeaning } from '@/lib/enrichment/schema';
import type { EnrichInput } from '@/lib/enrichment/types';
import { parseCaptureProposalEnrichment } from '@/lib/enrichment/captureProposalSchema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REQUEST_TIMEOUT_MS = 3_000;
const MAX_INPUT_LENGTH = 900;
const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

const EXTRACTION_INSTRUCTION = [
  'Extract capture structure only.',
  'Do not invent facts that are not present in the supplied text.',
  'Return exactly one JSON object matching this shape:',
  '{"title":"string","items":["string"],"locationText":"string or null","possibleJobId":"string or null","listAction":"create, append, or none","confidence":0.0}',
  'The items field is optional. Do not create extra actions or infer dates, times, people, places, or commitments.',
  'Keep the title faithful to the original capture. Use null or "none" when uncertain.',
  'No markdown or prose.',
].join(' ');

function empty() { return NextResponse.json({ proposal: null, suggestions: null }, { status: 200 }); }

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

function readProposalInput(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (body.mode !== 'proposals' || typeof body.rawText !== 'string' || !body.rawText.trim() || body.rawText.length > MAX_INPUT_LENGTH || !Array.isArray(body.proposals) || !body.graph || typeof body.graph !== 'object') return null;
  const graph = body.graph as Record<string, unknown>;
  return { rawText: body.rawText.trim(), proposals: body.proposals.slice(0, 12), graph: {
    jobs: Array.isArray(graph.jobs) ? graph.jobs.slice(0, 30) : [],
    tasks: Array.isArray(graph.tasks) ? graph.tasks.slice(0, 40) : [],
    places: Array.isArray(graph.places) ? graph.places.slice(0, 20) : [],
  } };
}

async function requestProposalSuggestions(input: NonNullable<ReturnType<typeof readProposalInput>>, apiKey: string) {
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
  } finally { clearTimeout(timeout); }
}

function readInput(value: unknown): EnrichInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.raw !== 'string' || !body.raw.trim() || body.raw.length > MAX_INPUT_LENGTH) return null;
  if (body.activeListId !== undefined && body.activeListId !== null && typeof body.activeListId !== 'string') return null;
  if (body.activeListTitle !== undefined && body.activeListTitle !== null && typeof body.activeListTitle !== 'string') return null;
  return {
    raw: body.raw.trim(),
    activeListId: typeof body.activeListId === 'string' ? body.activeListId.slice(0, 128) : null,
    activeListTitle: typeof body.activeListTitle === 'string' ? body.activeListTitle.slice(0, 120) : null,
  };
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  let fired = false;
  let outcome = 'disabled';
  let acceptedFields: string[] = [];
  try {
    // Free-tier Gemini data may be used by Google to improve its products.
    // Keep the feature opt-in and never enable it for real user captures without
    // an explicit privacy/terms review.
    const apiKey = process.env.GEMINI_API_KEY;
    if (process.env.CAPTURE_BOOST_ENABLED !== 'true' || !apiKey) return empty();

    const auth = await verifyUser(req);
    if (!auth.ok) { outcome = 'auth_rejected'; return empty(); }
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`capture-boost:${auth.userId}:${ip}`);
    if (!rate.allowed) { outcome = 'rate_limited'; return empty(); }

    const length = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(length) && length > 18_000) return empty();

    let body: unknown;
    try { body = await req.json(); } catch { return empty(); }
    const proposalInput = readProposalInput(body);
    if (proposalInput) {
      fired = true;
      const suggestions = await requestProposalSuggestions(proposalInput, apiKey);
      outcome = suggestions ? 'proposal_success' : 'proposal_empty';
      acceptedFields = suggestions ? Object.keys(suggestions) : [];
      return NextResponse.json({ suggestions });
    }
    const input = readInput(body);
    if (!input) { outcome = 'invalid_input'; return empty(); }

    fired = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
      const response = await fetch(`${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: EXTRACTION_INSTRUCTION }],
          },
          contents: [{
            role: 'user',
            parts: [{
              text: JSON.stringify({
                raw: input.raw,
                activeListId: input.activeListId ?? null,
                activeListTitle: input.activeListTitle ?? null,
              }),
            }],
          }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 450,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!response.ok) {
        outcome = `upstream_status_${response.status}`;
        return empty();
      }
      const payload: unknown = await response.json();
      const parts = (payload as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
      })?.candidates?.[0]?.content?.parts;
      const content = Array.isArray(parts)
        ? parts.find((part) => typeof part?.text === 'string')?.text
        : undefined;
      if (typeof content !== 'string') {
        outcome = 'invalid_content';
        return empty();
      }
      let decoded: unknown;
      try { decoded = JSON.parse(content); } catch {
        outcome = 'invalid_json';
        return empty();
      }
      const proposal = parseEnrichedMeaning(decoded);
      if (!proposal) {
        outcome = 'schema_rejected';
        return empty();
      }
      acceptedFields = Object.keys(proposal);
      outcome = 'success';
      return NextResponse.json({ proposal });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    outcome = 'failed_open';
    return empty();
  } finally {
    // Never log capture text, prompt, model output, identifiers or provider body.
    console.info('[capture-enrichment]', JSON.stringify({
      fired,
      latencyMs: Date.now() - startedAt,
      outcome,
      acceptedFields,
    }));
  }
}
