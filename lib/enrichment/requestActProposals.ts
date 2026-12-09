import {
  verifyActProposals,
  type ActVerification,
  type DeterministicAct,
} from './actProposals';

export type ActProposalRequest = {
  rawText: string;
  deterministicActs: DeterministicAct[];
};

const REQUEST_TIMEOUT_MS = 3_000;
const DEFAULT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

const ACT_INSTRUCTION = [
  'Find task acts in the supplied text.',
  'Copy each span exactly from rawText. Never rewrite, summarise, translate, merge or split spans.',
  'Return at most 8 acts. Each act has a verbatim span, a kind, and a confidence from 0 to 1.',
  'Kinds: action, question, observation, condition, unknown.',
  'Never turn speculation, negation, a question about whether to act, reported speech, or a do-not-change instruction into an action.',
  'Do not infer dates, times, people, places or commitments. JSON only.',
].join(' ');

/**
 * Optional advisory act proposals. The provider output is parsed and then
 * verified against the raw text and deterministic acts before it is returned.
 * The feature is off unless CAPTURE_ACTS_ENABLED is true.
 */
export async function requestActProposals(
  input: ActProposalRequest,
  apiKey = process.env.GEMINI_API_KEY,
): Promise<ActVerification | null> {
  if (
    process.env.CAPTURE_ACTS_ENABLED !== 'true' ||
    !apiKey ||
    !input.rawText.trim() ||
    input.rawText.length > 900
  ) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const response = await fetch(
      `${GEMINI_ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: ACT_INSTRUCTION }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ rawText: input.rawText }) }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 600,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                acts: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      span: { type: 'STRING' },
                      kind: { type: 'STRING', enum: ['action', 'question', 'observation', 'condition', 'unknown'] },
                      confidence: { type: 'NUMBER' },
                    },
                    required: ['span', 'kind', 'confidence'],
                  },
                },
              },
              required: ['acts'],
            },
          },
        }),
      },
    );
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    const parts = (payload as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
    })?.candidates?.[0]?.content?.parts;
    const content = Array.isArray(parts)
      ? parts.find((part) => typeof part?.text === 'string')?.text
      : null;
    if (typeof content !== 'string') return null;
    let decoded: unknown;
    try {
      decoded = JSON.parse(content);
    } catch {
      return null;
    }
    const acts = (decoded as { acts?: unknown } | null)?.acts;
    return verifyActProposals(input.rawText, acts, input.deterministicActs);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
