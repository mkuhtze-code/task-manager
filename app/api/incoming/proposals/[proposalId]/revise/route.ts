import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { OperationalServiceError, reviseInboxProposal } from '@/lib/operations/operationalService';

export const runtime = 'nodejs';
type Context = { params: Promise<{ proposalId: string }> };
const ALLOWED_FIELDS = ['summary', 'info', 'surfaceDate', 'dueDate', 'intendedTime', 'estimateMins', 'jobId', 'locationText'] as const;

/** Owner-only edit of one incoming capture before it becomes a task. */
export async function POST(request: NextRequest, context: Context) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { proposalId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) {
    return NextResponse.json({ error: 'Invalid proposal id.' }, { status: 400 });
  }

  let body: { proposalId?: unknown; expectedUpdatedAt?: unknown; changes?: unknown } = {};
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid edit payload.' }, { status: 400 }); }
  if (typeof body.proposalId !== 'string' || !body.proposalId.trim() ||
      typeof body.expectedUpdatedAt !== 'string' || !body.expectedUpdatedAt.trim() ||
      !body.changes || typeof body.changes !== 'object' || Array.isArray(body.changes)) {
    return NextResponse.json({ error: 'Send a proposal id, its current version and the fields to change.' }, { status: 400 });
  }

  const rawChanges = body.changes as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  for (const field of ALLOWED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(rawChanges, field)) changes[field] = rawChanges[field];
  }
  if (!Object.keys(changes).length) {
    return NextResponse.json({ error: 'No editable fields were supplied.' }, { status: 400 });
  }

  try {
    const result = await reviseInboxProposal(auth.userId, {
      batchId: proposalId,
      proposalId: body.proposalId,
      expectedUpdatedAt: body.expectedUpdatedAt,
      changes: changes as never,
    });
    return NextResponse.json({ revised: result.revised, batchId: result.batchId, proposalId: result.proposalId, status: result.status });
  } catch (error) {
    if (error instanceof OperationalServiceError) {
      return NextResponse.json({ error: error.message }, { status: error.code === 'operation_rejected' ? 409 : 400 });
    }
    console.error('[incoming] proposal revise failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not save this capture edit.' }, { status: 500 });
  }
}
