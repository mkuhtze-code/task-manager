import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { checkRateLimit, getClientIp } from '@/lib/ratelimit';
import { parseEnrichedMeaning } from '@/lib/enrichment/schema';
import type { EnrichInput } from '@/lib/enrichment/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const REQUEST_TIMEOUT_MS = 3_000;
const MAX_INPUT_LENGTH = 900;
const DEFAULT_MODEL = 'openai/gpt-4.1-mini';

function empty() {
  return NextResponse.json({ proposal: null }, { status: 200 });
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
    if (process.env.CAPTURE_BOOST_ENABLED !== 'true' || !process.env.OPENROUTER_API_KEY) return empty();

    const auth = await verifyUser(req);
    if (!auth.ok) { outcome = 'auth_rejected'; return empty(); }
    const ip = getClientIp(req);
    const rate = await checkRateLimit(`capture-boost:${auth.userId}:${ip}`);
    if (!rate.allowed) { outcome = 'rate_limited'; return empty(); }

    const length = Number(req.headers.get('content-length') ?? 0);
    if (Number.isFinite(length) && length > 12_000) return empty();

    let body: unknown;
    try { body = await req.json(); } catch { return empty(); }
    const input = readInput(body);
    if (!input) { outcome = 'invalid_input'; return empty(); }

    fired = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL ?? 'https://dokkit.space',
          'X-Title': 'Dokkit',
        },
        body: JSON.stringify({
          model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
          temperature: 0,
          max_tokens: 450,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: 'Extract capture structure only. Do not invent facts not present in the supplied text. Return one JSON object matching: {title:string,items?:string[],locationText?:string|null,possibleJobId?:string|null,listAction?:"create"|"append"|"none",confidence:number}. No markdown or prose. Keep title faithful to the text. Use null/none when uncertain.',
            },
            {
              role: 'user',
              content: JSON.stringify({
                raw: input.raw,
                activeListId: input.activeListId ?? null,
                activeListTitle: input.activeListTitle ?? null,
              }),
            },
          ],
        }),
      });
      if (!response.ok) {
        outcome = `upstream_status_${response.status}`;
        return empty();
      }
      const payload: unknown = await response.json();
      const content = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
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
