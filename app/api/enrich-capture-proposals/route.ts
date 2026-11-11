import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { parseCaptureProposalEnrichment } from '@/lib/enrichment/captureProposalSchema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_INPUT = 900;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const INSTRUCTION = [
  'You provide advisory enrichment for a deterministic task-capture system.',
  'Return one JSON object with keys additionalProposals, jobSuggestions, taskUpdateSuggestions, titleRevisions.',
  'Never create, update, or write anything. Never invent graph entities or identifiers.',
  'Only use job/task IDs present in the supplied graph. Prefer recovering concrete hedged actions rather than dropping them.',
  'A conditional act may be suggested, but do not move dates or times between acts. Do not return dates or times.',
  'Additional proposals must quote an exact, contiguous sourceText span from rawText and provide a concise grounded summary.',
  'Only suggest a job/task link when the proposal has no current link and the graph entity is a clear match.',
  'Do not override any existing jobId or existingTaskId. Be conservative: precision is more important than recall.',
  'Use empty arrays when there are no suggestions. JSON only.',
].join(' ');
function empty() { return NextResponse.json({ suggestions: null }, { status: 200 }); }
export async function POST(req: NextRequest) {
  let outcome = 'disabled';
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (process.env.CAPTURE_BOOST_ENABLED !== 'true' || !apiKey) return empty();
    const auth = await verifyUser(req);
    if (!auth.ok) { outcome = 'auth_rejected'; return empty(); }
    const rate = await checkRateLimit(`capture-proposal-boost:${auth.userId}:${getClientIp(req)}`);
    if (!rate.allowed) { outcome = 'rate_limited'; return empty(); }
    if (Number(req.headers.get('content-length') ?? 0) > 18_000) return empty();
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return empty();
    const input = body as Record<string, unknown>;
    if (typeof input.rawText !== 'string' || !input.rawText.trim() || input.rawText.length > MAX_INPUT ||
      !Array.isArray(input.proposals) || !input.graph || typeof input.graph !== 'object') return empty();
    const graph = input.graph as Record<string, unknown>;
    const compactGraph = {
      jobs: Array.isArray(graph.jobs) ? graph.jobs.slice(0, 30) : [],
      tasks: Array.isArray(graph.tasks) ? graph.tasks.slice(0, 40) : [],
      places: Array.isArray(graph.places) ? graph.places.slice(0, 20) : [],
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3_000);
    try {
      const response = await fetch(`${ENDPOINT}/${encodeURIComponent(MODEL)}:generateContent`, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: INSTRUCTION }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({
            rawText: input.rawText, proposals: input.proposals.slice(0, 12), graph: compactGraph,
          }) }] }],
          generationConfig: {
            temperature: 0, maxOutputTokens: 900, responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                additionalProposals: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
                  summary: { type: 'STRING' }, sourceText: { type: 'STRING' },
                  reason: { type: 'STRING', nullable: true }, condition: { type: 'STRING', nullable: true },
                }, required: ['summary', 'sourceText'] } },
                jobSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
                  proposalId: { type: 'STRING' }, jobId: { type: 'STRING' }, confidence: { type: 'NUMBER' },
                }, required: ['proposalId', 'jobId', 'confidence'] } },
                taskUpdateSuggestions: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
                  proposalId: { type: 'STRING' }, existingTaskId: { type: 'STRING' }, confidence: { type: 'NUMBER' },
                }, required: ['proposalId', 'existingTaskId', 'confidence'] } },
                titleRevisions: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
                  proposalId: { type: 'STRING' }, summary: { type: 'STRING' },
                }, required: ['proposalId', 'summary'] } },
              },
              required: ['additionalProposals', 'jobSuggestions', 'taskUpdateSuggestions', 'titleRevisions'],
            },
          },
        }),
      });
      if (!response.ok) { outcome = `upstream_${response.status}`; return empty(); }
      const payload: unknown = await response.json();
      const parts = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> }> } })
        ?.candidates?.[0]?.content?.parts;
      const content = Array.isArray(parts) ? parts.find((part) => typeof part?.text === 'string')?.text : null;
      if (typeof content !== 'string') return empty();
      let decoded: unknown;
      try { decoded = JSON.parse(content); } catch { return empty(); }
      const suggestions = parseCaptureProposalEnrichment(decoded);
      if (!suggestions) { outcome = 'schema_rejected'; return empty(); }
      outcome = 'success';
      return NextResponse.json({ suggestions });
    } finally { clearTimeout(timeout); }
  } catch {
    outcome = 'failed_open';
    return empty();
  } finally {
    console.info('[capture-proposal-enrichment]', JSON.stringify({ outcome }));
  }
}
